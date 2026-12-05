package herdr

import (
	"errors"
	"fmt"
)

type paneSplitParams struct {
	Direction    string `json:"direction"`
	TargetPaneID string `json:"target_pane_id"`
	Focus        bool   `json:"focus"`
}

type paneCloseParams struct {
	PaneID string `json:"pane_id"`
}

// OpenPane splits splitPaneID, slk's own pane when empty, putting a new
// pane to its right in the same tab, runs `<openCommand> '<rawURL>'` in
// the new pane's shell, and returns the new pane's id. focus moves
// herdr's focus to the new pane; false leaves it where it is. The new
// pane shares slk's tab, so it claims no tab label. Blocking, like
// OpenTab; call it off the UI goroutine.
func (r *Client) OpenPane(splitPaneID, openCommand, rawURL string, focus bool) (string, error) {
	if splitPaneID == "" {
		splitPaneID = r.identity().PaneID
	}
	var parsed struct {
		Pane Pane `json:"pane"`
	}
	err := r.call("pane.split", paneSplitParams{
		Direction:    "right",
		TargetPaneID: splitPaneID,
		Focus:        focus,
	}, openTabTimeout, &parsed)
	if err != nil {
		return "", fmt.Errorf("pane.split: %w", err)
	}
	paneID := parsed.Pane.PaneID
	if paneID == "" {
		return "", errors.New("pane.split: no pane in response")
	}
	if err := r.sendOpenCommand(paneID, openCommand, rawURL, func() {
		_ = r.call("pane.close", paneCloseParams{PaneID: paneID}, openTabTimeout, nil)
	}); err != nil {
		return "", err
	}
	return paneID, nil
}

// RevealPane returns nil when paneID is still open, after moving herdr's
// focus to it when focus is set; an error says the pane is gone or herdr
// did not answer.
func (r *Client) RevealPane(paneID string, focus bool) error {
	method := "pane.get"
	if focus {
		method = "pane.focus"
	}
	if err := r.call(method, paneGetParams{PaneID: paneID}, openTabTimeout, nil); err != nil {
		return fmt.Errorf("%s: %w", method, err)
	}
	return nil
}

// ClosePane closes paneID and whatever runs in it.
func (r *Client) ClosePane(paneID string) error {
	if err := r.call("pane.close", paneCloseParams{PaneID: paneID}, openTabTimeout, nil); err != nil {
		return fmt.Errorf("pane.close: %w", err)
	}
	return nil
}
