package pinned

import (
	"sort"
	"time"
)

// checking says slk has not read the thread again since it started or
// since a socket gap, so what its agent does is not known yet. A thread
// with no agent has nothing to check.
func checking(t Thread) bool { return !t.Facts.Checked && t.Facts.AgentName != "" }

// snoozed says he snoozed the thread and it has not woken by now.
func snoozed(t Thread, now time.Time) bool {
	return t.UntilWoken || (!t.SnoozeUntil.IsZero() && now.Before(t.SnoozeUntil))
}

// wokeAt is when its snooze ran out, or zero. A snooze that ran out
// before slk recorded it counts from its stored time, so the row reads
// "Woke" and sorts the same before and after slk writes WokeAt.
func wokeAt(t Thread, now time.Time) time.Time {
	if !t.WokeAt.IsZero() {
		return t.WokeAt
	}
	if !t.UntilWoken && !t.SnoozeUntil.IsZero() && !now.Before(t.SnoozeUntil) {
		return t.SnoozeUntil
	}
	return time.Time{}
}

// liveSession says a session runs on the thread: started and not
// stopped by him.
func liveSession(t Thread) bool {
	return t.Session.State != NoSession && t.Session.State != StateStopped
}

// slackCause is what Slack alone says he is needed for: the agent asks
// him, or a person mentioned him. The agent's ask does not count while
// slk is still reading the thread or while its newest post waits for
// its verdict.
func slackCause(t Thread) Cause {
	if t.Facts.Agent == AgentBlocked && !t.Facts.VerdictPending && !checking(t) {
		return AgentAsks
	}
	if t.Facts.Mention != nil {
		return Mentioned
	}
	return NoCause
}

// CauseOf is why the thread needs him: the first of a halted session,
// a session that asks, Slack's agent that asks, an unread mention.
func CauseOf(t Thread) Cause {
	switch t.Session.State {
	case StateHalted:
		return SessionHalted
	case StateAsks:
		return SessionAsks
	}
	return slackCause(t)
}

// GroupOf is where the thread sits, by the first rule that matches:
// snoozed, settled, needs him, either side works (UnitKind), else the
// list. While the newest post waits for its verdict and neither side
// works, the thread keeps the group it had (Facts.GroupBefore), unless
// something that needs no verdict needs him.
func GroupOf(t Thread, now time.Time) Group {
	if snoozed(t, now) {
		return Snoozed
	}
	if !t.SettledAt.IsZero() {
		return Settled
	}
	if CauseOf(t) != NoCause {
		return Needs
	}
	if unitKind(t, now) == KindWorking {
		return Working
	}
	if t.Facts.VerdictPending {
		switch t.Facts.GroupBefore {
		case Needs, Working:
			return t.Facts.GroupBefore
		}
		return List
	}
	// Slack's agent works under the word Checking.
	if t.Facts.Agent == AgentWorking {
		return Working
	}
	return List
}

// slackActivityAt is the newest activity of the thread alone, whatever
// its session does: a message (his own included, an agent's post only
// once its verdict lands), pinning, waking, coming back from Settled, a
// verdict landing. Readers take the unit's (ActivityAt).
func slackActivityAt(t Thread) time.Time {
	at := t.Facts.NewestAt
	for _, c := range []time.Time{t.PinnedAt, t.WokeAt, t.UnsettledAt, t.Facts.VerdictAt} {
		if c.After(at) {
			at = c
		}
	}
	// A snooze that ran out but is not recorded yet: its wake is activity.
	// A thread still snoozed sorts by its wake time, never by this.
	if !t.UntilWoken && t.SnoozeUntil.After(at) {
		at = t.SnoozeUntil
	}
	return at
}

// HasNews says the thread came back with something to read: a post
// waiting for its verdict, a snooze that ran out, an agent or a
// session's turn that finished since he looked, or unread replies.
func HasNews(t Thread, now time.Time) bool {
	return t.Facts.VerdictPending || !wokeAt(t, now).IsZero() ||
		!t.Facts.AgentDoneAt.IsZero() || !t.Session.DoneAt.IsZero() || t.Facts.Unread > 0
}

// causeRank sorts rows that need him; a row kept among them only by a
// pending verdict has no cause and goes last.
func causeRank(c Cause) int {
	if c == NoCause {
		return int(Mentioned) + 1
	}
	return int(c)
}

func keyLess(a, b Key) bool {
	if a.Team != b.Team {
		return a.Team < b.Team
	}
	if a.Channel != b.Channel {
		return a.Channel < b.Channel
	}
	return a.Thread < b.Thread
}

type row struct {
	t        Thread
	cause    Cause
	activity time.Time
}

func newestFirst(a, b row) bool {
	if !a.activity.Equal(b.activity) {
		return a.activity.After(b.activity)
	}
	return keyLess(a.t.Key, b.t.Key)
}

