package claudesession

import (
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// betweenTurnsWithAgents is a session whose turn ended with two agents
// running in the background (the "agents" recording, up to its result).
func betweenTurnsWithAgents(t *testing.T) *Transcript {
	t.Helper()
	events, _, _, _ := midway(t) // work_test.go
	tr := NewTranscript(fixtureKey, "/work/project", "two agents", t0)
	for _, e := range events {
		tr.Apply(e, t0)
		if isResult(e) {
			break
		}
	}
	sameWork(t, "before", tr, "agent Review the cache code", "agent Write the cache tests")
	return tr
}

func lostLineOf(t *testing.T, tr *Transcript) Item {
	t.Helper()
	if !tr.endsLost() {
		t.Fatalf("the transcript does not end with the line of the loss: %+v", tr.Items[len(tr.Items)-1])
	}
	return tr.Items[len(tr.Items)-1]
}

func whats(work []Work) string {
	var out []string
	for _, w := range work {
		out = append(out, string(w.Kind)+" "+w.What)
	}
	return strings.Join(out, "; ")
}

const twoAgents = "agent Review the cache code; agent Write the cache tests"

// A session lost between turns while slk saw work of it running in the
// background is lost with that work: the line of the loss holds what
// ran, the live tracker holds none (a new process runs none of it), and
// it reads Halted, as a lost turn does, not asleep.
func TestLostWork_BetweenTurnsTheLineHoldsWhatRanAndItIsNotAsleep(t *testing.T) {
	tr := betweenTurnsWithAgents(t)
	tr.LoseNow(t0.Add(time.Minute))
	line := lostLineOf(t, tr)
	if line.Text != "slk lost the session here." || whats(line.Work) != twoAgents || line.WorkUnknown {
		t.Errorf("the line: %q, work %s, not known %t", line.Text, whats(line.Work), line.WorkUnknown)
	}
	if tr.Lost != LostWork || !tr.Halted() || tr.Asleep() || len(tr.Work.Tasks) != 0 || tr.Work.Unknown {
		t.Errorf("lost %d, halted %t, asleep %t, live work %+v", tr.Lost, tr.Halted(), tr.Asleep(), tr.Work)
	}
	if s := tr.Session(); s.State != pinned.StateHalted || s.HaltSentence != "slk lost its session while it ran work in the background." {
		t.Errorf("its row: %s %q", s.State, s.HaltSentence)
	}
}

// Lost in a turn, the line that was there for the turn holds the work
// too, and the session is a lost turn as before.
func TestLostWork_InATurnTheTurnsLineHoldsIt(t *testing.T) {
	tr := betweenTurnsWithAgents(t)
	tr.Prompted("go on", t0)
	tr.LoseNow(t0.Add(time.Minute))
	line := lostLineOf(t, tr)
	if line.Text != lostInTurn || whats(line.Work) != twoAgents || tr.Lost != LostTurn {
		t.Errorf("the line: %q, work %s, lost %d", line.Text, whats(line.Work), tr.Lost)
	}
}

// With nothing running and nothing missed, a session lost between turns
// has no line and is asleep, as before.
func TestLostWork_NothingRunningLeavesTheTranscriptAsItIs(t *testing.T) {
	tr := lostTranscript(t, pinned.StateFollowing)
	n := len(tr.Items)
	tr.LoseNow(t0)
	if len(tr.Items) != n || tr.Lost != LostIdle || !tr.Asleep() {
		t.Errorf("items %d (were %d), lost %d, asleep %t", len(tr.Items), n, tr.Lost, tr.Asleep())
	}
}

// When slk missed lines and saw no work, it cannot say what ran: the
// line says so. Between turns the session then waits for the reader
// (asleep), and the line says that too; in a turn it is a lost turn.
func TestLostWork_NotKnownIsSaidAndBetweenTurnsItWaits(t *testing.T) {
	idle := lostTranscript(t, pinned.StateFollowing)
	idle.Work = WorkState{Unknown: true}
	idle.LoseNow(t0)
	line := lostLineOf(t, idle)
	if want := "slk lost the session here. slk does not know what it ran in the background: it missed lines of the session. So it waits for your message."; line.Text != want || !line.WorkUnknown || len(line.Work) != 0 {
		t.Errorf("between turns: %q, not known %t, work %+v", line.Text, line.WorkUnknown, line.Work)
	}
	if idle.Lost != LostIdle || !idle.Asleep() {
		t.Errorf("between turns: lost %d, asleep %t", idle.Lost, idle.Asleep())
	}
	turn := lostTranscript(t, pinned.StateWorking)
	turn.Work = WorkState{Unknown: true}
	turn.LoseNow(t0)
	if line := lostLineOf(t, turn); line.Text != lostInTurn+" slk does not know what it ran in the background: it missed lines of the session." || turn.Lost != LostTurn {
		t.Errorf("in a turn: %q, lost %d", line.Text, turn.Lost)
	}
}

// The note slk adds to the message that resumes a lost session, word
// for word, for each thing it can know.
func TestRestartNote_SaysWhatSlkSawRunning(t *testing.T) {
	const head = "Note from slk, the app that runs this session, not from the user: the process that ran this session ended, and a new process continues it. " +
		"Nothing the old process ran in the background (a background command, a subagent, a monitor) can be reached from here, and no output of it will arrive, so do not wait for any. "
	const again = "Start again what you still need. A background command can outlive the process that started it, so before you start one again, check that it is not still running (a port it holds, a lock, its process)."
	nothing := lostTranscript(t, pinned.StateWorking)
	if got := nothing.RestartNote(); got != "" {
		t.Errorf("a session that runs: %q", got)
	}
	nothing.LoseNow(t0)
	if got, want := nothing.RestartNote(), head+"slk saw nothing running in the background."; got != want {
		t.Errorf("nothing running:\n%s\nwant\n%s", got, want)
	}
	some := betweenTurnsWithAgents(t)
	some.LoseNow(t0)
	if got, want := some.RestartNote(), head+"slk saw these running in the background:\n- agent: Review the cache code\n- agent: Write the cache tests\n"+again; got != want {
		t.Errorf("two agents:\n%s\nwant\n%s", got, want)
	}
	// slk's own lines after the line of the loss (why it waits, a refusal) do not hide it.
	some.Noted("slk could not continue it.", t0)
	if got := some.RestartNote(); !strings.Contains(got, "- agent: Review the cache code") {
		t.Errorf("after a line of slk's: %s", got)
	}
	more := betweenTurnsWithAgents(t)
	more.Work.Unknown = true
	more.LoseNow(t0)
	if got, want := more.RestartNote(), head+"slk saw these running in the background, and missed lines of the session, so there may be more:\n- agent: Review the cache code\n- agent: Write the cache tests\n"+again; got != want {
		t.Errorf("two agents and lines missed:\n%s\nwant\n%s", got, want)
	}
	unknown := lostTranscript(t, pinned.StateWorking)
	unknown.Work = WorkState{Unknown: true}
	unknown.LoseNow(t0)
	if got, want := unknown.RestartNote(), head+"slk does not know what ran in the background: it missed lines of the session. "+again; got != want {
		t.Errorf("not known:\n%s\nwant\n%s", got, want)
	}
	long := lostTranscript(t, pinned.StateWorking)
	long.Work = WorkState{Tasks: []Work{{ID: "b1", Kind: WorkCommand, What: strings.Repeat("x", 500)}}}
	long.LoseNow(t0)
	if got := long.RestartNote(); !strings.Contains(got, "- command: "+strings.Repeat("x", maxNoteWhat-1)+"…\n") {
		t.Errorf("a long name is cut at %d: %s", maxNoteWhat, got)
	}
}

// Continued gives back the prompt the host is to send: the message, then
// the note. The transcript keeps the two apart on one item, and the
// host's echo of the whole prompt adds no second message, in the slk that
// sent it and in one that restarted on its kept copy.
func TestContinued_TheSessionGetsTheNoteAfterTheMessage(t *testing.T) {
	tr := betweenTurnsWithAgents(t)
	tr.LoseNow(t0)
	note := tr.RestartNote()
	n := len(tr.Items)
	sent := tr.Continued("Continue.", true, t0)
	if sent != "Continue.\n\n"+note || !strings.Contains(sent, "- agent: Write the cache tests") {
		t.Fatalf("sent %q", sent)
	}
	if len(tr.Items) != n+1 || tr.Items[n].Text != "Continue." || tr.Items[n].Note != note || !tr.Items[n].BySlk {
		t.Fatalf("items %+v", tr.Items[n:])
	}
	if len(tr.Work.Tasks) != 0 || tr.Lost != NotLost {
		t.Errorf("continued: work %+v, lost %d", tr.Work, tr.Lost)
	}
	kept := append([]Item(nil), tr.Items...)
	tr.Apply(Event{N: 1, Prompt: &Prompt{Text: sent}}, t0)
	if len(tr.Items) != n+1 {
		t.Errorf("the host's echo added a message: %+v", tr.Items[n:])
	}
	again := Restored(fixtureKey, Record{State: pinned.StateWorking, ItemsRun: "r2"}, kept, t0)
	again.Adopted(HostSession{Run: "r2", InTurn: true}, t0)
	again.Apply(Event{N: 1, Prompt: &Prompt{Text: sent}}, t0)
	if len(again.Items) != n+1 {
		t.Errorf("after a restart the host's echo added a message: %+v", again.Items[n:])
	}
	// A session that was ended, not lost, gets no note.
	ended := lostTranscript(t, pinned.StateWorking)
	ended.Apply(Event{N: 9, Exit: &Exit{ByStop: true}}, t0)
	if sent := ended.Continued("Continue.", false, t0); sent != "Continue." {
		t.Errorf("an ended session got %q", sent)
	}
}

// A restored session keeps the work slk kept of it until the host says
// whether it runs. Running in the same process, its work is live again
// and no line of a loss stays; gone, the work is on the line, and a
// session that was between turns is lost with work from then on, also
// for a slk that starts later on the kept items.
func TestRestored_TheKeptWorkIsLostOnlyOnceTheHostSaysItIsGone(t *testing.T) {
	live := betweenTurnsWithAgents(t)
	rec := Record{State: pinned.StateFollowing, ItemsRun: "r1"}
	restored := func() *Transcript {
		tr := Restored(fixtureKey, rec, append([]Item(nil), live.Items...), t0)
		tr.Work = live.Work
		return tr
	}
	n := len(live.Items)

	runs := restored()
	runs.HostSaid() // no host answered yet
	if whats(lostLineOf(t, runs).Work) != twoAgents {
		t.Fatalf("with no host: %+v", runs.Items[len(runs.Items)-1])
	}
	runs.Adopted(HostSession{Run: "r1"}, t0) // a host answers later, and runs it still
	sameWork(t, "found running in the same process", runs, "agent Review the cache code", "agent Write the cache tests")
	if len(runs.Items) != n || runs.Lost != NotLost {
		t.Errorf("found running: %d items (were %d), lost %d", len(runs.Items), n, runs.Lost)
	}

	gone := restored()
	if gone.Lost != LostIdle || !gone.AwaitsHost || len(gone.Items) != n {
		t.Fatalf("before the host says: lost %d, awaits %t, %d items", gone.Lost, gone.AwaitsHost, len(gone.Items))
	}
	gone.HostSaid()
	if whats(lostLineOf(t, gone).Work) != twoAgents || gone.Lost != LostWork || len(gone.Work.Tasks) != 0 {
		t.Errorf("gone: lost %d, live work %+v, line %+v", gone.Lost, gone.Work, gone.Items[len(gone.Items)-1])
	}
	later := Restored(fixtureKey, rec, append([]Item(nil), gone.Items...), t0)
	if later.Lost != LostWork || !later.Halted() || len(later.Items) != n+1 {
		t.Errorf("a slk that starts later: lost %d, halted %t, %d items", later.Lost, later.Halted(), len(later.Items))
	}
}
