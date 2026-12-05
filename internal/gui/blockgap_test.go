package gui

import (
	"testing"

	"github.com/slack-go/slack"
)

func textSection(texts ...string) *slack.RichTextSection {
	s := &slack.RichTextSection{}
	for _, t := range texts {
		s.Elements = append(s.Elements, &slack.RichTextSectionTextElement{Text: t})
	}
	return s
}

// A text section after a list, a quote or a code block drops the line
// breaks Slack starts it with, so the blocks sit one gap apart; line
// breaks inside preformatted text, or after another section, stay.
func TestTextAfterABlockDropsItsLeadingLineBreaks(t *testing.T) {
	list := &slack.RichTextList{Style: slack.RTEListBullet, Elements: []slack.RichTextElement{textSection("one")}}
	quote := &slack.RichTextQuote{Elements: []slack.RichTextSectionElement{&slack.RichTextSectionTextElement{Text: "said"}}}
	code := &slack.RichTextPreformatted{Elements: []slack.RichTextSectionElement{&slack.RichTextSectionTextElement{Text: "\n\nx := 1"}}}
	cases := []struct {
		name  string
		elems []slack.RichTextElement
		want  string
	}{
		{"after a list", []slack.RichTextElement{list, textSection("\n\nThen more")},
			`<ul class="indent0"><li><p>one</p></li></ul><p>Then more</p>`},
		{"across text runs", []slack.RichTextElement{list, textSection("\n", "\nNext")},
			`<ul class="indent0"><li><p>one</p></li></ul><p>Next</p>`},
		{"a section of line breaks only", []slack.RichTextElement{list, textSection("\n"), textSection("Next")},
			`<ul class="indent0"><li><p>one</p></li></ul><p>Next</p>`},
		{"after a section of line breaks only, after a list", []slack.RichTextElement{list, textSection("\n"), textSection("\nNext")},
			`<ul class="indent0"><li><p>one</p></li></ul><p>Next</p>`},
		{"after a quote", []slack.RichTextElement{quote, textSection("\nNext")},
			`<blockquote>said</blockquote><p>Next</p>`},
		{"after a code block, whose own line breaks stay", []slack.RichTextElement{code, textSection("\nNext")},
			`<div class="code"><pre><span class="l"><br></span><span class="l"><br></span><span class="l">x := 1</span></pre></div><p>Next</p>`},
		{"after a section", []slack.RichTextElement{textSection("First"), textSection("\nNext")},
			`<p>First</p><p><br>Next</p>`},
	}
	for _, c := range cases {
		if got := testRenderer().richText(c.elems); got != c.want {
			t.Errorf("%s:\n got %s\nwant %s", c.name, got, c.want)
		}
	}
}
