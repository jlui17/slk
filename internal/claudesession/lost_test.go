package claudesession

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// AfterLoss is the one place a turn can start with nobody pressing
// anything, so every combination of what it reads is listed: it continues
// by itself only a session that was lost in a turn, that nobody ended,
// that no slk decided to leave waiting, whose claude host was not stopped
// on request, whose thread is pinned
// and not parked, with the setting on, found as slk met the host, no
// continue of slk's still open, and fewer than three in the last five
// minutes.
func TestAfterLoss_EveryCombination(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)
	recent := now.Add(-time.Minute).Unix()
	old := now.Add(-AutoContinueWindow - time.Second).Unix()
	states := []pinned.SessionState{pinned.StateFollowing, pinned.StateWorking, pinned.StateAsks}
	enders := []string{"", EndedByReader, EndedByClaude, EndedGone, EndedByHost}
	continued := map[string][AutoContinueCap]int64{
		"none":         {},
		"two recent":   {0, recent, recent},
		"three recent": {recent, recent, recent},
		"three old":    {old, old, old},
		"one old":      {old, recent, recent},
	}
	n := 0
	for _, state := range states {
		for _, by := range enders {
			for _, setting := range []bool{true, false} {
				for _, pinnedHere := range []bool{true, false} {
					for _, parked := range []bool{true, false} {
						for _, open := range []bool{true, false} {
							for _, late := range []bool{true, false} {
								for name, at := range continued {
									for _, decided := range []string{"", "slk decided this before."} {
										for _, work := range []bool{false, true} {
											n++
											r := Record{State: state, EndedBy: by, AutoContinued: at, AutoContinueOpen: open, HaltWhy: decided}
											// A session lost to a host stopped on request has no
											// end sentence: it is lost, not ended.
											byHost := by == EndedByHost
											if by != "" && !byHost {
												r.Ended = "Stopped by you."
											}
											// Work is said only of a session lost between turns.
											got, why := AfterLoss(Loss{Record: r, Setting: setting, Pinned: pinnedHere, Parked: parked, Late: late, Work: work && state == pinned.StateFollowing, Now: now})
											want := StaysEnded
											switch {
											case (by != "" && !byHost) || !pinnedHere:
											case state == pinned.StateFollowing && !work:
												want = ComesBackReady
											case decided != "" || byHost || state == pinned.StateAsks || !setting || parked || late || open || name == "three recent":
												want = Waits
											default:
												want = ContinuesByItself
											}
											if got != want {
												t.Errorf("state %s, work %t, ended by %q, setting %t, pinned %t, parked %t, late %t, open %t, continued %s: %d, want %d (%s)",
													state, work, by, setting, pinnedHere, parked, late, open, name, got, want, why)
											}
											// Every wait but a lost question's says why.
											if (why != "") != (got == Waits && (decided != "" || byHost || state != pinned.StateAsks)) {
												t.Errorf("state %s, ended by %q, setting %t, parked %t, late %t, open %t, continued %s, decided %q: reason %q", state, by, setting, parked, late, open, name, decided, why)
											}
											// A decision a slk made before is the reason before any
											// other, then the asked stop.
											if first := map[bool]string{true: decided, false: HostStopped}[decided != ""]; (decided != "" || byHost) && got == Waits && why != first {
												t.Errorf("state %s, ended by %q, setting %t, parked %t, late %t, open %t, continued %s, decided %q: reason %q, want %q", state, by, setting, parked, late, open, name, decided, why, first)
											}
										}
									}
								}
							}
						}
					}
				}
			}
		}
	}
	if want := 3 * 5 * 2 * 2 * 2 * 2 * 2 * 5 * 2 * 2; n != want {
		t.Fatalf("%d combinations, want %d", n, want)
	}
}

// An ended sentence with no EndedBy (a row an older slk wrote) is ended
// too: nothing brings it back by itself.
func TestAfterLoss_AnOlderSlksEndStaysEnded(t *testing.T) {
	r := Record{State: pinned.StateWorking, Ended: "Stopped by you."}
	if got, _ := AfterLoss(Loss{Record: r, Setting: true, Pinned: true, Now: time.Unix(1_800_000_000, 0)}); got != StaysEnded {
		t.Errorf("%d, want StaysEnded", got)
	}
}

