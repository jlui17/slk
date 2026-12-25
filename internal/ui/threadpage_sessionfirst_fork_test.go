package ui

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// A session starts on his first message (docs/fork.md, "A session starts
// on his first message"): what the panel's part says his message does
// while no process runs the session, and the message that continues a
// stopped one.

// Before a session the part says his message starts one, from the open of
// the panel on (while slk still reads the thread's options too), in the
// words the box has while a session waits for him. Nothing says a session
// is next.
func TestSessionPanel_BeforeASessionHisMessageStartsOne(t *testing.T) {
	app, _, k, pageURL, _ := followApp(t, true, true)
	live := sessionPlaceholder(pinned.StateFollowing)
	if v := panelOf(app, k); !v.Prestart || !v.Loading || v.Message != gui.SessionMessageStarts || v.Placeholder != live {
		t.Errorf("while slk reads the options: prestart %v, loading %v, message %q, placeholder %q; want his message to start one, in %q", v.Prestart, v.Loading, v.Message, v.Placeholder, live)
	}
	readOptions(t, app, pageURL, k)
	if v := panelOf(app, k); v.Loading || v.Message != gui.SessionMessageStarts || v.Placeholder != live || v.OptionsNext || v.Began != "" {
		t.Errorf("read: loading %v, message %q, placeholder %q, next %v, began %q; want his message to start one, no \"Next session\" and no session's start", v.Loading, v.Message, v.Placeholder, v.OptionsNext, v.Began)
	}
	startWith(t, app, pageURL, "f1", k, "Add a rain warning")
	if v := panelOf(app, k); !v.Running || v.Message != "" || v.Began != fmt.Sprint(pinClock.Unix()) || v.For != v.Began {
		t.Errorf("running: %v, message %q, began %q, for %q; want a running session that takes his message itself, begun at the clock, whose row is its own", v.Running, v.Message, v.Began, v.For)
	}
}

// A stopped session slk can continue: the part says his message resumes
// it, and the box says so. One slk cannot continue (the host never
// started it) says his message starts a new one, in the box's words
// before a session: one sentence wherever his message starts one.
func TestSessionPanel_BesideAStoppedSessionHisMessageContinuesOrStarts(t *testing.T) {
	app, _, _, k, _ := restoredApp(t, pinned.StateFollowing, ranWith)
	if v := panelOf(app, k); v.Stopped == nil || !v.Stopped.Continue || v.Message != gui.SessionMessageResumes || v.Placeholder != "Write to continue this session" {
		t.Errorf("a stopped session slk can continue: card %+v, message %q, placeholder %q; want his message to resume it", v.Stopped, v.Message, v.Placeholder)
	}

	app, fakes, k, pageURL, _ := followApp(t, true, true)
	fakes.fail["start"] = fmt.Errorf("8 sessions run already; stop one first")
	readOptions(t, app, pageURL, k)
	startWith(t, app, pageURL, "f1", k, "Add a rain warning")
	if v := panelOf(app, k); v.Stopped == nil || v.Stopped.Continue || v.Message != gui.SessionMessageStarts || v.Placeholder != sessionPlaceholder(pinned.StateFollowing) {
		t.Errorf("a session the host never started: card %+v, message %q, placeholder %q; want his message to start a new one", v.Stopped, v.Message, v.Placeholder)
	}
	// With no claude host nothing can start: the box takes nothing.
	app.follows.host = nil
	if v := panelOf(app, k); v.Message != "" || v.Placeholder != "The session stopped" {
		t.Errorf("no host: message %q, placeholder %q; want a box that takes nothing", v.Message, v.Placeholder)
	}
}

// A session that comes back says his message resumes it, as before.
func TestSessionPanel_ASessionThatComesBackResumesOnHisMessage(t *testing.T) {
	app, _, _, k, _ := lostApp(t, pinned.StateFollowing, ranWith, true)
	welcome(app)
	if v := panelOf(app, k); !v.ComesBack || v.Message != gui.SessionMessageResumes {
		t.Errorf("comes back %v, message %q; want his message to resume it", v.ComesBack, v.Message)
	}
}

