package herdr

import (
	"strings"
	"testing"
)

// ZoomPane sends one pane.zoom: on for a pane, on for slk's own pane
// when no pane is named, off to show the tab's panes again.
func TestZoomPane(t *testing.T) {
	r, rec := tabOpenReporter(t)
	for _, step := range []func() error{
		func() error { return r.ZoomPane("w1:p10", true) },
		func() error { return r.ZoomPane("", true) },
		func() error { return r.ZoomPane("w1:p10", false) },
	} {
		if err := step(); err != nil {
			t.Fatal(err)
		}
	}
	lines := waitLines(t, rec, 3)
	for i, want := range []struct{ pane, mode string }{{"w1:p10", "on"}, {"pane-1", "on"}, {"w1:p10", "off"}} {
		method, params := decode(t, lines[i])
		if method != "pane.zoom" || params["pane_id"] != want.pane || params["mode"] != want.mode || len(params) != 2 {
			t.Errorf("request %d = %s %v, want pane.zoom of %s, mode %s", i, method, params, want.pane, want.mode)
		}
	}
}

func TestZoomPane_Error(t *testing.T) {
	r, rec := tabOpenReporter(t)
	rec.setMethodError("pane.zoom", "pane_not_found")
	if err := r.ZoomPane("w1:p10", true); err == nil || !strings.Contains(err.Error(), "pane_not_found") {
		t.Fatalf("err = %v, want the server's message", err)
	}
}
