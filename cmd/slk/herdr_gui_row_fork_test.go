package main

import (
	"bytes"
	"os"
	"testing"

	"github.com/gammons/slk/internal/cache"
)

// slk gui's saved place sits in the table the panes' saved states are in,
// under its own key, and it is no pane: `slk herdr pane states` does not
// print it, and `slk herdr reboot` does not plan for it (it listed it as
// a stale pane).
func TestHerdrPaneCommandsLeaveOutSlkGUIsRow(t *testing.T) {
	t.Setenv("XDG_DATA_HOME", t.TempDir())
	if err := os.MkdirAll(xdgData(), 0o700); err != nil {
		t.Fatal(err)
	}
	db, err := openPaneStateDB()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for _, key := range []string{"w1-p1", guiPaneStateKey} {
		if err := db.RecordPaneState(key, cache.PaneState{WorkspaceID: "T1", ChannelID: "C1"}); err != nil {
			t.Fatal(err)
		}
	}

	rows, err := savedPanes(db)
	if err != nil {
		t.Fatal(err)
	}
	plan, err := planReboot(rows, nil, nil, "slk")
	if err != nil {
		t.Fatal(err)
	}
	if len(plan) != 1 || plan[0] != (paneAction{"w1-p1", paneStale}) {
		t.Errorf("reboot plans %v, want the pane w1-p1 alone", plan)
	}

	var out bytes.Buffer
	if err := printPaneStates(&out); err != nil {
		t.Fatal(err)
	}
	if lines := bytes.Count(out.Bytes(), []byte("\n")); lines != 1 || !bytes.HasPrefix(out.Bytes(), []byte("w1-p1\t")) {
		t.Errorf("pane states printed %q, want the pane w1-p1 alone", out.String())
	}
}