// His message to a stopped session slk can continue resumes it with the
// message as its prompt, the session's own id and the options its card
// said (the part's Continues), as Continue does with no words of his. A
// message that names other options is refused and resumes nothing.
func TestSendToSession_AMessageContinuesAStoppedSession(t *testing.T) {
	app, fakes, store, k, pageURL := restoredApp(t, pinned.StateFollowing, ranWith)
	id := store.recs[k].SessionID
	if got := followAct(t, app, pageURL, gui.ActionSendToSession, "s0", k, `"text":"try the other way","shown":"opus/default/auto/folder/on"`); !strings.HasPrefix(got, "refused The session's options changed as you sent that") {
		t.Fatalf("other options than its card said: %q; want refused", got)
	}
	if calls := hostCalls(fakes); len(calls) != 0 {
		t.Fatalf("the refused message asked the host %v", calls)
	}
	if got := followAct(t, app, pageURL, gui.ActionSendToSession, "s1", k, fmt.Sprintf(`"text":"  try the other way\n","shown":%q`, panelOf(app, k).Continues)); got != "done " {
		t.Fatalf("his message: %q; want done", got)
	}
	calls := hostCalls(fakes)
	if len(calls) != 1 || !strings.HasPrefix(calls[0], "resume "+sessionKey(k)+" "+id+" ") || !strings.Contains(calls[0], `"try the other way" sonnet/high/plan`) {
		t.Errorf("the host was asked %v; want one resume of %s with his message and sonnet/high/plan", calls, id)
	}
	tr := app.followTranscript(k)
	if s := app.followSession(k); s.State != pinned.StateWorking || tr.Items[len(tr.Items)-1].Text != "try the other way" {
		t.Errorf("session %+v, last item %+v; want it working on his message", s, tr.Items[len(tr.Items)-1])
	}
}

// The header's control opens the panel wherever slk can run a session:
// a [claude_code] with a command and a folder and no first_message has
// it, since his own first message needs no follow prompt.
func TestFollowControl_NeedsNoFollowPrompt(t *testing.T) {
	app, fakes, _, _, _ := followApp(t, true, false)
	if f, _ := app.followControl(pinned.Session{}, pinClock); f != gui.FollowUnset {
		t.Errorf("[claude_code] not set: control %v; want the one that says so", f)
	}
	app.SetSessionHost(fakeSessionHost{fakes}, sessionOnlyConfig)
	if f, _ := app.followControl(pinned.Session{}, pinClock); f != gui.FollowStart {
		t.Errorf("a command and a folder, no first_message: control %v; want the one that opens the panel", f)
	}
}

// The panel says what a follow's first message says before slk has the
// thread's link, where a follow can start: [claude_code]'s first_message
// with an ellipsis where the link comes. The page shows it as sent from
// his press on the follow.
func TestSessionPanel_SaysWhatAFollowSends(t *testing.T) {
	app, _, k, _, _ := followApp(t, true, true)
	if v := panelOf(app, k); !v.CanFollow || v.FollowSays != "/follow-slack-thread …" {
		t.Errorf("can follow %v, says %q; want first_message with an ellipsis for the link", v.CanFollow, v.FollowSays)
	}
	app.follows.cfg.FirstMessage = ""
	if v := panelOf(app, k); v.CanFollow || v.FollowSays != "" {
		t.Errorf("with no first_message: can follow %v, says %q", v.CanFollow, v.FollowSays)
	}
}

// A session that crashed, was killed, could not start or is gone is
// marked failed; one he stopped, or one Claude Code ended with code 0, is
// not. A session slk restored keeps who ended it.
func TestStoppedFailed(t *testing.T) {
	code := func(n int) *int { return &n }
	for name, c := range map[string]struct {
		exit *claudesession.Exit
		want bool
	}{
		"his stop":              {&claudesession.Exit{ByStop: true, Signal: code(15)}, false},
		"exited with 0":         {&claudesession.Exit{Code: code(0)}, false},
		"exited with 3":         {&claudesession.Exit{Code: code(3)}, true},
		"killed":                {&claudesession.Exit{Signal: code(9)}, true},
		"could not start":       {&claudesession.Exit{Reason: "could not start: no such file"}, true},
		"restored, his stop":    {&claudesession.Exit{Words: stoppedByReader, ByStop: true}, false},
		"restored, exited":      {&claudesession.Exit{Words: exitedClean + " A process it started was still running then."}, false},
		"restored, exited by 3": {&claudesession.Exit{Words: "Claude Code exited with code 3."}, true},
		"nothing known":         {nil, false},
	} {
		if got := stoppedFailed(c.exit); got != c.want {
			t.Errorf("%s: failed %v, want %v", name, got, c.want)
		}
	}
	r := claudesession.Record{SessionID: "0d168527-7994-4614-9876-1b53abbb3f80", Ended: stoppedByReader, EndedBy: claudesession.EndedByReader}
	if tr := claudesession.Restored("T1/C1/1.000100", r, nil, time.Unix(1700000000, 0)); tr.Exit == nil || !tr.Exit.ByStop {
		t.Errorf("a restored session he ended does not say so: %+v", tr.Exit)
	}
}
