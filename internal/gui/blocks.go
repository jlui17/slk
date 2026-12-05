package gui

import (
	"fmt"
	"strings"

	"github.com/gammons/slk/internal/core/blocks"
)

// blocksCarryBody reports whether bs draw the message's body, so its Text
// (Slack's fallback for them) is not drawn too. A block slk does not know
// carries nothing, and a divider has no text.
func blocksCarryBody(bs []blocks.Block) bool {
	for _, b := range bs {
		switch v := b.(type) {
		case blocks.UnknownBlock, blocks.DividerBlock:
		case blocks.RichTextBlock:
			if len(v.Elements) > 0 {
				return true
			}
		default:
			return true
		}
	}
	return false
}

// blocks renders Block Kit blocks. Buttons and menus draw as inert labels;
// a block kind with no arm draws its kind's name, and the message's Text
// is drawn above it (blocksCarryBody).
func (r *renderer) blocks(bs []blocks.Block) string {
	var b strings.Builder
	for _, bl := range bs {
		switch v := bl.(type) {
		case blocks.RichTextBlock:
			if len(v.Elements) > 0 {
				b.WriteString(r.endOfText(r.richText(v.Elements)))
			}
		case blocks.SectionBlock:
			b.WriteString(`<div class="bk">`)
			if v.Text != "" {
				b.WriteString(r.endOfText(r.mrkdwn(v.Text)))
			}
			if len(v.Fields) > 0 {
				b.WriteString(`<div class="fields">`)
				for _, f := range v.Fields {
					b.WriteString(`<div>` + r.mrkdwn(f) + `</div>`)
				}
				b.WriteString(`</div>`)
			}
			switch a := v.Accessory.(type) {
			case blocks.ImageAccessory:
				b.WriteString(r.blockImage(a.URL, a.AltText, "thumb"))
			case blocks.LabelAccessory:
				b.WriteString(`<div class="buttons">` + button(r.plainText(a.Label)) + `</div>`)
			}
			b.WriteString(`</div>`)
		case blocks.HeaderBlock:
			b.WriteString(`<h3>` + r.plainText(v.Text) + `</h3>`)
		case blocks.ContextBlock:
			b.WriteString(`<div class="context">`)
			for _, e := range v.Elements {
				if e.ImageURL != "" {
					b.WriteString(r.blockImage(e.ImageURL, e.AltText, "inline"))
				} else {
					b.WriteString(`<div>` + r.mrkdwn(e.Text) + `</div>`)
				}
			}
			b.WriteString(`</div>`)
		case blocks.DividerBlock:
			b.WriteString(`<hr>`)
		case blocks.ImageBlock:
			if img := r.blockImage(v.URL, v.Alt, ""); img != "" {
				b.WriteString(shot(img, esc(v.Title)))
			}
		case blocks.ActionsBlock:
			b.WriteString(`<div class="buttons">`)
			for _, e := range v.Elements {
				b.WriteString(button(r.plainText(e.Label)))
			}
			b.WriteString(`</div>`)
		case blocks.TableBlock:
			b.WriteString(`<table>`)
			for i, row := range v.Rows {
				cell := "td"
				if i == 0 {
					cell = "th"
				}
				b.WriteString(`<tr>`)
				for _, c := range row {
					b.WriteString(`<` + cell + `>` + r.mrkdwn(c) + `</` + cell + `>`)
				}
				b.WriteString(`</tr>`)
			}
			b.WriteString(`</table>`)
		case blocks.PlanBlock:
			b.WriteString(`<div class="plan"><h3>` + esc(v.Title) + `</h3>`)
			for _, t := range v.Tasks {
				b.WriteString(r.task(t))
			}
			b.WriteString(`</div>`)
		case blocks.TaskCardBlock:
			b.WriteString(`<div class="plan">` + r.task(v) + `</div>`)
		case blocks.InputBlock:
			value := v.Value
			if value == "" {
				value = v.Placeholder
			}
			fmt.Fprintf(&b, `<div class="bk"><b>%s</b><div class="input">%s</div>`, esc(v.Label), esc(value))
			if v.Hint != "" {
				b.WriteString(`<div class="caption">` + esc(v.Hint) + `</div>`)
			}
			b.WriteString(`</div>`)
		case blocks.UnknownBlock:
			// context_actions holds only feedback controls, which a
			// read-only page has no use for.
			if v.Type != "context_actions" {
				b.WriteString(noDraw(esc(v.Type) + ` block: open in Slack to see it`))
			}
		default:
			b.WriteString(noDraw(esc(blocks.TypeName(bl)) + ` block: open in Slack to see it`))
		}
	}
	return b.String()
}