// Who ended it, with no end sentence (a row an older slk rewrote the
// sentence of in the moment after End session), is ended too: the reader,
// Claude Code, or a session Claude Code no longer has. Only the claude
// host's asked stop leaves it lost.
func TestLost_WhoEndedItWithNoSentenceIsEnded(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)
	for _, state := range []pinned.SessionState{pinned.StateFollowing, pinned.StateWorking, pinned.StateAsks} {
		for _, by := range []string{EndedByReader, EndedByClaude, EndedGone} {
			r := Record{State: state, EndedBy: by}
			if got := r.Lost(); got != NotLost {
				t.Errorf("state %s, ended by %q, no sentence: Lost() = %d, want NotLost", state, by, got)
			}
			if got, _ := AfterLoss(Loss{Record: r, Setting: true, Pinned: true, Now: now}); got != StaysEnded {
				t.Errorf("state %s, ended by %q, no sentence: AfterLoss = %d, want StaysEnded", state, by, got)
			}
		}
		if got := (Record{State: state, EndedBy: EndedByHost}).Lost(); got == NotLost {
			t.Errorf("state %s, ended by the host's asked stop: not lost", state)
		}
	}
}

func TestAfterLoss_SaysWhyItWaits(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)
	recent := now.Unix() - 10
	for _, c := range []struct {
		l    Loss
		want string
	}{
		{Loss{Record: Record{State: pinned.StateWorking, EndedBy: EndedByHost}, Setting: true, Pinned: true}, "slk did not continue it by itself, because you stopped the claude host."},
		{Loss{Record: Record{State: pinned.StateAsks, EndedBy: EndedByHost}, Setting: true, Pinned: true}, "slk did not continue it by itself, because you stopped the claude host."},
		{Loss{Record: Record{State: pinned.StateWorking, HaltWhy: "slk decided this before."}, Setting: true, Pinned: true}, "slk decided this before."},
		{Loss{Record: Record{State: pinned.StateWorking}, Pinned: true}, "continue_after_restart is off"},
		{Loss{Record: Record{State: pinned.StateWorking}, Setting: true, Pinned: true, Parked: true}, "its thread is snoozed or settled"},
		{Loss{Record: Record{State: pinned.StateWorking}, Setting: true, Pinned: true, Late: true}, "only when it read this workspace"},
		{Loss{Record: Record{State: pinned.StateWorking, AutoContinueOpen: true}, Setting: true, Pinned: true}, "did not see the session start"},
		{Loss{Record: Record{State: pinned.StateWorking, AutoContinued: [AutoContinueCap]int64{recent, recent, recent}}, Setting: true, Pinned: true}, "3 times in 5 minutes"},
	} {
		c.l.Now = now
		then, why := AfterLoss(c.l)
		if then != Waits || !strings.Contains(why, c.want) {
			t.Errorf("%d %q, want Waits with %q", then, why, c.want)
		}
		// Every reason reads one way, "slk" in lower case; only a reason a
		// slk kept before is taken as it was kept.
		if c.l.Record.HaltWhy == "" && !strings.HasPrefix(why, "slk did not continue it by itself, because ") {
			t.Errorf("%q does not read \"slk did not continue it by itself, because …\"", why)
		}
	}
}

func TestContinuedByItself_KeepsTheLastThreeTimesAndIsOpen(t *testing.T) {
	r := Record{}
	for i := range 5 {
		r.AutoContinueOpen = false
		r = r.ContinuedByItself(time.Unix(int64(100+i), 0))
	}
	if want := [AutoContinueCap]int64{102, 103, 104}; r.AutoContinued != want || !r.AutoContinueOpen {
		t.Errorf("%v open %t, want %v open", r.AutoContinued, r.AutoContinueOpen, want)
	}
}

