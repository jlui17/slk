package gui

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"net/http"
	"strings"
	"time"
)

// T3Slack's own host names, one per role, fixed: the user role's app is
// always at http://t3slack.localhost:<port>/, the agent role's at
// t3slack-agent.localhost, so a test app never receives the reader's
// cookie (a cookie ignores the port). Every *.localhost name is this
// machine's: Chrome answers it with loopback itself, and the server
// accepts only its own role's name.
const (
	AppHost      = "t3slack.localhost"
	AgentAppHost = "t3slack-agent.localhost"
)

// AppHostFor is the app's host name for role (SLK_ROLE: "agent", else the
// user's).
func AppHostFor(role string) string {
	if role == "agent" {
		return AgentAppHost
	}
	return AppHost
}

// appCookie is the cookie the token URL sets on the app's host. __Host-
// makes the browser keep it to this host name, on every path, Secure:
// Chrome counts http://*.localhost as a secure context and keeps it.
const appCookie = "__Host-t3slack"

// appCookieDays is the cookie's life, Chrome's longest; GET / renews it.
const appCookieDays = 400

// cookieValue is the cookie's value for token: not the token, so a cookie
// that leaks does not hand out the way in, and a new token makes every
// old cookie open nothing.
func cookieValue(token string) string {
	m := hmac.New(sha256.New, []byte(token))
	m.Write([]byte("t3slack cookie v1"))
	return base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

func (s *Server) setAppCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{Name: appCookie, Value: cookieValue(s.token), Path: "/", MaxAge: int(appCookieDays * 24 * time.Hour / time.Second), HttpOnly: true, Secure: true, SameSite: http.SameSiteStrictMode})
}

// hasAppCookie says whether r carries this token's cookie.
func (s *Server) hasAppCookie(r *http.Request) bool {
	c, err := r.Cookie(appCookie)
	return err == nil && subtle.ConstantTimeCompare([]byte(c.Value), []byte(cookieValue(s.token))) == 1
}

// serveApp serves a request to the app's own host: the token URL lets the
// reader in (a cookie, then /), and anything else needs the cookie and
// must be the page's own request. A cookie goes with any request to this
// host name, from any page of the same site (another port of
// t3slack.localhost), so the browser's word on where a request comes
// from (Sec-Fetch-Site, Origin) decides, not SameSite.
func (s *Server) serveApp(w http.ResponseWriter, r *http.Request) {
	if (r.Method == http.MethodGet || r.Method == http.MethodHead) &&
		subtle.ConstantTimeCompare([]byte(r.URL.Path), []byte("/"+s.token+"/")) == 1 {
		s.setAppCookie(w)
		w.Header().Set("Location", "/")
		w.WriteHeader(http.StatusSeeOther)
		return
	}
	if !s.hasAppCookie(r) {
		http.NotFound(w, r)
		return
	}
	if why := s.refuseAppRequest(r); why != "" {
		http.Error(w, why, http.StatusForbidden)
		return
	}
	if r.Method == http.MethodGet && r.URL.Path == "/" {
		s.setAppCookie(w) // renewed on use
	}
	s.appMux.ServeHTTP(w, r)
}

// refuseAppRequest says why a request to the app's host with the cookie
// is not the page's own, or "". Every request names where it comes from
// (Chrome sends Sec-Fetch-Site to a secure context such as *.localhost;
// one with none is refused): the page's own requests are same-origin, and
// a document the browser opened itself (the address bar, a bookmark, a
// link from another app, and any redirect that opening followed) is none,
// which opens / alone: no other route is a page the reader opens. A write
// must also carry the app's exact origin.
func (s *Server) refuseAppRequest(r *http.Request) string {
	site := r.Header.Get("Sec-Fetch-Site")
	navigate := r.Header.Get("Sec-Fetch-Mode") == "navigate" && r.Header.Get("Sec-Fetch-Dest") == "document"
	switch {
	case site == "same-origin":
	case site == "none" && navigate && r.Method == http.MethodGet && r.URL.Path == "/":
	default:
		return "Only the app's own page may ask this."
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Header.Get("Origin") != "http://"+s.app {
		return "Only the app's own page may write."
	}
	return ""
}

// isApp says whether host names the app's own host.
func (s *Server) isApp(host string) bool { return s.app != "" && strings.EqualFold(host, s.app) }
