package gui

import (
	"io"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"
)

const (
	appToken = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
	oldToken = "ZYXWVUTSRQPONMLKJIHGFEDCBA"
)

// appServer is slk gui's server for host (AppHost or AgentAppHost) under
// token, at a free port of loopback with no relay, and the port.
func appServer(t *testing.T, host, token string) (*Server, string) {
	t.Helper()
	t.Setenv(AddrEnv, "")
	srv, err := ServeAt(NewStore(), nil, token, unusedPort(t), host)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { srv.Close() })
	return srv, strconv.Itoa(srv.addr.Port)
}

// asked is one request as a browser would send it: to path on loopback,
// naming host (host:port), with headers, and what the server answered.
// Redirects are not followed.
func asked(t *testing.T, srv *Server, method, host, path string, headers map[string]string, body string) (*http.Response, string) {
	t.Helper()
	req, err := http.NewRequest(method, "http://127.0.0.1:"+strconv.Itoa(srv.addr.Port)+path, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Host = host
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	client := &http.Client{Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	b := make([]byte, 4096)
	n, _ := io.ReadFull(resp.Body, b)
	return resp, string(b[:n])
}

// page is the headers of the page's own request (same-origin), with the
// cookie for token.
func page(token string, more map[string]string) map[string]string {
	h := map[string]string{"Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "cors", "Sec-Fetch-Dest": "empty", "Cookie": appCookie + "=" + cookieValue(token)}
	for k, v := range more {
		h[k] = v
	}
	return h
}

// typed is the headers of the reader opening the app's / himself (the
// address bar, a bookmark), with the cookie for token.
func typed(token string) map[string]string {
	return map[string]string{"Sec-Fetch-Site": "none", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document", "Cookie": appCookie + "=" + cookieValue(token)}
}

// The token URL on the app's host lets the reader in: a redirect to / that
// replaces it, and a cookie for this host name only, HttpOnly, Secure
// (__Host-), SameSite=Strict, for 400 days, whose value is not the token.
func TestAppHost_TheTokenURLLetsInWithACookie(t *testing.T) {
	srv, port := appServer(t, AppHost, appToken)
	if want := "http://" + AppHost + ":" + port + "/" + appToken + "/"; srv.URL() != want {
		t.Errorf("URL %q, want the way in at the app's host", srv.URL())
	}
	if srv.Address() != AppHost+":"+port {
		t.Errorf("Address %q", srv.Address())
	}
	resp, _ := asked(t, srv, http.MethodGet, AppHost+":"+port, "/"+appToken+"/", map[string]string{"Sec-Fetch-Site": "none"}, "")
	if resp.StatusCode != http.StatusSeeOther || resp.Header.Get("Location") != "/" {
		t.Fatalf("token URL: %d to %q, want 303 to /", resp.StatusCode, resp.Header.Get("Location"))
	}
	set := resp.Header.Get("Set-Cookie")
	for _, want := range []string{appCookie + "=" + cookieValue(appToken), "Path=/", "Max-Age=34560000", "HttpOnly", "Secure", "SameSite=Strict"} {
		if !strings.Contains(set, want) {
			t.Errorf("Set-Cookie %q has no %q", strings.Replace(set, cookieValue(appToken), "<v>", 1), want)
		}
	}
	if strings.Contains(set, "Domain") || strings.Contains(set, appToken) || !strings.HasPrefix(appCookie, "__Host-") {
		t.Errorf("Set-Cookie names a domain, or holds the token: %q", strings.Replace(set, cookieValue(appToken), "<v>", 1))
	}
	// Again, cookie or not: the way in always works.
	resp, _ = asked(t, srv, http.MethodGet, AppHost+":"+port, "/"+appToken+"/", typed(appToken), "")
	if resp.StatusCode != http.StatusSeeOther {
		t.Errorf("token URL with a cookie: %d, want 303", resp.StatusCode)
	}
	resp, _ = asked(t, srv, http.MethodHead, AppHost+":"+port, "/"+appToken+"/", nil, "")
	if resp.StatusCode != http.StatusSeeOther || !strings.Contains(resp.Header.Get("Set-Cookie"), "SameSite=Strict") {
		t.Errorf("HEAD of the token URL: %d, want 303 with the cookie", resp.StatusCode)
	}
}

// With its cookie the app is served at /: the page, opened by the reader,
// renews the cookie; its own requests (an asset, the event stream's
// versions, a part) answer as under the token.
func TestAppHost_TheCookieServesTheApp(t *testing.T) {
	srv, port := appServer(t, AppHost, appToken)
	host := AppHost + ":" + port
	resp, body := asked(t, srv, http.MethodGet, host, "/", typed(appToken), "")
	if resp.StatusCode != http.StatusOK || !strings.Contains(body, `<script src="page.js"`) {
		t.Fatalf("GET / with the cookie: %d", resp.StatusCode)
	}
	if !strings.Contains(resp.Header.Get("Set-Cookie"), "Max-Age=34560000") {
		t.Error("GET / did not renew the cookie")
	}
	for _, path := range []string{"/page.js", "/themes", "/commits?since=0"} {
		if resp, _ := asked(t, srv, http.MethodGet, host, path, page(appToken, nil), ""); resp.StatusCode != http.StatusOK {
			t.Errorf("GET %s with the cookie: %d", path, resp.StatusCode)
		}
	}
	if code, _ := asked(t, srv, http.MethodPost, host, "/action", page(appToken, map[string]string{"Origin": "http://" + host, "Content-Type": "application/json"}), replyBody); code.StatusCode != http.StatusAccepted {
		t.Errorf("the page's own POST: %d, want 202", code.StatusCode)
	}
	if got := queued(srv); len(got) != 1 {
		t.Errorf("queued %d actions, want the page's one", len(got))
	}
	// A host name is the same in any case, as the browser treats it.
	if resp, _ := asked(t, srv, http.MethodGet, "T3Slack.localhost:"+port, "/", typed(appToken), ""); resp.StatusCode != http.StatusOK {
		t.Errorf("GET / at the app's host in another case: %d, want 200", resp.StatusCode)
	}
}

// Without the cookie, or with one that is not this token's (a wrong value,
// an old token's, the other role's), the app's host answers what a wrong
// token answers today: not found, with no word of a cookie; a wrong token
// URL sets no cookie.
func TestAppHost_NoCookieNoHint(t *testing.T) {
	srv, port := appServer(t, AppHost, appToken)
	host := AppHost + ":" + port
	_, notFound := asked(t, srv, http.MethodGet, "localhost:"+port, "/"+oldToken+"/", nil, "")
	agentCookie := appCookie + "=" + cookieValue(oldToken) // another server's token, as the agent role's would be
	for name, h := range map[string]map[string]string{
		"no cookie":          {"Sec-Fetch-Site": "none", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document"},
		"a wrong value":      {"Sec-Fetch-Site": "none", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document", "Cookie": appCookie + "=xyz"},
		"the token itself":   {"Sec-Fetch-Site": "none", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document", "Cookie": appCookie + "=" + appToken},
		"an old token's":     {"Sec-Fetch-Site": "none", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document", "Cookie": agentCookie},
		"another name's one": {"Sec-Fetch-Site": "none", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document", "Cookie": "t3slack=" + cookieValue(appToken)},
	} {
		for _, path := range []string{"/", "/events", "/page.js"} {
			resp, body := asked(t, srv, http.MethodGet, host, path, h, "")
			if resp.StatusCode != http.StatusNotFound || body != notFound || strings.Contains(strings.ToLower(body), "cookie") {
				t.Errorf("%s, GET %s: %d %q, want %q", name, path, resp.StatusCode, body, notFound)
			}
		}
	}
	// The way in is exactly GET or HEAD of /<token>/: another token, the
	// token in another case, another method or a longer path is none.
	for _, c := range []struct{ name, method, path string }{
		{"a wrong token URL", http.MethodGet, "/" + oldToken + "/"},
		{"the token in lower case", http.MethodGet, "/" + strings.ToLower(appToken) + "/"},
		{"a POST of the token URL", http.MethodPost, "/" + appToken + "/"},
		{"a path under the token URL", http.MethodGet, "/" + appToken + "/page.js"},
	} {
		resp, _ := asked(t, srv, c.method, host, c.path, map[string]string{"Sec-Fetch-Site": "none"}, "")
		if resp.StatusCode != http.StatusNotFound || resp.Header.Get("Set-Cookie") != "" {
			t.Errorf("%s: %d, Set-Cookie %v; want 404 and no cookie", c.name, resp.StatusCode, resp.Header.Get("Set-Cookie") != "")
		}
	}
}

// Each role's server takes its own host name and cookie only: the user
// role's cookie opens nothing on the agent role's app, and the other way
// round, under either host name.
func TestAppHost_EachRoleTakesItsOwnHostOnly(t *testing.T) {
	user, userPort := appServer(t, AppHost, appToken)
	agent, agentPort := appServer(t, AgentAppHost, oldToken)
	for _, c := range []struct {
		name   string
		srv    *Server
		host   string
		cookie string
	}{
		{"the user's cookie at the agent's app", agent, AgentAppHost + ":" + agentPort, appToken},
		{"the agent's cookie at the user's app", user, AppHost + ":" + userPort, oldToken},
	} {
		if resp, _ := asked(t, c.srv, http.MethodGet, c.host, "/", typed(c.cookie), ""); resp.StatusCode != http.StatusNotFound {
			t.Errorf("%s: %d, want 404", c.name, resp.StatusCode)
		}
	}
	if resp, _ := asked(t, agent, http.MethodGet, AppHost+":"+agentPort, "/", typed(oldToken), ""); resp.StatusCode != http.StatusForbidden {
		t.Errorf("the user's host name at the agent's app: %d, want 403", resp.StatusCode)
	}
	if resp, _ := asked(t, user, http.MethodGet, AgentAppHost+":"+userPort, "/", typed(appToken), ""); resp.StatusCode != http.StatusForbidden {
		t.Errorf("the agent's host name at the user's app: %d, want 403", resp.StatusCode)
	}
	if AppHostFor("agent") != AgentAppHost || AppHostFor("user") != AppHost || AppHostFor("") != AppHost {
		t.Error("AppHostFor names the wrong host")
	}
}

// With a valid cookie, what is not the page's own request is refused. A
// cookie goes with any request to the host name from a page of the same
// site (t3slack.localhost at another port), so the browser's word on
// where a request comes from decides: Sec-Fetch-Site same-origin, or none
// for a document the reader opened; and every write carries the app's
// exact origin.
func TestAppHost_RefusesWhatIsNotThePagesOwn(t *testing.T) {
	srv, port := appServer(t, AppHost, appToken)
	host := AppHost + ":" + port
	self := "http://" + host
	other := "http://" + AppHost + ":1" // a page of the same site, another port
	json := map[string]string{"Content-Type": "application/json"}
	with := func(base map[string]string, more ...string) map[string]string {
		h := map[string]string{}
		for k, v := range base {
			h[k] = v
		}
		for i := 0; i < len(more); i += 2 {
			if more[i+1] == "" {
				delete(h, more[i])
			} else {
				h[more[i]] = more[i+1]
			}
		}
		return h
	}
	for _, c := range []struct {
		name, method, path string
		headers            map[string]string
	}{
		{"a POST from another origin of the same site", http.MethodPost, "/action", with(page(appToken, json), "Origin", other, "Sec-Fetch-Site", "same-site")},
		{"a POST with the app's Origin but sent from the same site", http.MethodPost, "/action", with(page(appToken, json), "Origin", self, "Sec-Fetch-Site", "same-site")},
		{"a POST with no Origin", http.MethodPost, "/action", with(page(appToken, json))},
		{"a POST with another Origin, same-origin", http.MethodPost, "/action", with(page(appToken, json), "Origin", other)},
		{"an upload from the same site", http.MethodPost, "/upload", with(page(appToken, map[string]string{"Content-Type": "application/octet-stream"}), "Origin", other, "Sec-Fetch-Site", "same-site")},
		{"a search with no Origin", http.MethodPost, "/search", with(page(appToken, json))},
		{"a jump's Slack search with no Origin", http.MethodPost, "/jump?q=x", with(page(appToken, json))},
		{"the event stream, same-site", http.MethodGet, "/events", with(page(appToken, nil), "Sec-Fetch-Site", "same-site")},
		{"the event stream, cross-site", http.MethodGet, "/events", with(page(appToken, nil), "Sec-Fetch-Site", "cross-site")},
		{"the event stream, no Sec-Fetch-Site", http.MethodGet, "/events", with(page(appToken, nil), "Sec-Fetch-Site", "")},
		{"a part, same-site", http.MethodGet, "/part/thread", with(page(appToken, nil), "Sec-Fetch-Site", "same-site")},
		{"an image as another page's <img>", http.MethodGet, "/img/x", with(page(appToken, nil), "Sec-Fetch-Site", "same-site", "Sec-Fetch-Mode", "no-cors", "Sec-Fetch-Dest", "image")},
		{"a script as another page's <script>", http.MethodGet, "/page.js", with(page(appToken, nil), "Sec-Fetch-Site", "same-site", "Sec-Fetch-Mode", "no-cors", "Sec-Fetch-Dest", "script")},
		{"the themes, same-site", http.MethodGet, "/themes", with(page(appToken, nil), "Sec-Fetch-Site", "same-site")},
		{"a file, none but not a navigation", http.MethodGet, "/file/x", with(page(appToken, nil), "Sec-Fetch-Site", "none")},
		{"the page, navigated to from the same site", http.MethodGet, "/", with(typed(appToken), "Sec-Fetch-Site", "same-site")},
		{"the page, none, as a fetch", http.MethodGet, "/", with(typed(appToken), "Sec-Fetch-Mode", "cors", "Sec-Fetch-Dest", "empty")},
		{"a write to a route with no write check of its own", http.MethodPost, "/themes", with(page(appToken, json))},
		{"a POST the browser opened itself", http.MethodPost, "/", with(typed(appToken), "Origin", self, "Content-Type", "application/json")},
		{"the page, none, into a frame", http.MethodGet, "/", with(typed(appToken), "Sec-Fetch-Dest", "iframe")},
		{"another route opened by the browser itself (a redirect from another site)", http.MethodGet, "/commits?since=0", with(typed(appToken))},
		{"a file opened by the browser itself", http.MethodGet, "/file/x", with(typed(appToken))},
		{"a form POST from the same site", http.MethodPost, "/action", with(page(appToken, map[string]string{"Content-Type": "application/x-www-form-urlencoded"}), "Origin", other, "Sec-Fetch-Site", "same-site", "Sec-Fetch-Mode", "navigate", "Sec-Fetch-Dest", "document")},
	} {
		resp, _ := asked(t, srv, c.method, host, c.path, c.headers, replyBody)
		if resp.StatusCode != http.StatusForbidden {
			t.Errorf("%s: %d, want 403", c.name, resp.StatusCode)
		}
	}
	if got := queued(srv); len(got) != 0 {
		t.Errorf("%d refused requests reached slk", len(got))
	}
}

// Host localhost:<port> is the token form, as today: a cookie there opens
// nothing; a foreign host is refused with the cookie too; a pane's server,
// with no app host, takes none.
func TestAppHost_OtherHostsAreTheTokenFormOrRefused(t *testing.T) {
	srv, port := appServer(t, AppHost, appToken)
	for _, path := range []string{"/", "/events", "/page.js"} {
		if resp, _ := asked(t, srv, http.MethodGet, "localhost:"+port, path, page(appToken, map[string]string{"Sec-Fetch-Site": "none"}), ""); resp.StatusCode != http.StatusNotFound {
			t.Errorf("localhost with the cookie, GET %s: %d, want 404", path, resp.StatusCode)
		}
	}
	if resp, _ := asked(t, srv, http.MethodGet, "localhost:"+port, "/"+appToken+"/", nil, ""); resp.StatusCode != http.StatusOK {
		t.Errorf("the token form at localhost: %d, want the page as today", resp.StatusCode)
	}
	if resp, _ := asked(t, srv, http.MethodGet, "evil.example:"+port, "/", typed(appToken), ""); resp.StatusCode != http.StatusForbidden {
		t.Errorf("a foreign host with the cookie: %d, want 403", resp.StatusCode)
	}
	pane, err := Serve(NewStore(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer pane.Close()
	if resp, _ := asked(t, pane, http.MethodGet, AppHost+":"+strconv.Itoa(pane.addr.Port), "/", typed(pane.token), ""); resp.StatusCode != http.StatusForbidden {
		t.Errorf("a pane's server at the app's host: %d, want 403", resp.StatusCode)
	}
}

// Every response, of either form, keeps other pages from loading or
// framing it: Cross-Origin-Resource-Policy same-origin and X-Frame-Options
// DENY, beside the CSP's frame-ancestors.
func TestAppHost_NoOtherPageLoadsOrFramesAResponse(t *testing.T) {
	srv, port := appServer(t, AppHost, appToken)
	for _, c := range []struct{ host, path string }{
		{AppHost + ":" + port, "/"},
		{AppHost + ":" + port, "/nothing"},
		{"localhost:" + port, "/" + appToken + "/"},
		{"localhost:" + port, "/" + appToken + "/page.js"},
	} {
		resp, _ := asked(t, srv, http.MethodGet, c.host, c.path, typed(appToken), "")
		if resp.Header.Get("Cross-Origin-Resource-Policy") != "same-origin" || resp.Header.Get("X-Frame-Options") != "DENY" || !strings.Contains(resp.Header.Get("Content-Security-Policy"), "frame-ancestors 'none'") {
			t.Errorf("%s%s: CORP %q, XFO %q", c.host, c.path, resp.Header.Get("Cross-Origin-Resource-Policy"), resp.Header.Get("X-Frame-Options"))
		}
	}
}

// refuseWriteOf, under serveApp's own checks, takes a write at the app's
// host only with the app's exact Origin: none, even same-origin, is
// refused there, where the token form lets a same-origin write omit it.
func TestAppHost_AWriteNeedsTheAppsOrigin(t *testing.T) {
	srv, port := appServer(t, AppHost, appToken)
	write := func(host, origin string) int {
		r, _ := http.NewRequest(http.MethodPost, "/action", nil)
		r.Host = host
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Sec-Fetch-Site", "same-origin")
		if origin != "" {
			r.Header.Set("Origin", origin)
		}
		code, _ := srv.refuseWrite(r)
		return code
	}
	app := AppHost + ":" + port
	for _, c := range []struct {
		name, host, origin string
		want               int
	}{
		{"the app, its Origin", app, "http://" + app, 0},
		{"the app, no Origin", app, "", http.StatusForbidden},
		{"the app, localhost's Origin", app, "http://localhost:" + port, http.StatusForbidden},
		{"the token form, no Origin", "localhost:" + port, "", 0},
		{"the token form, the app's Origin", "localhost:" + port, "http://" + app, http.StatusForbidden},
	} {
		if got := write(c.host, c.origin); got != c.want {
			t.Errorf("%s: %d, want %d", c.name, got, c.want)
		}
	}
}
