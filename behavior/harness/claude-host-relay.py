#!/usr/bin/env python3
# The way from slk to the claude host, inside the slk container of a world
# that asked for one (world.mjs, claude). Where slk runs for its reader,
# the host is on his Mac and the launch relays a port to it; here host,
# relay and slk share the one container, and the host starts one
# executable: the repo's stand-in beside this file, which makes no model
# call and runs nothing.
#
# It does what the launch's relay does for one slk connection: the first
# line must carry the launch's token; then the host in the folder, started
# if none answers there (it exits after a minute with no session and no
# client), gets the rest under its own secret, which slk never sees.
#
#   relay.py <folder>    writes <folder>/relay.json, {"port", "token"},
#                        once it listens on 127.0.0.1:<port>
import hmac
import importlib.util
import json
import os
import secrets
import socket
import subprocess
import sys
import threading
import time

HERE = os.path.dirname(os.path.realpath(__file__))
HOST_PY = os.path.join(HERE, "host.py")
CLAUDE = os.path.join(HERE, "fake_claude.py")
FOLDER = sys.argv[1]

_spec = importlib.util.spec_from_file_location("claude_host", HOST_PY)
claude_host = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(claude_host)


def host_up():
    """True once the host in FOLDER answers: the one there, else one started now."""
    def answers():
        try:
            claude_host.ask(FOLDER, "status")
            return True
        except (OSError, ValueError):
            return False

    if answers():
        return True
    with open(os.path.join(FOLDER, "host.log"), "ab") as log:
        host = subprocess.Popen([sys.executable, "-I", HOST_PY, "--dir", FOLDER, "--claude", CLAUDE], cwd=FOLDER,
                                stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True)
    threading.Thread(target=host.wait, daemon=True).start()
    end = time.time() + 10
    while time.time() < end:
        if answers():
            return True
        time.sleep(0.05)
    return False


def pump(src, dst):
    try:
        while True:
            data = src.recv(65536)
            if not data:
                break
            dst.sendall(data)
    except OSError:
        pass
    try:
        dst.shutdown(socket.SHUT_WR)
    except OSError:
        pass


def serve(conn, token):
    conn.settimeout(5)
    buf = b""
    try:
        while b"\n" not in buf and len(buf) < 4096:
            data = conn.recv(4096)
            if not data:
                break
            buf += data
        first, _, rest = buf.partition(b"\n")
        given = json.loads(first).get("token")
        if not isinstance(given, str) or not hmac.compare_digest(given.encode(), token.encode()):
            raise ValueError("bad token")
        conn.settimeout(None)
        if not host_up():
            raise OSError("the claude host did not start")
        host = claude_host.dial(FOLDER)
        host.settimeout(None)
        host.sendall(rest)
    except (OSError, ValueError, AttributeError, RecursionError):
        conn.close()
        return
    back = threading.Thread(target=pump, args=(conn, host), daemon=True)
    back.start()
    pump(host, conn)
    back.join()
    conn.close()
    host.close()


def main():
    os.makedirs(FOLDER, mode=0o700, exist_ok=True)
    os.chmod(FOLDER, 0o700)
    token = secrets.token_hex(32)
    host_up()
    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server.bind(("127.0.0.1", 0))
    server.listen()
    told = os.path.join(FOLDER, "relay.json")
    with open(told + ".new", "w") as f:
        json.dump({"port": server.getsockname()[1], "token": token}, f)
    os.replace(told + ".new", told)
    while True:
        conn, _ = server.accept()
        threading.Thread(target=serve, args=(conn, token), daemon=True).start()


if __name__ == "__main__":
    main()
