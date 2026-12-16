package ui

import (
	"net/http"
	"testing"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/compose"
)

// The page's slash list offers what slk's own offers for the same
// letters after a / in an empty box, in the same order, and picking row
// k puts in the box what picking row k in slk's list puts there, in the
// thread's box and the channel's.
func TestPageComplete_CommandsMatchSlksOwnList(t *testing.T) {
	app, pageURL := completeApp(t)
	app.SetCommandService(core.NewCommandService(core.CommandServiceFuncs{
		List: func() []core.SlashCommand {
			return []core.SlashCommand{
				{Name: "/giphy", Usage: "[text]", Desc: "Post a  gif"},
				{Name: "gather", Desc: "A command named without its slash"},
				{Name: "/away", Desc: "Set yourself away"},
			}
		},
	}))
	for _, box := range []struct {
		name, thread string
		c            *compose.Model
	}{{"thread", "1.0", &app.threadCompose}, {"channel", "", &app.compose}} {
		askComplete(t, app, box.thread)
		for _, q := range []string{"", "g", "gi", "aw", "st"} {
			code, rows := pageComplete(t, pageURL, box.name, gui.CompleteCommand, q)
			if code != http.StatusOK || len(rows) == 0 {
				t.Fatalf("%s box, /%s: %d, %d rows", box.name, q, code, len(rows))
			}
			for k, r := range rows {
				if got, want := r.Insert, pickInTerminal(t, box.c, "/"+q, k); got != want {
					t.Errorf("%s box, /%s, row %d (%s): the page makes %q, slk's own list %q", box.name, q, k, r.Name, got, want)
				}
			}
			if got, want := pickInTerminal(t, box.c, "/"+q, len(rows)), rows[len(rows)-1].Insert; got != want {
				t.Errorf("%s box, /%s: slk's list has more rows than the page's %d", box.name, q, len(rows))
			}
		}
	}
	_, rows := pageComplete(t, pageURL, "thread", gui.CompleteCommand, "gi")
	if len(rows) == 0 || rows[0].Name != "/giphy" || rows[0].Detail != "[text] — Post a gif" {
		t.Errorf("/gi rows %+v, want /giphy with its usage and description", rows)
	}
	_, rows = pageComplete(t, pageURL, "thread", gui.CompleteCommand, "gath")
	if len(rows) != 1 || rows[0].Name != "/gather" || rows[0].Insert != "/gather " {
		t.Errorf("/gath rows %+v, want /gather", rows)
	}
}
