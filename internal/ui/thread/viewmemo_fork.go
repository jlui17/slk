package thread

import (
	"io"
	"slices"
	"strings"

	"charm.land/lipgloss/v2"

	"github.com/gammons/slk/internal/bubbles/entrylist"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/styles"
)

// viewMemo keeps the parts of a thread frame that only change with the
// thread: the parent's entry and the list of entries. A frame with
// nothing changed (j/k, a focus move, a reply in another thread) reuses
// both, and the list keeps its scrollbar cache, which a SetEntries
// drops. dropCache zeroes it, so every invalidation of the replies
// renders the parent again too: they read the same inputs.
type viewMemo struct {
	parentOK bool
	parentAt parentKey
	parent   entrylist.Entry
	flushes  []func(io.Writer) error
	// parentGen counts parent renders, so the list knows which parent
	// entry it holds.
	parentGen uint64

	listOK bool
	listAt listKey
}

// parentKey is what the parent's entry depends on beyond the inputs
// whose changes invalidate the cache.
type parentKey struct {
	width             int
	selected, focused bool
	shortHeader       bool   // selected while a text selection exists
	hideCursor        bool   // the selected-row tint and bar hidden
	today             string // the day "Today" and its kin are relative to
	hasReplies        bool   // a huddle parent is drawn as its starter's once it has replies (huddleView)
}

// listKey is what the list of entries depends on beyond the reply
// cache, which dropCache invalidates.
type listKey struct {
	width, replies int
	counted        int // the count on the replies line
	parentGen      uint64
	boundary       string
	today          string
}

// parentRow returns the parent's entry for this frame, rendering it only
// when its key changed or the cache was dropped. Its image uploads go
// out while it is on screen (flushVisible).
func (m *Model) parentRow(width int) entrylist.Entry {
	parentIsSelected := !m.hideCursor && m.selected == parentSelected
	key := parentKey{
		hideCursor:  m.hideCursor,
		width:       width,
		selected:    parentIsSelected,
		focused:     m.focused,
		shortHeader: parentIsSelected && m.list.HasSelection(),
		today:       messages.Today(),
		hasReplies:  len(m.replies) > 0,
	}
	if !m.memo.parentOK || m.memo.parentAt != key {
		m.memo.parent, m.memo.flushes = m.renderParentRow(width, parentIsSelected)
		m.memo.parentAt, m.memo.parentOK = key, true
		m.memo.parentGen++
	}
	return m.memo.parent
}

// renderParentRow renders the parent as entry 0 of the list. The
// parent's image uploads are returned for the memo to keep;
// flushVisible sends them while the parent is on screen. We
// discard the parent's reaction hits in v1, as before; its image hits
// are kept so a click on its image opens the preview.
func (m *Model) renderParentRow(width int, parentIsSelected bool) (entrylist.Entry, []func(io.Writer) error) {
	// Replies only get a day divider when their day differs from the
	// parent's, so the parent header carries its own date; otherwise a
	// thread whose first replies share the parent's day shows no date.
	// Not for a summary-built parent that has no time yet.
	opt := threadOptions(parentIsSelected)
	if date := messages.DateFromTS(m.parent.TS); date != "" && m.parent.Timestamp != "" {
		opt.HeaderDate = messages.FormatShortDate(date)
	}
	// The header names the author: a parent built without a name (from
	// a summary) takes the one the breadcrumb used to show.
	named := m.huddleView(m.parent)
	named.UserName = m.breadcrumbAuthor()
	parentRendered := messages.RenderMessage(named, width, m.renderContext(), opt)
	if parentIsSelected && m.nav.Active {
		m.marks.navDrawn = append(m.marks.navDrawn, m.parent.TS)
	}
	parentContent := parentRendered.Content
	flushes := slices.Concat(parentRendered.BodyFlushes, parentRendered.BlockFlushes, parentRendered.ReactionFlushes, parentRendered.AttachmentFlushes)
	m.parentEntry = messages.EntryPayload{
		CodeBlockCopyLabels: parentRendered.CodeBlockCopyLabels,
		AttachmentFoldRows:  parentRendered.AttachmentFoldRows,
		SixelRows:           parentRendered.SixelRows,
		MentionsSelf:        parentRendered.MentionsSelf,
		PlanSpinRows:        parentRendered.PlanSpinRows,
	}
	parentPlain := messages.PlainLines(parentContent)
	// The parent's rows are a reply's: the selected variant draws the
	// thick border and the tint over the column (SelectedVariant), a
	// parent that mentions the user the mention highlight a reply's
	// unselected row gets (MentionVariant), and any other the invisible
	// border, so the parent's text lines up with the replies', in the
	// reading column, padded to the pane width with the theme background.
	wrap := messages.NewWrapStyles(m.focused, m.compact)
	var lines []string
	if parentIsSelected {
		// After the plain mirror, so it keeps the short form. Skipped
		// while a text selection exists; see selectedLines.
		if !m.list.HasSelection() {
			parentContent = messages.SelectedContent(named, parentRendered)
		}
		lines = wrap.SelectedVariant(parentContent, width)
	} else if parentRendered.MentionsSelf {
		lines = wrap.MentionVariant(parentContent, width)
	} else {
		parentContent = lipgloss.NewStyle().BorderStyle(styles.InvisibleLeftBorder()).BorderLeft(true).
			BorderForeground(styles.Background).BorderBackground(styles.Background).
			Render(parentContent)
		parentContent = strings.Join(messages.ShiftToColumn(strings.Split(parentContent, "\n"), width), "\n")
		lines = strings.Split(lipgloss.NewStyle().Width(width).Background(styles.Background).Render(parentContent), "\n")
	}
	parent := entrylist.Entry{
		ID:         m.parent.TS,
		Ref:        parentSelected,
		Selectable: true,
		Lines:      lines,
		ColOffset:  1 + messages.ColumnMargin(width),
	}
	if m.parent.TS != "" {
		// A parent without a ts cannot be clicked or text-selected.
		parent.Plain = parentPlain
		for _, h := range parentRendered.Hits {
			if h.Kind == entrylist.HitImage || h.Kind == entrylist.HitFile || h.Kind == entrylist.HitButton {
				parent.Hits = append(parent.Hits, h)
			}
		}
		// The parent's lines are assembled here rather than through
		// WrapRows, so its clickable spans are scanned from the final
		// rendered rows directly; HitsFromSpans classifies its own
		// file attachments against their URLs, as WrapRows does.
		parent.Hits = append(parent.Hits,
			messages.HitsFromSpans(messages.ScanOsc8Spans(parent.Lines), m.parent)...)
	}
	return parent, flushes
}