// task is one task of a plan: its status as a word, its title, details,
// output and sources.
func (r *renderer) task(t blocks.TaskCardBlock) string {
	var b strings.Builder
	b.WriteString(`<div class="task">`)
	if t.Status != "" {
		b.WriteString(`<span class="tag">` + esc(strings.ReplaceAll(t.Status, "_", " ")) + `</span> `)
	}
	b.WriteString(`<b>` + esc(t.Title) + `</b>`)
	b.WriteString(r.richText(t.Details.Elements))
	b.WriteString(r.richText(t.Output.Elements))
	for _, s := range t.Sources {
		label := s.Text
		if label == "" {
			label = s.URL
		}
		b.WriteString(`<div class="caption">` + link(s.URL, esc(label)) + `</div>`)
	}
	b.WriteString(`</div>`)
	return b.String()
}

// button is a Block Kit button or menu, drawn and not pressable.
func button(labelHTML string) string {
	return `<span class="btn">` + labelHTML + `</span>`
}

// blockImage is an image a message's sender chose by URL; class sizes
// it, and an image with no class is one in a frame (shot).
func (r *renderer) blockImage(url, alt, class string) string {
	if url == "" {
		return ""
	}
	id := r.image(imageRef{Key: urlKey(url), URL: url, Gated: true})
	if class != "" {
		class = ` class="` + class + `"`
	}
	return `<img` + class + ` src="img/` + id + `" alt="` + esc(alt) + `" loading="lazy">`
}

// legacyAttachment is one entry of a message's legacy attachments: an
// unfurl, a bot card or a forwarded message, under a bar.
func (r *renderer) legacyAttachment(la blocks.LegacyAttachment) string {
	var b strings.Builder
	if la.Pretext != "" {
		b.WriteString(r.mrkdwn(la.Pretext))
	}
	b.WriteString(`<div class="att">`)
	if la.AuthorName != "" {
		b.WriteString(`<div class="caption">` + esc(la.AuthorName) + `</div>`)
	}
	if la.Title != "" {
		b.WriteString(`<b>` + link(la.TitleLink, esc(la.Title)) + `</b>`)
	}
	if la.Text != "" {
		b.WriteString(r.mrkdwn(la.Text))
	}
	if len(la.Fields) > 0 {
		b.WriteString(`<div class="fields">`)
		for _, f := range la.Fields {
			b.WriteString(`<div><b>` + esc(f.Title) + `</b>` + r.mrkdwn(f.Value) + `</div>`)
		}
		b.WriteString(`</div>`)
	}
	if img := r.blockImage(la.ImageURL, la.Title, ""); img != "" {
		b.WriteString(shot(img, ""))
	}
	b.WriteString(r.blocks(la.Blocks))
	if len(la.Actions) > 0 {
		b.WriteString(`<div class="buttons">`)
		for _, a := range la.Actions {
			b.WriteString(button(r.plainText(a.Text)))
		}
		b.WriteString(`</div>`)
	}
	if la.Footer != "" {
		b.WriteString(`<div class="caption">` + r.mrkdwn(la.Footer) + `</div>`)
	}
	b.WriteString(`</div>`)
	return b.String()
}
