package gui

import (
	"net"
	"net/http"
	"strconv"
	"strings"
	"testing"
)

// freePort is a TCP port nothing listens on just now.
func freePort(t *testing.T) int {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	return ln.Addr().(*net.TCPAddr).Port
}

// With no address set the browser is on this machine: the server listens
// on loopback only and names it localhost, the name Chrome treats as a
// secure context, where 127.0.0.1 has WebAssembly turned off on the Mac.
func TestServerOnThisMachineIsNamedLocalhost(t *testing.T) {
	_, srv := serveTest(t, nil)
	want := "http://localhost:" + strconv.Itoa(srv.addr.Port) + "/" + srv.token + "/"
	if ip := srv.addr.IP.String(); ip != "127.0.0.1" || srv.URL() != want {
		t.Errorf("listens on %s, URL %s; want 127.0.0.1 and %s", ip, srv.URL(), want)
	}
}

// With an address set, a relay outside the container forwards it to the
// same port here: the server listens on that port on every interface and
// hands out that address.
func TestServerListensOnThePortOfItsAddress(t *testing.T) {
	port := freePort(t)
	t.Setenv(AddrEnv, "localhost:"+strconv.Itoa(port))
	srv, err := Serve(NewStore(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer srv.Close()
	want := "http://localhost:" + strconv.Itoa(port) + "/" + srv.token + "/"
	if !srv.addr.IP.IsUnspecified() || srv.addr.Port != port || srv.URL() != want {
		t.Errorf("listens on %s, URL %s; want every interface on port %d and %s", srv.addr, srv.URL(), port, want)
	}
}

// Behind a relay the page's origin is the address, whatever the listener
// is called here: a write passes only with that address's Host and
// Origin. 127.0.0.1 at the same port, another port, another host (the
// container's own name included) and another Origin are refused.
func TestWriteChecksFollowTheAddress(t *testing.T) {
	port := freePort(t)
	self := "localhost:" + strconv.Itoa(port)
	t.Setenv(AddrEnv, self)
	srv, err := Serve(NewStore(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer srv.Close()
	// The request goes to the listener here, as the relay's does, and
	// carries the Host and Origin the browser gave it.
	direct := "http://127.0.0.1:" + strconv.Itoa(port) + "/" + srv.token + "/"
	other := "localhost:" + strconv.Itoa(port+1)
	for _, c := range []struct {
		name, host, origin, site string
		want                     int
	}{
		{"the page", self, "http://" + self, "", http.StatusAccepted},
		{"the page, no Origin, same-origin fetch", self, "", "same-origin", http.StatusAccepted},
		{"127.0.0.1 at the same port", "127.0.0.1:" + strconv.Itoa(port), "http://127.0.0.1:" + strconv.Itoa(port), "", http.StatusForbidden},
		{"127.0.0.1 Host, the page's Origin", "127.0.0.1:" + strconv.Itoa(port), "http://" + self, "", http.StatusForbidden},
		{"another port", other, "http://" + other, "", http.StatusForbidden},
		{"another port, same-origin fetch", other, "", "same-origin", http.StatusForbidden},
		{"the container's name", "slk-agent-backend.orb.local:" + strconv.Itoa(port), "http://slk-agent-backend.orb.local:" + strconv.Itoa(port), "", http.StatusForbidden},
		{"another host", "evil.example:" + strconv.Itoa(port), "http://" + self, "", http.StatusForbidden},
		{"another Origin", self, "http://evil.example", "", http.StatusForbidden},
		{"the Origin of 127.0.0.1", self, "http://127.0.0.1:" + strconv.Itoa(port), "", http.StatusForbidden},
		{"the Origin of another port", self, "http://" + other, "", http.StatusForbidden},
	} {
		req, err := http.NewRequest(http.MethodPost, direct+"action", strings.NewReader(replyBody))
		if err != nil {
			t.Fatal(err)
		}
		req.Host = c.host
		req.Header.Set("Content-Type", "application/json")
		if c.origin != "" {
			req.Header.Set("Origin", c.origin)
		}
		if c.site != "" {
			req.Header.Set("Sec-Fetch-Site", c.site)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != c.want {
			t.Errorf("%s: %d, want %d", c.name, resp.StatusCode, c.want)
		}
	}
	if got := len(queued(srv)); got != 2 {
		t.Errorf("queued %d actions, want the 2 from the page", got)
	}
}

// Reads are held to the page's Host too, as a second layer behind the
// token: a page that rebinds its own name to this machine and learns the
// token still reads nothing.
func TestReadsCheckTheHost(t *testing.T) {
	port := freePort(t)
	self := "localhost:" + strconv.Itoa(port)
	t.Setenv(AddrEnv, self)
	srv, err := Serve(NewStore(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer srv.Close()
	direct := "http://127.0.0.1:" + strconv.Itoa(port) + "/" + srv.token + "/"
	get := func(path, host string) int {
		req, _ := http.NewRequest(http.MethodGet, direct+path, nil)
		req.Host = host
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		return resp.StatusCode
	}
	for _, path := range []string{"", "page.js", "part/outcomes", "events", "img/1", "emoji?q=a", "jump?q=a", "complete?q=a", "forward?q=a", "people?q=a", "list-filter?q=a", "saved/1"} {
		for _, host := range []string{"evil.example:" + strconv.Itoa(port), "127.0.0.1:" + strconv.Itoa(port)} {
			if code := get(path, host); code != http.StatusForbidden {
				t.Errorf("GET /%s with Host %s: %d, want 403", path, host, code)
			}
		}
	}
	for _, path := range []string{"", "page.js", "list-filter?q=a"} {
		if code := get(path, self); code != http.StatusOK {
			t.Errorf("GET /%s with the page's Host: %d, want 200", path, code)
		}
	}
}
