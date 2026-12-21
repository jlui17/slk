package gui

import (
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/threadcpu"
)

func testRenderer() *renderer {
	return &renderer{
		t: Thread{
			UserNames:    map[string]string{"U1": "Nadia Brandt"},
			ChannelNames: map[string]string{"C1": "checkout-web"},
			UserGroups:   map[string]string{"S2": "design"},
			EmojiCustoms: map[string]string{"partyparrot": "https://emoji.slack-edge.com/T1/partyparrot/abc.gif"},
		},
		images: map[string]imageRef{},
	}
}

func TestMrkdwnFormats(t *testing.T) {
	cases := []struct{ name, in, want string }{
		{"bold", "a *bold* word", "<p>a <strong>bold</strong> word</p>"},
		{"italic", "an _italic_ word", "<p>an <em>italic</em> word</p>"},
		{"strike", "a ~gone~ word", "<p>a <del>gone</del> word</p>"},
		{"nested", "*_both_*", "<p><strong><em>both</em></strong></p>"},
		{"nested the other way", "_*both*_", "<p><em><strong>both</strong></em></p>"},
		{"beside punctuation outside ASCII", "\u201c*quoted*\u201d \u2014*dash*\u2014", "<p>\u201c<strong>quoted</strong>\u201d \u2014<strong>dash</strong>\u2014</p>"},
		{"first closer before a letter stays", "*a*b c*", "<p>*a*b c*</p>"},
		{"adjacent", "*a* *b*", "<p><strong>a</strong> <strong>b</strong></p>"},
		{"inside a word stays", "snake_case_name and 2*3*4", "<p>snake_case_name and 2*3*4</p>"},
		{"spaced stars stay", "5 * 3 * 2", "<p>5 * 3 * 2</p>"},
		{"inline code is not formatted", "run `go *test*` now", "<p>run <code>go *test*</code> now</p>"},
		{"code block", "before\n```\nfunc main() {}\n```\nafter", `<p>before</p><div class="code"><pre><span class="l">func main() {}</span></pre></div><p>after</p>`},
		{"quote", "&gt; quoted\n&gt; again\nplain", "<blockquote>quoted<br>again</blockquote><p>plain</p>"},
		{"quote to the end", "before\n&gt;&gt;&gt; first\nsecond\n\nthird", "<p>before</p><blockquote>first<br>second<br><br>third</blockquote>"},
		{"one quote level", "&gt;&gt; nested\n&gt; outer", "<blockquote>&gt; nested<br>outer</blockquote>"},
		{"quote with no space", "&gt;quoted", "<blockquote>quoted</blockquote>"},
		{"lines", "one\ntwo", "<p>one<br>two</p>"},
		{"link with label", "see <https://example.com/a?b=1&amp;c=2|the docs>", `<p>see <a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">the docs</a></p>`},
		{"bare link", "<https://example.com>", `<p><a class="bare-url" href="https://example.com" target="_blank" rel="noopener noreferrer">https://example.com</a></p>`},
		{"mailto", "<mailto:a@b.co|a@b.co>", `<p><a href="mailto:a@b.co" target="_blank" rel="noopener noreferrer">a@b.co</a></p>`},
		{"bold link", "*<https://x.io|x>*", `<p><strong><a href="https://x.io" target="_blank" rel="noopener noreferrer">x</a></strong></p>`},
		{"user mention", "hi <@U1>", `<p>hi <button type="button" class="mention" data-user="U1">@Nadia Brandt</button></p>`},
		{"unknown user", "hi <@U9>", `<p>hi <button type="button" class="mention" data-user="U9">@U9</button></p>`},
		{"channel from map", "in <#C1>", `<p>in <button type="button" class="mention" data-channel="C1" data-name="checkout-web">#checkout-web</button></p>`},
		{"channel label wins", "in <#C2|general>", `<p>in <button type="button" class="mention" data-channel="C2" data-name="">#general</button></p>`},
		{"channel id is escaped", `in <#C3" onclick="x>`, `<p>in <button type="button" class="mention" data-channel="C3&#34; onclick=&#34;x" data-name="">#C3&#34; onclick=&#34;x</button></p>`},
		{"broadcast", "<!here> look", `<p><span class="mention">@here</span> look</p>`},
		{"usergroup", "<!subteam^S1|@oncall> help", `<p><span class="mention">@oncall</span> help</p>`},
		{"usergroup by its handle", "<!subteam^S2> look", `<p><span class="mention">@design</span> look</p>`},
		{"usergroup slk does not know", "<!subteam^S9> look", `<p><span class="mention">@group</span> look</p>`},
		{"emoji", "ship it :rocket:", "<p>ship it 🚀</p>"},
		{"skin tone", ":+1::skin-tone-3:", "<p>👍🏼</p>"},
		{"unknown emoji stays", "time 10:30:45 :notanemoji:", "<p>time 10:30:45 :notanemoji:</p>"},
		{"custom emoji", ":partyparrot:", `<p><img class="emoji" src="img/` + urlKey("https://emoji.slack-edge.com/T1/partyparrot/abc.gif") + `" alt=":partyparrot:"></p>`},
		{"entities", "a &lt; b &amp;&amp; c &gt; d", "<p>a &lt; b &amp;&amp; c &gt; d</p>"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := testRenderer().mrkdwn(c.in); got != c.want {
				t.Errorf("mrkdwn(%q)\n got %s\nwant %s", c.in, got, c.want)
			}
		})
	}
}

