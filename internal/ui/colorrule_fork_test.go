package ui

import (
	"fmt"
	"image/color"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ui/styles"
)

func fgOf(c color.Color) string {
	r, g, b, _ := c.RGBA()
	return fmt.Sprintf("38;2;%d;%d;%d", r>>8, g>>8, b>>8)
}

// The start screen's workspaces follow the repo's colour rule in the
// default theme (nord): a connected one's ✓ is online's blue, a failed
// one's ✗ yellow beside "(failed)", never red against green.
func TestColorRule_StartScreenWorkspaces(t *testing.T) {
	styles.Apply("nord", core.Theme{})
	t.Cleanup(func() { styles.Apply("dark", core.Theme{}) })
	b := &workspaceBootstrap{states: []loadingEntry{{TeamName: "Tidewater Bikes", Status: "ready"}, {TeamName: "Harbor Loop", Status: "failed"}}}
	out := b.Render(80, 24, "*")
	for _, c := range []struct{ mark, want string }{{"✓", fgOf(styles.Primary)}, {"✗", fgOf(styles.Warning)}} {
		i := strings.Index(out, c.mark)
		if i < 0 {
			t.Fatalf("no %s in %q", c.mark, out)
		}
		if before := out[max(0, i-30):i]; !strings.Contains(before, c.want) {
			t.Errorf("%s is drawn after %q; want %s", c.mark, before, c.want)
		}
	}
}
