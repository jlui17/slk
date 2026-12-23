#!/usr/bin/env python3
# Tests host-bridge.py's anthropic-token endpoint against a fake `ant` on
# PATH, its link-open spool against a fake `open`, its herdr relay
# against a fake herdr socket, and its thread page relay against a
# stand-in page server. tools/tools-test.sh runs it; alone:
# python3 tools/host-bridge-test.py
import hashlib
import http.client
import importlib.util
import json
import os
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer, ThreadingHTTPServer

here = os.path.dirname(os.path.realpath(__file__))
spec = importlib.util.spec_from_file_location("host_bridge", os.path.join(here, "host-bridge.py"))
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)

# The fake ant logs each run's argv and whether a key or token reached it,
# then answers as $FAKE_ANT_MODE says.
FAKE_ANT = """#!/bin/sh
echo "$* key=${ANTHROPIC_API_KEY:+set} token=${ANTHROPIC_AUTH_TOKEN:+set}" >>"$FAKE_ANT_LOG"
case "$FAKE_ANT_MODE" in
  ok) printf '{"version":"1.0","type":"oauth_token","access_token":"fake-access","expires_at":%s,"refresh_token":"fake-refresh"}\\n' "$FAKE_ANT_EXPIRES" ;;
  logged-out) echo 'not logged in (profile "default"): no credentials' >&2; exit 1 ;;
  api-key) echo '{"version":"1.0","type":"api_key"}' ;;
esac
"""


class AnthropicTokenEndpoint(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        ant = os.path.join(self.dir, "ant")
        with open(ant, "w") as f:
            f.write(FAKE_ANT)
        os.chmod(ant, 0o755)
        self.log = os.path.join(self.dir, "log")
        self.saved_env = dict(os.environ)
        os.environ.update(PATH=self.dir + ":/usr/bin:/bin", FAKE_ANT_LOG=self.log, FAKE_ANT_MODE="ok",
                          FAKE_ANT_EXPIRES=str(int(time.time()) + 3600),
                          ANTHROPIC_API_KEY="host-key", ANTHROPIC_AUTH_TOKEN="host-token")
        self.server = HTTPServer(("127.0.0.1", 0), bridge.AnthropicTokenHandler)
        self.server.tokens = bridge.AnthropicToken()
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        os.environ.clear()
        os.environ.update(self.saved_env)

    def get(self, path="/token"):
        try:
            with urllib.request.urlopen("http://127.0.0.1:%d%s" % (self.server.server_port, path)) as resp:
                return resp.status, resp.read().decode()
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode()

    def runs(self):
        try:
            with open(self.log) as f:
                return f.read().splitlines()
        except FileNotFoundError:
            return []

    def test_serves_the_access_token_alone(self):
        status, body = self.get()
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), {"access_token": "fake-access",
                                            "expires_at": int(os.environ["FAKE_ANT_EXPIRES"])})
        self.assertNotIn("fake-refresh", body)

    def test_ant_runs_without_the_hosts_key_or_token(self):
        self.get()
        self.assertEqual(self.runs(), ["auth print-credentials key= token="])

    def test_reuses_a_token_until_near_expiry(self):
        self.get()
        self.get()
        self.assertEqual(len(self.runs()), 1, "a token with an hour left: ant ran again")
        os.environ["FAKE_ANT_EXPIRES"] = str(int(time.time()) + bridge.TOKEN_REFRESH_SECS - 5)
        self.server.tokens = bridge.AnthropicToken()
        self.get()
        self.get()
        self.assertEqual(len(self.runs()), 3, "a token inside the refresh window: ant did not run again")

    def test_a_relogin_takes_effect_after_the_reuse_window(self):
        self.get()
        self.server.tokens.fetched_at -= bridge.TOKEN_REUSE_SECS
        self.get()
        self.assertEqual(len(self.runs()), 2, "past the reuse window: ant did not run again")

    def test_not_logged_in(self):
        os.environ["FAKE_ANT_MODE"] = "logged-out"
        status, body = self.get()
        self.assertEqual(status, 503)
        self.assertIn("not logged in", body)
        self.assertIn("ant auth login", body)
        # A failure is not kept: logging in fixes the next ask.
        os.environ["FAKE_ANT_MODE"] = "ok"
        self.assertEqual(self.get()[0], 200)

    def test_profile_without_an_access_token(self):
        os.environ["FAKE_ANT_MODE"] = "api-key"
        status, body = self.get()
        self.assertEqual(status, 503)
        self.assertIn("no OAuth access token", body)

    def test_ant_missing(self):
        os.environ["PATH"] = "/usr/bin:/bin"
        status, body = self.get()
        self.assertEqual(status, 503)
        self.assertIn("ant is not installed", body)

    def test_other_paths_404(self):
        self.assertEqual(self.get("/")[0], 404)


