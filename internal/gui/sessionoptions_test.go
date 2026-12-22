package gui

import (
	"strings"
	"testing"
)

// Before a thread's first session the panel says none runs; while slk
// reads the thread's options it offers no Start; then the row and Start.
func TestRenderSessionPrestart(t *testing.T) {
	v := SessionPanel{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.000100", Prestart: true, Loading: true, Folder: "/src/kiosk"}
	got := renderSessionPanel(v)
	for _, w := range []string{`data-prestart="true"`, `data-state=""`, ">No session yet</span>", "Reading this thread", "/src/kiosk"} {
		if !strings.Contains(got, w) {
			t.Errorf("loading: no %s in\n%s", w, got)
		}
	}
	if strings.Contains(got, ActionStartSession) || strings.Contains(got, "sp-opts") {
		t.Errorf("loading offers Start or the row:\n%s", got)
	}
	v.Loading = false
	v.OptionsNext = true
	v.Options = []SessionOptionRow{{Option: "where", Noun: "Where", Key: "w", Value: "In a new worktree", Choices: []SessionOptionChoice{{Name: "folder", Label: "In the folder"}, {Name: "worktree", Label: "In a new worktree", Chosen: true}}}}
	got = renderSessionPanel(v)
	for _, w := range []string{"<b>No session yet.</b> It starts with the options below.", `data-action="` + ActionStartSession + `" data-key="session">Start<kbd>s</kbd></button>`, `<span class="sp-on">Where</span> <b>In a new worktree</b>`, `data-action="panel"`} {
		if !strings.Contains(got, w) {
			t.Errorf("read: no %s in\n%s", w, got)
		}
	}
}
