package blockkit

import (
	"strings"
	"testing"

	"github.com/slack-go/slack"
)

// The text slk sends with a message is upstream's RichTextToMrkdwn: a
// style that starts inside a word and a nested list go out as plain
// mrkdwn, with no zero-width space and none of the heads the panes draw.
// The draw path shows them as Slack draws them.
func TestRichTextToMrkdwn_SentTextHasNoDrawingMarks(t *testing.T) {
	rt := RichTextBlock{Elements: []slack.RichTextElement{
		&slack.RichTextSection{Type: slack.RTESection, Elements: []slack.RichTextSectionElement{
			&slack.RichTextSectionTextElement{Type: slack.RTSEText, Text: "un", Style: &slack.RichTextSectionTextStyle{Bold: true}},
			&slack.RichTextSectionTextElement{Type: slack.RTSEText, Text: "believable\n"},
		}},
		&slack.RichTextList{Type: slack.RTEList, Style: slack.RTEListBullet, Elements: []slack.RichTextElement{
			&slack.RichTextSection{Type: slack.RTESection, Elements: []slack.RichTextSectionElement{
				&slack.RichTextSectionTextElement{Type: slack.RTSEText, Text: "outer"},
			}},
		}},
		&slack.RichTextList{Type: slack.RTEList, Style: slack.RTEListBullet, Indent: 1, Elements: []slack.RichTextElement{
			&slack.RichTextSection{Type: slack.RTESection, Elements: []slack.RichTextSectionElement{
				&slack.RichTextSectionTextElement{Type: slack.RTSEText, Text: "inner"},
			}},
		}},
	}}
	sent := RichTextToMrkdwn(rt)
	if strings.Contains(sent, ZeroWidthSpace) || strings.ContainsAny(sent, "◦•▪") {
		t.Errorf("sent text carries drawing marks: %q", sent)
	}
	drawn := RichTextToDrawnMrkdwn(rt)
	if !strings.Contains(drawn, ZeroWidthSpace) || !strings.Contains(drawn, "◦ inner") {
		t.Errorf("drawn text lost Slack's look: %q", drawn)
	}
}

// Neighbouring elements of a rich_text block draw on rows of their own,
// as Slack draws them and as a fresh load of a sent message did before
// upstream's mrkdwn.Merge: two sections side by side are two rows, not
// one run-on row, and a list, quote or code block after or before a
// section starts its own row.
func TestRichTextToDrawnMrkdwn_NeighbouringElementsDrawOnTheirOwnRows(t *testing.T) {
	sec := func(s string) slack.RichTextElement {
		return &slack.RichTextSection{Type: slack.RTESection, Elements: []slack.RichTextSectionElement{
			&slack.RichTextSectionTextElement{Type: slack.RTSEText, Text: s},
		}}
	}
	list := &slack.RichTextList{Type: slack.RTEList, Style: slack.RTEListBullet, Elements: []slack.RichTextElement{sec("item")}}
	quote := &slack.RichTextQuote{Type: slack.RTEQuote, Elements: []slack.RichTextSectionElement{
		&slack.RichTextSectionTextElement{Type: slack.RTSEText, Text: "quoted"},
	}}
	pre := &slack.RichTextPreformatted{Type: slack.RTEPreformatted, Elements: []slack.RichTextSectionElement{
		&slack.RichTextSectionTextElement{Type: slack.RTSEText, Text: "code"},
	}}
	cases := []struct {
		name  string
		elems []slack.RichTextElement
		want  string
	}{
		{"section then section", []slack.RichTextElement{sec("here is some feedback:"), sec("three notes:")}, "here is some feedback:\nthree notes:"},
		{"section then list", []slack.RichTextElement{sec("notes:"), list}, "notes:\n• item"},
		{"list then section", []slack.RichTextElement{list, sec("after")}, "• item\nafter"},
		{"section then quote", []slack.RichTextElement{sec("said:"), quote}, "said:\n> quoted"},
		{"section then preformatted", []slack.RichTextElement{sec("run:"), pre}, "run:\n```\ncode\n```"},
	}
	for _, c := range cases {
		if got := RichTextToDrawnMrkdwn(RichTextBlock{Elements: c.elems}); got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
}