// setReplyList hands the list its entries: the parent, a blank row and
// the replies line under it ("N replies ───", as Slack's thread view
// has it; none while no reply counts), then for each reply the blank
// rows above it, its day divider (when its local day
// differs from the previous one, seeded with the parent's), the
// new-messages line before the first reply past the unread boundary,
// and the reply. One blank row separates replies from the same person,
// two a change of speaker; a divider has one above and one below.
// Dividers and blank rows are decorations: not selectable, not
// text-selectable. When nothing they are built from changed, the list
// keeps the entries it has.
func (m *Model) setReplyList(width int, keepPosition bool, parent entrylist.Entry) {
	key := listKey{
		width:     width,
		replies:   len(m.replyEntries),
		counted:   m.visibleReplyCount(),
		parentGen: m.memo.parentGen,
		boundary:  m.unreadBoundaryTS,
		today:     messages.Today(),
	}
	if m.memo.listOK && m.memo.listAt == key {
		return
	}
	m.memo.listAt, m.memo.listOK = key, true
	m.regroupReplies(width) // fork: grouping_fork.go

	decoration := func(rows ...string) entrylist.Entry { return entrylist.Entry{Ref: -1, Lines: rows} }
	entries := make([]entrylist.Entry, 0, 2*len(m.replyEntries)+2)
	entries = append(entries, parent)
	if key.counted > 0 {
		entries = append(entries, decoration(messages.BlankRows(width, 1)[0], messages.RepliesLine(width, key.counted)))
	}
	lastDate := messages.DateFromTS(m.parent.TS)
	for i, e := range m.replyEntries {
		reply := m.replies[i]
		replyDate := messages.DateFromTS(reply.TS)
		newDay := replyDate != "" && replyDate != lastDate
		newLine := m.newLineBefore(i)
		gap := 1
		if i > 0 && !newDay && !newLine {
			gap = messages.SpacerRows(m.replies[i-1], reply)
		}
		entries = append(entries, decoration(messages.BlankRows(width, gap)...))
		if newDay {
			entries = append(entries, decoration(strings.Split(messages.DayDivider(width, messages.FormatDateSeparator(replyDate)), "\n")...))
			lastDate = replyDate
		}
		if newLine {
			entries = append(entries, decoration(strings.Split(messages.NewMessagesDivider(width), "\n")...))
		}
		entries = append(entries, e)
	}
	m.list.SetEntries(entries, width, keepPosition)
}

// ShowsMessage reports whether ts is the parent's or a reply's. The App
// asks it when an image lands: the parent's entry is kept between
// frames, so an image of the parent must invalidate as a reply's does.
func (m *Model) ShowsMessage(ts string) bool {
	return ts != "" && ts == m.parent.TS || m.HasReply(ts)
}

// entrySixel returns the sixel images of list entry i: the parent's or
// a reply's, none for a decoration. View hands it to PlaceSixel.
func (m *Model) entrySixel(i int) []messages.SixelImage {
	e := m.list.Entries()[i]
	switch {
	case !e.Selectable:
		return nil
	case e.Ref == parentSelected:
		return m.parentEntry.SixelRows
	case e.Ref < len(m.cache):
		return m.cache[e.Ref].SixelRows
	}
	return nil
}

// entryMargin is the background an avatar's sixel margin in list entry
// i is repainted with, "" for a decoration.
func (m *Model) entryMargin(i int) string {
	e := m.list.Entries()[i]
	switch {
	case !e.Selectable:
		return ""
	case e.Ref == parentSelected:
		return messages.MarginBgANSI(m.selected == parentSelected && !m.hideCursor, m.focused, m.parentEntry.MentionsSelf)
	case e.Ref < len(m.cache):
		return messages.MarginBgANSI(m.selected == e.Ref && !m.hideCursor, m.focused, m.cache[e.Ref].MentionsSelf)
	}
	return ""
}
