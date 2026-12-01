package ui

import "github.com/gammons/slk/internal/ui/overlay"

// linkPickerOverlay draws the link picker over screen, dimmed: the
// fork's box (linkpicker.Box, with its scroll window sized to the
// terminal's height), where upstream draws the picker's View.
func (a *App) linkPickerOverlay(screen string) string {
	a.linkPicker.SetWidth(a.width)
	a.linkPicker.SetTermHeight(a.height)
	box := a.linkPicker.Box()
	if box == "" {
		return screen
	}
	return overlay.DimmedOverlay(a.width, a.height, screen, box, 0.5)
}
