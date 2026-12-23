package pinned

import (
	"testing"
	"time"
)

// Every pair of the Slack thread's word and the session's state, and
// the one word the two show (UnitKind).
func TestUnitKind_EveryPairOfTheSlackThreadsWordAndTheSessionsState(t *testing.T) {
	sessions := []SessionState{NoSession, StateCatchingUp, StateFollowing, StateReading, StateStopped, StateWorking, StateAsks, StateHalted}
	const (
		waits = KindSessionWaits
		works = KindWorking
		halt  = KindHalted
	)
	// Each row is the Slack thread's word, then the unit's with no
	// session and with one that catches up, follows, reads or stopped
	// (all five the Slack thread's own), then with one that works a
	// turn, one that asks, and one that halted.
	table := []struct {
		slack                Kind
		working, asks, halts Kind
	}{
		// He parked it: nothing moves it at read time. An ask brings it
		// back by a write (Returns).
		{KindSnoozed, KindSnoozed, KindSnoozed, KindSnoozed},
		{KindSettled, KindSettled, KindSettled, KindSettled},
		// Slack's side needs him: only the session's ask goes before it.
		{KindAgentWaits, KindAgentWaits, waits, KindAgentWaits},
		{KindMentioned, KindMentioned, waits, KindMentioned},
		// Checking stands under a halted session.
		{KindChecking, works, waits, KindChecking},
		// The rest.
		{KindPending, works, waits, halt},
		{KindWorking, works, waits, halt},
		{KindWoke, works, waits, halt},
		{KindDone, works, waits, halt},
		{KindNew, works, waits, halt},
		{KindTime, works, waits, halt},
	}
	n := 0
	for _, row := range table {
		want := map[SessionState]Kind{StateWorking: row.working, StateAsks: row.asks, StateHalted: row.halts}
		for _, st := range sessions {
			w, ok := want[st]
			if !ok {
				w = row.slack
			}
			n++
			if got := UnitKind(true, row.slack, Session{State: st}); got != w {
				t.Errorf("Slack %q, session %q: %q, want %q", row.slack, st, got, w)
			}
		}
	}
	if n != 11*8 {
		t.Fatalf("%d pairs, want every one of 88", n)
	}
	// The table has every word a Slack thread alone can show.
	rows := map[Kind]bool{}
	for _, row := range table {
		rows[row.slack] = true
	}
	everyState(func(th Thread) {
		if k := slackWord(th, now).Kind; !rows[k] {
			t.Fatalf("the table has no row for the Slack word %q", k)
		}
	})

	// A turn of the session ended and he has not opened the thread
	// since: every pair again. Done shows where the Slack thread had
	// unread replies or only the time, and nowhere else; a session that
	// works, asks or halted says so as above.
	done := map[Kind]Kind{KindNew: KindDone, KindTime: KindDone}
	for _, row := range table {
		want := map[SessionState]Kind{StateWorking: row.working, StateAsks: row.asks, StateHalted: row.halts}
		for _, st := range sessions {
			w, ok := want[st]
			if !ok {
				w = row.slack
				if d, ok := done[row.slack]; ok {
					w = d
				}
			}
			if got := UnitKind(true, row.slack, Session{State: st, DoneAt: at(9, 58, 0)}); got != w {
				t.Errorf("Slack %q, session %q with a turn that ended unseen: %q, want %q", row.slack, st, got, w)
			}
		}
	}

	// A thread with no Slack thread: its status is its session's alone,
	// over his parking and the Woke after a snooze. Whatever else the
	// Slack word is, it does not count: idle, the thread reads the time.
	for _, row := range table {
		parked := row.slack == KindSnoozed || row.slack == KindSettled
		idle := KindTime
		if parked || row.slack == KindWoke {
			idle = row.slack
		}
		want := map[SessionState]Kind{StateWorking: works, StateAsks: waits, StateHalted: halt}
		for _, st := range sessions {
			w, ok := want[st]
			if !ok || parked {
				w = idle
			}
			if got := UnitKind(false, row.slack, Session{State: st}); got != w {
				t.Errorf("no Slack thread, word %q, session %q: %q, want %q", row.slack, st, got, w)
			}
		}
		w := KindDone
		if idle != KindTime {
			w = idle
		}
		if got := UnitKind(false, row.slack, Session{State: StateFollowing, DoneAt: at(9, 58, 0)}); got != w {
			t.Errorf("no Slack thread, word %q, a turn that ended unseen: %q, want %q", row.slack, got, w)
		}
	}
}

