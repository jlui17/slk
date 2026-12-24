package claudesession

import (
	"encoding/json"
	"strings"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// A reply shows as claude writes it (docs/fork.md, "A reply shows as it
// is written"). The host starts claude with --include-partial-messages,
// and claude then writes each block of a message twice: first in pieces,
// as stream_event lines (the block's start, then its text a few
// characters at a time), then whole, as the assistant line it always
// wrote. The transcript grows one text from the pieces, the text that is
// still coming (Item.Coming), and the text's whole line takes its place:
// one item, in one place, from its first piece to its whole line.
//
// A coming text whose whole line never comes is kept as what was written
// of it: at its turn's end, when the session's process is gone, and when
// another text block starts. A real interrupt in the middle of a text
// does bring the whole line, with the text so far
// (testdata/real-partial.jsonl), so that is for a claude that ends
// without one.
//
// Not known: what claude writes when the API fails in the middle of a
// message and it asks again. If it starts the message over in pieces,
// the text of the first try stays above the second's.

// comingTrack is the text block claude is writing.
type comingTrack struct {
	// comingText is what the open text block has written so far.
	// comingOpen says a text block of the session's own is open and the
	// transcript has every piece of it: only then does a piece grow the
	// text. The host keeps no pieces, so a slk that was away from it may
	// have missed some (comingMissed).
	comingText string
	comingOpen bool
	// Grown moves, with Gen, at each piece that did no more than grow
	// the coming text: the panel draws those together
	// (ui, threadpage_sessioncoming_fork.go).
	Grown uint64
}

// streamEvent is what slk reads of a stream_event line's event.
type streamEvent struct {
	Type         string `json:"type"`
	ContentBlock struct {
		Type string `json:"type"`
		Text string `json:"text"`
	} `json:"content_block"`
	Delta struct {
		Type string `json:"type"`
		Text string `json:"text"`
	} `json:"delta"`
}

// piece takes one stream_event line. An agent's (the line names its
// Agent call) is not the session's text, and a thought's pieces get no
// item: the panel's line that says it works covers them.
func (t *Transcript) piece(l line, now time.Time) {
	var e streamEvent
	if l.ParentToolUseID != "" || json.Unmarshal(l.Event, &e) != nil {
		return
	}
	switch {
	case e.Type == "message_start":
		// Claude's first line of a turn it starts by itself.
		if t.State == pinned.StateFollowing {
			t.settle(now, true)
		}
	case e.Type == "content_block_start" && e.ContentBlock.Type == "text":
		t.comingSaid()
		t.comingOpen = true
		t.grow(e.ContentBlock.Text, now)
	case e.Type == "content_block_delta" && e.Delta.Type == "text_delta" && t.comingOpen:
		t.grow(e.Delta.Text, now)
	}
}

// grow adds text to the coming text, whose item is there once it has a
// word. Past what an item shows (maxText runes), text changes nothing.
func (t *Transcript) grow(text string, now time.Time) {
	if text == "" || len(t.comingText) > 4*maxText {
		return
	}
	t.comingText += text
	if strings.TrimSpace(t.comingText) == "" {
		return
	}
	if i := t.comingAt(); i >= 0 {
		t.Items[i].Text = cut(t.comingText, maxText)
		t.Gen++
		t.Grown++
		return
	}
	t.add(Item{Kind: ItemText, Text: cut(t.comingText, maxText), Coming: true, At: now})
}

// comingAt is the index of the text that is still coming, less than 0
// with none.
func (t *Transcript) comingAt() int {
	for i := len(t.Items) - 1; i >= 0; i-- {
		if t.Items[i].Coming {
			return i
		}
	}
	return -1
}

// cameWhole puts a text's whole line in the place of the text that was
// coming, and says whether one was.
func (t *Transcript) cameWhole(text string) bool {
	t.comingOpen, t.comingText = false, ""
	i := t.comingAt()
	if i < 0 {
		return false
	}
	t.Items[i].Text, t.Items[i].Coming = cut(text, maxText), false
	t.Gen++
	return true
}

// comingSaid ends the text that is still coming, if one is, as what was
// written of it.
func (t *Transcript) comingSaid() {
	t.comingOpen, t.comingText = false, ""
	if i := t.comingAt(); i >= 0 {
		t.Items[i].Coming = false
		t.Gen++
	}
}

// comingMissed says pieces of the open text block may not have reached
// slk: the coming text stays as it is until its whole line.
func (t *Transcript) comingMissed() {
	t.comingOpen, t.comingText = false, ""
}
