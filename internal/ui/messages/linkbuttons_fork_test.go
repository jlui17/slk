package messages

import (
	"reflect"
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/ui/messages/blockkit"
	"github.com/gammons/slk/internal/ui/messages/blockkit/blockkittest"
)

// colonyEphemeral is the message the Colony app posts with
// chat.postEphemeral after an annotation.
func colonyEphemeral() MessageItem {
	return MessageItem{
		TS:        "1787400000.000200",
		UserName:  "Colony",
		Timestamp: "3:04 PM",
		Text:      "Your annotation was sent.",
		Blocks:    blockkittest.ColonyEphemeral("https://x.slack.com/archives/C1/p1", "https://x.slack.com/archives/C1/p1787300000000100"),
		Ephemeral: true,
	}
}

// o offers a link button as a row named by its text, after the links of
// the section above it, and c offers the same URLs.
func TestMessageLinks_LinkButton(t *testing.T) {
	msg := colonyEphemeral()
	want := []Link{
		{URL: "https://x.slack.com/archives/C1/p1", Label: "this message"},
		{URL: "https://x.slack.com/archives/C1/p1787300000000100", Label: "Complete review"},
	}
	if got := MessageLinks(msg); !reflect.DeepEqual(got, want) {
		t.Errorf("MessageLinks:\n got %#v\nwant %#v", got, want)
	}
	var copied []Link
	for _, c := range Copyables(msg) {
		copied = append(copied, c.Link)
	}
	if !reflect.DeepEqual(copied, want) {
		t.Errorf("Copyables links:\n got %#v\nwant %#v", copied, want)
	}
}

// A section's link-button accessory is a row too; a button without a URL
// is not.
func TestMessageLinks_AccessoryLinkButton(t *testing.T) {
	msg := MessageItem{Blocks: []blockkit.Block{
		blockkit.SectionBlock{Text: "Build failed", Accessory: blockkit.LabelAccessory{Kind: "button", Label: "View logs", URL: "https://ci.example/42"}},
		blockkit.ActionsBlock{Elements: []blockkit.ActionElement{{Kind: "button", Label: "Retry"}}},
	}}
	want := []Link{{URL: "https://ci.example/42", Label: "View logs"}}
	if got := MessageLinks(msg); !reflect.DeepEqual(got, want) {
		t.Errorf("MessageLinks:\n got %#v\nwant %#v", got, want)
	}
}

func TestInteractHint(t *testing.T) {
	const link = "https://x.example"
	actions := func(els ...blockkit.ActionElement) []blockkit.Block {
		return []blockkit.Block{blockkit.ActionsBlock{Elements: els}}
	}
	cases := []struct {
		name string
		msg  MessageItem
		want string
	}{
		{"every control a link button", colonyEphemeral(), "o to open"},
		{"a button without a URL", MessageItem{Blocks: actions(
			blockkit.ActionElement{Kind: "button", Label: "Open", URL: link},
			blockkit.ActionElement{Kind: "button", Label: "Approve"},
		)}, "↗ open in Slack to interact"},
		{"a select beside a link button", MessageItem{Blocks: actions(
			blockkit.ActionElement{Kind: "button", Label: "Open", URL: link},
			blockkit.ActionElement{Kind: "static_select", Label: "Pick"},
		)}, "↗ open in Slack to interact"},
		{"a non-link accessory", MessageItem{Blocks: []blockkit.Block{
			blockkit.SectionBlock{Text: "x", Accessory: blockkit.LabelAccessory{Kind: "overflow"}},
		}}, "↗ open in Slack to interact"},
		{"a bot's link buttons, which upstream's b also presses", MessageItem{BotID: "B1", Blocks: actions(
			blockkit.ActionElement{Kind: "button", Label: "Open", URL: link},
		)}, "o to open"},
		{"a bot's button without a URL", MessageItem{BotID: "B1", Blocks: actions(
			blockkit.ActionElement{Kind: "button", Label: "Approve"},
		)}, "b to respond"},
		{"a link button in a card, which o does not read", MessageItem{LegacyAttachments: []blockkit.LegacyAttachment{
			{Blocks: actions(blockkit.ActionElement{Kind: "button", Label: "Open", URL: link})},
		}}, "↗ open in Slack to interact"},
	}
	for _, c := range cases {
		if got := InteractHint(c.msg); got != c.want {
			t.Errorf("%s: InteractHint = %q, want %q", c.name, got, c.want)
		}
	}
}

// The pane draws Colony's ephemeral with "o to open" under its button and
// upstream's "Only visible to you" row above its header; a message Slack
// showed to everyone has no such mark.
func TestRenderColonyEphemeral(t *testing.T) {
	msg := colonyEphemeral()
	plain := ansi.Strip(renderedFor(t, msg, 100))
	lines := strings.Split(plain, "\n")
	if !strings.Contains(lines[0], "Only visible to you") || !strings.Contains(lines[1], "Colony") {
		t.Errorf("first rows = %q, %q; want \"Only visible to you\" above the author", lines[0], lines[1])
	}
	if !strings.Contains(plain, "o to open") || strings.Contains(plain, "open in Slack to interact") {
		t.Errorf("want the \"o to open\" hint alone, got %q", plain)
	}

	msg.Ephemeral = false
	if plain := ansi.Strip(renderedFor(t, msg, 100)); strings.Contains(plain, "Only visible to you") {
		t.Errorf("a message everyone sees is marked: %q", plain)
	}
}