// Message text is untrusted: whatever it holds reaches the page as text,
// never as markup, a script, or a link to a script.
func TestMrkdwnEscapesUntrustedText(t *testing.T) {
	cases := []struct{ name, in, want string }{
		// Slack sends a typed tag with its brackets as entities.
		{"typed script", "&lt;script&gt;alert(1)&lt;/script&gt;", "<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>"},
		// A raw angle form is one of Slack's tokens; an unknown one shows
		// its text.
		{"raw script", "<script>alert(1)</script>", "<p>scriptalert(1)/script</p>"},
		{"raw img", `<img src=x onerror="alert(1)">`, "<p>img src=x onerror=&#34;alert(1)&#34;</p>"},
		{"javascript link", "<javascript:alert(1)|click>", "<p>click</p>"},
		{"quote in a link", `<https://x.io/"onmouseover="alert(1)|x>`, `<p><a href="https://x.io/&#34;onmouseover=&#34;alert(1)" target="_blank" rel="noopener noreferrer">x</a></p>`},
		{"tag in a label", "<https://x.io|&lt;b&gt;hi&lt;/b&gt;>", `<p><a href="https://x.io" target="_blank" rel="noopener noreferrer">&lt;b&gt;hi&lt;/b&gt;</a></p>`},
		{"tag in code", "`&lt;script&gt;`", "<p><code>&lt;script&gt;</code></p>"},
		{"tag in a code block", "```&lt;script&gt;alert(1)&lt;/script&gt;```", `<div class="code"><pre><span class="l">&lt;script&gt;alert(1)&lt;/script&gt;</span></pre></div>`},
		{"name with a tag", "<@U666>", `<p><button type="button" class="mention" data-user="U666">@&lt;script&gt;</button></p>`},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			r := testRenderer()
			r.t.UserNames["U666"] = "<script>"
			got := r.mrkdwn(c.in)
			if got != c.want {
				t.Errorf("mrkdwn(%q)\n got %s\nwant %s", c.in, got, c.want)
			}
			if strings.Contains(got, "<script") || strings.Contains(got, "<img src=x") {
				t.Errorf("mrkdwn(%q) = %s, holds a live tag", c.in, got)
			}
		})
	}
}

// A code block is one span per line, an empty line too, so a long line
// wraps under itself; its text is one colour, a diff's too.
func TestCodeBlockIsOneSpanPerLine(t *testing.T) {
	got := codeBlock("@@ -1,2 +1,2 @@\n-old line\n\n+new line")
	want := `<div class="code"><pre><span class="l">@@ -1,2 +1,2 @@</span><span class="l">-old line</span><span class="l"><br></span><span class="l">+new line</span></pre></div>`
	if got != want {
		t.Errorf("code block\n got %s\nwant %s", got, want)
	}
}

// Message text can never be read as one of inline's held-piece markers:
// a NUL in the text is dropped, so it neither indexes past the pieces
// nor repeats one.
func TestMrkdwnTextCannotForgeAHeldPiece(t *testing.T) {
	cases := []struct{ in, want string }{
		{"hi \x007\x00", "<p>hi 7</p>"},
		{"\x000\x00 and <@U1>", `<p>0 and <button type="button" class="mention" data-user="U1">@Nadia Brandt</button></p>`},
		{"\x0099999999999999999999\x00", "<p>99999999999999999999</p>"},
	}
	for _, c := range cases {
		if got := testRenderer().mrkdwn(c.in); got != c.want {
			t.Errorf("mrkdwn(%q) = %q, want %q", c.in, got, c.want)
		}
	}
}

// Message text a bot or a webhook sends must not stall slk: Store.Set
// renders on the UI goroutine. Each case is a worst case for one pass,
// 40,000 characters, and renders in time proportional to its length.
func TestMrkdwnWorstCasesRenderFast(t *testing.T) {
	const bound = 40 * time.Millisecond
	cases := []struct{ name, unit string }{
		{"quote markers", "&gt;"},
		{"emphasis markers each after a zero-width space", "*​"},
		{"unclosed angle forms", "<a"},
	}
	for _, c := range cases {
		in := strings.Repeat(c.unit, 40000/len([]rune(c.unit))) + "x"
		took := threadcpu.Of(func() { testRenderer().mrkdwn(in) })
		t.Logf("%s: %v of CPU", c.name, took)
		if took > bound {
			t.Errorf("%s: %d characters took %v of CPU, want under %v", c.name, len([]rune(in)), took, bound)
		}
	}
}
