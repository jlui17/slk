package gui

import "github.com/gammons/slk/internal/pinned"

// A pinned thread's titles (docs/fork.md, "Pinned threads", "Titles"):
// the row's "…" menu has Rename…, which opens the page's field
// (pinnedtitle.js), and Auto rename, which asks the model again.
const (
	ActionRenameThread     = "rename-thread"
	ActionAutoRenameThread = "auto-rename-thread"
)

// RenameThread is rename-thread's own field: the title the reader typed,
// "" to take it away.
type RenameThread struct {
	Title string `json:"title"`
}

// pinnedTitleIcons is the row menu's icons for the title items.
var pinnedTitleIcons = map[string]string{
	ActionRenameThread:     "pencil", // not New thread's pen on a sheet
	ActionAutoRenameThread: string(pinned.ShapeArc),
}
