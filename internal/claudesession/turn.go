package claudesession

import (
	"fmt"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// The turn that runs, as the panel shows it (docs/fork.md, "The session
// panel's turns"): a turn runs while the session works or waits on an
// ask, from the act or event that set it working (the reader's prompt,
// or claude's first line of a turn it starts by itself) to its result
// line. The transcript keeps where the turn's first item stands and
// when it started, and a turn's end keeps how far back its first item
// is (Item.Span), so the panel draws one line for the turn where it
// began: how long it works while it runs, how long it worked after.

type turnTrack struct {
	// TurnSince is when the turn that runs started: zero with none, and
	// for one slk did not see start (Adopted, an event of the replay).
	TurnSince time.Time
	// turnFrom is the turn's first item, counted from the transcript's
	// first item (Dropped and its index) and one more; 0 with no turn.
	turnFrom int
	// turnSeen is how many items the transcript had, the dropped ones
	// counted, when the act or event being applied began: a turn it
	// starts has its first item there. turnUnseen says slk did not see
	// that turn start.
	turnSeen   int
	turnUnseen bool
	// turnErr is the last error claude reported in the turn that runs,
	// in its own word ("rate_limit"); "" with none.
	turnErr string
}

// turnKnown says an act or an event begins here: a turn it starts has
// its first item next, and starts now.
func (t *Transcript) turnKnown() {
	t.turnSeen, t.turnUnseen = t.Dropped+len(t.Items), false
}

// turnTakenUp says slk takes up, here, a session in a turn it did not
// see start, or applies an event of the host's replay: a turn that
// begins here began while slk was away, and when is not known. The
// replay comes all at once when slk is back, so a start stamped then
// counted "Working for 3 s" of a turn an hour old.
func (t *Transcript) turnTakenUp() {
	t.turnSeen, t.turnUnseen = t.Dropped+len(t.Items), true
}

// turnState follows the state to s: a turn begins when the session
// works or asks after it did neither, and none runs in any other state.
func (t *Transcript) turnState(s pinned.SessionState, now time.Time) {
	inTurn := func(s pinned.SessionState) bool { return s == pinned.StateWorking || s == pinned.StateAsks }
	switch {
	case !inTurn(s):
		t.turnEnded()
	case inTurn(t.State):
	default:
		t.turnFrom, t.TurnSince = t.turnSeen+1, now
		if t.turnUnseen {
			t.TurnSince = time.Time{}
		}
	}
}

func (t *Transcript) turnEnded() {
	t.turnFrom, t.TurnSince, t.turnErr = 0, time.Time{}, ""
	t.comingSaid() // partial.go: a text still coming is what was written of it
}

// turnSpan is how many items before the transcript's last item the
// turn's first item stands: what the turn's end, just added, keeps.
func (t *Transcript) turnSpan() int {
	if t.turnFrom == 0 {
		return 0
	}
	return t.Dropped + len(t.Items) - t.turnFrom
}

// Turn is the turn that runs: at is the index in Items of its first
// item (len(Items) while it has none, less than 0 when that item was
// dropped), since when it started (zero when slk did not see it start).
// ok is false with no turn.
func (t *Transcript) Turn() (at int, since time.Time, ok bool) {
	if t.turnFrom == 0 || (t.State != pinned.StateWorking && t.State != pinned.StateAsks) {
		return 0, time.Time{}, false
	}
	return t.turnFrom - 1 - t.Dropped, t.TurnSince, true
}

// Took is how long a turn took, in the words its end has: "12 s",
// "1 min 5 s". The page counts a running turn in the same words
// (session.js, took).
func Took(d time.Duration) string {
	secs := int(d.Round(time.Second) / time.Second)
	if secs >= 60 {
		return fmt.Sprintf("%d min %d s", secs/60, secs%60)
	}
	return fmt.Sprintf("%d s", secs)
}