func lostTranscript(t *testing.T, state pinned.SessionState) *Transcript {
	t.Helper()
	now := time.Unix(1_800_000_000, 0)
	tr := NewTranscript("T1/C1/1.000100", "/src", "hello", now)
	tr.Apply(Event{N: 1, Line: []byte(`{"type":"system","subtype":"init","session_id":"s"}`)}, now)
	switch state {
	case pinned.StateFollowing:
		tr.Apply(Event{N: 2, Line: []byte(`{"type":"result","subtype":"success"}`)}, now)
	case pinned.StateAsks:
		tr.Apply(Event{N: 2, Line: []byte(`{"type":"control_request","request_id":"r1","request":{"subtype":"can_use_tool","tool_name":"Bash","input":{"command":"ls"}}}`)}, now)
	}
	if tr.State != state {
		t.Fatalf("state %s, want %s", tr.State, state)
	}
	return tr
}

// A session whose process went shows as what it was: Following when it
// was between turns, Halted with the line where it was cut otherwise.
func TestLoseNow_ShowsFollowingOrHalted(t *testing.T) {
	now := time.Unix(1_800_000_100, 0)
	for _, c := range []struct {
		state    pinned.SessionState
		shows    pinned.SessionState
		line     string
		question string
	}{
		{pinned.StateFollowing, pinned.StateFollowing, "", ""},
		{pinned.StateWorking, pinned.StateHalted, lostInTurn, ""},
		{pinned.StateAsks, pinned.StateHalted, lostAtAsk, "May it run Bash: ls?"},
	} {
		tr := lostTranscript(t, c.state)
		items := len(tr.Items)
		tr.LoseNow(now)
		s := tr.Session()
		if tr.State != pinned.StateStopped || s.State != c.shows || tr.LostQuestion != c.question || len(tr.Asks) != 0 || tr.Exit != nil {
			t.Errorf("%s: state %s shows %s question %q asks %d exit %v", c.state, tr.State, s.State, tr.LostQuestion, len(tr.Asks), tr.Exit)
		}
		last := tr.Items[len(tr.Items)-1]
		if c.line == "" && len(tr.Items) != items {
			t.Errorf("%s: a line was added: %+v", c.state, last)
		}
		if c.line != "" && (last.Kind != ItemLost || last.Text != c.line) {
			t.Errorf("%s: last item %+v, want the lost line", c.state, last)
		}
		if c.shows == pinned.StateHalted && (!strings.HasPrefix(s.HaltSentence, "slk lost its session ") || s.HaltCause != "") {
			t.Errorf("%s: halt sentence %q, cause %q", c.state, s.HaltSentence, s.HaltCause)
		}
	}
}

// The host's own end is nobody's: the exit it sends loses the session,
// where a client's stop ends it.
func TestApply_TheHostsOwnEndLosesTheSession(t *testing.T) {
	now := time.Unix(1_800_000_100, 0)
	tr := lostTranscript(t, pinned.StateWorking)
	tr.Apply(Event{N: 9, Exit: &Exit{ByHost: true, Reason: "the claude host stopped"}}, now)
	if !tr.Halted() || tr.Exit != nil {
		t.Errorf("lost %d exit %v, want halted with no exit", tr.Lost, tr.Exit)
	}
	tr = lostTranscript(t, pinned.StateWorking)
	tr.Apply(Event{N: 9, Exit: &Exit{ByStop: true, Reason: "stopped"}}, now)
	if tr.ComesBack() || tr.Exit == nil || tr.Session().State != pinned.StateStopped {
		t.Errorf("lost %d exit %v, want stopped", tr.Lost, tr.Exit)
	}
}

