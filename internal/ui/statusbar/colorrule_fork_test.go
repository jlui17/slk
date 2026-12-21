package statusbar

import (
	"fmt"
	"image/color"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ui/styles"
)

// fgOf is c as a 24-bit foreground sequence.
func fgOf(c color.Color) string {
	r, g, b, _ := c.RGBA()
	return fmt.Sprintf("38;2;%d;%d;%d", r>>8, g>>8, b>>8)
}

// The status bar's states follow the repo's colour rule in the default
// theme (nord): Active and Connected blue, Disconnected yellow beside its
// word, as Connecting and DND are; never Disconnected red against
// Connected green. A toast is blue, a warning toast yellow with its "!".
func TestColorRule_StatusBarStates(t *testing.T) {
	styles.Apply("nord", core.Theme{})
	t.Cleanup(func() { styles.Apply("dark", core.Theme{}) })
	blue, yellow, green, red := fgOf(styles.Primary), fgOf(styles.Warning), fgOf(styles.Accent), fgOf(styles.Error)
	seg := func(out, word string) string {
		i := strings.Index(out, word)
		if i < 0 {
			t.Fatalf("no %q in %q", word, out)
		}
		return out[max(0, i-40):i]
	}
	for _, c := range []struct {
		word, want string
		set        func(*Model)
	}{
		{"● Connected", blue, func(m *Model) { m.SetConnectionState(StateConnected) }},
		{"● Disconnected", yellow, func(m *Model) { m.SetConnectionState(StateDisconnected) }},
		{"● Active", blue, func(m *Model) { m.SetConnectionState(StateConnected); m.SetStatus("active", false, time.Time{}) }},
		{"Saved the thread", blue, func(m *Model) { m.SetToast("Saved the thread") }},
		{"! Could not save", yellow, func(m *Model) { m.SetWarningToast("! Could not save") }},
	} {
		m := New()
		c.set(&m)
		before := seg(m.View(160), c.word)
		if !strings.Contains(before, c.want) || strings.Contains(before, green) || strings.Contains(before, red) {
			t.Errorf("%q is drawn after %q; want %s, never green %s or red %s", c.word, before, c.want, green, red)
		}
	}
}