// A thread and its Claude Code session are one unit with one status
// (unit.go): the row's word, its group, its cause and the sentence under
// the header say the same thing.
func TestAThreadAndItsSessionShowOneStatus(t *testing.T) {
	m := mention("Ines Okafor", "can you sign off?", at(9, 12, 0))
	ask := asks("Two lines or one?", at(9, 58, 0))
	working := session(StateWorking, at(9, 58, 0))
	asking := func(t *Thread) {
		session(StateAsks, at(9, 58, 0))(t)
		t.Session.Question = "May it run Bash: make build?"
	}
	waits := Word{KindSessionWaits, "Waits for you", ShapePause, ToneAmber, 600, false}
	slackWaits := Word{KindAgentWaits, "Waits for you", ShapePause, ToneAmber, 600, false}
	mentioned := Word{KindMentioned, "Mentioned you", ShapeAt, ToneAmber, 600, false}
	works := Word{KindWorking, "Working", ShapeArc, ToneBlue, 600, false}
	sessionLine := ThirdLine{By: "Session:", Text: "May it run Bash: make build?", Lines: 2}
	sessionAsked := "Your Claude Code session asked you a question at 9:58 AM."
	sessionWorks := "Your Claude Code session has been working since 9:58 AM."
	done := Word{KindDone, "Done", ShapeCheck, ToneInk, 600, false}
	sessionDone := "Your Claude Code session finished a turn at 9:58 AM."
	turnDone := func(t *Thread) {
		session(StateFollowing, at(9, 58, 0))(t)
		t.Session.DoneAt = at(9, 58, 0)
	}
	noSlack := func(t *Thread) { t.Key.Channel = "" }
	agentDone := func(t *Thread) {
		agent(AgentIdle)(t)
		t.Facts.AgentDoneAt = at(9, 40, 0)
	}
	cases := []struct {
		name     string
		t        Thread
		word     Word
		group    Group
		cause    Cause
		sentence string
		line     ThirdLine
	}{
		// 1. Either side needs him. A session that asks him goes first.
		{"a quiet thread whose session asks", th("a", asking), waits, Needs, SessionAsks, sessionAsked, sessionLine},
		{"Slack's agent works and the session asks", th("a", agent(AgentWorking), asking), waits, Needs, SessionAsks, sessionAsked, sessionLine},
		{"Slack's agent asks and the session asks", th("a", ask, asking), waits, Needs, SessionAsks, sessionAsked, sessionLine},
		{"a mention and the session asks", th("a", m, asking), waits, Needs, SessionAsks, sessionAsked, sessionLine},
		{"slk is checking and the session asks", th("a", agent(AgentIdle), notChecked(), asking), waits, Needs, SessionAsks, sessionAsked, sessionLine},
		{"a verdict is pending and the session asks", th("a", pending(List, at(10, 1, 0)), asking), waits, Needs, SessionAsks, sessionAsked, sessionLine},

		// Slack's side needs him while the session works: the row says
		// which side, in Slack's words.
		{"Slack's agent asks and the session works", th("a", ask, working), slackWaits, Needs, AgentAsks, "Claude in Slack asked you a question at 9:58 AM.", ThirdLine{By: "Claude:", Text: "Two lines or one?", Lines: 2}},
		{"a mention and the session works", th("a", m, working), mentioned, Needs, Mentioned, "Ines Okafor mentioned you at 9:12 AM.", ThirdLine{By: "Ines:", Text: "can you sign off?", Lines: 2}},
		{"Slack's agent asks and the session follows", th("a", ask, session(StateFollowing, at(9, 0, 0))), slackWaits, Needs, AgentAsks, "Claude in Slack asked you a question at 9:58 AM.", ThirdLine{By: "Claude:", Text: "Two lines or one?", Lines: 2}},

		// 2. Else, when either side works, the unit works.
		{"a quiet thread whose session works", th("a", working), works, Working, NoCause, sessionWorks, ThirdLine{}},
		{"unread replies and the session works", th("a", unread(2), working), works, Working, NoCause, sessionWorks, ThirdLine{}},
		{"Slack's agent works and the session follows", th("a", agent(AgentWorking), session(StateFollowing, at(9, 0, 0)), func(t *Thread) { t.Facts.AgentSince = at(9, 50, 0) }),
			works, Working, NoCause, "Claude in Slack has been working since 9:50 AM.", ThirdLine{}},
		{"both work: the sentence names both sides, since the earlier start", th("a", agent(AgentWorking), working, func(t *Thread) { t.Facts.AgentSince = at(9, 50, 0) }),
			works, Working, NoCause, "Claude in Slack and your Claude Code session have been working since 9:50 AM.", ThirdLine{}},
		{"both work, the session first", th("a", agent(AgentWorking), session(StateWorking, at(9, 41, 0)), func(t *Thread) { t.Facts.AgentSince = at(9, 50, 0) }),
			works, Working, NoCause, "Claude in Slack and your Claude Code session have been working since 9:41 AM.", ThirdLine{}},
		{"slk is checking and the session works", th("a", agent(AgentIdle), notChecked(), working), works, Working, NoCause, sessionWorks, ThirdLine{}},
		{"a verdict is pending and the session works", th("a", pending(List, at(10, 1, 0)), working), works, Working, NoCause, sessionWorks, ThirdLine{}},

		// 3. A turn that ended while he was not looking reads Done until
		// he opens the thread, as Slack's agent's does.
		{"a quiet thread whose session's turn ended unseen", th("a", turnDone), done, List, NoCause, sessionDone, ThirdLine{}},
		{"unread replies and a turn that ended unseen", th("a", unread(2), turnDone), done, List, NoCause, sessionDone, ThirdLine{}},
		{"Slack's agent finished and so did a turn: the sentence names Slack's agent", th("a", agentDone, turnDone), done, List, NoCause, "Claude in Slack finished at 9:40 AM.", ThirdLine{}},
		{"a turn ended unseen and the next one runs", th("a", turnDone, working), works, Working, NoCause, sessionWorks, ThirdLine{}},
		{"a turn ended unseen and Slack's agent asks", th("a", ask, turnDone), slackWaits, Needs, AgentAsks, "Claude in Slack asked you a question at 9:58 AM.", ThirdLine{By: "Claude:", Text: "Two lines or one?", Lines: 2}},

		// A thread with no Slack thread: the session's status alone.
		{"no Slack thread, its session asks", th("a", noSlack, asking), waits, Needs, SessionAsks, sessionAsked, sessionLine},
		{"no Slack thread, its session works", th("a", noSlack, working), works, Working, NoCause, sessionWorks, ThirdLine{}},
		{"no Slack thread, a turn ended unseen", th("a", noSlack, turnDone), done, List, NoCause, sessionDone, ThirdLine{}},
	}
	for _, c := range cases {
		if got := WordOf(c.t, now); got != c.word {
			t.Errorf("%s: word %+v, want %+v", c.name, got, c.word)
		}
		if got := GroupOf(c.t, now); got != c.group {
			t.Errorf("%s: group %d, want %d", c.name, got, c.group)
		}
		if got := CauseOf(c.t); got != c.cause {
			t.Errorf("%s: cause %d, want %d", c.name, got, c.cause)
		}
		s := SentenceOf(c.t, now, Options{})
		if s.Word != sentenceWord(c.word) || s.Text != c.sentence || s.Button != "" {
			t.Errorf("%s: sentence %+v, want %q then %q", c.name, s, c.word.Text+".", c.sentence)
		}
		if got := ThirdLineOf(c.t, now); got != c.line {
			t.Errorf("%s: third line %+v, want %+v", c.name, got, c.line)
		}
	}
}

