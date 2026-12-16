package gui

import (
	"net/http"
	"reflect"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
)

// appCard is an app's message: a card and a row of two buttons and a
// menu, the second button the main one and asking first in Slack's
// words.
func appCard() core.MessageItem {
	return core.MessageItem{TS: "1.0", UserName: "deploy-bot", BotID: "B01", Blocks: []blocks.Block{
		blocks.SectionBlock{Text: "ready to ship", Accessory: blocks.LabelAccessory{Kind: "button", Label: "Open"}},
		blocks.ActionsBlock{BlockID: "b1", Elements: []blocks.ActionElement{
			{Kind: "button", Label: "Hold", ActionID: "hold"},
			{Kind: "button", Label: "Ship", ActionID: "ship", Style: "primary", Confirm: &blocks.ActionConfirm{Title: "Ship it?", Text: "It goes out now.", OKText: "Ship", DismissText: "Not yet"}},
			{Kind: "static_select", Label: "Assign"},
		}},
	}}
}

// The buttons slk can press draw as buttons that carry what the page
// sends to press them and, for one that asks first, Slack's words;
// the menu and a section's button stay labels, as slk cannot press
// them.
func TestPressableButtonsDrawAsButtons(t *testing.T) {
	m := appCard()
	got := testRenderer().message(m, false)
	drawn := ButtonsDrawn(m)
	for _, want := range []string{
		`<div class="buttons"><span class="btn">Open</span></div>`,
		`<div class="buttons"><button type="button" class="btn press" data-index="0" data-block="b1" data-action="hold" data-drawn="` + drawn + `">Hold</button>` +
			`<button type="button" class="btn press main" data-index="1" data-block="b1" data-action="ship" data-drawn="` + drawn + `" data-confirm-title="Ship it?" data-confirm-text="It goes out now." data-confirm-ok="Ship" data-confirm-dismiss="Not yet">Ship</button>` +
			`<span class="btn">Assign</span></div>`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("message lacks %s\n%s", want, got)
		}
	}
}

// Buttons slk cannot press stay labels: on a message with no app to
// send them to, in a card an attachment carries, and a legacy button on
// a message every member sees.
func TestButtonsSlkCannotPressStayLabels(t *testing.T) {
	noApp := appCard()
	noApp.BotID = ""
	// Beside a row slk presses, so a renderer that took them for its
	// buttons would draw them as buttons.
	inCard := appCard()
	inCard.LegacyAttachments = []blocks.LegacyAttachment{{Blocks: []blocks.Block{blocks.ActionsBlock{BlockID: "c1", Elements: []blocks.ActionElement{{Kind: "button", Label: "Card", ActionID: "card"}}}}}}
	legacy := appCard()
	legacy.LegacyAttachments = []blocks.LegacyAttachment{{ID: 1, Actions: []blocks.LegacyAction{{ID: "1", Name: "ok", Text: "Legacy", Type: "button"}}}}
	for name, c := range map[string]struct {
		m     core.MessageItem
		label string
	}{"no app": {noApp, "Hold"}, "in a card": {inCard, "Card"}, "legacy, not ephemeral": {legacy, "Legacy"}} {
		if got := testRenderer().message(c.m, false); !strings.Contains(got, `<span class="btn">`+c.label+`</span>`) {
			t.Errorf("%s: %s, which slk cannot press, is not a label:\n%s", name, c.label, got)
		}
	}
}

// On a message only the user can see, its legacy buttons are the ones
// slk presses, named by id, or by name when Slack sent no id; a menu
// stays a label. A confirmation with no words of its own takes the
// terminal's.
func TestEphemeralsLegacyButtonsPress(t *testing.T) {
	m := core.MessageItem{TS: "1.0", Ephemeral: true, BotID: "B01", LegacyAttachments: []blocks.LegacyAttachment{{ID: 1, CallbackID: "cb", Actions: []blocks.LegacyAction{
		{ID: "1", Name: "invite", Text: "Add them", Type: "button", Confirm: &blocks.ActionConfirm{}},
		{Name: "ignore", Text: "Dismiss", Type: "button"},
		{Name: "pick", Text: "Pick", Type: "select"},
	}}}}
	got := testRenderer().message(m, false)
	drawn := ButtonsDrawn(m)
	want := `<div class="buttons"><button type="button" class="btn press" data-index="0" data-block="" data-action="1" data-drawn="` + drawn + `" data-confirm-title="Are you sure?" data-confirm-text="" data-confirm-ok="Okay" data-confirm-dismiss="Cancel">Add them</button>` +
		`<button type="button" class="btn press" data-index="1" data-block="" data-action="ignore" data-drawn="` + drawn + `">Dismiss</button>` +
		`<span class="btn">Pick</span></div>`
	if !strings.Contains(got, want) {
		t.Errorf("message lacks %s\n%s", want, got)
	}
}

