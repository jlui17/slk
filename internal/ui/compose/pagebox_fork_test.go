package compose

import (
	"strings"
	"testing"
)

// Two writers' changes to one box: changes to different parts both
// apply; changes to the same part keep both texts, one under the other.
// Nothing either wrote is lost.
func TestMergeText(t *testing.T) {
	for _, c := range []struct{ name, base, theirs, mine, want string }{
		{"only mine changed", "on it", "on it", "on it now", "on it now"},
		{"only theirs changed", "on it", "on it now", "on it", "on it now"},
		{"both the same", "on it", "on it now", "on it now", "on it now"},
		{"theirs before, mine after", "fix the receipt", "please fix the receipt", "fix the receipt today", "please fix the receipt today"},
		{"mine before, theirs after", "fix the receipt", "fix the receipt today", "please fix the receipt", "please fix the receipt today"},
		{"mine carries theirs on", "on", "on it", "on it now", "on it now"},
		{"theirs carries mine on", "on", "on it now", "on it", "on it now"},
		{"both typed at the end", "on it", "on it, Nadia", "on it, Owen", "on it, Nadia, Owen"},
		{"both typed at one place in a line", "fix the receipt", "fix the old receipt", "fix the paper receipt", "fix the old paper receipt"},
		{"both typed at the start of a line", "on it\n", "on it\nfrom the terminal", "on it\nfrom the page", "on it\nfrom the terminal\nfrom the page"},
		{"theirs got sent text back, mine typed on it", "on it", "on it now", "on it, Owen", "on it now, Owen"},
		{"same word changed", "the total is wrong", "the sum is wrong", "the amount is wrong", "the sum is wrong\nthe amount is wrong"},
		{"theirs sent, mine typed on", "ship it", "", "ship it today", " today"},
		{"theirs sent, mine changed it", "ship it", "", "ship that", ""},
		{"theirs sent, mine typed in the middle", "hello there", "", "hello, there", ""},
		{"theirs sent, mine typed at the start", "hello there", "", "Xhello there", ""},
		{"theirs sent, mine typed at both ends", "hello there", "", "Xhello there!", ""},
		{"theirs sent, mine typed at the end", "hello there", "", "hello there!", "!"},
		// A limit, listed in docs/fork.md: a send and a new letter in one
		// write gap leave theirs not empty, so the sent text comes back.
		{"theirs sent and typed again, mine changed it", "ship it", "x", "ship that", "x\nship that"},
		{"into an empty box", "", "from the terminal", "from the page", "from the terminal\nfrom the page"},
		{"a rune changed in both", "café ok", "cafè ok", "café ok!", "cafè ok!"},
	} {
		if got := MergeText(c.base, c.theirs, c.mine); got != c.want {
			t.Errorf("%s: MergeText(%q, %q, %q) = %q, want %q", c.name, c.base, c.theirs, c.mine, got, c.want)
		}
	}
}

// A write into the visible box leaves the terminal's cursor by the text
// it was at, closes an open completion, and a write into a stored box
// keeps its files.
func TestPutSlotText(t *testing.T) {
	m := New("general")
	m.SetDraftContext("T1", "C1", "")
	m.SetValue("fix the receipt")
	m.setInputCursor(len("fix"))
	m.PutSlotText("T1", "C1", "", "please fix the receipt")
	if got := m.cursorPosition(); got != len("please fix") {
		t.Errorf("cursor at %d after a write before it, want %d", got, len("please fix"))
	}
	m.PutSlotText("T1", "C1", "", "please fix the receipt today")
	if got := m.cursorPosition(); got != len("please fix") {
		t.Errorf("cursor at %d after a write after it, want %d", got, len("please fix"))
	}

	m.SetValue("ask @")
	m.mentionActive, m.mentionStartCol = true, len("ask @")
	m.PutSlotText("T1", "C1", "", "")
	if m.PickerActive() {
		t.Error("a completion stayed open over text that moved")
	}

	m.SetDraftContext("T1", "C2", "")
	m.SetDraftContext("T1", "C1", "")
	m.SetDraftContext("T1", "C9", "")
	m.PutSlotText("T1", "C1", "", "stored")
	if got, visible := m.SlotText("T1", "C1", ""); got != "stored" || visible {
		t.Errorf("stored slot holds %q (visible %v), want %q", got, visible, "stored")
	}
	if strings.Contains(m.Value(), "stored") {
		t.Errorf("a write into a stored slot reached the visible box: %q", m.Value())
	}
}
