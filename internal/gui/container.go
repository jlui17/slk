package gui

import (
	"strings"

	"github.com/gammons/slk/internal/core/blocks"
)

// container is a container block, drawn as Slack draws one: a frame
// with a header (the icon, the title, the subtitle under it) over the
// blocks it holds, each drawn as it is anywhere in a message. Its
// classes say how wide Slack asked for it (narrow, wide or full; none
// is the standard width), whether a line stands under its header
// (divided), whether the reader can fold it (folds) and whether it
// starts shut (shut). The fold is the page's own (plans.js): what a
// shut one holds is in the page and hidden. Only a message's own
// container folds (r.marking), as only its buttons are pressed: one in
// an app's Home or in a legacy attachment's card is drawn open, as the
// terminal draws it there.
//
// The classes are this file's words, never the block's. The message's
// edited mark never stands inside a container, which may be shut.
func (r *renderer) container(c blocks.ContainerBlock) string {
	class := "cb"
	switch c.Width {
	case "narrow", "wide", "full":
		class += " " + c.Width
	}
	if c.HeaderDivider {
		class += " divided"
	}
	if c.Collapsible && r.marking {
		class += " folds"
		if c.StartsCollapsed {
			class += " shut"
		}
	}
	var b strings.Builder
	b.WriteString(`<div class="` + class + `"><div class="cb-head">`)
	b.WriteString(r.blockImage(c.IconURL, c.IconAlt, "cb-icon"))
	b.WriteString(`<div class="cb-titles"><div class="cb-title">`)
	if len(c.RichTitle.Elements) > 0 {
		b.WriteString(r.richText(c.RichTitle.Elements))
	} else {
		b.WriteString(r.plainText(c.Title))
	}
	b.WriteString(`</div>`)
	if c.Subtitle != "" {
		b.WriteString(`<div class="cb-sub">`)
		if c.SubtitleMrkdwn {
			b.WriteString(r.mrkdwn(c.Subtitle))
		} else {
			b.WriteString(r.plainText(c.Subtitle))
		}
		b.WriteString(`</div>`)
	}
	b.WriteString(`</div></div><div class="cb-body">`)
	b.WriteString(strings.ReplaceAll(r.blocks(c.Children), editedSpot, ""))
	b.WriteString(`</div></div>`)
	return b.String()
}
