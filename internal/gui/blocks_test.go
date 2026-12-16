package gui

import (
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
	"github.com/slack-go/slack"
)

// A block kind the page has no arm for must not swallow the message: its
// Text (Slack's fallback for its blocks) shows, with a line naming the
// block.
func TestUnknownBlockFallsBackToText(t *testing.T) {
	got := testRenderer().message(core.MessageItem{
		TS: "1.0", UserName: "Owen", Text: "a video of the *bug*",
		Blocks: []blocks.Block{blocks.UnknownBlock{Type: "video"}},
	}, false)
	for _, want := range []string{`<p>a video of the <strong>bug</strong></p><div class="nodraw">` + gridIcon + `<span>video block: open in Slack to see it</span></div>`} {
		if !strings.Contains(got, want) {
			t.Errorf("message lacks %s\n%s", want, got)
		}
	}
}

// A context_actions block holds only feedback controls: the page draws
// nothing for it, and another unknown block beside it keeps its line.
func TestContextActionsBlockDrawsNothing(t *testing.T) {
	got := testRenderer().message(core.MessageItem{
		TS: "1.0", UserName: "Owen", Text: "done",
		Blocks: []blocks.Block{
			blocks.RichTextBlock{Elements: []slack.RichTextElement{
				&slack.RichTextSection{Elements: []slack.RichTextSectionElement{&slack.RichTextSectionTextElement{Text: "done"}}},
			}},
			blocks.UnknownBlock{Type: "context_actions"},
			blocks.UnknownBlock{Type: "video"},
		},
	}, false)
	if strings.Contains(got, "context_actions") || strings.Count(got, `<div class="nodraw">`) != 1 ||
		!strings.Contains(got, `<span>video block: open in Slack to see it</span>`) {
		t.Errorf("want no line for context_actions and one for video:\n%s", got)
	}
}

// A rich_text block is the body; the Text beside it is its fallback and
// does not show a second time.
func TestRichTextBlockReplacesText(t *testing.T) {
	got := testRenderer().message(core.MessageItem{
		TS: "1.0", UserName: "Owen", Text: "fallback words",
		Blocks: []blocks.Block{blocks.RichTextBlock{Elements: []slack.RichTextElement{
			&slack.RichTextSection{Elements: []slack.RichTextSectionElement{&slack.RichTextSectionTextElement{Text: "rich words"}}},
		}}},
	}, false)
	if strings.Contains(got, "fallback words") || !strings.Contains(got, "<p>rich words</p>") {
		t.Errorf("want the rich text and not the fallback:\n%s", got)
	}
}

// Block Kit draws its text; buttons are labels, not controls.
func TestBlockKitTextAndInertButtons(t *testing.T) {
	got := testRenderer().blocks([]blocks.Block{
		blocks.HeaderBlock{Text: "Deploy <prod>"},
		blocks.SectionBlock{Text: "*ready* to ship", Fields: []string{"_env_", "prod"}, Accessory: blocks.LabelAccessory{Kind: "button", Label: "Open"}},
		blocks.DividerBlock{},
		blocks.ContextBlock{Elements: []blocks.ContextElement{{Text: "by <@U1>"}}},
		blocks.ActionsBlock{Elements: []blocks.ActionElement{{Kind: "button", Label: "Approve", ActionID: "a1"}}},
	})
	want := `<h3>Deploy &lt;prod&gt;</h3>` +
		`<div class="bk"><p><strong>ready</strong> to ship</p><div class="fields"><div><p><em>env</em></p></div><div><p>prod</p></div></div><div class="buttons"><span class="btn">Open</span></div></div>` +
		`<hr>` +
		`<div class="context"><div><p>by <button type="button" class="mention" data-user="U1">@Nadia Brandt</button></p></div></div>` +
		`<div class="buttons"><span class="btn">Approve</span></div>`
	if got != want {
		t.Errorf("blocks\n got %s\nwant %s", got, want)
	}
	if strings.Contains(strings.ReplaceAll(got, `<button type="button" class="mention"`, ""), "<button") || strings.Contains(got, "<form") {
		t.Errorf("blocks hold a control: %s", got)
	}
}

