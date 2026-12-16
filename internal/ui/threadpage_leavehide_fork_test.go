package ui

import (
	"fmt"
	"testing"

	"github.com/gammons/slk/internal/gui"
)

// Leaving or hiding a conversation, hiding the open thread's author, and
// deleting the open thread's parent never move slk's place under the
// page's request, with real arguments:
//
//   - /leave, /close and /part are slash commands, so movers by the page's
//     rule, but slk does not run them (slashUnsupported): they come back
//     refused and move nothing.
//   - Hiding the parent's author, here or everywhere, hides their
//     messages; the thread stays open.
//   - Deleting the parent: neither the delete's own update nor Slack's
//     answer to it moves slk. Slack's echo of the delete closes the thread
//     and settles the delete, in one commit that is no one's, as when
//     someone else deletes it: the page holds there.
func TestPageLeaveHideAndDeleteOfTheParentNeverMoveUnderTheirID(t *testing.T) {
	noToastTimers(t)
	noMoves := func(t *testing.T, w *parityWorld, what string) {
		t.Helper()
		for _, s := range w.steps {
			if s.moved {
				t.Errorf("%s moved slk's place in %s, by %q", what, s.msg, s.by)
			}
		}
	}
	parent := gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", MessageTS: "1.0"}
	for _, text := range []string{"/leave", "/close", "/part"} {
		for _, thread := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s thread %v", text, thread), func(t *testing.T) {
				w := parityApp(t, &parityOutside{})
				w.steps = nil
				typ, target, args := gui.ActionSend, theChannel, any(&gui.ChannelMessage{Text: text})
				if thread {
					typ, target, args = gui.ActionReply, theThread, any(&gui.Reply{Text: text})
				}
				w.write(target, text)
				id := w.act(typ, target, args)
				noMoves(t, w, text)
				if o, _ := keptOutcome(&w.app.threadPage, id); o.State != gui.Refused {
					t.Errorf("%s: outcome %+v, want refused: slk does not leave or close a conversation", text, o.Outcome)
				}
			})
		}
	}
	for _, everywhere := range []bool{false, true} {
		t.Run(fmt.Sprintf("hide the parent's author everywhere %v", everywhere), func(t *testing.T) {
			w := parityApp(t, &parityOutside{})
			w.steps = nil
			w.act(gui.ActionHideAuthor, parent, &gui.HideAuthor{Everywhere: everywhere})
			noMoves(t, w, "hiding the author")
			if !w.app.threadVisible || w.app.threadPanel.ThreadTS() != "1.0" {
				t.Error("hiding the parent's author closed the thread")
			}
		})
	}
	t.Run("delete the open thread's parent", func(t *testing.T) {
		w := parityApp(t, &parityOutside{})
		own, replies := parityThread()
		own.UserID, own.UserName = "U1", "Owen" // the reader's, so the page may delete it
		w.app.threadPanel.SetThread(own, replies, "C1", "1.0")
		w.steps = nil
		id := w.act(gui.ActionDelete, parent, &gui.Delete{})
		noMoves(t, w, "the delete")
		if o, _ := keptOutcome(&w.app.threadPage, id); o.State != gui.Pending {
			t.Fatalf("set-up: the delete's outcome %+v, want pending until Slack's echo", o.Outcome)
		}
		w.steps = nil
		w.drain(w.update(WSMessageDeletedMsg{TeamID: "T1", ChannelID: "C1", TS: "1.0"}))
		if w.app.threadVisible {
			t.Fatal("Slack's echo left the thread open")
		}
		settledInAMove := false
		for _, s := range w.steps {
			if s.moved && s.by != "" {
				t.Errorf("the close moved slk's place in %s by %q, want no one", s.msg, s.by)
			}
			for _, o := range s.settled {
				if o == id+" done" && s.moved {
					settledInAMove = true
				}
			}
		}
		if !settledInAMove {
			t.Errorf("the delete did not settle in the commit that closed the thread: steps %+v", w.steps)
		}
	})
}
