package ui

import (
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// Undo of an unpin continues the session the unpin stopped, as his
// Continue would.

// resumesSince is the host's resumes among its calls from calls on.
func resumesSince(fakes *followFakes, calls int) []string {
	fakes.mu.Lock()
	defer fakes.mu.Unlock()
	var out []string
	for _, c := range fakes.host[calls:] {
		if strings.HasPrefix(c, "resume ") {
			out = append(out, c)
		}
	}
	return out
}

func stoppedEvent(k pinned.Key, n uint64) []claudesession.Event {
	return []claudesession.Event{{Key: sessionKey(k), N: n, Exit: &claudesession.Exit{ByStop: true, Reason: "stopped"}}}
}

// undoLast is the page's Undo of his last move in the sidebar.
func undoLast(t *testing.T, app *App, pageURL, id string, k pinned.Key) string {
	t.Helper()
	got := followAct(t, app, pageURL, gui.ActionUndoThreadMove, id, k, fmt.Sprintf(`"move":%d`, app.pinnedThreads.lastMove))
	waitPinnedWrites(app)
	return got
}

// The unpin stopped a session in its turn; once the host says it
// stopped, Undo pins the thread again and continues the session with
// the continue message.
func TestUndo_OfAnUnpinContinuesTheSessionTheUnpinStopped(t *testing.T) {
	app, fakes, _, k, pageURL := runningApp(t)
	if got := followAct(t, app, pageURL, gui.ActionUnpinThread, "u1", k); got != "done " {
		t.Fatalf("unpin: %q", got)
	}
	play(t, app, stoppedEvent(k, 5))
	if v := panelOf(app, k); v.Stopped == nil || v.Stopped.Why != stoppedByReader {
		t.Fatalf("after the unpin the session reads %+v; want stopped by him", v.Stopped)
	}
	calls := len(fakes.host)
	if got := undoLast(t, app, pageURL, "z1", k); got != "done " {
		t.Fatalf("undo: %q", got)
	}
	if _, pinnedNow := app.pinnedThreads.entries[k]; !pinnedNow {
		t.Error("Undo did not pin the thread again")
	}
	got := resumesSince(fakes, calls)
	if len(got) != 1 || !strings.HasPrefix(got[0], "resume "+sessionKey(k)+" "+fakes.ids[0]+" ") || !strings.Contains(got[0], `"Continue."`) {
		t.Errorf("Undo's calls to the host: %q; want one resume of the session, with the continue message", got)
	}
	if tr := app.followTranscript(k); tr.State == pinned.StateStopped {
		t.Errorf("the session still reads stopped after Undo")
	}
}

// Undo pressed while the stop is still on its way to the host: nothing
// is continued until the host says the session stopped, then it is,
// once.
func TestUndo_BeforeTheStopCameBackContinuesOnceItHas(t *testing.T) {
	app, fakes, _, k, pageURL := runningApp(t)
	if got := followAct(t, app, pageURL, gui.ActionUnpinThread, "u1", k); got != "done " {
		t.Fatalf("unpin: %q", got)
	}
	calls := len(fakes.host)
	if got := undoLast(t, app, pageURL, "z1", k); got != "done " {
		t.Fatalf("undo: %q", got)
	}
	if got := resumesSince(fakes, calls); len(got) != 0 {
		t.Fatalf("a resume went out while the host still ran the session: %q", got)
	}
	play(t, app, stoppedEvent(k, 5))
	if got := resumesSince(fakes, calls); len(got) != 1 || !strings.HasPrefix(got[0], "resume "+sessionKey(k)+" "+fakes.ids[0]+" ") {
		t.Errorf("after the stop came back: %q; want one resume of the session", got)
	}
	play(t, app, []claudesession.Event{{Key: sessionKey(k), N: 6, Started: &claudesession.Started{Run: "r2", SessionID: fakes.ids[0], Folder: "/src/kiosk"}}})
	if got := resumesSince(fakes, calls); len(got) != 1 {
		t.Errorf("continued %d times; want once", len(got))
	}
}

// A session that was stopped before the unpin ran nothing the unpin
// ended: Undo pins the thread again and continues nothing. And an unpin
// he does again after an Undo ends the session for good.
func TestUndo_ContinuesNothingTheMoveDidNotStop(t *testing.T) {
	app, fakes, _, k, pageURL := runningApp(t)
	followAct(t, app, pageURL, gui.ActionStopSession, "x1", k)
	play(t, app, stoppedEvent(k, 5))
	if got := followAct(t, app, pageURL, gui.ActionUnpinThread, "u1", k); got != "done " {
		t.Fatalf("unpin: %q", got)
	}
	calls := len(fakes.host)
	if got := undoLast(t, app, pageURL, "z1", k); got != "done " {
		t.Fatalf("undo: %q", got)
	}
	if got := resumesSince(fakes, calls); len(got) != 0 {
		t.Errorf("Undo continued a session he had ended before the unpin: %q", got)
	}

	app, fakes, _, k, pageURL = runningApp(t)
	followAct(t, app, pageURL, gui.ActionUnpinThread, "u1", k)
	undoLast(t, app, pageURL, "z1", k)
	if got := followAct(t, app, pageURL, gui.ActionUnpinThread, "u2", k); got != "done " {
		t.Fatalf("the second unpin: %q", got)
	}
	calls = len(fakes.host)
	play(t, app, stoppedEvent(k, 5))
	if got := resumesSince(fakes, calls); len(got) != 0 {
		t.Errorf("unpinned again after the Undo, the session was continued all the same: %q", got)
	}
}

// Undo pressed while the stop is on its way, and slk loses the claude
// host before the session's exit reaches it: the welcome of the host it
// finds again names no such session, and the session is continued then,
// once.
func TestUndo_ContinuesAtTheWelcomeWhenTheStopsAnswerNeverCame(t *testing.T) {
	app, fakes, _, k, pageURL := runningApp(t)
	if got := followAct(t, app, pageURL, gui.ActionUnpinThread, "u1", k); got != "done " {
		t.Fatalf("unpin: %q", got)
	}
	undoLast(t, app, pageURL, "z1", k)
	calls := len(fakes.host)
	runPinned(app, reducePinnedOnly(app, ClaudeHostLostMsg{}))
	welcome(app)
	got := resumesSince(fakes, calls)
	if len(got) != 1 || !strings.HasPrefix(got[0], "resume "+sessionKey(k)+" "+fakes.ids[0]+" ") {
		t.Fatalf("after the welcome that names no session: %q; want one resume of the session", got)
	}
	if tr := app.followTranscript(k); tr.State == pinned.StateStopped {
		t.Error("the session still reads stopped")
	}
	welcome(app)
	if got := resumesSince(fakes, calls); len(got) != 1 {
		t.Errorf("continued %d times; want once", len(got))
	}
}

// slk gives up on the claude host with an Undo's ask still open: it
// asks the host it gave up on for nothing, and the welcome of the host
// it finds again continues the session, once.
func TestUndo_ContinuesAtTheWelcomeAfterSlkGaveUpOnTheHost(t *testing.T) {
	app, fakes, k, pageURL, now := recordApp(t, newFakeRecords())
	welcome(app)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	play(t, app, counted(t, "plain", k, "r1")[:4])
	if got := followAct(t, app, pageURL, gui.ActionUnpinThread, "u1", k); got != "done " {
		t.Fatalf("unpin: %q", got)
	}
	undoLast(t, app, pageURL, "z1", k)
	calls := len(fakes.host)
	runPinned(app, reducePinnedOnly(app, ClaudeHostLostMsg{}))
	fakes.mu.Lock()
	fakes.fail["resume"] = errors.New("dial unix: no such file or directory")
	fakes.mu.Unlock()
	*now = now.Add(reconnectFor)
	runPinned(app, reducePinnedOnly(app, claudeReconnectMsg{}))
	if got := resumesSince(fakes, calls); len(got) != 0 {
		t.Errorf("as slk gave up on the host it asked it to continue: %q", got)
	}
	fakes.mu.Lock()
	delete(fakes.fail, "resume")
	fakes.mu.Unlock()
	*now = now.Add(20 * time.Second)
	welcome(app)
	got := resumesSince(fakes, calls)
	if len(got) != 1 || !strings.HasPrefix(got[0], "resume "+sessionKey(k)+" "+fakes.ids[0]+" ") {
		t.Fatalf("after the welcome of the host slk found again: %q; want one resume of the session", got)
	}
	if tr := app.followTranscript(k); tr.State == pinned.StateStopped {
		t.Error("the session still reads stopped")
	}
}

// An Undo's ask lasts undoContinuesFor. The unpin's stop never reached
// the host, so the session ran on with the ask open; when it ends by
// itself after that time, nobody pressed anything for it and slk
// continues nothing. One that ends within the time is continued.
func TestUndo_ItsAskEndsAfterItsTime(t *testing.T) {
	for _, late := range []bool{true, false} {
		app, fakes, k, pageURL, now := recordApp(t, newFakeRecords())
		welcome(app)
		followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
		play(t, app, counted(t, "plain", k, "r1")[:4])
		fakes.mu.Lock()
		fakes.fail["stop"] = errors.New("the claude host did not answer")
		fakes.mu.Unlock()
		followAct(t, app, pageURL, gui.ActionUnpinThread, "u1", k)
		undoLast(t, app, pageURL, "z1", k)
		calls := len(fakes.host)
		if late {
			*now = now.Add(undoContinuesFor + time.Second)
		} else {
			*now = now.Add(undoContinuesFor - time.Second)
		}
		play(t, app, []claudesession.Event{{Key: sessionKey(k), N: 5, Exit: &claudesession.Exit{Reason: "claude exited"}}})
		if got := resumesSince(fakes, calls); late && len(got) != 0 {
			t.Errorf("the session ended by itself %s after the Undo and slk continued it with nobody pressing: %q", undoContinuesFor+time.Second, got)
		} else if !late && len(got) != 1 {
			t.Errorf("the session ended %s after the Undo, inside its time: the host's resumes are %q; want one", undoContinuesFor-time.Second, got)
		}
	}
}

// The Undo's ask is for the session as the unpin stopped it, once: any
// continue of the session spends it, so a session he continued himself
// and that later ends by itself is not continued with nobody pressing.
func TestUndo_ItsAskIsSpentByAnyContinue(t *testing.T) {
	app, fakes, _, k, pageURL := runningApp(t)
	followAct(t, app, pageURL, gui.ActionStopSession, "x1", k)
	play(t, app, stoppedEvent(k, 5))
	app.follows.undoContinues = map[pinned.Key]undoAsk{k: {at: app.now(), stored: true}} // an ask no state move took up
	if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k); got != "done " {
		t.Fatalf("his Continue: %q", got)
	}
	play(t, app, []claudesession.Event{{Key: sessionKey(k), N: 6, Started: &claudesession.Started{Run: "r2", SessionID: fakes.ids[0], Folder: "/src/kiosk"}}})
	calls := len(fakes.host)
	play(t, app, []claudesession.Event{{Key: sessionKey(k), N: 7, Exit: &claudesession.Exit{Reason: "claude exited"}}})
	if got := resumesSince(fakes, calls); len(got) != 0 {
		t.Errorf("the session ended by itself and slk continued it with nobody pressing: %q", got)
	}
}

