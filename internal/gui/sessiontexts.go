package gui

import (
	"slices"

	"github.com/gammons/slk/internal/markdownhtml"
)

// The session part keeps its texts' HTML from one draw to the next
// (docs/fork.md, "The session panel renders a text once"): a draw
// renders the Markdown of a text the last draw did not show and takes
// every other from it. While a reply comes, that is the one text that
// grows.

// sessionMarkdown renders a text's Markdown; a test counts its calls.
var sessionMarkdown = markdownhtml.RenderInTime

// sessionTexts is the HTML of the texts the session part showed at its
// last draw, by the text: a text's HTML is made from the text and from
// nothing else, but for the time its highlighting had, and a render
// that ran out of that time is not kept.
type sessionTexts map[string]string

// rendered is items with the HTML of each text, from the last draw where
// that showed the same text. It keeps the texts of this draw and no
// other, so it holds no more than the part's own HTML does.
func (c *sessionTexts) rendered(items []SessionItem) []SessionItem {
	items = slices.Clone(items)
	shown := sessionTexts{}
	for i, it := range items {
		if it.Kind != SessionItemText {
			continue
		}
		html, keep := shown[it.Text]
		if !keep {
			html, keep = (*c)[it.Text]
		}
		if !keep {
			html, keep = sessionMarkdown(it.Text) // not one that ran out of time
		}
		if keep {
			shown[it.Text] = html
		}
		items[i].html = &html
	}
	*c = shown
	return items
}

// markdown is a text's Markdown as HTML: the store's (rendered), or with
// none the text rendered here.
func (it SessionItem) markdown() string {
	if it.html != nil {
		return *it.html
	}
	html, _ := sessionMarkdown(it.Text)
	return html
}
