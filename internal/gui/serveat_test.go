package gui

import (
	"net"
	"net/http"
	"strconv"
	"strings"
	"testing"
)

// unusedPort is a port of 127.0.0.1 nothing listens on now.
func unusedPort(t *testing.T) int {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	ln.Close()
	return port
}

// `slk gui` serves at the port and token it is given, on 127.0.0.1 alone,
// and a second server at the same port does not start.
func TestServeAtKeepsItsPortAndToken(t *testing.T) {
	t.Setenv(AddrEnv, "")
	port := unusedPort(t)
	const token = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
	srv, err := ServeAt(NewStore(), nil, token, port, "")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { srv.Close() })
	want := "http://localhost:" + strconv.Itoa(port) + "/" + token + "/"
	if srv.URL() != want {
		t.Errorf("URL %q, want %q", srv.URL(), want)
	}
	if ip := srv.addr.IP.String(); ip != "127.0.0.1" {
		t.Errorf("listens on %s, want 127.0.0.1 only", ip)
	}
	resp, body := get(t, srv.URL())
	if resp.StatusCode != http.StatusOK || !strings.Contains(body, `<script src="page.js"`) {
		t.Errorf("GET page: %d", resp.StatusCode)
	}
	if again, err := ServeAt(NewStore(), nil, "OTHERTOKENOTHERTOKENOTHERT", port, ""); err == nil {
		again.Close()
		t.Error("a second server started at the same port")
	} else if strings.Contains(err.Error(), token) {
		t.Errorf("the error names the token: %v", err)
	}
}

// At the fixed port the Host and Origin checks refuse as they do at a
// free one: a request naming another host, and a write from another
// page.
func TestServeAtRefusesAnotherHostAndAnotherPage(t *testing.T) {
	t.Setenv(AddrEnv, "")
	port := unusedPort(t)
	srv, err := ServeAt(NewStore(), nil, "ABCDEFGHIJKLMNOPQRSTUVWXYZ", port, "")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { srv.Close() })
	page := srv.URL()

	req, _ := http.NewRequest(http.MethodGet, page, nil)
	req.Host = "rebound.example:" + strconv.Itoa(port)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusForbidden {
		t.Errorf("GET with Host %s: %d, want 403", req.Host, resp.StatusCode)
	}

	post, _ := http.NewRequest(http.MethodPost, page+"action", strings.NewReader(`{"type":"reply","id":"a1","text":"hi"}`))
	post.Header.Set("Content-Type", "application/json")
	post.Header.Set("Origin", "http://evil.example")
	resp, err = http.DefaultClient.Do(post)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusForbidden {
		t.Errorf("POST from another origin: %d, want 403", resp.StatusCode)
	}
}

// Behind the relay (AddrEnv set) ServeAt listens as Serve does: on every
// interface at the relay's port, named as the relay names it.
func TestServeAtBehindTheRelay(t *testing.T) {
	port := unusedPort(t)
	t.Setenv(AddrEnv, "localhost:"+strconv.Itoa(port))
	srv, err := ServeAt(NewStore(), nil, "ABCDEFGHIJKLMNOPQRSTUVWXYZ", 1, "")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { srv.Close() })
	if srv.addr.Port != port || !srv.addr.IP.IsUnspecified() {
		t.Errorf("listens on %s, want every interface at %d", srv.addr, port)
	}
	if !strings.HasPrefix(srv.URL(), "http://localhost:"+strconv.Itoa(port)+"/") {
		t.Errorf("URL %q", srv.URL())
	}
}

// hasIPv6Loopback says whether this machine has ::1 to listen on.
func hasIPv6Loopback() bool {
	ln, err := net.Listen("tcp6", "[::1]:0")
	if err != nil {
		return false
	}
	ln.Close()
	return true
}

// With no relay, slk gui's server holds both loopback addresses at its
// port: Chrome's localhost may try ::1 first, and another process there
// would get the page's requests, token and all. With ::1 taken it does
// not start; with both free it answers at both.
func TestServeAtHoldsBothLoopbacks(t *testing.T) {
	if !hasIPv6Loopback() {
		t.Skip("no IPv6 loopback here: the server takes 127.0.0.1 alone")
	}
	t.Setenv(AddrEnv, "")
	port := unusedPort(t)
	at := strconv.Itoa(port)
	squat, err := net.Listen("tcp6", net.JoinHostPort("::1", at))
	if err != nil {
		t.Fatal(err)
	}
	if srv, err := ServeAt(NewStore(), nil, "ABCDEFGHIJKLMNOPQRSTUVWXYZ", port, ""); err == nil {
		srv.Close()
		t.Error("started with another process at [::1]:" + at)
	}
	squat.Close()

	srv, err := ServeAt(NewStore(), nil, "ABCDEFGHIJKLMNOPQRSTUVWXYZ", port, "")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { srv.Close() })
	for _, host := range []string{"127.0.0.1", "::1"} {
		req, _ := http.NewRequest(http.MethodGet, "http://"+net.JoinHostPort(host, at)+"/ABCDEFGHIJKLMNOPQRSTUVWXYZ/", nil)
		req.Host = "localhost:" + at
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Errorf("%s: %v", host, err)
			continue
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			t.Errorf("%s: %d, want the page", host, resp.StatusCode)
		}
	}
}