// A session that ran in Bypass permissions is not continued by an Undo:
// that mode runs only in a start or a continue he presses with the
// panel saying so. The thread is pinned again, the session stays
// stopped with Continue, and a line says why.
func TestUndo_ContinuesNoSessionInBypassPermissions(t *testing.T) {
	app, fakes, k, pageURL := bypassApp(t, newFakeOptions(), newFakeRecords())
	fakes.mu.Lock()
	fakes.chrome, fakes.models = true, fixtureModels
	fakes.mu.Unlock()
	readOptions(t, app, pageURL, k)
	if got := setOption(t, app, pageURL, "o-mode", k, "mode", claudesession.ModeBypass); got != "done " {
		t.Fatalf("the choice of the mode: %q", got)
	}
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
		t.Fatalf("start: %q", got)
	}
	events := bypassPlain(t, k)
	play(t, app, events[:10])
	if got := followAct(t, app, pageURL, gui.ActionUnpinThread, "u1", k); got != "done " {
		t.Fatalf("unpin: %q", got)
	}
	play(t, app, []claudesession.Event{{Key: sessionKey(k), N: 99, Exit: &claudesession.Exit{ByStop: true, Reason: "stopped"}}})
	calls := len(fakes.host)
	if got := undoLast(t, app, pageURL, "z1", k); got != "done " {
		t.Fatalf("undo: %q", got)
	}
	if _, pinnedNow := app.pinnedThreads.entries[k]; !pinnedNow {
		t.Error("Undo did not pin the thread again")
	}
	if got := resumesSince(fakes, calls); len(got) != 0 {
		t.Fatalf("Undo continued a session in Bypass permissions: %q", got)
	}
	tr := app.followTranscript(k)
	if tr.State != pinned.StateStopped {
		t.Errorf("the session reads %s; want stopped, for his Continue", tr.State)
	}
	if last := tr.Items[len(tr.Items)-1]; last.Text != undoNotInBypass {
		t.Errorf("the transcript's last line is %q; want why Undo did not continue it", last.Text)
	}
}
