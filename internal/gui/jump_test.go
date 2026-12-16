package gui

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"
)

// The letters a query matched are underlined as the finder matches them:
// a prefix, else anywhere in the name, else the letters in order; an
// accent in the name matches the letter without it; and the name stays
// escaped.
func TestJumpUnderlinesWhatMatched(t *testing.T) {
	for _, c := range []struct{ name, q, want string }{
		{"launch-checklist", "la", "<u>la</u>unch-checklist"},
		{"station-hardware", "har", "station-<u>har</u>dware"},
		{"pricing-review", "re", "pricing-<u>re</u>view"},
		{"cs-product-triage", "csp", "<u>cs</u>-<u>p</u>roduct-triage"},
		{"Tomás Varga", "tomas", "<u>Tomás</u> Varga"},
		{"Tomás Varga", "TOM", "<u>Tom</u>ás Varga"},
		{"a<b>&c", "b>", "a&lt;<u>b&gt;</u>&amp;c"},
		{"kiosk-app", "zz", "kiosk-app"},
		{"kiosk-app", "", "kiosk-app"},
	} {
		if got := underline(c.name, c.q); got != c.want {
			t.Errorf("underline(%q, %q) = %s, want %s", c.name, c.q, got, c.want)
		}
	}
}

// Jump has nothing to search until slk feeds it, which it does only
// once the page asks, and nothing again once the last page leaves. A
// POST has the finder ask Slack, and only for a query.
func TestJumpSearchWaitsForTheList(t *testing.T) {
	store, srv := serveTest(t, nil)
	search := func(q string) (int, []jumpShown) {
		code, body := jumpAsk(t, srv, q, nil)
		var got struct{ Rows []jumpShown }
		_ = json.Unmarshal([]byte(body), &got)
		return code, got.Rows
	}
	if code, _ := search(""); code != http.StatusNotFound {
		t.Fatalf("before the list: %d, want 404", code)
	}
	var asked []string
	store.SetJump(Jump{TeamID: "T1", Wait: 300 * time.Millisecond, Find: func(q string, remote bool) []JumpRow {
		if remote {
			asked = append(asked, q)
		}
		return []JumpRow{
			{ListRow: ListRow{ID: "C2", Name: "launch-checklist", Type: "channel", Mentions: 2}, Joined: true, Lead: true, Section: "Starred"},
			{ListRow: ListRow{ID: "C9", Name: "launch-party", Type: "channel"}},
		}
	}})
	if html, _, _ := store.Part(partJump); !strings.Contains(html, `data-team="T1"`) || !strings.Contains(html, `data-wait="300"`) {
		t.Errorf("jump part: %s", html)
	}
	code, rows := search("")
	if code != http.StatusOK || len(rows) != 2 || rows[0].Group != "lead" || rows[1].Group != "other" {
		t.Fatalf("empty search: %d %+v", code, rows)
	}
	if strings.Contains(rows[0].HTML, "Starred") {
		t.Errorf("a section shows with nothing typed: %s", rows[0].HTML)
	}
	_, rows = search("la")
	if want := `<span class="nm"><u>la</u>unch-checklist</span><span class="sec">Starred</span><span class="pill" aria-label="2 mentions">2</span>`; !strings.HasSuffix(rows[0].HTML, want) {
		t.Errorf("row: %s\nwant it to end %s", rows[0].HTML, want)
	}
	if len(asked) != 1 || asked[0] != "la" {
		t.Errorf("Slack was asked for %q, want only for la", asked)
	}
	store.leave()
	store.join()
	if code, _ := search(""); code != http.StatusNotFound {
		t.Errorf("after the last page left: %d, want 404", code)
	}
}

// jumpAsk posts Jump's remote search for q as the page does; edit
// changes the request before it goes.
func jumpAsk(t *testing.T, srv *Server, q string, edit func(*http.Request)) (int, string) {
	t.Helper()
	req, _ := http.NewRequest(http.MethodPost, srv.URL()+"jump?q="+url.QueryEscape(q), strings.NewReader("{}"))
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
	body, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, string(body)
}

// Only the page's remote search reaches Slack: it is a POST under the
// write checks, so another page in the browser, a rebinding name or a
// plain GET asks Slack nothing. A GET is the local search, which calls
// nobody.
func TestJumpAsksSlackOnlyForThePage(t *testing.T) {
	store, srv := serveTest(t, nil)
	asked := 0
	store.SetJump(Jump{TeamID: "T1", Find: func(q string, remote bool) []JumpRow {
		if remote {
			asked++
		}
		return nil
	}})
	for _, c := range []struct {
		name string
		edit func(*http.Request)
		want int
	}{
		{"another origin", func(r *http.Request) { r.Header.Set("Origin", "http://elsewhere.example") }, http.StatusForbidden},
		{"no Origin, a cross-site fetch", func(r *http.Request) { r.Header.Del("Origin"); r.Header.Set("Sec-Fetch-Site", "cross-site") }, http.StatusForbidden},
		{"another Host", func(r *http.Request) { r.Host = "rebound.example:80" }, http.StatusForbidden},
		{"not JSON", func(r *http.Request) { r.Header.Set("Content-Type", "text/plain") }, http.StatusUnsupportedMediaType},
		{"the page", nil, http.StatusOK},
	} {
		before := asked
		code, _ := jumpAsk(t, srv, "la", c.edit)
		if code != c.want || (asked > before) != (c.want == http.StatusOK) {
			t.Errorf("%s: %d and Slack asked %d times, want %d", c.name, code, asked-before, c.want)
		}
	}
	for _, path := range []string{"jump?q=la", "jump?remote=1&q=la"} {
		if resp, _ := get(t, srv.URL()+path); resp.StatusCode != http.StatusOK || asked != 1 {
			t.Errorf("GET %s: %d, Slack asked %d times in all, want 200 and 1", path, resp.StatusCode, asked)
		}
	}
}
