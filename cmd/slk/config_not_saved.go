package main

import (
	"errors"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/ui"
)

// A setting the reader chose that lockConfig refused to save (the
// theme, the sidebar width) stays applied in this slk and is gone at
// the next launch. These savers return their error to a caller that
// only logs it, so the reader is told here, in the status bar: what was
// not saved, why, and how to save it. The suppress savers need none of
// this: their error is already shown ("Could not hide ...").

// notSavedToast is that notice for err, a saver's error: what names the
// setting ("the theme"), again says how the reader saves it ("Pick it
// again"). ok is false for an error that is no refusal of the lock,
// which stays in the log alone, as before.
func notSavedToast(what, again string, err error) (toast ui.ToastMsg, ok bool) {
	switch {
	case errors.Is(err, errConfigLockBusy):
		return ui.ToastMsg{Text: "slk could not save " + what + ": " + err.Error() + ". " + again + " to save it."}, true
	case errors.Is(err, errConfigLockFailed):
		return ui.ToastMsg{Text: "slk could not save " + what + ": " + err.Error() + "."}, true
	}
	return ui.ToastMsg{}, false
}

// tellNotSaved sends notSavedToast to the program. The savers run
// inside Update, where Send would wait on the loop that called them, so
// it sends from its own goroutine.
func tellNotSaved(p *tea.Program, what, again string, err error) {
	if toast, ok := notSavedToast(what, again, err); ok && p != nil {
		go p.Send(toast)
	}
}
