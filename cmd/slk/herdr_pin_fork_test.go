package main

import (
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/herdr"
)

func TestOpenThreadsTakesEachLivePanesThreadOnce(t *testing.T) {
	states := []cache.PaneStateRow{
		{PaneKey: "w1:p1", State: cache.PaneState{WorkspaceID: "T1", ChannelID: "C1", ThreadTS: "100.1"}},
		{PaneKey: "w1:p2", State: cache.PaneState{WorkspaceID: "T1", ChannelID: "C2"}},                    // no thread open
		{PaneKey: "w1:p3", State: cache.PaneState{WorkspaceID: "T1", ChannelID: "C1", ThreadTS: "100.1"}}, // the same thread again
		{PaneKey: "w1:p4", State: cache.PaneState{WorkspaceID: "T1", ChannelID: "C1", ThreadTS: "200.2"}},
		{PaneKey: "w9:p9", State: cache.PaneState{WorkspaceID: "T1", ChannelID: "C3", ThreadTS: "300.3"}}, // no live pane
	}
	panes := []herdr.Pane{{PaneID: "w1:p1"}, {PaneID: "w1:p2"}, {PaneID: "w1:p3"}, {PaneID: "w1:p4"}, {PaneID: "w1:p5"}}
	threads, noThread := openThreads(states, panes)
	want := []cache.PaneState{
		{WorkspaceID: "T1", ChannelID: "C1", ThreadTS: "100.1"},
		{WorkspaceID: "T1", ChannelID: "C1", ThreadTS: "200.2"},
	}
	if !reflect.DeepEqual(threads, want) || noThread != 1 {
		t.Fatalf("openThreads = %v, %d; want %v, 1", threads, noThread, want)
	}
}

func TestPinThreadsPinsWhatIsNotPinned(t *testing.T) {
	db, err := cache.New(filepath.Join(t.TempDir(), "cache.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := db.MarkAgentThread("T1", "C1", "100.1"); err != nil {
		t.Fatal(err)
	}
	threads := []cache.PaneState{
		{WorkspaceID: "T1", ChannelID: "C1", ThreadTS: "100.1"},
		{WorkspaceID: "T1", ChannelID: "C1", ThreadTS: "200.2"},
	}
	marked := func(ts string) bool {
		t.Helper()
		m, err := db.AgentThreadMarked("T1", "C1", ts)
		if err != nil {
			t.Fatal(err)
		}
		return m
	}

	var dry strings.Builder
	if err := pinThreads(&dry, db, threads, 3, true); err != nil {
		t.Fatal(err)
	}
	if marked("200.2") {
		t.Fatal("a dry run pinned a thread")
	}
	if want := "already pinned\tT1\tC1\t100.1\nwould pin\tT1\tC1\t200.2\ndry run: would pin 1 thread(s); 1 already pinned; 3 live pane(s) with no thread open\n"; dry.String() != want {
		t.Fatalf("dry run printed %q, want %q", dry.String(), want)
	}

	before, err := db.PinnedThreadsVersion()
	if err != nil {
		t.Fatal(err)
	}
	var out strings.Builder
	if err := pinThreads(&out, db, threads, 3, false); err != nil {
		t.Fatal(err)
	}
	if !marked("200.2") {
		t.Fatal("the open thread is not pinned")
	}
	if want := "already pinned\tT1\tC1\t100.1\npinned\tT1\tC1\t200.2\npinned 1 thread(s); 1 already pinned; 3 live pane(s) with no thread open\n"; out.String() != want {
		t.Fatalf("printed %q, want %q", out.String(), want)
	}
	// One pin, one move of the version other slk processes poll.
	if after, err := db.PinnedThreadsVersion(); err != nil || after != before+1 {
		t.Fatalf("version %d -> %d (%v), want one move", before, after, err)
	}
}
