package gui

import (
	"net/http"
	"reflect"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core"
)

// A reaction is a button naming its emoji and whether it is the
// reader's.
func TestReactionIsAButton(t *testing.T) {
	th := testThread()
	th.Parent.Reactions = []core.ReactionItem{{Emoji: "eyes", Count: 2}}
	page, _ := renderThread(th)
	if want := `<button type="button" class="react" data-emoji="eyes" title=":eyes:" aria-pressed="false"><span class="emoji">👀</span>2</button>`; !strings.Contains(page, want) {
		t.Errorf("page lacks %s\n%s", want, page)
	}
}

// A message only the reader can see is marked, so the page offers no
// reaction on it.
func TestEphemeralMessageIsMarked(t *testing.T) {
	th := testThread()
	th.Replies[0].Ephemeral = true
	page, _ := renderThread(th)
	if want := `<article class="msg ephemeral" id="m-` + th.Replies[0].TS + `" data-timeline-row-kind="message">`; !strings.Contains(page, want) {
		t.Errorf("page lacks %s\n%s", want, page)
	}
}

// The page's react and emoji-list actions are on the allowlist, with
// their own fields.
func TestActionTakesReactions(t *testing.T) {
	_, srv := serveTest(t, nil)
	for _, body := range []string{
		`{"type":"react","id":"r1","team":"T1","channel":"C1","thread":"1.0","message":"2.0","emoji":"tada"}`,
		`{"type":"emoji-list","id":"e1","team":"T1","channel":"C1","thread":"1.0","message":"2.0"}`,
	} {
		if code, text := write(t, srv, body, nil); code != http.StatusAccepted {
			t.Fatalf("%s: %d %q", body, code, text)
		}
	}
	got := queued(srv)
	target := Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", MessageTS: "2.0"}
	want := []Action{
		{Type: ActionReact, ID: "r1", Target: target, Args: &React{Emoji: "tada"}},
		{Type: ActionEmojiList, ID: "e1", Target: target, Args: &struct{}{}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("queued %+v, want %+v", got, want)
	}
}