class SpoolWatch(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.spool = os.path.join(self.dir, "spool")
        os.mkdir(self.spool)
        self.log = os.path.join(self.dir, "opened")
        fake_open = os.path.join(self.dir, "open")
        with open(fake_open, "w") as f:
            f.write('#!/bin/sh\necho "$1" >>"%s"\n' % self.log)
        os.chmod(fake_open, 0o755)
        self.saved_path = os.environ["PATH"]
        os.environ["PATH"] = self.dir + ":" + self.saved_path
        self.watcher = threading.Thread(target=bridge.watch_spool, args=(self.spool,), daemon=True)
        self.watcher.start()

    def tearDown(self):
        os.environ["PATH"] = self.saved_path
        shutil.rmtree(self.dir, ignore_errors=True)

    def opened(self, url, within):
        """Whether url reached `open` within that many seconds."""
        deadline = time.monotonic() + within
        while time.monotonic() < deadline:
            try:
                with open(self.log) as f:
                    if url in f.read().splitlines():
                        return True
            except FileNotFoundError:
                pass
            time.sleep(0.005)
        return False

    def test_opens_each_url_spool_open_drops(self):
        for url in ("https://example.com/a", "https://example.com/b"):
            subprocess.run([os.path.join(here, "spool-open"), url], check=True,
                           env=dict(os.environ, SLK_SPOOL_DIR=self.spool))
            self.assertTrue(self.opened(url, within=2), url + " was never opened")
        self.assertEqual(os.listdir(self.spool), [])

    def test_a_page_url_goes_to_osascript_on_stdin(self):
        # slk's own page (slk gui's or a pane's) carries its token: it
        # reaches the browser through osascript's stdin, in no argv.
        self.page_url_goes_to_osascript("http://localhost:7740/ABCDEFGHIJKLMNOPQRSTUVWXYZ/")

    def test_the_apps_way_in_goes_to_osascript_on_stdin(self):
        self.page_url_goes_to_osascript("http://t3slack.localhost:7740/ABCDEFGHIJKLMNOPQRSTUVWXYZ/")

    def page_url_goes_to_osascript(self, url):
        fake = os.path.join(self.dir, "osascript")
        with open(fake, "w") as f:
            f.write('#!/bin/sh\necho "argv: $*" >>"%s"\ncat >>"%s"\necho >>"%s"\n' % (self.log, self.log, self.log))
        os.chmod(fake, 0o755)
        subprocess.run([os.path.join(here, "spool-open"), url], check=True,
                       env=dict(os.environ, SLK_SPOOL_DIR=self.spool))
        want = 'open location "%s"' % url
        self.assertTrue(self.opened(want, within=2), "the page URL never reached osascript's stdin")
        with open(self.log) as f:
            logged = f.read().splitlines()
        self.assertIn("argv: -", logged)
        self.assertFalse([l for l in logged if l.startswith("argv") and "ABCDEFGH" in l], logged)
        self.assertNotIn(url, logged, "the page URL went to open's argv")

    def test_a_file_that_is_not_utf8_is_dropped_and_links_after_it_open(self):
        bad = os.path.join(self.spool, "url-bad")
        with open(bad, "wb") as f:
            f.write(b"\xff\xfe not a url\n")
        url = "https://example.com/after"
        subprocess.run([os.path.join(here, "spool-open"), url], check=True,
                       env=dict(os.environ, SLK_SPOOL_DIR=self.spool))
        self.assertTrue(self.opened(url, within=2), "a link after a file that is not UTF-8 was never opened")
        self.assertEqual(os.listdir(self.spool), [])
        self.assertTrue(self.watcher.is_alive(), "the spool watcher died on a file that is not UTF-8")

    def test_the_apps_host_name_goes_to_osascript_and_only_it(self):
        # The app's own host name carries the token in its path too; a URL
        # that only looks like it goes to open, as any link.
        for url, want in (("http://t3slack.localhost:7740/ABCDEFGHIJKLMNOPQRSTUVWXYZ/", True),
                          ("http://t3slack-agent.localhost:60902/ABCDEFGHIJKLMNOPQRSTUVWXYZ/", True),
                          ("http://T3Slack.localhost:7740/ABCDEFGHIJKLMNOPQRSTUVWXYZ/", True),
                          ("http://t3slack.localhost.evil.example/", False),
                          ("http://evil.example/t3slack.localhost", False),
                          ("http://evil.example/?u=http://t3slack.localhost:7740/", False),
                          ("https://t3slack.localhost:7740/", False),
                          ("http://t3slack.localhost/", False),
                          ("http://xt3slack.localhost:7740/", False),
                          ("http://t3slack.localhost@evil.example:7740/", False)):
            self.assertEqual(bridge.carries_token(url), want, url)

    def test_ends_once_the_spool_is_gone(self):
        os.rmdir(self.spool)
        self.watcher.join(1)
        self.assertFalse(self.watcher.is_alive())


class FakeHerdr:
    """A unix-socket server that answers like herdr: at once when the request
    line is already waiting as it accepts the connection, 250ms later when it
    lands after. With stream set it keeps answering, one line every 0.1s."""

    def __init__(self, path, stream=False):
        self.accepted = 0
        self.stream = stream
        self.listener = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.listener.bind(path)
        self.listener.listen()
        threading.Thread(target=self.serve, daemon=True).start()

    def serve(self):
        while True:
            try:
                conn, _ = self.listener.accept()
            except OSError:
                return
            self.accepted += 1
            threading.Thread(target=self.answer, args=(conn,), daemon=True).start()

    def answer(self, conn):
        conn.setblocking(False)
        try:
            waiting = conn.recv(65536)
        except BlockingIOError:
            waiting = b""
        conn.setblocking(True)
        if not waiting.endswith(b"\n"):
            time.sleep(0.25)
            waiting += conn.recv(65536)
        try:
            conn.sendall(b'{"id":"1","result":{"type":"ok"}}\n')
            while self.stream:
                time.sleep(0.1)
                conn.sendall(b'{"event":"tab_focused"}\n')
        except OSError:
            pass
        conn.close()

    def close(self):
        self.listener.close()


class HerdrRelay(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.sock = os.path.join(self.dir, "h.sock")
        self.server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.server.bind(("127.0.0.1", 0))
        self.server.listen()
        self.relay = threading.Thread(target=self.serve, daemon=True)
        self.relay.start()

    def serve(self):
        # serve_herdr ends when its listener closes, by the error of its
        # accept: taken here, and waited for in tearDown, so that no thread
        # is left writing a traceback as the interpreter exits.
        try:
            bridge.serve_herdr(self.server, self.sock)
        except OSError:
            pass

    def tearDown(self):
        self.herdr.close()
        self.server.close()
        self.relay.join(5)
        shutil.rmtree(self.dir, ignore_errors=True)

    def connect(self):
        return socket.create_connection(self.server.getsockname(), timeout=2)

    def ask(self, c):
        """Sends one request on c and answers herdr's reply."""
        c.sendall(b'{"id":"1","method":"pane.get","params":{}}\n')
        c.shutdown(socket.SHUT_WR)
        reply = c.makefile("rb").readline()
        c.close()
        return reply

    def test_connects_to_herdr_only_once_the_request_is_here(self):
        # The relay connects to herdr once it has slk's request and not
        # before (relay), so a client that has sent nothing has no
        # connection to herdr: not even after a client that came later has
        # had its whole answer, by when a relay that connected as it
        # accepted would have. Counted in connections, not timed: herdr
        # takes a connection the moment the relay makes it, so on a busy
        # machine it can look before the request, sent a call later, is
        # there, and answer 250 ms late through a relay that is right.
        self.herdr = FakeHerdr(self.sock)
        ok = b'{"id":"1","result":{"type":"ok"}}\n'
        silent = self.connect()
        self.assertEqual(self.ask(self.connect()), ok)
        self.assertEqual(self.herdr.accepted, 1, "the relay connected to herdr for a client that had sent nothing")
        self.assertEqual(self.ask(silent), ok)
        self.assertEqual(self.herdr.accepted, 2)

    def test_drops_a_client_that_sends_nothing(self):
        self.herdr = FakeHerdr(self.sock)
        saved = bridge.HERDR_FIRST_BYTES_TIMEOUT
        bridge.HERDR_FIRST_BYTES_TIMEOUT = 0.2
        self.addCleanup(setattr, bridge, "HERDR_FIRST_BYTES_TIMEOUT", saved)
        c = self.connect()
        self.assertEqual(c.recv(1), b"", "the relay kept a silent client")
        c.close()
        self.assertEqual(self.herdr.accepted, 0)

    def test_event_stream_outlives_the_first_bytes_timeout(self):
        self.herdr = FakeHerdr(self.sock, stream=True)
        saved = bridge.HERDR_FIRST_BYTES_TIMEOUT
        bridge.HERDR_FIRST_BYTES_TIMEOUT = 0.2
        self.addCleanup(setattr, bridge, "HERDR_FIRST_BYTES_TIMEOUT", saved)
        c = self.connect()
        c.sendall(b'{"id":"1","method":"events.subscribe","params":{}}\n')
        lines = c.makefile("rb")
        self.assertEqual(lines.readline(), b'{"id":"1","result":{"type":"ok"}}\n')
        deadline = time.monotonic() + 0.6
        while time.monotonic() < deadline:
            self.assertEqual(lines.readline(), b'{"event":"tab_focused"}\n')
        c.close()


class StandInPage(BaseHTTPRequestHandler):
    """Plays slk's page server: records each request line and Host, and
    answers GET /page, GET /events (one event, then the next once the test
    has read it) and POST /write with the body's type, length and sha256."""

    def do_GET(self):
        self.server.seen.append((self.requestline, self.headers.get("Host")))
        if self.path == "/page":
            self.reply(200, "text/html", b"<p>the receipt total is wrong</p>")
        elif self.path == "/events":
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            self.wfile.write(b'data: {"thread":1}\n\n')
            self.wfile.flush()
            # The second event waits for the test to read the first: a relay
            # that held events back until the stream ended never delivers it.
            self.server.first_read.wait(3)
            self.wfile.write(b'data: {"thread":2}\n\n')
        else:
            self.reply(404, "text/plain", b"not the page")

    def do_CONNECT(self):
        self.server.seen.append((self.requestline, self.headers.get("Host")))
        self.reply(405, "text/plain", b"not a proxy")

    def do_POST(self):
        self.server.seen.append((self.requestline, self.headers.get("Host")))
        body = self.rfile.read(int(self.headers["Content-Length"]))
        answer = {"type": self.headers.get("Content-Type"), "length": len(body),
                  "sha256": hashlib.sha256(body).hexdigest()}
        self.reply(200, "application/json", json.dumps(answer).encode())

    def reply(self, status, content_type, body):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class PageRelay(unittest.TestCase):
    def setUp(self):
        self.page = ThreadingHTTPServer(("127.0.0.1", 0), StandInPage)
        self.page.seen, self.page.first_read = [], threading.Event()
        threading.Thread(target=self.page.serve_forever, daemon=True).start()
        self.listeners = bridge.page_listeners()
        self.port = self.listeners[0].getsockname()[1]
        for server in self.listeners:
            threading.Thread(target=bridge.serve_page, args=(server, self.page.server_address), daemon=True).start()

    def tearDown(self):
        for server in self.listeners:
            server.close()
        self.page.shutdown()
        self.page.server_close()

    def request(self, method, path, body=None, headers={}):
        conn = http.client.HTTPConnection("localhost", self.port, timeout=10)
        conn.request(method, path, body, dict({"Host": "localhost:%d" % self.port}, **headers))
        return conn, conn.getresponse()

    def test_listens_on_loopback_only_at_one_port(self):
        families = {s.getsockname()[0]: s.getsockname()[1] for s in self.listeners}
        self.assertIn("127.0.0.1", families)
        self.assertTrue(set(families) <= {"127.0.0.1", "::1"}, families)
        self.assertEqual(set(families.values()), {self.port})
        # This host's address on its network, if it has one, reaches nothing.
        probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            probe.connect(("192.0.2.1", 9))  # no packet is sent
            lan = probe.getsockname()[0]
        except OSError:
            lan = None
        finally:
            probe.close()
        if lan and not lan.startswith("127."):
            with self.assertRaises(OSError, msg="reached the relay at " + lan):
                socket.create_connection((lan, self.port), timeout=2).close()

    def test_a_given_port_listens_on_loopback_only_at_that_port(self):
        # slk gui's fixed port: the relay takes it on 127.0.0.1 and ::1
        # and nowhere else.
        probe = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
        probe.close()
        listeners = bridge.page_listeners(port)
        self.addCleanup(lambda: [s.close() for s in listeners])
        self.assertEqual({s.getsockname()[1] for s in listeners}, {port})
        self.assertTrue({s.getsockname()[0] for s in listeners} <= {"127.0.0.1", "::1"})
        self.assertIn("127.0.0.1", {s.getsockname()[0] for s in listeners})

    def test_a_given_port_that_is_taken_is_refused(self):
        # A second slk gui, or another program, at the fixed port: no
        # relay starts beside it.
        with self.assertRaises(OSError):
            extra = bridge.page_listeners(self.port)
            for s in extra:
                s.close()

    def test_a_given_port_let_go_of_within_the_wait_is_taken(self):
        # A restart: the launch before this one still holds the fixed
        # port as this one starts, and lets go of it a moment later.
        held = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        held.bind(("127.0.0.1", 0))
        held.listen()
        port = held.getsockname()[1]
        threading.Timer(0.3, held.close).start()
        listeners = bridge.page_listeners_waiting(port, secs=5)
        self.addCleanup(lambda: [s.close() for s in listeners])
        self.assertEqual({s.getsockname()[1] for s in listeners}, {port})

    def test_a_given_port_still_taken_after_the_wait_is_refused(self):
        started = time.monotonic()
        with self.assertRaises(OSError):
            extra = bridge.page_listeners_waiting(self.port, secs=0.3)
            for s in extra:
                s.close()
        self.assertGreaterEqual(time.monotonic() - started, 0.3)

    def test_a_given_port_only_closed_connections_hold_is_taken_at_once(self):
        # A restart with the app open in a browser: slk closed the tab's
        # connections as it stopped, so the relay's side of each closed
        # first, and the kernel keeps such a connection for 30 s after the
        # relay is gone. Nothing listens at the port, and a plain bind is
        # refused all that time.
        probe = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
        probe.close()
        before = bridge.page_listeners(port)
        addresses = [server.getsockname()[:2] for server in before]
        for server in before:
            tab = socket.create_connection(server.getsockname()[:2], timeout=5)
            conn, _ = server.accept()
            conn.settimeout(5)
            conn.shutdown(socket.SHUT_WR)
            self.assertEqual(tab.recv(1), b"")
            tab.close()
            self.assertEqual(conn.recv(1), b"")
            conn.close()
            server.close()
        plain = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.addCleanup(plain.close)
        with self.assertRaises(OSError, msg="this kernel lets a plain bind through, so the case tests nothing"):
            plain.bind(("127.0.0.1", port))
        started = time.monotonic()
        listeners = bridge.page_listeners_waiting(port, secs=3)
        self.addCleanup(lambda: [s.close() for s in listeners])
        self.assertLess(time.monotonic() - started, 1)
        self.assertEqual([s.getsockname()[:2] for s in listeners], addresses)

    def test_a_given_port_another_program_listens_at_on_every_address_is_refused(self):
        # What gets past the closed connections above (SO_REUSEADDR) also
        # binds 127.0.0.1 and ::1 beside a listener on 0.0.0.0 or ::, and
        # would then take that program's connections from this Mac.
        for family, everywhere in ((socket.AF_INET, "0.0.0.0"), (socket.AF_INET6, "::")):
            other = socket.socket(family, socket.SOCK_STREAM)
            self.addCleanup(other.close)
            if family == socket.AF_INET6:
                other.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 1)
            other.bind((everywhere, 0))
            other.listen()
            with self.assertRaises(OSError, msg="beside a listener on " + everywhere):
                extra = bridge.page_listeners(other.getsockname()[1])
                for s in extra:
                    s.close()

    def test_page_get_arrives_unchanged(self):
        conn, resp = self.request("GET", "/page")
        self.assertEqual((resp.status, resp.read()), (200, b"<p>the receipt total is wrong</p>"))
        conn.close()
        self.assertEqual(self.page.seen, [("GET /page HTTP/1.1", "localhost:%d" % self.port)])

    def test_events_arrive_as_they_are_sent(self):
        start = time.monotonic()
        conn, resp = self.request("GET", "/events")
        self.assertEqual(resp.getheader("Content-Type"), "text/event-stream")
        self.assertEqual(resp.readline(), b'data: {"thread":1}\n')
        self.assertLess(time.monotonic() - start, 1, "the first event came only as the stream ended")
        self.page.first_read.set()
        self.assertEqual(resp.readline(), b"\n")
        self.assertEqual(resp.readline(), b'data: {"thread":2}\n')
        conn.close()

    def test_json_post(self):
        body = b'{"type":"reply","text":"on it"}'
        conn, resp = self.request("POST", "/write", body, {"Content-Type": "application/json",
                                                             "Origin": "http://localhost:%d" % self.port})
        self.assertEqual(json.loads(resp.read()), {"type": "application/json", "length": len(body),
                                                   "sha256": hashlib.sha256(body).hexdigest()})
        conn.close()

    def test_ten_megabyte_upload(self):
        body = os.urandom(10 << 20)
        conn, resp = self.request("POST", "/write", body, {"Content-Type": "application/octet-stream"})
        self.assertEqual(json.loads(resp.read()), {"type": "application/octet-stream", "length": 10 << 20,
                                                   "sha256": hashlib.sha256(body).hexdigest()})
        conn.close()

    def test_reaches_the_page_server_and_nothing_else(self):
        # Another server on this host: proxy requests naming it go to the
        # page server, which refuses them, and never reach it.
        other = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        other.bind(("127.0.0.1", 0))
        other.listen()
        other.settimeout(0.5)
        self.addCleanup(other.close)
        there = "127.0.0.1:%d" % other.getsockname()[1]
        for method, target in (("GET", "http://%s/" % there), ("CONNECT", there)):
            c = socket.create_connection(("127.0.0.1", self.port), timeout=5)
            c.sendall(("%s %s HTTP/1.1\r\nHost: %s\r\n\r\n" % (method, target, there)).encode())
            status = c.makefile("rb").readline()
            c.close()
            self.assertRegex(status, rb"^HTTP/1\.[01] (404|405) ", "%s %s" % (method, target))
        self.assertEqual([line for line, _ in self.page.seen],
                         ["GET http://%s/ HTTP/1.1" % there, "CONNECT %s HTTP/1.1" % there])
        with self.assertRaises(socket.timeout, msg="the other server was reached"):
            other.accept()

    def test_no_page_server_closes_the_connection(self):
        nothing = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        nothing.bind(("127.0.0.1", 0))
        target = nothing.getsockname()
        nothing.close()
        relay = bridge.page_listeners()
        self.addCleanup(lambda: [s.close() for s in relay])
        threading.Thread(target=bridge.serve_page, args=(relay[0], target), daemon=True).start()
        c = socket.create_connection(relay[0].getsockname(), timeout=5)
        c.sendall(b"GET /page HTTP/1.1\r\nHost: localhost\r\n\r\n")
        try:
            self.assertEqual(c.recv(1), b"")
        except ConnectionResetError:
            pass  # closed with the request unread
        c.close()

if __name__ == "__main__":
    unittest.main()
