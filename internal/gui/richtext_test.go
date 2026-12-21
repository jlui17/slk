package gui

import (
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/threadcpu"
	"github.com/slack-go/slack"
)

func TestRichTextWalk(t *testing.T) {
	bold := &slack.RichTextSectionTextStyle{Bold: true}
	code := &slack.RichTextSectionTextStyle{Code: true}
	cases := []struct {
		name  string
		elems []slack.RichTextElement
		want  string
	}{
		{
			"styled runs, mention, link and emoji",
			[]slack.RichTextElement{&slack.RichTextSection{Elements: []slack.RichTextSectionElement{
				&slack.RichTextSectionTextElement{Text: "Fix ", Style: nil},
				&slack.RichTextSectionTextElement{Text: "this", Style: bold},
				&slack.RichTextSectionTextElement{Text: " in "},
				&slack.RichTextSectionTextElement{Text: "totals.ts", Style: code},
				&slack.RichTextSectionTextElement{Text: ", "},
				&slack.RichTextSectionUserElement{UserID: "U1"},
				&slack.RichTextSectionTextElement{Text: " "},
				&slack.RichTextSectionLinkElement{URL: "https://x.io", Text: "spec"},
				&slack.RichTextSectionTextElement{Text: " "},
				&slack.RichTextSectionEmojiElement{Name: "thumbsup", Unicode: "1f44d"},
				&slack.RichTextSectionTextElement{Text: "\n"},
			}}},
			`<p>Fix <strong>this</strong> in <code>totals.ts</code>, <button type="button" class="mention" data-user="U1">@Nadia Brandt</button> <a href="https://x.io" target="_blank" rel="noopener noreferrer">spec</a> 👍</p>`,
		},
		{
			"ordered list from an offset",
			[]slack.RichTextElement{&slack.RichTextList{Style: slack.RTEListOrdered, Offset: 2, Elements: []slack.RichTextElement{
				&slack.RichTextSection{Elements: []slack.RichTextSectionElement{&slack.RichTextSectionTextElement{Text: "three"}}},
				&slack.RichTextSection{Elements: []slack.RichTextSectionElement{&slack.RichTextSectionTextElement{Text: "four"}}},
			}}},
			`<ol class="indent0" start="3"><li><p>three</p></li><li><p>four</p></li></ol>`,
		},
		{
			"nested bullet list",
			[]slack.RichTextElement{&slack.RichTextList{Style: slack.RTEListBullet, Indent: 1, Elements: []slack.RichTextElement{
				&slack.RichTextSection{Elements: []slack.RichTextSectionElement{&slack.RichTextSectionChannelElement{ChannelID: "C1"}}},
			}}},
			`<ul class="indent1"><li><p><button type="button" class="mention" data-channel="C1" data-name="checkout-web">#checkout-web</button></p></li></ul>`,
		},
		{
			"quote",
			[]slack.RichTextElement{&slack.RichTextQuote{Elements: []slack.RichTextSectionElement{&slack.RichTextSectionTextElement{Text: "said <b>so</b>\nand more"}}}},
			`<blockquote>said &lt;b&gt;so&lt;/b&gt;<br>and more</blockquote>`,
		},
		{
			"preformatted keeps its text plain",
			[]slack.RichTextElement{&slack.RichTextPreformatted{Elements: []slack.RichTextSectionElement{
				&slack.RichTextSectionTextElement{Text: "if a < b {\n  go()\n}"},
				&slack.RichTextSectionLinkElement{URL: "https://x.io"},
			}}},
			`<div class="code"><pre><span class="l">if a &lt; b {</span><span class="l">  go()</span><span class="l">}https://x.io</span></pre></div>`,
		},
		{
			"usergroup by its handle",
			[]slack.RichTextElement{&slack.RichTextSection{Elements: []slack.RichTextSectionElement{
				&slack.RichTextSectionUserGroupElement{UsergroupID: "S2"},
				&slack.RichTextSectionTextElement{Text: " look"},
			}}},
			`<p><span class="mention">@design</span> look</p>`,
		},
		{
			"preformatted names its mentions",
			[]slack.RichTextElement{&slack.RichTextPreformatted{Elements: []slack.RichTextSectionElement{
				&slack.RichTextSectionUserElement{UserID: "U1"},
				&slack.RichTextSectionTextElement{Text: " "},
				&slack.RichTextSectionUserGroupElement{UsergroupID: "S2"},
				&slack.RichTextSectionTextElement{Text: " "},
				&slack.RichTextSectionBroadcastElement{Range: "channel"},
				&slack.RichTextSectionTextElement{Text: " "},
				&slack.RichTextSectionTeamElement{TeamID: "T1"},
			}}},
			`<div class="code"><pre><span class="l">@Nadia Brandt @design @channel @T1</span></pre></div>`,
		},
		{
			"team mention and a skin tone with no codepoints",
			[]slack.RichTextElement{&slack.RichTextSection{Elements: []slack.RichTextSectionElement{
				&slack.RichTextSectionTeamElement{TeamID: "T1"},
				&slack.RichTextSectionTextElement{Text: " "},
				&slack.RichTextSectionEmojiElement{Name: "thumbsup", SkinTone: 3},
			}}},
			`<p><span class="mention">@T1</span> 👍🏼</p>`,
		},
		{
			"unknown element shows its text",
			[]slack.RichTextElement{&slack.RichTextUnknown{Type: "rich_text_future", Raw: `{"type":"rich_text_future","elements":[{"type":"text","text":"still <here>"}]}`}},
			`<p>still &lt;here&gt;</p>`,
		},
		{
			"unknown inline element: a link mention, and plain text",
			[]slack.RichTextElement{&slack.RichTextSection{Elements: []slack.RichTextSectionElement{
				&slack.RichTextSectionUnknownElement{Type: "message_mention", Raw: `{"type":"message_mention","url":"https://slack.com/archives/C1/p1","text":"a message"}`},
				&slack.RichTextSectionTextElement{Text: " "},
				&slack.RichTextSectionUnknownElement{Type: "future", Raw: `{"type":"future","text":"words"}`},
			}}},
			`<p><a href="https://slack.com/archives/C1/p1" target="_blank" rel="noopener noreferrer">a message</a> words</p>`,
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := testRenderer().richText(c.elems); got != c.want {
				t.Errorf("richText\n got %s\nwant %s", got, c.want)
			}
		})
	}
}

