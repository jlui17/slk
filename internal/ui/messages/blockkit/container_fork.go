package blockkit

import (
	"strings"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"
	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/ui/styles"
)

// containerDepthMost is how deep containers nest. Slack lets a container
// hold another only through a layout block, two levels at most; an app
// chooses its blocks all the same, and what walks them goes one call
// down for each level.
const containerDepthMost = 4

// parseContainerBlock keeps of a container only what Slack draws: a
// start state on one that folds, a header divider on one that does not,
// and one of Slack's four widths. A container nested past
// containerDepthMost is a block slk does not draw, with what it holds.
func parseContainerBlock(c *slack.ContainerBlock, depth int) Block {
	if depth > containerDepthMost {
		return UnknownBlock{Type: string(c.BlockType())}
	}
	out := ContainerBlock{
		BlockID:         c.BlockID,
		Title:           textOf(c.Title),
		Subtitle:        textOf(c.Subtitle),
		SubtitleMrkdwn:  c.Subtitle != nil && c.Subtitle.Type == slack.MarkdownType,
		Width:           string(slack.ContainerWidthStandard),
		Collapsible:     c.IsCollapsible,
		StartsCollapsed: c.IsCollapsible && c.DefaultCollapsed,
		HeaderDivider:   c.HasHeaderDivider && !c.IsCollapsible,
	}
	for _, b := range c.ChildBlocks.BlockSet {
		if inner, ok := b.(*slack.ContainerBlock); ok {
			out.Children = append(out.Children, parseContainerBlock(inner, depth+1))
		} else {
			out.Children = append(out.Children, parseOne(b))
		}
	}
	if c.RichTextTitle != nil {
		out.RichTitle = RichTextBlock{Elements: c.RichTextTitle.Elements}
	}
	if c.Icon != nil {
		if c.Icon.ImageURL != nil {
			out.IconURL = *c.Icon.ImageURL
		}
		out.IconAlt = c.Icon.AltText
	}
	switch c.Width {
	case slack.ContainerWidthNarrow, slack.ContainerWidthWide, slack.ContainerWidthFull:
		out.Width = string(c.Width)
	}
	return out
}

// Slack's widths for a container, in cells: the 320, 480 and 640 px its
// own pages draw one at, at 8 px a cell. A full one takes the width the
// pane gives, and so does any the pane is narrower than.
const (
	containerNarrowCols   = 40
	containerStandardCols = 60
	containerWideCols     = 80
)

func containerCols(c ContainerBlock, width int) int {
	switch c.Width {
	case string(slack.ContainerWidthNarrow):
		return min(containerNarrowCols, width)
	case string(slack.ContainerWidthStandard):
		return min(containerStandardCols, width)
	case string(slack.ContainerWidthWide):
		return min(containerWideCols, width)
	}
	return width
}

// appendContainer draws a container as Slack does, in the frame a card
// has: its header (the title, then the subtitle, quieter), and under it
// what it holds, each block drawn by its own renderer inside the frame.
// A header divider is a line across the frame; without one a blank row
// stands between the header and the blocks.
//
// One that folds has the plan's chevron after its title and shows only
// its header while it is shut. It starts as its block says and then
// follows the reader's choice (ctx.Card.ContainerOpen); its header rows
// are reported in FoldRows under its number, its place in blocks.Folds
// of the message's blocks. A host with no fold draws it open, as one
// that does not fold.
func appendContainer(out *RenderResult, c ContainerBlock, ctx Context, width int, recordHits bool) {
	width = containerCols(c, width)
	innerW := max(width-2*cardFrameCols, 1)

	fold, open, chevron := -1, true, ""
	if c.Collapsible && ctx.Card.ContainerOpen != nil {
		fold = out.folds
		out.folds++
		open = !c.StartsCollapsed
		if o, chosen := ctx.Card.ContainerOpen(fold); chosen {
			open = o
		}
		chevron = planCollapsedChevron
		if open {
			chevron = planExpandedChevron
		}
	}

	border := mutedStyle()
	rule := strings.Repeat("─", max(width-2, 0))
	left, right := border.Render("│")+" ", " "+border.Render("│")
	boxed := func(l string) string {
		if lipgloss.Width(l) > innerW {
			l = ansi.Truncate(l, innerW, "…")
		}
		return left + padRight(l, innerW) + right
	}

	out.Lines = append(out.Lines, border.Render("╭"+rule+"╮"))
	for _, l := range containerHeader(c, chevron, ctx, innerW) {
		if fold >= 0 {
			out.FoldRows = append(out.FoldRows, FoldRow{Row: len(out.Lines), Container: fold})
		}
		out.Lines = append(out.Lines, boxed(l))
	}
	if open {
		if c.HeaderDivider {
			out.Lines = append(out.Lines, border.Render("├"+rule+"┤"))
		} else {
			out.Lines = append(out.Lines, boxed(""))
		}
		// The blocks are drawn at the frame's inner width and then moved
		// inside it: each row gets the frame's sides, and what was
		// recorded by column moves right by the left side's width.
		start, hits, actions := len(out.Lines), len(out.Hits), len(out.ActionHits)
		for _, b := range c.Children {
			appendBlock(out, b, ctx, innerW, recordHits)
		}
		for i := start; i < len(out.Lines); i++ {
			out.Lines[i] = boxed(out.Lines[i])
		}
		for i := hits; i < len(out.Hits); i++ {
			out.Hits[i].ColStart += cardFrameCols
			out.Hits[i].ColEnd += cardFrameCols
		}
		for i := actions; i < len(out.ActionHits); i++ {
			out.ActionHits[i].ColStart += cardFrameCols
			out.ActionHits[i].ColEnd += cardFrameCols
		}
		for row, sixel := range out.SixelRows {
			if row >= start {
				sixel.Col += cardFrameCols
				out.SixelRows[row] = sixel
			}
		}
	} else {
		// The folds a shut container hides keep their numbers.
		out.folds += len(blocks.Folds(c.Children))
	}
	out.Lines = append(out.Lines, border.Render("╰"+rule+"╯"))
}

// containerHeader is a container's header rows at width: its title,
// bold, with chevron after its last word when it has one, and its
// subtitle, muted. The rich text title stands in the plain one's place
// when the block has one. A plain title and a plain subtitle are drawn
// as the text they are (literalText).
func containerHeader(c ContainerBlock, chevron string, ctx Context, width int) []string {
	titleW := width
	if chevron != "" {
		titleW = max(width-1-lipgloss.Width(chevron), 1)
	}
	var rows []string
	if mrkdwn := RichTextToDrawnMrkdwn(c.RichTitle); mrkdwn != "" {
		rows = renderTextLines(mrkdwn, ctx, titleW)
	} else {
		title := literalText(c.Title)
		if ctx.RenderPlainText != nil {
			title = ctx.RenderPlainText(title)
		}
		if ctx.WrapText != nil {
			title = ctx.WrapText(title, titleW)
		}
		rows = strings.Split(title, "\n")
	}
	bold := styles.MessageText.Bold(true)
	for i, l := range rows {
		rows[i] = bold.Render(l)
	}
	if chevron != "" {
		last := &rows[len(rows)-1]
		if lipgloss.Width(*last) > 0 {
			chevron = " " + chevron
		}
		*last += mutedStyle().Render(chevron)
	}
	switch {
	case c.Subtitle == "":
	case c.SubtitleMrkdwn:
		rows = append(rows, renderTextLinesMuted(c.Subtitle, ctx, width)...)
	default:
		rows = append(rows, mutedRows(wrapLiteral(c.Subtitle, ctx, width))...)
	}
	return rows
}
