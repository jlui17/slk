package gui

import (
	"testing"

	"github.com/slack-go/slack"
)

// A link keeps the link's colour and underline wherever it sits: the
// link is the innermost mark, so the bold, italic or strike around it
// does not recolour it.
func TestLinkIsTheInnermostMark(t *testing.T) {
	const a = `<a href="https://docs.example" target="_blank" rel="noopener noreferrer">the spec</a>`
	link := func(s *slack.RichTextSectionTextStyle) []slack.RichTextElement {
		return []slack.RichTextElement{&slack.RichTextSection{Elements: []slack.RichTextSectionElement{
			&slack.RichTextSectionLinkElement{URL: "https://docs.example", Text: "the spec", Style: s},
		}}}
	}
	rich := []struct {
		name  string
		elems []slack.RichTextElement
		want  string
	}{
		{"bold", link(&slack.RichTextSectionTextStyle{Bold: true}), `<p><strong>` + a + `</strong></p>`},
		{"italic", link(&slack.RichTextSectionTextStyle{Italic: true}), `<p><em>` + a + `</em></p>`},
		{"strike", link(&slack.RichTextSectionTextStyle{Strike: true}), `<p><del>` + a + `</del></p>`},
		{"bold italic", link(&slack.RichTextSectionTextStyle{Bold: true, Italic: true}), `<p><strong><em>` + a + `</em></strong></p>`},
		{"quote", []slack.RichTextElement{&slack.RichTextQuote{Elements: []slack.RichTextSectionElement{
			&slack.RichTextSectionLinkElement{URL: "https://docs.example", Text: "the spec", Style: &slack.RichTextSectionTextStyle{Bold: true}},
		}}}, `<blockquote><strong>` + a + `</strong></blockquote>`},
	}
	for _, c := range rich {
		if got := testRenderer().richText(c.elems); got != c.want {
			t.Errorf("rich text, %s:\n got %s\nwant %s", c.name, got, c.want)
		}
	}
	mrkdwn := []struct{ name, in, want string }{
		{"bold", "*<https://docs.example|the spec>*", `<p><strong>` + a + `</strong></p>`},
		{"italic", "_<https://docs.example|the spec>_", `<p><em>` + a + `</em></p>`},
		{"strike", "~<https://docs.example|the spec>~", `<p><del>` + a + `</del></p>`},
		{"quote", "&gt; *<https://docs.example|the spec>*", `<blockquote><strong>` + a + `</strong></blockquote>`},
	}
	for _, c := range mrkdwn {
		if got := testRenderer().mrkdwn(c.in); got != c.want {
			t.Errorf("mrkdwn, %s:\n got %s\nwant %s", c.name, got, c.want)
		}
	}
}
