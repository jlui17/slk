package messages

import (
	"slices"
	"strings"

	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// textAndBlockLinks returns the links of msg's text and blocks that
// MessageLinks offers to o and O, one per URL: the links of the text,
// then the links of the blocks, in reading order. The body's rich_text
// block gives the links of the text what the text does not carry, their
// list item and their link text, and adds the links a bot's short text
// fallback leaves out. Cards and files are not read here; MessageLinks
// adds a shared message's permalink after these.
func textAndBlockLinks(msg MessageItem) []Link {
	var links []Link
	at := map[string]int{}
	body, below := blockLinks(msg.Blocks)
	// The text's links only when the host draws it: blocks that carry
	// the body hide the notification-fallback text.
	var text []Link
	if !BlocksCarryBody(msg) {
		text = ExtractLinks(MessageTextSource(msg))
	}
	for _, l := range slices.Concat(text, body, below) {
		if i, ok := at[linkKey(l.URL)]; ok {
			links[i].learn(l)
			continue
		}
		at[linkKey(l.URL)] = len(links)
		links = append(links, l)
	}
	return links
}

// linkKey is the URL as the dedup compares it: the message text spells
// an & in a URL as &amp;, a rich_text link element as &.
func linkKey(url string) string { return strings.ReplaceAll(url, "&amp;", "&") }

// learn gives a link that was collected before another copy of it what
// that copy knows and it lacks: its Context and its link text. The link
// keeps its first place.
func (l *Link) learn(again Link) {
	if l.Context == "" {
		l.Context = again.Context
	}
	if l.Label == "" {
		l.Label = again.Label
	}
}

// blockLinks returns the links of the rich_text block the host draws as
// the body, and of the blocks RenderMessageBlocks draws below it. A link
// carries what it sits with as its Context, as mrkdwn, for the app to
// name the row with the names only it can resolve: the first cell of a
// table row, a list item without its links. A link button is a link
// named by its text.
func blockLinks(blocks []blockkit.Block) (body, below []Link) {
	bodyAt, _ := blockkit.MessageBodyBlock(blocks)
	for i, b := range blocks {
		if i == bodyAt {
			body = append(body, linksOfBlock(b)...)
		} else {
			below = append(below, linksOfBlock(b)...)
		}
	}
	return body, below
}

// linksOfBlock returns the links of one block, in reading order: a
// container's are its title's, its subtitle's and those of each block
// it holds, shut or open.
func linksOfBlock(b blockkit.Block) []Link {
	var links []Link
	switch v := b.(type) {
	case blockkit.RichTextBlock:
		for _, l := range blockkit.RichTextLinks(v) {
			links = append(links, Link{URL: l.URL, Label: l.Text, Context: l.ListItem})
		}
	case blockkit.SectionBlock:
		links = append(links, ExtractLinks(v.Text)...)
		for _, f := range v.Fields {
			links = append(links, ExtractLinks(f)...)
		}
		if acc, ok := v.Accessory.(blockkit.LabelAccessory); ok && acc.URL != "" {
			links = append(links, Link{URL: acc.URL, Label: acc.Label})
		}
	case blockkit.ActionsBlock:
		for _, e := range v.Elements {
			if e.URL != "" {
				links = append(links, Link{URL: e.URL, Label: e.Label})
			}
		}
	case blockkit.ContextBlock:
		for _, e := range v.Elements {
			links = append(links, ExtractLinks(e.Text)...)
		}
	case blockkit.PlanBlock:
		for _, t := range v.Tasks {
			links = append(links, taskCardLinks(t)...)
		}
	case blockkit.TaskCardBlock:
		links = append(links, taskCardLinks(v)...)
	case blockkit.TableBlock:
		for _, row := range v.Rows {
			for c, cell := range row {
				for _, l := range ExtractLinks(cell) {
					if c > 0 {
						l.Context = row[0]
					}
					links = append(links, l)
				}
			}
		}
	case blockkit.ContainerBlock:
		links = append(links, linksOfBlock(v.RichTitle)...)
		if v.SubtitleMrkdwn {
			links = append(links, ExtractLinks(v.Subtitle)...)
		}
		for _, child := range v.Children {
			links = append(links, linksOfBlock(child)...)
		}
	}
	return links
}

// taskCardLinks returns the links of a task's details, then its output,
// then its sources.
func taskCardLinks(t blockkit.TaskCardBlock) []Link {
	var links []Link
	for _, rt := range []blockkit.RichTextBlock{t.Details, t.Output} {
		for _, l := range blockkit.RichTextLinks(rt) {
			links = append(links, Link{URL: l.URL, Label: l.Text, Context: l.ListItem})
		}
	}
	for _, s := range t.Sources {
		links = append(links, Link{URL: s.URL, Label: s.Text})
	}
	return links
}

// InteractHint is the line drawn under a message's interactive Block
// Kit elements. When every one of them is a link button, o opens them,
// so the hint says that, though upstream's b also presses them; a
// control in a card is never one o offers. Otherwise it is upstream's
// InteractiveHint: b presses a button (an ephemeral's legacy ones, or a
// bot's Block Kit ones), anything else needs Slack.
func InteractHint(msg MessageItem) string {
	all, links := controls(blocks.All(msg.Blocks))
	for _, a := range msg.LegacyAttachments {
		n, _ := controls(blocks.All(a.Blocks))
		all += n
	}
	if all > 0 && all == links && !(msg.Ephemeral && HasButtonActions(msg)) {
		return "o to open"
	}
	return InteractiveHint(msg)
}

// controls counts the controls bs draw, a section's non-image
// accessory or an actions block's element, and the link buttons among
// them.
func controls(bs []blockkit.Block) (all, links int) {
	count := func(kind, url string) {
		all++
		if kind == "button" && url != "" {
			links++
		}
	}
	for _, b := range bs {
		switch v := b.(type) {
		case blockkit.SectionBlock:
			if acc, ok := v.Accessory.(blockkit.LabelAccessory); ok {
				count(acc.Kind, acc.URL)
			}
		case blockkit.ActionsBlock:
			for _, e := range v.Elements {
				count(e.Kind, e.URL)
			}
		}
	}
	return all, links
}