// Order is the sidebar's order: rows that need him by cause and then
// newest activity, the list by the place he gave a row by hand and else
// by newest activity (listLess), Working by newest activity (a thread in
// a ThreadGroup whose agent works stays in the list), Snoozed by
// soonest wake with "until woken" last, Settled by newest settled.
//
// With held, the held key keeps its group and its index there whatever
// its facts say; the one thing that goes above it is another thread
// whose session is halted. With QuietBelowWorking, list rows with no
// news go to QuietBelow.
//
// A tick of now alone changes the order only where a snooze runs out.
// Auto-settle is slk's to write (AutoSettleDue, NextDue), so the order
// moves when the settle is stored, not before.
func Order(ts []Thread, held *Held, now time.Time, o Options) Sidebar {
	var needs, list, quiet, working, snoozedRows, settled []row
	var heldRow *row
	for _, t := range ts {
		r := row{t: t, cause: CauseOf(t), activity: ActivityAt(t)}
		if held != nil && t.Key == held.Key {
			heldRow = &r
			continue
		}
		g := GroupOf(t, now)
		// A grouped thread stays with its group while its agent works.
		if g == Working && t.ThreadGroup != 0 {
			g = List
		}
		switch g {
		case Needs:
			needs = append(needs, r)
		case Working:
			working = append(working, r)
		case Snoozed:
			snoozedRows = append(snoozedRows, r)
		case Settled:
			settled = append(settled, r)
		default:
			if o.QuietBelowWorking && !HasNews(t, now) {
				quiet = append(quiet, r)
			} else {
				list = append(list, r)
			}
		}
	}
	sort.Slice(needs, func(i, j int) bool {
		a, b := needs[i], needs[j]
		if ra, rb := causeRank(a.cause), causeRank(b.cause); ra != rb {
			return ra < rb
		}
		return newestFirst(a, b)
	})
	for _, rs := range [][]row{list, quiet} {
		sort.Slice(rs, func(i, j int) bool { return listLess(rs[i].t, rs[j].t) }) // place.go
	}
	sort.Slice(working, func(i, j int) bool { return newestFirst(working[i], working[j]) })
	sort.Slice(snoozedRows, func(i, j int) bool {
		a, b := snoozedRows[i], snoozedRows[j]
		if a.t.UntilWoken != b.t.UntilWoken {
			return !a.t.UntilWoken
		}
		if !a.t.UntilWoken && !a.t.SnoozeUntil.Equal(b.t.SnoozeUntil) {
			return a.t.SnoozeUntil.Before(b.t.SnoozeUntil)
		}
		return newestFirst(a, b)
	})
	sort.Slice(settled, func(i, j int) bool {
		a, b := settled[i], settled[j]
		if !a.t.SettledAt.Equal(b.t.SettledAt) {
			return a.t.SettledAt.After(b.t.SettledAt)
		}
		return keyLess(a.t.Key, b.t.Key)
	})

	if heldRow != nil {
		insert := func(rs []row) []row {
			i := min(max(held.Index, 0), len(rs))
			return append(rs[:i:i], append([]row{*heldRow}, rs[i:]...)...)
		}
		switch held.Group {
		case Needs:
			needs = insert(needs)
			// A halted session is the one thing that goes above a held row.
			var halted, rest []row
			for _, r := range needs {
				if r.t.Key != held.Key && r.cause == SessionHalted {
					halted = append(halted, r)
				} else {
					rest = append(rest, r)
				}
			}
			needs = append(halted, rest...)
		case Working:
			working = insert(working)
		case Snoozed:
			snoozedRows = insert(snoozedRows)
		case Settled:
			settled = insert(settled)
		default:
			if o.QuietBelowWorking && held.Quiet {
				quiet = insert(quiet)
			} else {
				list = insert(list)
			}
		}
	}

	keys := func(rs []row) []Key {
		if len(rs) == 0 {
			return nil
		}
		out := make([]Key, len(rs))
		for i, r := range rs {
			out[i] = r.t.Key
		}
		return out
	}
	return Sidebar{
		Top:        append(keys(needs), keys(list)...),
		Needs:      len(needs),
		QuietBelow: keys(quiet),
		Working:    keys(working),
		Snoozed:    keys(snoozedRows),
		Settled:    keys(settled),
	}
}

// HoldAt is the slot to keep while k is open, read from the sidebar he
// sees, so the row stays where he clicked it. It is nil when k is not
// in s. When he moves the open thread himself, slk holds it again from
// Order without a hold, so it takes its real place at once.
func HoldAt(s Sidebar, k Key) *Held {
	find := func(ks []Key) int {
		for i, x := range ks {
			if x == k {
				return i
			}
		}
		return -1
	}
	if i := find(s.Top); i >= 0 {
		if i < s.Needs {
			return &Held{Key: k, Group: Needs, Index: i}
		}
		return &Held{Key: k, Group: List, Index: i - s.Needs}
	}
	if i := find(s.QuietBelow); i >= 0 {
		return &Held{Key: k, Group: List, Index: i, Quiet: true}
	}
	for _, g := range []struct {
		g  Group
		ks []Key
	}{{Working, s.Working}, {Snoozed, s.Snoozed}, {Settled, s.Settled}} {
		if i := find(g.ks); i >= 0 {
			return &Held{Key: k, Group: g.g, Index: i}
		}
	}
	return nil
}

// Returns says whether e brings a parked thread back: wake clears its
// snooze, unsettle clears its settle. Something that needs him (the
// agent's question, a mention, its session asking or halting) brings
// back a snoozed or a settled thread. His own message brings back a
// settled one. Any other reply brings back a settled one only by
// default, and never a snoozed one.
func Returns(t Thread, e Event, o Options) (wake, unsettle bool) {
	isSnoozed := t.UntilWoken || !t.SnoozeUntil.IsZero()
	isSettled := !t.SettledAt.IsZero()
	switch e {
	case AgentAsked, MentionArrived, SessionAsked, SessionHaltedEvent:
		return isSnoozed, isSettled
	case OwnReply:
		return false, isSettled
	case Reply:
		return false, isSettled && !o.SettledReturnsOnlyForHim
	}
	return false, false
}