// A thread he parked stays on its shelf whatever its session does: work
// lifts no snooze and no settle, the session's any more than Slack's
// agent's, and a question that was open when he parked it stays parked
// with it, as Slack's agent's does. A new ask brings it back by a
// write (Returns), the session's as Slack's agent's.
func TestAParkedThreadStaysOnItsShelfWhateverItsSessionDoes(t *testing.T) {
	for _, c := range []struct {
		name string
		park func(*Thread)
		want Group
	}{
		{"snoozed", snoozedUntil(at(13, 0, 0)), Snoozed},
		{"snoozed until he wakes it", untilWoken(), Snoozed},
		{"settled", settledAt(at(16, 0, 1)), Settled},
	} {
		base := th("a", c.park)
		for _, st := range []SessionState{StateWorking, StateAsks, StateFollowing} {
			with := th("a", c.park, session(st, at(9, 58, 0)), func(t *Thread) { t.Session.DoneAt = at(9, 58, 0) })
			if WordOf(with, now) != WordOf(base, now) || GroupOf(with, now) != c.want || SentenceOf(with, now, Options{}) != SentenceOf(base, now, Options{}) || ThirdLineOf(with, now) != (ThirdLine{}) {
				t.Errorf("%s: a session that %s changed it: %+v in group %d", c.name, st, WordOf(with, now), GroupOf(with, now))
			}
		}
		// Either side's ask brings it back.
		for _, e := range []Event{AgentAsked, MentionArrived, SessionAsked} {
			wake, unsettle := Returns(base, e, Options{})
			if wake != (c.want == Snoozed) || unsettle != (c.want == Settled) {
				t.Errorf("%s: event %d wakes %v, unsettles %v", c.name, e, wake, unsettle)
			}
		}
	}
}

