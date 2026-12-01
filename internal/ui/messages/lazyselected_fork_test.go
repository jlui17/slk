package messages

import (
	"slices"
	"testing"

	"github.com/gammons/slk/internal/bubbles/entrylist"
)

// entrySelectedRows returns the rows entry i of m draws as the cursor's,
// outside a text selection.
func entrySelectedRows(m *Model, i int) []string {
	return m.cache[i].SelectedLines(&m.list.Entries()[i], false, m.focused, func(src string) []string {
		return NewWrapStyles(m.focused, m.compact).SelectedVariant(src, m.cacheWidth)
	})
}

// The selected rows a pane builds on demand from SelSrc are the
// selected variant of the content with the long time, followed by the
// rows the entry adds past the message (the channel pane's spacer), and
// a focus change builds them again in the new colours.
func TestLazySelected_MatchesSelectedVariant(t *testing.T) {
	msgs := benchRichMessages(t, 20)
	m := New(msgs, "general")
	spacer := "\x1b[48;2;1;2;3m \x1b[m"
	for i, msg := range msgs {
		r := RenderMessage(msg, benchEventW, m.renderContext(), RenderOptions{ReplyAffordance: true, EditedMark: true})
		w := WrapRows(msg, r, benchEventW, NewWrapStyles(true, false))
		e := entrylist.Entry{Lines: append(slices.Clone(w.Lines), spacer), Trail: 1}
		p := EntryPayload{SelSrc: w.SelSrc, ShortSrc: w.ShortSrc}
		for _, focused := range []bool{true, false} {
			s := NewWrapStyles(focused, false)
			want := append(s.SelectedVariant(SelectedContent(msg, r), benchEventW), spacer)
			got := p.SelectedLines(&e, false, focused, func(src string) []string { return s.SelectedVariant(src, benchEventW) })
			if !slices.Equal(got, want) {
				t.Errorf("msg %d focused=%v: built on demand\n got: %q\nwant: %q", i, focused, got, want)
			}
		}
	}
}