// Lists nested in lists render in time proportional to their depth: each
// level writes into one builder rather than copying what it holds.
func TestDeeplyNestedListsRenderFast(t *testing.T) {
	const depth, bound = 5000, 40 * time.Millisecond
	var el slack.RichTextElement = &slack.RichTextSection{Elements: []slack.RichTextSectionElement{&slack.RichTextSectionTextElement{Text: "deep"}}}
	for range depth {
		el = &slack.RichTextList{Style: slack.RTEListBullet, Elements: []slack.RichTextElement{el}}
	}
	var out string
	took := threadcpu.Of(func() { out = testRenderer().richText([]slack.RichTextElement{el}) })
	t.Logf("depth %d: %v of CPU, %d bytes", depth, took, len(out))
	if took > bound || strings.Count(out, "<ul") != depth {
		t.Errorf("depth %d took %v of CPU (want under %v) and drew %d lists", depth, took, bound, strings.Count(out, "<ul"))
	}
}

// A list's indent class stays within the levels the stylesheet draws,
// zero to six, whatever indent Slack sends.
func TestListIndentStaysInRange(t *testing.T) {
	for indent, want := range map[int]string{-3: "indent0", 0: "indent0", 2: "indent2", 9: "indent6"} {
		got := testRenderer().richText([]slack.RichTextElement{&slack.RichTextList{Style: slack.RTEListBullet, Indent: indent, Elements: []slack.RichTextElement{
			&slack.RichTextSection{Elements: []slack.RichTextSectionElement{&slack.RichTextSectionTextElement{Text: "x"}}},
		}}})
		if !strings.HasPrefix(got, `<ul class="`+want+`">`) {
			t.Errorf("indent %d: %s, want class %s", indent, got, want)
		}
	}
}
