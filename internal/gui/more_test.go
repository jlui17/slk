package gui

import (
	"encoding/json"
	"net/http"
	"net/url"
	"reflect"
	"strings"
	"testing"
)

// The more part carries every string from Slack escaped: a label, a URL,
// a name and a preview's title cannot become markup.
func TestMorePartEscapesEverything(t *testing.T) {
	bad := `<img src=x onerror=alert(1)>"&`
	got := renderMore(More{
		ID: "m1", MessageTS: "1.0", PiecesDigest: bad, Own: true, HerdrTab: true,
		Pieces:    []Piece{{Code: true, Label: bad, Text: bad, Detail: bad}, {Label: bad, Text: bad}},
		Links:     []MoreLink{{URL: bad, Where: bad}},
		Reactions: []Reacted{{Emoji: bad, Names: []string{bad}, Count: 2}},
		Previews:  []Preview{{ID: 3, URL: bad, Label: bad}},
	})
	if strings.Contains(got, "<img") || strings.Contains(got, "alert(1)>") {
		t.Errorf("the more part lets markup through:\n%s", got)
	}
	if n := strings.Count(got, `&lt;img src=x onerror=alert(1)&gt;&#34;&amp;`); n != 12 {
		t.Errorf("%d escaped strings, want 12:\n%s", n, got)
	}
	if renderMore(More{}) != "" {
		t.Errorf("no answer draws %q, want nothing", renderMore(More{}))
	}
}

// The More menu's actions are on the allowlist, with their own fields.
func TestActionTakesTheMoreMenu(t *testing.T) {
	_, srv := serveTest(t, nil)
	for _, body := range []string{
		`{"type":"message-more","id":"a1","team":"T1","channel":"C1","thread":"1.0","message":"2.0"}`,
		`{"type":"copy","id":"a2","team":"T1","channel":"C1","thread":"1.0","message":"2.0","what":"piece","piece":1,"pieces":"ab12"}`,
		`{"type":"open-link-in","id":"a3","team":"T1","channel":"C1","thread":"1.0","message":"2.0","url":"https://acme.slack.com/archives/C2/p1","in":"pane"}`,
		`{"type":"forward-list","id":"a4","team":"T1","channel":"C1","thread":"1.0","message":"2.0"}`,
		`{"type":"forward","id":"a5","team":"T1","channel":"C1","thread":"1.0","message":"2.0","to":"C2"}`,
		`{"type":"remove-preview","id":"a6","team":"T1","channel":"C1","thread":"1.0","message":"2.0","preview":2,"url":"https://example.com"}`,
	} {
		if code, text := write(t, srv, body, nil); code != http.StatusAccepted {
			t.Fatalf("%s: %d %q", body, code, text)
		}
	}
	target := Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", MessageTS: "2.0"}
	want := []Action{
		{Type: ActionMessageMore, ID: "a1", Target: target, Args: &MessageMore{}},
		{Type: ActionCopy, ID: "a2", Target: target, Args: &Copy{What: CopyPiece, Piece: 1, Pieces: "ab12"}},
		{Type: ActionOpenLinkIn, ID: "a3", Target: target, Args: &OpenLinkIn{URL: "https://acme.slack.com/archives/C2/p1", In: InHerdrPane}},
		{Type: ActionForwardList, ID: "a4", Target: target, Args: &struct{}{}},
		{Type: ActionForward, ID: "a5", Target: target, Args: &ForwardTo{To: "C2"}},
		{Type: ActionRemovePreview, ID: "a6", Target: target, Args: &RemovePreview{Preview: 2, URL: "https://example.com"}},
	}
	if got := queued(srv); !reflect.DeepEqual(got, want) {
		t.Errorf("queued %+v, want %+v", got, want)
	}
}

// The forward picker has nothing to search until slk feeds it, and
// nothing again once the last page leaves; it answers with each row as
// Jump draws it and the name its question uses, never asking Slack.
func TestForwardSearchWaitsForTheList(t *testing.T) {
	store, srv := serveTest(t, nil)
	search := func(q string) (int, []forwardShown) {
		resp, body := get(t, srv.URL()+"forward?q="+url.QueryEscape(q))
		var got struct{ Rows []forwardShown }
		_ = json.Unmarshal([]byte(body), &got)
		return resp.StatusCode, got.Rows
	}
	if code, _ := search(""); code != http.StatusNotFound {
		t.Fatalf("before the list: %d, want 404", code)
	}
	var asked []string
	store.SetForward(Jump{TeamID: "T1", Find: func(q string, remote bool) []JumpRow {
		if remote {
			t.Error("the forward picker asked Slack")
		}
		asked = append(asked, q)
		return []JumpRow{
			{ListRow: ListRow{ID: "C2", Name: "launch-<b>", Type: "channel"}, Joined: true},
			{ListRow: ListRow{ID: "D2", Name: "Nadia", Type: "dm"}, Joined: true},
		}
	}})
	if html, _, _ := store.Part(partForward); !strings.Contains(html, `data-team="T1"`) {
		t.Errorf("forward part: %s", html)
	}
	code, rows := search("la")
	if code != http.StatusOK || len(rows) != 2 || rows[0].Name != "#launch-<b>" || rows[1].Name != "Nadia" {
		t.Fatalf("search: %d %+v", code, rows)
	}
	if !strings.Contains(rows[0].HTML, "<u>la</u>unch-&lt;b&gt;") {
		t.Errorf("row drawn %s", rows[0].HTML)
	}
	if !reflect.DeepEqual(asked, []string{"la"}) {
		t.Errorf("asked %v", asked)
	}
	store.leave()
	store.join()
	if code, _ := search(""); code != http.StatusNotFound {
		t.Errorf("after the last page left: %d, want 404", code)
	}
}
