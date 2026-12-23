package claudesession

import (
	"fmt"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// A session comes back (docs/fork.md, "A session comes back when its
// thread is opened"). A session whose process is gone and that nobody
// ended is lost, not ended: the claude host stopped or was killed, the
// Mac restarted. slk keeps showing it, and brings it back with claude
// --resume: one that was between turns at the reader's next message, one
// that was in a turn by itself (AfterLoss), as T3 Code's "Continue
// threads after restarts" does.

// EndedBy's values: who ended a session.
const (
	EndedByReader = "reader" // he pressed End session, or unpinned its thread
	EndedByClaude = "claude" // Claude Code exited by itself, or refused to resume
	// EndedGone: Claude Code no longer has the session (its file is gone),
	// so nothing continues it. Only a new session can be started.
	EndedGone = "gone"
	// EndedByHost: the claude host that ran it was stopped on request
	// (tools/claude-host.sh stop). The session is lost, not ended (Ended
	// stays ""): it comes back at the reader's message or Continue as any
	// lost one does, and slk never continues it by itself (AfterLoss).
	EndedByHost = "host"
)

// NotContinued is slk's sentence for why it did not continue a lost turn
// by itself. Every reason on a halted session's card reads this way, "slk"
// in lower case as everywhere, so the card says one thing in one form.
func NotContinued(because string) string {
	return "slk did not continue it by itself, because " + because
}

// Two of AfterLoss's reasons, by name: HostStopped for a session whose
// claude host was stopped on request, SettingOff for a lost turn while
// [claude_code] continue_after_restart is false.
var (
	HostStopped = NotContinued("you stopped the claude host.")
	SettingOff  = NotContinued("continue_after_restart is off in config.toml.")
)

// Lost is how a session went whose process is gone and that nobody ended.
type Lost int

const (
	// NotLost is a session that runs, or that the reader or Claude Code
	// ended.
	NotLost Lost = iota
	// LostIdle went between turns: nothing of its work is missing.
	LostIdle
	// LostTurn went in the middle of a turn.
	LostTurn
	// LostAsk went while it waited for the reader's answer.
	LostAsk
	// LostWork went between turns while slk saw work of it running in the
	// background (lostwork.go): the work's end would have started its
	// next turn, so it is continued as a lost turn is. Only a transcript
	// knows it (its line of the loss holds the work); the record says
	// LostIdle.
	LostWork
)

// lostIn is how a session in state s goes when its process does.
func lostIn(s pinned.SessionState) Lost {
	switch s {
	case pinned.StateWorking:
		return LostTurn
	case pinned.StateAsks:
		return LostAsk
	}
	return LostIdle
}

// Lost is how the session r records went, when no process runs it:
// NotLost when the reader or Claude Code ended it. One that went with a
// claude host stopped on request (EndedByHost) is lost too.
func (r Record) Lost() Lost {
	if r.Ended != "" || (r.EndedBy != "" && r.EndedBy != EndedByHost) {
		return NotLost
	}
	return lostIn(r.State)
}

// What slk continues by itself is bounded as T3 Code bounds it
// (RestartContinuation.ts, MAX_CONTINUATION_CHAIN and
// CONTINUATION_LOOP_WINDOW_MS): a turn that takes the host down each time
// it runs would otherwise be started again for ever.
const (
	// AutoContinueCap is how many times in AutoContinueWindow slk
	// continues one session by itself.
	AutoContinueCap    = 3
	AutoContinueWindow = 5 * time.Minute
)

// Loss is what slk knows as it finds a session's process gone.
type Loss struct {
	Record Record
	// Setting is [claude_code] continue_after_restart.
	Setting bool
	// Pinned says the session's thread is pinned here; Parked that it is
	// snoozed or settled.
	Pinned, Parked bool
	// Work says the session went between turns while slk saw work of it
	// running in the background that had not ended (LostWork).
	Work bool
	// Late says slk finds the loss more than ContinueWithin after the
	// claude host answered its dial: it read the session's record later
	// (a workspace it switched to), not as it started.
	Late bool
	Now  time.Time
}

// ContinueWithin is how long after the claude host answers slk's dial a
// loss it finds is one it continues by itself. T3 Code continues at its
// start alone (ProviderRuntimeRecoveryService.ts, trigger "startup").
const ContinueWithin = time.Minute

// Then is what slk does with a lost session.
type Then int

const (
	// StaysEnded: the reader or Claude Code ended it. It reads Stopped,
	// with Continue.
	StaysEnded Then = iota
	// ComesBackReady: it was between turns. It shows as it did, and its
	// process starts at the reader's next message.
	ComesBackReady
	// ContinuesByItself: its turn was lost. slk starts it again and sends
	// the continue message.
	ContinuesByItself
	// Waits: its turn or its question was lost, and slk does not continue
	// it by itself. It reads Halted until the reader continues it or
	// writes to it; the sentence with it says why slk did not, "" for a
	// lost question, where the loss itself is the reason. slk keeps the
	// sentence in the record (Record.HaltWhy), so the decision stands for
	// every slk that starts later; all but SettingOff, which each slk
	// says from its own setting.
	Waits
)

// AfterLoss is the one place that decides what happens to a session
// whose process is gone, and so the one place where a turn can start
// with nobody pressing anything. It follows T3 Code's rules
// (RestartContinuation.ts, continueRestartedRun):
//
//   - never a session the reader or Claude Code ended ("stop-requested",
//     "source-ineligible"), and never one whose thread is not pinned
//     ("archived", "deleted");
//   - a session between turns is not continued, there is nothing to
//     continue: it comes back at his next message. One that slk saw
//     running work in the background then is continued as a lost turn
//     is (the work's end would have started its next turn); one whose
//     work slk does not know (it missed lines) is not;
//   - a lost turn is decided once: one a slk already decided to leave
//     waiting (Record.HaltWhy) waits, with the words of that decision,
//     whatever changed since (a later slk's start, the time, a snooze
//     that ended). The setting being off is not kept there: a slk that
//     starts once it is on decides the loss anew;
//   - never a session whose claude host was stopped on request
//     (tools/claude-host.sh stop is the one switch that stops sessions,
//     so nothing it stopped starts again by itself): it waits, and only
//     a host that died unasked (a kill, a crash, a restart of the Mac)
//     is a loss slk continues;
//   - a session that waited for his answer waits for him still
//     ("runtime-request");
//   - the setting off ("disabled"), or its thread snoozed or settled
//     ("snoozed", "settled"): it waits;
//   - only as slk starts or finds the host again, not at a later read
//     of the session's record (T3 Code's trigger "startup");
//   - never twice for the same lost turn ("already-dispatched"): a
//     continue slk sent and did not see start is not sent again;
//   - never more than AutoContinueCap times in AutoContinueWindow
//     ("restart-limit").
func AfterLoss(l Loss) (Then, string) {
	r := l.Record
	lost := r.Lost()
	switch {
	case lost == NotLost || !l.Pinned:
		return StaysEnded, ""
	case lost == LostIdle && !l.Work:
		return ComesBackReady, ""
	case r.HaltWhy != "":
		return Waits, r.HaltWhy
	case r.EndedBy == EndedByHost:
		return Waits, HostStopped
	case lost == LostAsk:
		return Waits, ""
	case !l.Setting:
		return Waits, SettingOff
	case l.Parked:
		return Waits, NotContinued("its thread is snoozed or settled.")
	case l.Late:
		return Waits, NotContinued("it found the loss only when it read this workspace, some time after it started.")
	case r.AutoContinueOpen:
		return Waits, NotContinued("it already did so once and did not see the session start.")
	case recentContinues(r, l.Now) >= AutoContinueCap:
		return Waits, NotContinued(fmt.Sprintf("it already did so %d times in %d minutes and lost the session each time.", AutoContinueCap, int(AutoContinueWindow/time.Minute)))
	}
	return ContinuesByItself, ""
}

// recentContinues is how many times slk continued r's session by itself
// in the AutoContinueWindow before now.
func recentContinues(r Record, now time.Time) int {
	n := 0
	for _, at := range r.AutoContinued {
		if at != 0 && !time.Unix(at, 0).Before(now.Add(-AutoContinueWindow)) {
			n++
		}
	}
	return n
}

// ContinuedByItself is r as slk keeps it once it decided to continue its
// session by itself at now: the time joins AutoContinued, the oldest
// going, and the continue is open until slk sees it start.
func (r Record) ContinuedByItself(now time.Time) Record {
	copy(r.AutoContinued[:], r.AutoContinued[1:])
	r.AutoContinued[len(r.AutoContinued)-1] = now.Unix()
	r.AutoContinueOpen = true
	return r
}

// The transcript's line where a session was lost. It marks the place
// only: what was lost (a turn, a question) is said once, on the card or
// by the message slk sent.
const (
	lostInTurn = "slk lost the session here. What it did after this is not shown."
	lostAtAsk  = "slk lost the session here."
	// Between turns nothing of the transcript is missing: the line stands
	// only over the work it ran in the background then (lostwork.go).
	lostBetweenTurns = lostAtAsk
)

// lostLine is the transcript's line where a session was lost, "" for one
// lost between turns: nothing of it is missing.
func lostLine(l Lost) string {
	switch l {
	case LostTurn:
		return lostInTurn
	case LostAsk:
		return lostAtAsk
	}
	return ""
}

// haltSentence is how the pinned thread's row says a lost session
// halted, in the words its card uses.
func haltSentence(l Lost) string {
	switch l {
	case LostAsk:
		return "slk lost its session while it waited for your answer."
	case LostWork:
		return "slk lost its session while it ran work in the background."
	}
	return "slk lost its session in the middle of a turn."
}

// LoseNow records that the session's process is gone and nobody ended it:
// the transcript stops where it is, with a line there when a turn or a
// question was cut, and keeps how it went (Lost) and what it asked. A
// session that already stopped stays as it is.
func (t *Transcript) LoseNow(now time.Time) {
	if t.State == pinned.StateStopped {
		return
	}
	lost, question := lostIn(t.State), t.Session().Question
	t.Exit, t.Asks = nil, nil
	t.setState(pinned.StateStopped, now)
	t.lose(lost, question, now)
	t.workLost(now) // lostwork.go
}

// lose marks a stopped transcript lost.
func (t *Transcript) lose(lost Lost, question string, at time.Time) {
	t.Lost, t.LostQuestion, t.HaltWhy = lost, "", ""
	if lost == LostAsk {
		t.LostQuestion = question
	}
	if words := lostLine(lost); words != "" && !t.endsLost() {
		t.add(Item{Kind: ItemLost, Text: words, At: at})
	}
	t.Gen++
}

// endsLost says the transcript's last item is already the line of a loss:
// the items slk kept of a session it lost while it ran end with it.
func (t *Transcript) endsLost() bool {
	n := len(t.Items)
	return n > 0 && t.Items[n-1].Kind == ItemLost
}

// EndedWith ends a session no process runs with e, whether it was lost
// or had ended already: the reader ended it (ByStop), or it cannot come
// back (Reason). It reads Stopped from here.
func (t *Transcript) EndedWith(e Exit) {
	if t.State != pinned.StateStopped {
		return
	}
	t.Lost, t.LostQuestion, t.HaltWhy, t.AwaitsHost = NotLost, "", "", false
	t.Exit = &e
	t.Gen++
}

// HaltedFor records why slk does not continue the lost session by itself.
func (t *Transcript) HaltedFor(why string) {
	if t.Lost != NotLost && t.HaltWhy != why {
		t.HaltWhy = why
		t.Gen++
	}
}

// Halted says the session was lost in a turn, at a question or with work
// running in the background, and waits for the reader: it reads Halted.
func (t *Transcript) Halted() bool {
	return t.State == pinned.StateStopped && (t.Lost == LostTurn || t.Lost == LostAsk || t.Lost == LostWork)
}

// Asleep says the session was lost between turns: it shows as it did
// while it ran, and its process starts at the reader's next message.
func (t *Transcript) Asleep() bool {
	return t.State == pinned.StateStopped && t.Lost == LostIdle
}

// ComesBack says no process runs the session and nobody ended it: the
// reader's next message, or Continue, brings it back.
func (t *Transcript) ComesBack() bool { return t.State == pinned.StateStopped && t.Lost != NotLost }