// A restored session nobody ended shows as its record left it until the
// host says whether it runs, then lost; one that was ended reads Stopped.
func TestRestored_ShowsAsTheRecordLeftItUntilTheHostSays(t *testing.T) {
	now := time.Unix(1_800_000_100, 0)
	at := now.Add(-time.Hour)
	for _, c := range []struct {
		r             Record
		before, after pinned.SessionState
		lines         int
	}{
		{Record{State: pinned.StateFollowing, StateAt: at}, pinned.StateFollowing, pinned.StateFollowing, 0},
		{Record{State: pinned.StateWorking, StateAt: at}, pinned.StateWorking, pinned.StateHalted, 1},
		{Record{State: pinned.StateAsks, StateAt: at, Question: "May it run Bash: ls?"}, pinned.StateAsks, pinned.StateHalted, 1},
		{Record{State: pinned.StateWorking, StateAt: at, Ended: "Stopped by you.", EndedBy: EndedByReader}, pinned.StateStopped, pinned.StateStopped, 0},
		{Record{State: pinned.StateWorking, StateAt: at, Ended: "Claude Code exited with code 1.", EndedBy: EndedByClaude}, pinned.StateStopped, pinned.StateStopped, 0},
	} {
		name := fmt.Sprintf("%s ended by %q", c.r.State, c.r.EndedBy)
		tr := Restored("T1/C1/1.000100", c.r, nil, now)
		if got := tr.Session(); got.State != c.before || got.Question != c.r.Question && c.before == pinned.StateAsks {
			t.Errorf("%s: before the host said: %+v, want %s", name, got, c.before)
		}
		tr.HostSaid()
		if got := tr.Session().State; got != c.after {
			t.Errorf("%s: after the host said: %s, want %s", name, got, c.after)
		}
		if len(tr.Items) != c.lines {
			t.Errorf("%s: %d items, want %d", name, len(tr.Items), c.lines)
		}
		if tr.State != pinned.StateStopped {
			t.Errorf("%s: state %s: no process runs a restored session", name, tr.State)
		}
		if c.r.EndedBy != "" && (tr.Exit == nil || tr.Exit.Words != c.r.Ended) {
			t.Errorf("%s: exit %+v, want the record's sentence", name, tr.Exit)
		}
	}
}

// The items slk kept of a session it lost while it ran end with the lost
// line: restoring them adds no second one, and a host that still runs
// the session takes the line away.
func TestRestored_OneLostLineAndNoneOnceItRuns(t *testing.T) {
	now := time.Unix(1_800_000_100, 0)
	tr := lostTranscript(t, pinned.StateWorking)
	tr.LoseNow(now)
	kept := append([]Item(nil), tr.Items...)
	back := Restored("T1/C1/1.000100", Record{State: pinned.StateWorking, StateAt: now}, kept, now)
	if len(back.Items) != len(kept) {
		t.Fatalf("%d items, want %d: a second lost line", len(back.Items), len(kept))
	}
	back.Adopted(HostSession{Run: "r2", InTurn: true}, now)
	if back.endsLost() || back.Lost != NotLost || back.State != pinned.StateWorking {
		t.Errorf("after the host named it: lost %d state %s items %+v", back.Lost, back.State, back.Items)
	}
}

// The message that continues a lost turn is marked as slk's, with no
// "Continued." line before it: the lost line says what happened. The
// reader's own Continue of a session he ended says it was continued.
func TestContinued_MarksSlksMessage(t *testing.T) {
	now := time.Unix(1_800_000_100, 0)
	tr := lostTranscript(t, pinned.StateWorking)
	tr.LoseNow(now)
	n := len(tr.Items)
	tr.Continued("Continue where you left off.", true, now)
	if len(tr.Items) != n+1 || !tr.Items[n].BySlk || tr.Items[n].Kind != ItemPrompt || tr.State != pinned.StateWorking || tr.Lost != NotLost {
		t.Errorf("items %+v state %s lost %d", tr.Items[n:], tr.State, tr.Lost)
	}
	ended := lostTranscript(t, pinned.StateWorking)
	ended.Apply(Event{N: 9, Exit: &Exit{ByStop: true}}, now)
	n = len(ended.Items)
	ended.Continued("Continue.", false, now)
	if len(ended.Items) != n+2 || ended.Items[n].Text != "Continued." || ended.Items[n+1].BySlk {
		t.Errorf("items %+v", ended.Items[n:])
	}
}