// 4. A session that does not work a turn, asks nothing and left no
// turn's end unseen changes nothing: the unit's status is the Slack
// thread's, in every state the rules read.
func TestASessionThatNeitherWorksNorAsksLeavesTheSlackThreadsStatus(t *testing.T) {
	n := 0
	everyState(func(th Thread) {
		switch th.Session.State {
		case StateCatchingUp, StateFollowing, StateReading, StateStopped:
		default:
			return
		}
		n++
		alone := th
		alone.Session = Session{}
		if WordOf(th, now) != WordOf(alone, now) || GroupOf(th, now) != GroupOf(alone, now) || CauseOf(th) != CauseOf(alone) ||
			SentenceOf(th, now, Options{}) != SentenceOf(alone, now, Options{}) || ThirdLineOf(th, now) != ThirdLineOf(alone, now) {
			t.Fatalf("session %q changed the status of %+v", th.Session.State, th)
		}
	})
	if n == 0 {
		t.Fatal("no state tried")
	}
}

// In every state the rules read, the word, the group and the cause
// agree on the unit. Unless he parked it: a session that asks is Waits
// for you among the rows that need him; a session that works leaves
// Slack's needing him as it is, and else the unit is Working, under
// Working, needing nothing. Parked, the thread is as it is with no
// session.
func TestTheWordTheGroupAndTheCauseAgreeOnTheUnit(t *testing.T) {
	everyState(func(th Thread) {
		w, g, c := WordOf(th, now), GroupOf(th, now), CauseOf(th)
		parked := snoozed(th, now) || !th.SettledAt.IsZero()
		alone := th
		alone.Session = Session{}
		switch {
		case parked:
			if w != WordOf(alone, now) || g != GroupOf(alone, now) {
				t.Fatalf("a parked thread with a session that %s: word %q, group %d on %+v", th.Session.State, w.Kind, g, th)
			}
		case th.Session.State == StateAsks:
			if w.Kind != KindSessionWaits || g != Needs || c != SessionAsks {
				t.Fatalf("a session that asks: word %q, group %d, cause %d on %+v", w.Kind, g, c, th)
			}
		case th.Session.State == StateWorking && slackCause(th) != NoCause:
			// A mention while slk is checking too: it needs him under
			// the word Checking, with a working session as with none.
			if g != Needs || c != CauseOf(alone) || w != WordOf(alone, now) {
				t.Fatalf("a session that works where Slack needs him: word %q, group %d, cause %d on %+v", w.Kind, g, c, th)
			}
		case th.Session.State == StateWorking:
			if w.Kind != KindWorking || g != Working || c != NoCause {
				t.Fatalf("a session that works: word %q, group %d, cause %d on %+v", w.Kind, g, c, th)
			}
		}
		if w.Kind == KindWorking && (g != Working || c != NoCause) {
			t.Fatalf("a row that reads Working in group %d with cause %d: %+v", g, c, th)
		}
	})
}

