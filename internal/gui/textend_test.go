package gui

import (
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
)

// A body says where its text ends when something stands under the text,
// and only then: the page puts an edit's new text in the old one's
// place up to there (edit.js), and a message with nothing under its
// text is drawn as it always was.
func TestBodyMarksWhereItsTextEnds(t *testing.T) {
	render := func(m core.MessageItem) string {
		page, _ := renderThread(Thread{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", SelfID: "U2", SelfName: "Owen Pike",
			Now:    time.Date(2026, 12, 3, 15, 0, 0, 0, time.UTC),
			Parent: core.MessageItem{TS: "1.0", UserID: "U1", UserName: "Nadia Brook", Text: "p"}, Replies: []core.MessageItem{m}})
		return page
	}
	mine := core.MessageItem{TS: "2.0", UserID: "U2", UserName: "Owen Pike", Text: "Done."}
	if page := render(mine); strings.Contains(page, textEnd) {
		t.Errorf("a message with nothing under its text has the mark:\n%s", page)
	}
	mine.Reactions = []core.ReactionItem{{Emoji: "tada", Count: 2}}
	if page, want := render(mine), `<div class="body"><p>Done.</p>`+textEnd+`<div class="reacts">`; !strings.Contains(page, want) {
		t.Errorf("a message with reactions lacks the mark between its text and them, want %s in:\n%s", want, page)
	}
}
