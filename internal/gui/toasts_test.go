package gui

import "testing"

// A toast's id on the page names the slk that said it. Every slk counts
// its toasts from 1 and the page shows only ids it has not seen, so a
// page left open over a restart would take the new slk's first toasts,
// with numbers it has seen of the slk before, for ones it has shown.
func TestToastIDsNameThisSlk(t *testing.T) {
	got := renderToasts([]Toast{{ID: 1, Text: "Switched"}, {ID: 2, Text: "Could not save"}})
	if want := `<div><i data-id="` + process + `-1">Switched</i><i data-id="` + process + `-2">Could not save</i></div>`; got != want {
		t.Errorf("the toasts part is\n%s\nwant\n%s", got, want)
	}
}