// A turn that ended unseen is news, as Slack's agent finishing is: its
// row stays with the rows that have something to read, above the quiet
// ones, and slk does not settle it for being quiet.
func TestATurnThatEndedUnseenIsNews(t *testing.T) {
	done := th("done", session(StateFollowing, at(9, 58, 0)), func(t *Thread) { t.Session.DoneAt = at(9, 58, 0) })
	if !HasNews(done, now) {
		t.Fatal("a turn that ended unseen is not news")
	}
	s := Order([]Thread{th("quiet", newest(at(10, 0, 0))), done}, nil, now, Options{QuietBelowWorking: true})
	if len(s.Top) != 1 || s.Top[0] != done.Key || len(s.QuietBelow) != 1 {
		t.Errorf("top %v, quiet %v: want the Done row on top and the quiet one below", s.Top, s.QuietBelow)
	}
}

// The thread and its session have one time of newest activity
// (ActivityAt): the later of the thread's own and the session's. The
// session's is when its work or its question began, else the end of its
// last turn that this slk saw end.
func TestTheUnitHasOneTimeOfNewestActivity(t *testing.T) {
	slackAt, turnEnd := at(8, 2, 0), at(9, 58, 0)
	ended := func(st SessionState, since, end time.Time) func(*Thread) {
		return func(t *Thread) {
			session(st, since)(t)
			t.Session.TurnEndAt = end
		}
	}
	for _, c := range []struct {
		name string
		t    Thread
		want time.Time
	}{
		{"no session: the thread's own", th("a", newest(slackAt)), slackAt},
		{"a session between turns whose last turn ended later", th("a", newest(slackAt), ended(StateFollowing, turnEnd, turnEnd)), turnEnd},
		{"a newer message than the last turn's end", th("a", newest(now), ended(StateFollowing, turnEnd, turnEnd)), now},
		{"a session between turns with no turn seen ending (it just started, or slk restarted): the thread's own, not when it began to follow",
			th("a", newest(slackAt), session(StateFollowing, turnEnd)), slackAt},
		{"a session working: since its turn began", th("a", newest(slackAt), ended(StateWorking, at(9, 59, 0), turnEnd)), at(9, 59, 0)},
		{"a session asking: since it asked", th("a", newest(slackAt), ended(StateAsks, at(10, 0, 0), turnEnd)), at(10, 0, 0)},
		{"a session working since before the newest message", th("a", newest(now), session(StateWorking, turnEnd)), now},
		{"a stopped session keeps its last turn's end", th("a", newest(slackAt), ended(StateStopped, at(9, 59, 0), turnEnd)), turnEnd},
		{"a session stopped with no turn seen ending", th("a", newest(slackAt), session(StateStopped, turnEnd)), slackAt},
		{"no Slack thread: when it was made, then its session's turn", th("a", func(t *Thread) { t.Key.Channel = ""; t.PinnedAt = slackAt }, ended(StateFollowing, turnEnd, turnEnd)), turnEnd},
		{"woken later than the turn ended", th("a", newest(slackAt), ended(StateFollowing, turnEnd, turnEnd), func(t *Thread) { t.WokeAt = now }), now},
	} {
		if got := ActivityAt(c.t); !got.Equal(c.want) {
			t.Errorf("%s: %s, want %s", c.name, got.Format(time.Kitchen), c.want.Format(time.Kitchen))
		}
	}
}

