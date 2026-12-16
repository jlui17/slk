package gui

import (
	"fmt"
	"strings"
)

// ActionDraft writes what the page's box holds into slk's own message
// box for the thread or conversation the action names, so the two are
// one text: slk's draft tick saves it to Slack as it saves what is typed
// in the terminal, and the box part brings back what the terminal types.
const ActionDraft = "draft"

// Draft is a draft write's own fields.
type Draft struct {
	// Page names the page that wrote, the same for every write it makes
	// until it reloads; Seq counts its writes into this box, one up each
	// time.
	Page string `json:"page"`
	Seq  uint64 `json:"seq"`
	// After is the Seq of the page's write whose text Base is, or 0 when
	// Base is what the box part last said slk's box holds. slk takes no
	// write built on one it did not take.
	After uint64 `json:"after"`
	// Base is what the page's text was made from, and Text the text.
	Base string `json:"base"`
	Text string `json:"text"`
	// Typed says the user typed since the page's last write into this
	// box: only such a write tells Slack the user is typing. A write on
	// leaving a box, on a reload, or of text a failed send gave back is
	// not typing.
	Typed bool `json:"typed"`
	// Gone says the page is going away (a reload, a closed pane): a
	// write slk holds back now, it applies when the hold ends.
	Gone bool `json:"gone"`
}

// DraftAck is where one page's draft writes into one box stand: the
// last slk took, and the last of those it wrote into its box. A write
// taken and not applied was held back (the box part's Hold says why), or
// built on one that was; the page writes its text again.
type DraftAck struct {
	Page    string
	Taken   uint64
	Applied uint64
}

// draftData is the attributes a box part carries for draft sync: what
// slk's box holds, why it takes no writes now, and where each page's
// writes stand.
func draftData(text, hold string, acks []DraftAck) string {
	var b strings.Builder
	for i, a := range acks {
		if i > 0 {
			b.WriteByte(' ')
		}
		fmt.Fprintf(&b, "%s:%d:%d", a.Page, a.Taken, a.Applied)
	}
	return fmt.Sprintf(`data-draft="%s" data-hold="%s" data-acks="%s"`, esc(text), esc(hold), esc(b.String()))
}