// A message shows its time, its author, its edited mark at the end of
// its text, reactions, an inline image through the page's own image
// path in a frame with its name under it, and a file as a named chip.
func TestMessageParts(t *testing.T) {
	r := testRenderer()
	got := r.message(core.MessageItem{
		TS: "1700000000.000100", UserName: "Nadia Brandt", Timestamp: "10:12 AM", DateStr: "2026-12-04", IsEdited: true,
		Text: "see attached",
		Attachments: []core.Attachment{
			{Kind: "image", Name: "receipt.png", FileID: "F1", Thumbs: []core.ThumbSpec{{URL: "https://files.slack.com/t360.png", W: 360, H: 200}, {URL: "https://files.slack.com/t720.png", W: 720, H: 400}}},
			{Kind: "file", Name: "notes.pdf", URL: "https://slack.com/files/U1/F2/notes.pdf", Size: 2048},
		},
		Reactions: []core.ReactionItem{{Emoji: "eyes", Count: 2, HasReacted: true}, {Emoji: "partyparrot", Count: 1}},
	}, false)
	for _, want := range []string{
		`<time class="time" title="Tuesday, November 14th, 2023 at 10:12 AM">10:12<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Nadia Brandt</span></div>`,
		`<p>see attached<span class="edited">(edited)</span></p>`,
		`<figure><div class="shot"><img src="img/F1-720" width="720" height="400" alt="receipt.png" loading="lazy" data-full="F1-preview-720"></div><figcaption>receipt.png</figcaption></figure>`,
		`<div class="file">` + pageIcon + `<span><span class="fname"><a href="https://slack.com/files/U1/F2/notes.pdf" target="_blank" rel="noopener noreferrer">notes.pdf</a></span><span class="fmeta">2 KB</span></span></div>`,
		`<button type="button" class="react mine" data-emoji="eyes" title=":eyes:" aria-pressed="true"><span class="emoji">👀</span>2<span class="you">you</span></button>`,
		`<button type="button" class="react" data-emoji="partyparrot" title=":partyparrot:" aria-pressed="false"><span class="emoji"><img class="emoji"`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("message lacks %s\n%s", want, got)
		}
	}
	if strings.Contains(got, "files.slack.com") {
		t.Errorf("the page links Slack's file host directly, which needs credentials:\n%s", got)
	}
	if ref := r.images["F1-720"]; ref.URL != "https://files.slack.com/t720.png" || !ref.Gated {
		t.Errorf("image F1-720 = %+v, want the 720 thumb, gated", ref)
	}
}

// A header's emoji shortcodes draw as emoji, as Slack's plain_text does,
// and so do a button's.
func TestPlainTextDrawsEmoji(t *testing.T) {
	got := testRenderer().blocks([]blocks.Block{
		blocks.HeaderBlock{Text: ":rocket: Deploy <prod>"},
		blocks.ActionsBlock{Elements: []blocks.ActionElement{{Kind: "button", Label: ":white_check_mark: Approve"}}},
	})
	if want := `<h3>🚀 Deploy &lt;prod&gt;</h3><div class="buttons"><span class="btn">✅ Approve</span></div>`; got != want {
		t.Errorf("blocks\n got %s\nwant %s", got, want)
	}
}

// A /me message is italic, as in Slack's clients and the terminal.
func TestMeMessageIsItalic(t *testing.T) {
	got := testRenderer().message(core.MessageItem{TS: "1.0", UserName: "Owen", Text: "waves", Subtype: "me_message"}, false)
	if !strings.Contains(got, `<div class="body me"><p>waves</p></div>`) {
		t.Errorf("me_message: %s", got)
	}
}