// Every reader of a thread's activity reads the unit's: the idle age on
// the row, the sentence with nothing pending, the order of the list and
// of Working, and the seven quiet days before slk settles it.
func TestEveryReaderOfActivityReadsTheUnits(t *testing.T) {
	turn := func(end time.Time) func(*Thread) {
		return func(t *Thread) {
			session(StateFollowing, end)(t)
			t.Session.TurnEndAt = end
		}
	}
	quiet := th("a", newest(at(8, 2, 1)))
	if w, s := WordOf(quiet, now), SentenceOf(quiet, now, Options{}); w.Text != "1d" || s != (Sentence{Text: "Nothing new since yesterday at 8:02 AM."}) {
		t.Fatalf("quiet thread: word %q, sentence %+v", w.Text, s)
	}
	seen := th("a", newest(at(8, 2, 1)), turn(at(9, 58, 0)))
	if w, s := WordOf(seen, now), SentenceOf(seen, now, Options{}); w.Kind != KindTime || w.Text != rowAge(at(9, 58, 0), now) || w.Text == "1d" ||
		s != (Sentence{Text: "Your Claude Code session finished a turn at 9:58 AM."}) {
		t.Errorf("a turn ended and he saw it: word %+v, sentence %+v", w, s)
	}
	// A message newer than the turn's end is the unit's newest.
	newer := th("a", newest(at(9, 59, 0)), turn(at(9, 58, 0)))
	if s := SentenceOf(newer, now, Options{}); s != (Sentence{Text: "Nothing new since 9:59 AM."}) {
		t.Errorf("a message after the turn: sentence %+v", s)
	}
	// Unread replies keep their own sentence: the turn is not pending.
	if s := SentenceOf(th("a", unread(2), turn(at(9, 58, 0))), now, Options{}); s.Word.Kind != KindNew {
		t.Errorf("unread replies and a turn he saw end: sentence %+v", s)
	}

	// The list: the thread whose turn just ended goes above the rest.
	order := func(ts []Thread) Sidebar { return Order(ts, nil, now, Options{}) }
	list := []Thread{th("old", newest(at(8, 0, 0))), th("mid", newest(at(9, 0, 0))), th("new", newest(at(9, 30, 0)))}
	assertWhere(t, order(with(list, "old", turn(at(9, 58, 0)))), "old", "list", 0)
	assertWhere(t, order(with(list, "old", turn(at(9, 10, 0)))), "old", "list", 1)
	// Working: a session's turn that began last goes first, among the
	// threads whose Slack agent works.
	shelf := []Thread{th("old", newest(at(8, 0, 0))), th("mid", newest(at(9, 0, 0)), agent(AgentWorking)), th("new", newest(at(9, 30, 0)), agent(AgentWorking))}
	assertWhere(t, order(with(shelf, "old", session(StateWorking, at(9, 58, 0)))), "old", "working", 0)
	assertWhere(t, order(with(shelf, "old", session(StateWorking, at(9, 10, 0)))), "old", "working", 1)

	// Seven quiet days count from the unit's activity: a stopped session's
	// last turn holds the settle off.
	stopped := func(end time.Time) func(*Thread) {
		return func(t *Thread) {
			session(StateStopped, end)(t)
			t.Session.TurnEndAt = end
		}
	}
	weekOld := now.Add(-AutoSettleAfter - time.Hour)
	pinnedAt := func(a time.Time) func(*Thread) { return func(t *Thread) { t.PinnedAt = a } }
	if !AutoSettleDue(th("a", newest(weekOld), pinnedAt(weekOld)), false, now) {
		t.Fatal("a thread quiet for seven days is not due")
	}
	if AutoSettleDue(th("a", newest(weekOld), pinnedAt(weekOld), stopped(at(9, 58, 0))), false, now) {
		t.Error("due seven days after its newest message, though its session's turn ended today")
	}
}
