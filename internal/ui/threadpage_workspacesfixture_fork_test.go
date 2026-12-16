package ui

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"testing"

	"github.com/gammons/slk/internal/ui/workspace"
)

// workspaceMenus are the workspace menus the page's stub draws
// (tools/pagetest/layers/setup.mjs), T1 shown: its three workspaces, and
// the same after T4 lands directly above T2.
var workspaceMenus = []struct {
	file  string
	items []workspace.WorkspaceItem
}{
	{"before.html", []workspace.WorkspaceItem{
		{ID: "T1", Name: "Tidewater Bikes", Initials: "TB"},
		{ID: "T2", Name: "Harbor Loop Co-op", Initials: "HL"},
		{ID: "T3", Name: "Pier Nine", Initials: "PN"},
	}},
	{"t4-lands.html", []workspace.WorkspaceItem{
		{ID: "T1", Name: "Tidewater Bikes", Initials: "TB"},
		{ID: "T4", Name: "Dockside Rentals", Initials: "DR"},
		{ID: "T2", Name: "Harbor Loop Co-op", Initials: "HL"},
		{ID: "T3", Name: "Pier Nine", Initials: "PN"},
	}},
}

// workspaceRowKeys finds each row's team, its key and its kbd.
var workspaceRowKeys = regexp.MustCompile(`data-team="(T\d)" data-key="(\d*)".*?<kbd>(\d*)</kbd></button>`)

// TestPageWorkspacesFixture writes tools/pagetest/fixture/workspaces, the
// workspaces part slk sends for each menu above, with
//
//	tools/go.sh test ./internal/ui -run TestPageWorkspacesFixture -args -write-fixtures
//
// and fails when the files in the tree are no longer what slk sends. The
// page's stubs draw the menu from them. Each row's key is its place, as
// slk's number keys count: T4 landing in second place takes 2, and T2
// moves to 3.
func TestPageWorkspacesFixture(t *testing.T) {
	app, pageURL, _ := moveApp(t)
	for _, m := range workspaceMenus {
		app.SetWorkspaces(m.items)
		app.workspaceRail.SelectByID("T1")
		app.Update(nil) // feeds the page
		part := pageParts(t, pageURL, "workspaces")

		rows := workspaceRowKeys.FindAllStringSubmatch(part, -1)
		if len(rows) != len(m.items) {
			t.Fatalf("%s: %d rows with keys in the part, want %d:\n%s", m.file, len(rows), len(m.items), part)
		}
		for i, r := range rows {
			place := fmt.Sprint(i + 1)
			if r[1] != m.items[i].ID || r[2] != place || r[3] != place {
				t.Errorf("%s: row %d is %s with key %q and kbd %q; want %s with %s", m.file, i+1, r[1], r[2], r[3], m.items[i].ID, place)
			}
		}

		path := filepath.Join("..", "..", "tools", "pagetest", "fixture", "workspaces", m.file)
		want := part
		if *writeFixtures {
			if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(path, []byte(want), 0o644); err != nil {
				t.Fatal(err)
			}
		}
		got, err := os.ReadFile(path)
		if err != nil || string(got) != want {
			t.Errorf("%s is not what slk sends (err %v); write it again with -write-fixtures:\n%s", path, err, want)
		}
	}
}
