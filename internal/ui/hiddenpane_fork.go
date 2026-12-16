// internal/ui/hiddenpane_fork.go
//
// The Threads, Drafts and Activity views fill the messages slot with a
// list, so the channel's message pane is not on screen. Its selected
// message is still there, and the keys that act on a selected message
// read it. viewSwallows stops those keys, as homeSwallows does for an
// app's Home tab.
package ui

import (
	"charm.land/bubbles/v2/key"
	tea "charm.land/bubbletea/v2"
)

// messageActingKeys are the normal-mode keys that act on the selected
// message of the messages pane, its links, its search, or type into its
// compose box. The thread panel's keys are not in this list: t and S act
// on the open thread, which a view can leave on screen.
func messageActingKeys(k KeyMap) []key.Binding {
	return []key.Binding{k.InsertMode, k.Edit, k.Delete, k.CopyMessage, k.CopyPermalink, k.CopyFromMessage,
		k.OpenPreview, k.OpenLink, k.OpenLinkTab, k.OpenLinkPane, k.DownloadFile, k.MarkUnread, k.Reaction, k.ReactionNav, k.ListReactions,
		k.ToggleAttachmentFold, k.MessageActions, k.SearchMode, k.SearchNext, k.SearchPrev,
		k.OpenInEditor, k.LoadImages, k.RespondButtons, k.ForwardMessage, k.UserProfile, k.RemovePreview}
}

// viewSwallows reports whether msg is a key that would act on the message
// pane hidden behind the Threads, Drafts or Activity view, from the
// messages pane, the sidebar and the workspace rail alike. The view's own
// keys are not swallowed, nor is / with the sidebar focused, which filters
// the channel list. The thread panel keeps its keys: it is on screen.
func (a *App) viewSwallows(msg tea.KeyMsg) bool {
	switch a.view {
	case ViewThreads, ViewDrafts, ViewActivity:
	default:
		return false
	}
	if a.focusedPanel == PanelThread || a.viewOwnsKey(msg) {
		return false
	}
	sidebarFilter := a.focusedPanel == PanelSidebar && a.sidebarVisible && key.Matches(msg, a.keys.SearchMode)
	return !sidebarFilter && key.Matches(msg, messageActingKeys(a.keys)...)
}

// viewOwnsKey reports whether the current view gives msg a meaning of its
// own, in place of acting on the hidden message.
func (a *App) viewOwnsKey(msg tea.KeyMsg) bool {
	k, onList := a.keys, a.focusedPanel == PanelMessages
	// i types into the visible thread's reply box: the Threads view's open
	// thread, or a thread drawn alone (zoomed, or stacked in front).
	if key.Matches(msg, k.InsertMode) && ((a.view == ViewThreads && a.threadVisible) || a.threadDrawnAlone()) {
		return true
	}
	switch a.view {
	case ViewDrafts:
		// i says to open a draft to edit it; d deletes the highlighted draft.
		return onList && key.Matches(msg, k.InsertMode, k.DownloadFile)
	case ViewActivity:
		// U toggles the card's read state; y copies its text; o, O and alt+o open its links.
		return onList && key.Matches(msg, k.MarkUnread, k.CopyMessage, k.OpenLink, k.OpenLinkTab, k.OpenLinkPane)
	}
	return false
}
