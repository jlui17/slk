package thread

import "github.com/gammons/slk/internal/ui/messages"

// replySelectedRows returns the rows reply i of m draws as the cursor's,
// outside a text selection: built on demand from SelSrc.
func replySelectedRows(m *Model, i int) []string {
	return m.cache[i].SelectedLines(&m.replyEntries[i], false, m.focused, func(src string) []string {
		return messages.NewWrapStyles(m.focused, m.compact).SelectedVariant(src, m.cacheWidth)
	})
}
