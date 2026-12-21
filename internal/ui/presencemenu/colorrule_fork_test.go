package presencemenu

import (
	"fmt"
	"image/color"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ui/styles"
)

func fgOf(c color.Color) string {
	r, g, b, _ := c.RGBA()
	return fmt.Sprintf("38;2;%d;%d;%d", r>>8, g>>8, b>>8)
}

// The status menu's ✓ on the presence set now is blue in the default
// theme (nord), the repo's colour for a state, not accent's green.
func TestColorRule_TheCurrentPresenceIsBlue(t *testing.T) {
	styles.Apply("nord", core.Theme{})
	t.Cleanup(func() { styles.Apply("dark", core.Theme{}) })
	m := New()
	m.OpenWith("Tidewater Bikes", "away", false, time.Time{})
	for _, line := range strings.Split(m.renderBox(80), "\n") {
		if !strings.Contains(line, "✓ Away") {
			continue
		}
		if !strings.Contains(line, fgOf(styles.Primary)) || strings.Contains(line, fgOf(styles.Accent)) {
			t.Errorf("the current presence's row is %q; want primary %s, not accent %s", line, fgOf(styles.Primary), fgOf(styles.Accent))
		}
		return
	}
	t.Fatal("no row reads ✓ Away")
}
