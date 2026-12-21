package main

import (
	"errors"
	"fmt"
	"io"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/herdr"
)

// openThreads is the thread each live pane's saved state has open, each
// thread once, in the order given, and how many live panes have no
// thread open.
func openThreads(states []cache.PaneStateRow, panes []herdr.Pane) (threads []cache.PaneState, noThread int) {
	live := map[string]bool{}
	for _, p := range panes {
		live[p.PaneID] = true
	}
	seen := map[cache.PaneState]bool{}
	for _, s := range states {
		switch {
		case !live[s.PaneKey]:
		case s.State.ThreadTS == "":
			noThread++
		case !seen[s.State]:
			seen[s.State] = true
			threads = append(threads, s.State)
		}
	}
	return threads, noThread
}

// pinOpenThreads pins the thread open in every live pane of the herdr
// session this shell runs in: the :agent mark, which is also the pin the
// page's sidebar lists. Every slk sharing the cache sees the pins on its
// next poll. Under dryRun it prints what it would pin and pins nothing.
func pinOpenThreads(w io.Writer, dryRun bool) error {
	r := herdr.NewClientFromEnv()
	if r == nil {
		return errors.New("not running inside a herdr pane")
	}
	db, err := openPaneStateDB()
	if err != nil {
		return fmt.Errorf("opening cache: %w", err)
	}
	defer db.Close()
	states, err := db.ListPaneStates()
	if err != nil {
		return err
	}
	panes, err := r.ListPanes()
	if err != nil {
		return err
	}
	threads, noThread := openThreads(states, panes)
	return pinThreads(w, db, threads, noThread, dryRun)
}

// pinThreads pins each thread that is not pinned and prints one line per
// thread (what happened, workspace, channel, thread ts), then the counts.
func pinThreads(w io.Writer, db *cache.DB, threads []cache.PaneState, noThread int, dryRun bool) error {
	pinned, already := 0, 0
	for _, t := range threads {
		marked, err := db.AgentThreadMarked(t.WorkspaceID, t.ChannelID, t.ThreadTS)
		if err != nil {
			return err
		}
		what := "pinned"
		switch {
		case marked:
			what = "already pinned"
			already++
		case dryRun:
			what = "would pin"
			pinned++
		default:
			if err := db.MarkAgentThread(t.WorkspaceID, t.ChannelID, t.ThreadTS); err != nil {
				return err
			}
			pinned++
		}
		fmt.Fprintf(w, "%s\t%s\t%s\t%s\n", what, t.WorkspaceID, t.ChannelID, t.ThreadTS)
	}
	verb := "pinned"
	if dryRun {
		verb = "dry run: would pin"
	}
	fmt.Fprintf(w, "%s %s; %d already pinned; %s with no thread open\n", verb, plural(pinned, "thread"), already, plural(noThread, "live pane"))
	return nil
}

// plural is n and noun, with an s unless n is 1.
func plural(n int, noun string) string {
	if n == 1 {
		return "1 " + noun
	}
	return fmt.Sprintf("%d %ss", n, noun)
}
