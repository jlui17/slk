// internal/ui/mode_linkpicker.go
//
// Key handler for ModeLinkPicker: the chooser modal opened by the `o`
// keybinding (multiple links) or the `d` keybinding (multiple file
// attachments). Enter dispatches OpenLinkMsg or DownloadFileMsg
// depending on the kind recorded when the picker was opened; / filters
// the list (esc clears the filter); esc/q closes. The `O` and `alt+o`
// pickers that open herdr tabs or panes also mark rows and open them as
// a batch: mode_linkpicker_fork.go. The `c` picker copies the chosen
// row: copy_from_message.go.
package ui

import (
	tea "charm.land/bubbletea/v2"
)

func handleLinkPickerMode(a *App, msg tea.KeyMsg) tea.Cmd {
	if cmd, handled := a.handleLinkPickerMarkKeys(msg); handled {
		return cmd
	}
	item, chosen := a.linkPicker.HandleKey(msg.String())
	if chosen {
		if a.pickerKind == "copy" { // fork: copy_from_message.go
			cmd := a.copyPickedCopyable(item.Index)
			a.SetMode(ModeNormal)
			return cmd
		}
		// Read what it was choosing first: leaving the mode clears it on
		// every commit, links included (#194).
		kind, files, inHerdr := a.pickerKind, a.pickerFiles, a.pickerInHerdr
		a.SetMode(ModeNormal)
		if kind == "files" {
			if item.Index < 0 || item.Index >= len(files) {
				return nil
			}
			att := files[item.Index]
			return func() tea.Msg { return DownloadFileMsg{Attachment: att} }
		}
		url := item.URL
		return func() tea.Msg { return OpenLinkMsg{URL: url, InHerdr: inHerdr} }
	}
	if !a.linkPicker.IsVisible() {
		// esc/q closed the picker.
		a.SetMode(ModeNormal)
	}
	return a.linkPreviewsInView()
}
