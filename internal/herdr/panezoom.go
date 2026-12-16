package herdr

import "fmt"

type paneZoomParams struct {
	PaneID string `json:"pane_id"`
	Mode   string `json:"mode"` // "on" or "off"
}

// ZoomPane with on fills paneID's tab with paneID, slk's own pane when
// paneID is empty, and moves herdr's focus to it: herdr's zoom is the
// tab's, and it shows the pane it focuses (pane.zoom answers whether the
// zoom or the focus changed). Without on, the tab shows all its panes
// again. Blocking; call it off the UI goroutine.
func (r *Client) ZoomPane(paneID string, on bool) error {
	if paneID == "" {
		paneID = r.identity().PaneID
	}
	mode := "off"
	if on {
		mode = "on"
	}
	if err := r.call("pane.zoom", paneZoomParams{PaneID: paneID, Mode: mode}, openTabTimeout, nil); err != nil {
		return fmt.Errorf("pane.zoom: %w", err)
	}
	return nil
}