// A button that is a link carries it for the page to open, when it is
// a link the page draws; any other target leaves the button a label.
func TestLinkButtonCarriesItsLink(t *testing.T) {
	m := core.MessageItem{TS: "1.0", BotID: "B01", Blocks: []blocks.Block{blocks.ActionsBlock{BlockID: "b1", Elements: []blocks.ActionElement{
		{Kind: "button", Label: "Docs", ActionID: "docs", URL: "https://example.com/docs?a=1&b=2"},
		{Kind: "button", Label: "Run", ActionID: "run", URL: "javascript:alert(1)"},
		{Kind: "button", Label: "Next", ActionID: "next"},
	}}}}
	got := testRenderer().message(m, false)
	for _, want := range []string{
		`data-index="0" data-block="b1" data-action="docs" data-drawn="` + ButtonsDrawn(m) + `" data-url="https://example.com/docs?a=1&amp;b=2">Docs</button>`,
		`<span class="btn">Run</span>`,
		`data-index="2" data-block="b1" data-action="next"`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("message lacks %s\n%s", want, got)
		}
	}
	if strings.Contains(got, "javascript") {
		t.Errorf("the page holds a script link:\n%s", got)
	}
}

// Every string Slack sent for a button is escaped.
func TestButtonStringsAreEscaped(t *testing.T) {
	m := core.MessageItem{TS: "1.0", BotID: "B01", Blocks: []blocks.Block{blocks.ActionsBlock{BlockID: `b"><x`, Elements: []blocks.ActionElement{
		{Kind: "button", Label: "<b>go</b>", ActionID: `a" onclick="x`, Confirm: &blocks.ActionConfirm{Title: `"t"`, Text: "<i>", OKText: "&", DismissText: "'"}},
	}}}}
	got := testRenderer().message(m, false)
	for _, bad := range []string{`<b>go`, `<x`, `" onclick`, `<i>`} {
		if strings.Contains(got, bad) {
			t.Errorf("unescaped %q in\n%s", bad, got)
		}
	}
	if !strings.Contains(got, `data-block="b&#34;&gt;&lt;x" data-action="a&#34; onclick=&#34;x"`) || !strings.Contains(got, `&lt;b&gt;go&lt;/b&gt;</button>`) {
		t.Errorf("escaped strings missing:\n%s", got)
	}
}

// ButtonsDrawn moves with anything slk sends or shows for a message's
// buttons, and not with the rest of the message.
func TestButtonsDrawnFollowsTheButtonsOnly(t *testing.T) {
	base := ButtonsDrawn(appCard())
	if base == "" {
		t.Fatal("no digest for a message with buttons")
	}
	text := appCard()
	text.Blocks[0] = blocks.SectionBlock{Text: "shipped"}
	text.Text, text.IsEdited = "shipped", true
	if ButtonsDrawn(text) != base {
		t.Error("an edit to the card's text moved the digest")
	}
	edits := map[string]func(*blocks.ActionElement){
		"label":   func(e *blocks.ActionElement) { e.Label = "Ship now" },
		"value":   func(e *blocks.ActionElement) { e.Value = "v2" },
		"url":     func(e *blocks.ActionElement) { e.URL = "https://example.com" },
		"confirm": func(e *blocks.ActionElement) { e.Confirm.Text = "Really." },
		"id":      func(e *blocks.ActionElement) { e.ActionID = "ship2" },
	}
	for name, edit := range edits {
		m := appCard()
		row := m.Blocks[1].(blocks.ActionsBlock)
		c := *row.Elements[1].Confirm
		row.Elements[1].Confirm = &c
		edit(&row.Elements[1])
		if ButtonsDrawn(m) == base {
			t.Errorf("a change to the button's %s left the digest", name)
		}
	}
	if ButtonsDrawn(core.MessageItem{TS: "1.0", Text: "no buttons"}) != "" {
		t.Error("a message with no buttons has a digest")
	}
}

// The page's press and open-link are actions slk takes, with their own
// fields.
func TestPressAndOpenLinkAreQueued(t *testing.T) {
	_, srv := serveTest(t, nil)
	for _, c := range []struct {
		body string
		want Action
	}{
		{`{"type":"press","id":"p1","team":"T1","channel":"C1","thread":"1.0","message":"2.0","index":1,"block":"b1","action":"ship","drawn":"d1","confirmed":true}`,
			Action{Type: ActionPress, ID: "p1", Target: Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", MessageTS: "2.0"}, Args: &Press{Index: 1, Block: "b1", Action: "ship", Drawn: "d1", Confirmed: true}}},
		{`{"type":"open-link","id":"p2","team":"T1","channel":"C1","thread":"1.0","message":"2.0","url":"https://acme.slack.com/archives/C2"}`,
			Action{Type: ActionOpenLink, ID: "p2", Target: Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", MessageTS: "2.0"}, Args: &OpenLink{URL: "https://acme.slack.com/archives/C2"}}},
	} {
		if code, text := write(t, srv, c.body, nil); code != http.StatusAccepted {
			t.Fatalf("%s: %d %q", c.want.Type, code, text)
		}
		if got := queued(srv); len(got) != 1 || !reflect.DeepEqual(got[0], c.want) {
			t.Errorf("queued %+v, want %+v", got, c.want)
		}
	}
}
