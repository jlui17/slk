package gui

import (
	"encoding/json"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"testing"
)

// searchComplete is a box's list's search, as the page asks for it.
func searchComplete(t *testing.T, srv *Server, box, list, q string) (int, []Completion) {
	t.Helper()
	resp, body := get(t, srv.URL()+"complete?box="+box+"&list="+list+"&q="+url.QueryEscape(q))
	var found []Completion
	if resp.StatusCode == http.StatusOK {
		if err := json.Unmarshal([]byte(body), &found); err != nil {
			t.Fatalf("search %q: %v\n%s", q, err, body)
		}
	}
	return resp.StatusCode, found
}

// fakeCompleter answers every list with one row naming what it was
// asked.
func fakeCompleter(box string) Completer {
	return func(list, q string) []Candidate {
		c := Candidate{Name: box + " " + list + " " + q, Insert: "@" + q + " "}
		if list == CompleteEmoji {
			c.Emoji = q
		}
		return []Candidate{c}
	}
}

// A box's lists have nothing to search until slk hands it over, which
// it does only once the page asks; each box searches its own, and a list
// slk has none of is not one.
func TestCompleteSearchWaitsForTheBox(t *testing.T) {
	store, srv := serveTest(t, nil)
	if code, _ := searchComplete(t, srv, "thread", CompleteMention, "ow"); code != http.StatusNotFound {
		t.Fatalf("search before slk handed the box over: %d, want 404", code)
	}
	store.SetCompleter("thread", fakeCompleter("thread"), nil)
	if code, found := searchComplete(t, srv, "thread", CompleteMention, "ow"); code != http.StatusOK || len(found) != 1 || found[0].Name != "thread mention ow" || found[0].Insert != "@ow " {
		t.Errorf("thread search: %d %+v", code, found)
	}
	if code, _ := searchComplete(t, srv, "channel", CompleteMention, "ow"); code != http.StatusNotFound {
		t.Errorf("the channel box's search answered from the thread box's: %d", code)
	}
	if code, _ := searchComplete(t, srv, "thread", "users", "ow"); code != http.StatusNotFound {
		t.Errorf("a list slk has none of: %d, want 404", code)
	}
}

// An emoji row draws its emoji as a reaction draws it, a custom one
// through slk's server; names reach the page as JSON strings, which the
// page writes as text.
func TestCompleteSearchDrawsEmojiThroughSlk(t *testing.T) {
	const src = "https://emoji.slack-edge.com/T1/shipit/1.png"
	images := &fakeImages{remote: map[string][]byte{src: pngBytes}, cached: map[string][]byte{}}
	store, srv := serveTest(t, images)
	store.SetCompleter("channel", fakeCompleter("channel"), map[string]string{"shipit": src})
	_, found := searchComplete(t, srv, "channel", CompleteEmoji, "shipit")
	id := regexp.MustCompile(`src="img/([^"]+)"`).FindStringSubmatch(found[0].HTML)
	if id == nil || strings.Contains(found[0].HTML, "slack-edge") {
		t.Fatalf("custom emoji row: %+v", found[0])
	}
	if resp, body := get(t, srv.URL()+"img/"+id[1]); resp.StatusCode != http.StatusOK || body != string(pngBytes) {
		t.Errorf("the emoji's image: %d %q", resp.StatusCode, body)
	}
	if _, found := searchComplete(t, srv, "channel", CompleteEmoji, "tada"); found[0].HTML != "🎉" {
		t.Errorf("a standard emoji row: %+v", found[0])
	}
	if _, found := searchComplete(t, srv, "channel", CompleteMention, `<b>"x"`); found[0].Name != `channel mention <b>"x"` || found[0].HTML != "" {
		t.Errorf("a name came back changed, or a mention row drew HTML: %+v", found[0])
	}
}

// Each hand-over moves the part, so a page waiting on it searches; when
// the last page leaves, what slk handed over goes with the other parts.
func TestCompleteSearchEndsWithTheLastReader(t *testing.T) {
	store, srv := serveTest(t, nil)
	store.SetCompleter("thread", fakeCompleter("thread"), nil)
	_, v1, _ := store.Part(partComplete)
	store.SetCompleter("thread", fakeCompleter("thread"), nil)
	if _, v2, _ := store.Part(partComplete); v2 == v1 {
		t.Errorf("a second hand-over left the part at version %d", v1)
	}
	store.leave()
	store.join()
	if code, _ := searchComplete(t, srv, "thread", CompleteMention, ""); code != http.StatusNotFound {
		t.Errorf("search after the reader left: %d, want 404", code)
	}
	if store.complete != nil {
		t.Errorf("the store still holds the boxes' lists after the last reader left")
	}
}
