package statusbar

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/ui/styles"
)

// A Slack token or cookie in a toast is masked whole on the status line;
// the words around it, a path of the machine too, stay. Invented values
// only.
func TestToastMasksASlackToken(t *testing.T) {
	m := New()
	m.SetToast("Status change failed: bad xoxd-AbC%2FdEf%2Bghi%3D%3D end, see /home/kiosk/slk/state.db")
	if got, want := m.Toast(), "Status change failed: bad (a Slack token) end, see /home/kiosk/slk/state.db"; got != want {
		t.Errorf("toast %q, want %q", got, want)
	}
	m.SetWarningToast("! Not sent: xoxc-12-AbCdEf")
	if got, want := m.Toast(), "! Not sent: (a Slack token)"; got != want {
		t.Errorf("warning toast %q, want %q", got, want)
	}
	if view := m.View(200); strings.Contains(view, "AbC") || !strings.Contains(view, "(a Slack token)") {
		t.Errorf("the status line:\n%s", view)
	}
	if m.toastColor() != styles.Warning {
		t.Error("a warning toast that held a token is not drawn as a warning")
	}
}
