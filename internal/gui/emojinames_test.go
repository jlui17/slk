package gui

import (
	"encoding/json"
	"net/http"
	"testing"
)

// GET emoji-names answers every standard emoji's character by its name,
// and the page's checks serve the same answer.
//
//	tools/go.sh test ./internal/gui -run TestEmojiNamesFixture -args -write-fixtures
func TestEmojiNamesFixture(t *testing.T) {
	_, srv := serveTest(t, nil)
	resp, body := get(t, srv.URL()+"emoji-names")
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "application/json" {
		t.Fatalf("GET emoji-names: %d %q", resp.StatusCode, resp.Header.Get("Content-Type"))
	}
	var names map[string]string
	if err := json.Unmarshal([]byte(body), &names); err != nil {
		t.Fatal(err)
	}
	for name, want := range map[string]string{"tada": "🎉", "wrench": "🔧", "+1": "👍"} {
		if names[name] != want {
			t.Errorf("emoji-names[%q] = %q, want %q", name, names[name], want)
		}
	}
	checkFixture(t, "emoji", "names.json", body)
}

// The lists a box's text is drawn from are searched as the others are.
func TestCompleteSearchAnswersTheNamesLists(t *testing.T) {
	store, srv := serveTest(t, nil)
	store.SetCompleter("thread", fakeCompleter("thread"), nil)
	for _, list := range []string{CompleteMentionNames, CompleteChannelNames, CompleteEmojiNames} {
		if code, found := searchComplete(t, srv, "thread", list, "Owen"); code != http.StatusOK || len(found) != 1 || found[0].Name != "thread "+list+" Owen" {
			t.Errorf("%s: %d %+v", list, code, found)
		}
	}
}