// Every string a message carries reaches the page as text: the channel
// name in the header and the title, the author, the time and its title,
// reaction names, file names in a caption and a file chip, the names in
// mention chips, Block Kit alt text, titles and labels, and a legacy
// attachment's every field. A link goes only to a scheme linkscheme
// allows, so a javascript: URL is never a link.
func TestUntrustedStringsAreEscaped(t *testing.T) {
	const bad = `<img src=x onerror="alert(1)">'`
	const shown = "&lt;img src=x onerror=&#34;alert(1)&#34;&gt;&#39;"
	const js = "javascript:alert(1)"
	th := Thread{
		ChannelID: "C1", ThreadTS: "1.0",
		ChannelNames: map[string]string{"C1": bad},
		UserNames:    map[string]string{"U1": bad},
		UserGroups:   map[string]string{"S1": bad},
		Parent: core.MessageItem{
			TS: "1.0", UserName: bad, Timestamp: bad + " PM", DateStr: bad,
			Reactions: []core.ReactionItem{{Emoji: bad, Count: 1, HasReacted: true}},
			Attachments: []core.Attachment{
				{Kind: "image", Name: bad, FileID: "F1", Thumbs: []core.ThumbSpec{{URL: "https://files.slack.com/t.png", W: 720, H: 400}}},
				{Kind: "file", Name: bad, URL: js, Size: 2048},
			},
			Blocks: []blocks.Block{
				blocks.RichTextBlock{Elements: []slack.RichTextElement{&slack.RichTextSection{Elements: []slack.RichTextSectionElement{
					&slack.RichTextSectionLinkElement{URL: js, Text: bad},
					&slack.RichTextSectionUserElement{UserID: "U1"},
					&slack.RichTextSectionUserGroupElement{UsergroupID: "S1"},
					&slack.RichTextSectionChannelElement{ChannelID: "C1"},
				}}}},
				blocks.ImageBlock{URL: "https://example.com/i.png", Title: bad, Alt: bad},
				blocks.HeaderBlock{Text: bad},
				blocks.ActionsBlock{Elements: []blocks.ActionElement{{Kind: "button", Label: bad}}},
			},
			LegacyAttachments: []blocks.LegacyAttachment{{
				Pretext: bad, AuthorName: bad, Title: bad, TitleLink: js, Text: bad + " <@U1>",
				Fields: []blocks.LegacyField{{Title: bad, Value: bad}}, ImageURL: "https://example.com/a.png",
				Footer: bad, Actions: []blocks.LegacyAction{{Text: bad}},
			}},
		},
		Now: time.Unix(1, 0).UTC(),
	}
	got, _ := renderThread(th)
	got = renderHead(th) + got
	for _, raw := range []string{"<img src=x", `onerror="`, `href="javascript`, `href="` + js} {
		if strings.Contains(got, raw) {
			t.Errorf("the page holds %q:\n%s", raw, got)
		}
	}
	for _, piece := range []string{
		`data-title="Thread in #` + shown + `"`,
		`<span class="where">#` + shown + `</span>`,
		`<span class="chan">Thread from ` + shown + `</span>`,
		`<time class="time" title="Today at ` + shown + ` PM">`,
		`<span class="name">` + shown + `</span>`,
		`<figcaption>` + shown + `</figcaption>`,
		`<span class="fname">` + shown + `</span>`,
		`<span class="mention">@` + shown + `</span>`,
		`<button type="button" class="mention" data-user="U1">@` + shown + `</button>`,
		`<button type="button" class="mention" data-channel="C1" data-name="` + shown + `">#` + shown + `</button>`,
		`<button type="button" class="react mine" data-emoji="` + shown + `" title=":` + shown + `:" aria-pressed="true">`,
	} {
		if !strings.Contains(got, piece) {
			t.Errorf("the page lacks %s", piece)
		}
	}
	if n := strings.Count(got, `<span class="mention">@`+shown+`</span>`) + strings.Count(got, `<button type="button" class="mention" data-user="U1">@`+shown+`</button>`); n != 3 {
		t.Errorf("%d person and group mention chips hold the payload as text, want 3 (rich text person and group, mrkdwn person)", n)
	}
	if n := strings.Count(got, shown); n < 23 {
		t.Errorf("the payload shows as text %d times, want every field's:\n%s", n, got)
	}
}
