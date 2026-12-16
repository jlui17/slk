package gui

import (
	"fmt"
	"io"
	"net/http"
	"net/url"
	"reflect"
	"strings"
	"testing"
	"time"
)

const replyBody = `{"type":"reply","id":"p1","team":"T1","channel":"C1","thread":"1.0","text":"on it","broadcast":true,"draft":""}`

// write is a POST to the page's action path as the page makes it, with
// edit changing the request first.
func write(t *testing.T, srv *Server, body string, edit func(*http.Request)) (int, string) {
	t.Helper()
	req, err := http.NewRequest(http.MethodPost, srv.URL()+"action", strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	u, _ := url.Parse(srv.URL())
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://"+u.Host)
	if edit != nil {
		edit(req)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	text, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, strings.TrimSpace(string(text))
}

// queued is the actions waiting on srv, without waiting for more.
func queued(srv *Server) []Action {
	var out []Action
	for {
		select {
		case act := <-srv.Actions():
			out = append(out, act)
		default:
			return out
		}
	}
}

func TestActionFromThePageIsQueued(t *testing.T) {
	_, srv := serveTest(t, nil)
	if code, body := write(t, srv, replyBody, nil); code != http.StatusAccepted {
		t.Fatalf("good write: %d %q, want 202", code, body)
	}
	got := queued(srv)
	want := Action{Type: ActionReply, ID: "p1", Target: Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0"}, Args: &Reply{Text: "on it", Broadcast: true}}
	if len(got) != 1 || !reflect.DeepEqual(got[0], want) {
		t.Errorf("queued %+v, want [%+v]", got, want)
	}
}

func TestActionNeedsTheToken(t *testing.T) {
	_, srv := serveTest(t, nil)
	u, _ := url.Parse(srv.URL())
	token := strings.Trim(u.Path, "/")
	for _, path := range []string{"/action", "/wrongtoken/action", "/" + strings.ToLower(token) + "/action"} {
		code, _ := write(t, srv, replyBody, func(r *http.Request) { r.URL.Path = path })
		if code != http.StatusNotFound {
			t.Errorf("POST %s: %d, want 404", path, code)
		}
	}
	if got := queued(srv); len(got) != 0 {
		t.Errorf("queued %+v without the token", got)
	}
}

func TestActionIsPostOnly(t *testing.T) {
	_, srv := serveTest(t, nil)
	for _, method := range []string{http.MethodGet, http.MethodPut, http.MethodOptions, http.MethodDelete} {
		code, _ := write(t, srv, replyBody, func(r *http.Request) { r.Method = method })
		if code != http.StatusMethodNotAllowed {
			t.Errorf("%s: %d, want 405", method, code)
		}
	}
	if got := queued(srv); len(got) != 0 {
		t.Errorf("queued %+v", got)
	}
}

// Another page can POST a form or plain text here without a preflight;
// it cannot send JSON, so JSON is all a write takes.
func TestActionTakesOnlyJSON(t *testing.T) {
	_, srv := serveTest(t, nil)
	for _, ct := range []string{"text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", ""} {
		code, _ := write(t, srv, replyBody, func(r *http.Request) { r.Header.Set("Content-Type", ct) })
		if code != http.StatusUnsupportedMediaType {
			t.Errorf("Content-Type %q: %d, want 415", ct, code)
		}
	}
	if code, _ := write(t, srv, replyBody, func(r *http.Request) { r.Header.Set("Content-Type", "application/json; charset=utf-8") }); code != http.StatusAccepted {
		t.Errorf("JSON with a charset: %d, want 202", code)
	}
}

// A write comes from the page's own origin: Origin says so, or with no
// Origin, Sec-Fetch-Site does. Another page in the same browser, even
// one holding the URL, is refused.
func TestActionComesFromThePage(t *testing.T) {
	_, srv := serveTest(t, nil)
	u, _ := url.Parse(srv.URL())
	for _, c := range []struct {
		name, origin, site string
		want               int
	}{
		{"own origin", "http://" + u.Host, "", http.StatusAccepted},
		{"no Origin, same-origin fetch", "", "same-origin", http.StatusAccepted},
		{"foreign origin", "http://evil.example", "", http.StatusForbidden},
		{"another port", "http://localhost:1", "", http.StatusForbidden},
		{"127.0.0.1 at the same port", "http://127.0.0.1:" + u.Port(), "", http.StatusForbidden},
		{"https of the same host", "https://" + u.Host, "", http.StatusForbidden},
		{"opaque origin", "null", "", http.StatusForbidden},
		{"foreign origin claiming same-origin", "http://evil.example", "same-origin", http.StatusForbidden},
		{"neither", "", "", http.StatusForbidden},
		{"no Origin, cross-site fetch", "", "cross-site", http.StatusForbidden},
		{"no Origin, same-site fetch", "", "same-site", http.StatusForbidden},
	} {
		code, _ := write(t, srv, replyBody, func(r *http.Request) {
			r.Header.Del("Origin")
			if c.origin != "" {
				r.Header.Set("Origin", c.origin)
			}
			if c.site != "" {
				r.Header.Set("Sec-Fetch-Site", c.site)
			}
		})
		if code != c.want {
			t.Errorf("%s: %d, want %d", c.name, code, c.want)
		}
	}
	if got := len(queued(srv)); got != 2 {
		t.Errorf("queued %d actions, want the 2 from the page", got)
	}
}

// A name rebound to 127.0.0.1 reaches the listener, but its requests
// carry its own Host, whatever Origin or Sec-Fetch-Site they carry.
func TestActionChecksTheHost(t *testing.T) {
	_, srv := serveTest(t, nil)
	u, _ := url.Parse(srv.URL())
	for _, host := range []string{"evil.example:" + u.Port(), "127.0.0.1:" + u.Port(), "localhost", "localhost:1"} {
		for name, headers := range map[string]func(*http.Request){
			"the page's Origin":         func(*http.Request) {},
			"a same-origin fetch":       func(r *http.Request) { r.Header.Del("Origin"); r.Header.Set("Sec-Fetch-Site", "same-origin") },
			"the rebound name's Origin": func(r *http.Request) { r.Header.Set("Origin", "http://"+host) },
		} {
			code, _ := write(t, srv, replyBody, func(r *http.Request) {
				r.Host = host
				headers(r)
			})
			if code != http.StatusForbidden {
				t.Errorf("Host %s with %s: %d, want 403", host, name, code)
			}
		}
	}
	if got := queued(srv); len(got) != 0 {
		t.Errorf("queued %+v", got)
	}
}

func TestActionTakesOnlyKnownActions(t *testing.T) {
	_, srv := serveTest(t, nil)
	for _, body := range []string{
		`{"type":"key","id":"p1","text":"D"}`,
		`{"type":"quit","id":"p1","team":"T1","channel":"C1","thread":"1.0"}`,
		`{"id":"p1","text":"on it"}`,
		`{"type":"reply","text":"no id"}`,
		`{"type":"reply","id":"` + strings.Repeat("x", 65) + `"}`,
		`{"type":"reply","id":"p1","text":5}`,
		`not json`,
	} {
		if code, _ := write(t, srv, body, nil); code != http.StatusBadRequest {
			t.Errorf("%s: %d, want 400", body, code)
		}
	}
	if got := queued(srv); len(got) != 0 {
		t.Errorf("queued %+v", got)
	}
}

func TestActionsArriveInOrder(t *testing.T) {
	_, srv := serveTest(t, nil)
	for i := range 5 {
		body := fmt.Sprintf(`{"type":"reply","id":"p%d","text":"reply %d"}`, i, i)
		if code, _ := write(t, srv, body, nil); code != http.StatusAccepted {
			t.Fatalf("write %d: %d", i, code)
		}
	}
	var ids []string
	for _, act := range queued(srv) {
		ids = append(ids, act.ID)
	}
	if got := strings.Join(ids, " "); got != "p0 p1 p2 p3 p4" {
		t.Errorf("arrived %s, want p0 p1 p2 p3 p4", got)
	}
}

// With slk not taking actions, the queue fills and the page hears that
// slk is busy instead of waiting.
func TestActionQueueFullSaysBusy(t *testing.T) {
	_, srv := serveTest(t, nil)
	for i := range actionQueue {
		if code, _ := write(t, srv, replyBody, nil); code != http.StatusAccepted {
			t.Fatalf("write %d: %d", i, code)
		}
	}
	start := time.Now()
	code, body := write(t, srv, replyBody, nil)
	if code != http.StatusServiceUnavailable || !strings.Contains(body, "busy") {
		t.Errorf("full queue: %d %q, want 503 saying slk is busy", code, body)
	}
	if took := time.Since(start); took > time.Second {
		t.Errorf("full queue answered after %v", took)
	}
}
