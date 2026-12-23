package pinned

import (
	"slices"
	"testing"
	"time"
)

func TestAThreadIsInTheGroupOfTheFirstRuleThatMatches(t *testing.T) {
	cases := []struct {
		name string
		t    Thread
		want Group
	}{
		{"snoozed beats every other rule", th("a", snoozedUntil(at(13, 0, 0)), settledAt(at(9, 0, 1)), halted("the Mac went to sleep", at(16, 0, 1)), agent(AgentWorking)), Snoozed},
		{"snoozed until he wakes it", th("a", untilWoken()), Snoozed},
		{"a snooze that ran out is no longer snoozed", th("a", snoozedUntil(at(9, 0, 0))), List},
		{"settled beats needing him", th("a", settledAt(at(9, 0, 1)), mention("Ines Okafor", "can you sign off?", at(9, 12, 0))), Settled},
		{"a mention needs him", th("a", mention("Ines Okafor", "can you sign off?", at(9, 12, 0))), Needs},
		{"Slack's agent asking needs him", th("a", asks("Two lines or one?", at(9, 58, 0))), Needs},
		{"a session that asks needs him", th("a", session(StateAsks, at(10, 0, 0))), Needs},
		{"a halted session needs him", th("a", halted("the Mac went to sleep", at(16, 0, 1))), Needs},
		{"needing him beats working", th("a", agent(AgentWorking), mention("Ines Okafor", "can you sign off?", at(9, 12, 0))), Needs},
		{"Slack's agent working", th("a", agent(AgentWorking)), Working},
		{"a session working puts its thread under Working", th("a", session(StateWorking, at(10, 0, 0))), Working},
		{"Slack's needing him beats a working session", th("a", session(StateWorking, at(10, 0, 0)), mention("Ines Okafor", "can you sign off?", at(9, 12, 0))), Needs},
		{"his snooze stands while its session asks, until the ask wakes it (Returns)", th("a", snoozedUntil(at(13, 0, 0)), session(StateAsks, at(10, 0, 0))), Snoozed},
		{"his settle stands while its session asks, until the ask brings it back (Returns)", th("a", settledAt(at(9, 0, 1)), session(StateAsks, at(10, 0, 0))), Settled},
		{"a turn that ended unseen is in the list", th("a", session(StateFollowing, at(10, 0, 0)), func(t *Thread) { t.Session.DoneAt = at(10, 0, 0) }), List},
		{"everything else is the list", th("a", agent(AgentIdle), unread(2)), List},
		{"a pending verdict keeps the list", th("a", agent(AgentWorking), pending(List, at(10, 1, 0))), List},
		{"a pending verdict keeps Working", th("a", agent(AgentWorking), pending(Working, at(10, 1, 0))), Working},
		{"a pending verdict keeps Needs", th("a", pending(Needs, at(10, 1, 0))), Needs},
		{"a pending verdict with no group before reads as the list", th("a", agent(AgentWorking), pending(0, at(10, 1, 0))), List},
		{"a pending verdict yields to a halted session", th("a", pending(List, at(10, 1, 0)), halted("the Mac went to sleep", at(16, 0, 1))), Needs},
		{"a pending verdict yields to a mention", th("a", pending(Working, at(10, 1, 0)), mention("Ines Okafor", "can you sign off?", at(9, 12, 0))), Needs},
		{"an agent's ask does not count while slk is checking", th("a", asks("Two lines or one?", at(9, 58, 0)), notChecked()), List},
		{"a working agent stays Working while slk is checking", th("a", agent(AgentWorking), notChecked()), Working},
	}
	for _, c := range cases {
		if got := GroupOf(c.t, now); got != c.want {
			t.Errorf("%s: group %d, want %d", c.name, got, c.want)
		}
	}
}

func TestCausesComeInTheirOrder(t *testing.T) {
	m := mention("Ines Okafor", "can you sign off?", at(9, 12, 0))
	cases := []struct {
		name string
		t    Thread
		want Cause
	}{
		{"nothing", th("a"), NoCause},
		{"a halted session", th("a", halted("the Mac went to sleep", at(16, 0, 1))), SessionHalted},
		{"a halted session before Slack's agent asking", th("a", halted("the Mac went to sleep", at(16, 0, 1)), asks("Two lines or one?", at(9, 58, 0))), SessionHalted},
		{"a session asking before a mention", th("a", session(StateAsks, at(10, 0, 0)), m), SessionAsks},
		{"Slack's agent asking before a mention", th("a", asks("Two lines or one?", at(9, 58, 0)), m), AgentAsks},
		{"a mention", th("a", m), Mentioned},
		{"an agent's post waiting for its verdict is not an ask yet", th("a", asks("Two lines or one?", at(9, 58, 0)), pending(List, at(10, 1, 0))), NoCause},
		{"a mention while the verdict is pending", th("a", pending(List, at(10, 1, 0)), m), Mentioned},
		{"an ask while slk is checking", th("a", asks("Two lines or one?", at(9, 58, 0)), notChecked()), NoCause},
		{"a session that works, reads, follows or stopped", th("a", session(StateWorking, at(10, 0, 0))), NoCause},
		{"a mention while its session works", th("a", session(StateWorking, at(10, 0, 0)), m), Mentioned},
	}
	for _, c := range cases {
		if got := CauseOf(c.t); got != c.want {
			t.Errorf("%s: cause %d, want %d", c.name, got, c.want)
		}
	}
}

func TestEachGroupHasItsOwnOrder(t *testing.T) {
	ts := []Thread{
		// Needs him: by cause, then newest activity.
		th("mention-new", mention("Ines Okafor", "can you sign off?", at(9, 12, 0)), newest(at(9, 12, 0))),
		th("mention-old", mention("Dario Whitlock", "loaner bikes?", at(7, 0, 0)), newest(at(7, 0, 0))),
		th("agent-asks", asks("Two lines or one?", at(9, 58, 0)), newest(at(8, 0, 0))),
		th("session-asks", session(StateAsks, at(9, 0, 0)), newest(at(6, 0, 0))),
		th("halted", halted("the Mac went to sleep", at(16, 0, 1)), newest(at(5, 0, 0))),
		// The list: newest activity, which pinning, waking, un-settling and a verdict count as.
		th("list-msg", newest(at(9, 50, 0))),
		th("list-pinned", newest(at(9, 0, 5)), func(t *Thread) { t.PinnedAt = at(9, 55, 0) }),
		th("list-woke", newest(at(9, 0, 5)), func(t *Thread) { t.WokeAt = at(9, 0, 0) }),
		th("list-unsettled", newest(at(9, 0, 5)), func(t *Thread) { t.UnsettledAt = at(9, 40, 0) }),
		th("list-verdict", newest(at(9, 0, 5)), func(t *Thread) { t.Facts.VerdictAt = at(9, 45, 0) }),
		th("list-old", newest(at(9, 0, 3))),
		// Working: newest activity.
		th("working-new", agent(AgentWorking), newest(at(9, 59, 0))),
		th("working-old", agent(AgentWorking), newest(at(9, 1, 0))),
		// Snoozed: soonest wake, until woken last.
		th("snooze-woken", untilWoken()),
		th("snooze-mon", snoozedUntil(at(9, 0, -5))),
		th("snooze-1pm", snoozedUntil(at(13, 0, 0))),
		// Settled: newest settled.
		th("settled-old", settledAt(at(16, 0, 5))),
		th("settled-new", settledAt(at(16, 0, 1))),
	}
	s := Order(ts, nil, now, Options{})
	want := Sidebar{
		Top: keys("halted", "session-asks", "agent-asks", "mention-new", "mention-old",
			"list-pinned", "list-msg", "list-verdict", "list-unsettled", "list-woke", "list-old"),
		Needs:   5,
		Working: keys("working-new", "working-old"),
		Snoozed: keys("snooze-1pm", "snooze-mon", "snooze-woken"),
		Settled: keys("settled-new", "settled-old"),
	}
	if !sidebarsEqual(s, want) {
		t.Errorf("order\n got %+v\nwant %+v", s, want)
	}
}

func TestQuietBelowWorkingSplitsTheListByNews(t *testing.T) {
	ts := []Thread{
		th("needs", mention("Ines Okafor", "can you sign off?", at(9, 12, 0))),
		th("quiet-new", newest(at(9, 59, 0))),
		th("news-unread", unread(2), newest(at(9, 30, 0))),
		th("news-done", func(t *Thread) { t.Facts.AgentDoneAt = at(9, 0, 0) }, newest(at(9, 0, 0))),
		th("news-woke", func(t *Thread) { t.WokeAt = at(8, 0, 0) }),
		th("news-pending", pending(List, at(9, 58, 0)), newest(at(7, 0, 0))),
		th("quiet-old", newest(at(9, 0, 4))),
		th("working", agent(AgentWorking)),
	}
	s := Order(ts, nil, now, Options{QuietBelowWorking: true})
	want := Sidebar{
		Top:        keys("needs", "news-unread", "news-done", "news-woke", "news-pending"),
		Needs:      1,
		QuietBelow: keys("quiet-new", "quiet-old"),
		Working:    keys("working"),
	}
	if !sidebarsEqual(s, want) {
		t.Errorf("order\n got %+v\nwant %+v", s, want)
	}
}

// day is a normal day's sidebar to move rows around in.
func day() []Thread {
	return []Thread{
		th("needs", mention("Ines Okafor", "can you sign off?", at(9, 12, 0)), newest(at(9, 12, 0))),
		th("agent-asks", asks("Two lines or one?", at(9, 58, 0)), newest(at(9, 58, 0))),
		th("top", newest(at(9, 40, 0))),
		th("middle", newest(at(8, 40, 0))),
		th("bottom", newest(at(8, 0, 1))),
		th("working", agent(AgentWorking), newest(at(9, 30, 0))),
		th("snoozed", snoozedUntil(at(13, 0, 0))),
		th("settled", settledAt(at(16, 0, 1))),
	}
}

func TestWhatMovesARow(t *testing.T) {
	o := Options{}
	order := func(ts []Thread) Sidebar { return Order(ts, nil, now, o) }
	before := order(day())
	assertWhere(t, before, "bottom", "list", 2)

	t.Run("a reply from a person reads N new and moves to the top of the list", func(t *testing.T) {
		ts := with(day(), "bottom", unread(2), newest(now))
		assertWhere(t, order(ts), "bottom", "list", 0)
		if w := WordOf(ts[4], now); w.Text != "2 new" {
			t.Errorf("word %q", w.Text)
		}
	})
	t.Run("Slack's agent posting reads 1 new and stays put until the verdict", func(t *testing.T) {
		ts := with(day(), "bottom", agent(AgentWorking), unread(1), pending(List, now))
		assertWhere(t, order(ts), "bottom", "list", 2)
		if w := WordOf(ts[4], now); w.Text != "1 new" {
			t.Errorf("word %q", w.Text)
		}
		asked := with(day(), "bottom", asks("Two lines or one?", now), unread(1), newest(now), func(t *Thread) { t.Facts.VerdictAt = now })
		assertWhere(t, order(asked), "bottom", "needs", 0)
		done := with(day(), "bottom", agent(AgentIdle), unread(1), newest(now), func(t *Thread) { t.Facts.VerdictAt = now; t.Facts.AgentDoneAt = now })
		assertWhere(t, order(done), "bottom", "list", 0)
		if w := WordOf(done[4], now); w.Text != "Done" {
			t.Errorf("word after the verdict %q", w.Text)
		}
	})
	t.Run("Slack's agent starting work moves it to Working", func(t *testing.T) {
		assertWhere(t, order(with(day(), "bottom", agent(AgentWorking))), "bottom", "working", 1)
	})
	t.Run("a mention moves it to Needs him, after asks and before older mentions", func(t *testing.T) {
		assertWhere(t, order(with(day(), "bottom", mention("Priya Raman", "thoughts?", now), newest(now))), "bottom", "needs", 1)
	})
	t.Run("its session asking moves it to Needs him above Slack's asks", func(t *testing.T) {
		assertWhere(t, order(with(day(), "bottom", session(StateAsks, now))), "bottom", "needs", 0)
	})
	t.Run("its session halting moves it to the very top", func(t *testing.T) {
		ts := with(day(), "bottom", halted("the Mac went to sleep", now))
		ts = with(ts, "middle", session(StateAsks, now))
		assertWhere(t, order(ts), "bottom", "needs", 0)
	})
	t.Run("its session reading or following does not move the row", func(t *testing.T) {
		for _, st := range []SessionState{StateCatchingUp, StateFollowing, StateReading, StateStopped} {
			assertWhere(t, order(with(day(), "bottom", session(st, now))), "bottom", "list", 2)
		}
	})
	t.Run("its session starting a turn moves it to Working, as Slack's agent does", func(t *testing.T) {
		assertWhere(t, order(with(day(), "bottom", session(StateWorking, now))), "bottom", "working", 0)
	})
	t.Run("his own message updates the row's time", func(t *testing.T) {
		assertWhere(t, order(with(day(), "bottom", newest(now))), "bottom", "list", 0)
	})
	t.Run("his message to a waiting agent sends the thread to Working", func(t *testing.T) {
		// slk's agent rules read his message as the agent working.
		assertWhere(t, order(with(day(), "agent-asks", agent(AgentWorking), newest(now))), "agent-asks", "working", 0)
	})
	t.Run("his moves take the row to its new group at once", func(t *testing.T) {
		assertWhere(t, order(append(day(), th("new", newest(at(9, 0, 30)), func(t *Thread) { t.PinnedAt = now }))), "new", "list", 0)
		assertWhere(t, order(with(day(), "top", snoozedUntil(at(13, 30, 0)))), "top", "snoozed", 1)
		assertWhere(t, order(with(day(), "top", settledAt(now))), "top", "settled", 0)
		assertWhere(t, order(with(day(), "snoozed", snoozedUntil(time.Time{}))), "snoozed", "list", 2)
		assertWhere(t, order(with(day(), "settled", settledAt(time.Time{}), func(t *Thread) { t.UnsettledAt = now })), "settled", "list", 0)
	})
	t.Run("a snooze running out moves it to the top of the list and reads Woke", func(t *testing.T) {
		later := at(13, 0, 0)
		s := Order(day(), nil, later, o)
		assertWhere(t, s, "snoozed", "list", 0)
		if w := WordOf(day()[6], later); w.Kind != KindWoke {
			t.Errorf("word %+v", w)
		}
	})
	t.Run("seven quiet days settle a list row", func(t *testing.T) {
		ts := day()
		weekOn := ActivityAt(ts[4]).Add(AutoSettleAfter)
		if AutoSettleDue(ts[4], false, weekOn.Add(-time.Minute)) {
			t.Error("due before seven days")
		}
		if !AutoSettleDue(ts[4], false, weekOn) {
			t.Error("not due after seven days")
		}
	})
}

func TestAutoSettleWaitsForAQuietUnopenedThread(t *testing.T) {
	weekOn := now.Add(AutoSettleAfter)
	quiet := func(opts ...func(*Thread)) Thread {
		return th("a", append([]func(*Thread){newest(now), func(t *Thread) { t.PinnedAt = at(9, 0, 30) }}, opts...)...)
	}
	cases := []struct {
		name string
		t    Thread
		open bool
		want bool
	}{
		{"quiet for seven days", quiet(), false, true},
		{"open", quiet(), true, false},
		{"with news", quiet(unread(1)), false, false},
		{"needing him", quiet(mention("Ines Okafor", "can you sign off?", now)), false, false},
		{"working", quiet(agent(AgentWorking)), false, false},
		{"with a running session", quiet(session(StateFollowing, now)), false, false},
		{"with a stopped session", quiet(session(StateStopped, now)), false, true},
		{"not read again since slk started", quiet(agent(AgentIdle), notChecked()), false, false},
		{"snoozed", quiet(untilWoken()), false, false},
		{"settled already", quiet(settledAt(now)), false, false},
		{"pinned since the last message", quiet(func(t *Thread) { t.PinnedAt = at(9, 0, -2) }), false, false},
		{"un-settled since the last message", quiet(func(t *Thread) { t.UnsettledAt = at(9, 0, -2) }), false, false},
	}
	for _, c := range cases {
		if got := AutoSettleDue(c.t, c.open, weekOn); got != c.want {
			t.Errorf("%s: due %v, want %v", c.name, got, c.want)
		}
	}
}

func TestNextDueIsTheSoonestWakeOrAutoSettle(t *testing.T) {
	quietSince := at(9, 0, 3)
	ts := []Thread{
		th("snooze", snoozedUntil(at(13, 0, -5))),
		th("woken", untilWoken()),
		th("quiet", newest(quietSince), func(t *Thread) { t.PinnedAt = at(9, 0, 9) }),
		th("open", newest(at(9, 0, 6)), func(t *Thread) { t.PinnedAt = at(9, 0, 9) }),
	}
	if got, want := NextDue(ts, key("open"), now), quietSince.Add(AutoSettleAfter); !got.Equal(want) {
		t.Errorf("due %v, want the quiet thread's settle %v", got, want)
	}
	if got, want := NextDue(ts, key("quiet"), now), at(9, 0, -1); !got.Equal(want) {
		t.Errorf("due %v, want the open thread's settle once it is closed %v", got, want)
	}
	if got := NextDue(ts[:2], Key{}, now); !got.Equal(at(13, 0, -5)) {
		t.Errorf("due %v, want the snooze", got)
	}
	ranOut := []Thread{th("ran-out", snoozedUntil(at(9, 0, 0)))}
	if got := NextDue(ranOut, Key{}, now); !got.Equal(at(9, 0, 0)) {
		t.Errorf("a snooze that ran out and is not recorded: due %v", got)
	}
	if got := NextDue(ts[1:2], Key{}, now); !got.IsZero() {
		t.Errorf("nothing due: %v", got)
	}
}

func TestReturnsBringsAParkedThreadBackOnlyForWhatTheSpecSays(t *testing.T) {
	sn := th("a", snoozedUntil(at(13, 0, 0)))
	woken := th("a", untilWoken())
	st := th("a", settledAt(at(16, 0, 1)))
	list := th("a")
	onlyForHim := Options{SettledReturnsOnlyForHim: true}
	cases := []struct {
		name           string
		t              Thread
		e              Event
		o              Options
		wake, unsettle bool
	}{
		{"the agent's question wakes a snoozed thread", sn, AgentAsked, Options{}, true, false},
		{"a mention wakes a thread snoozed until he wakes it", woken, MentionArrived, Options{}, true, false},
		{"its session asking wakes a snoozed thread", sn, SessionAsked, Options{}, true, false},
		{"its session halting wakes a snoozed thread", sn, SessionHaltedEvent, Options{}, true, false},
		{"the agent's question un-settles", st, AgentAsked, onlyForHim, false, true},
		{"a mention un-settles", st, MentionArrived, onlyForHim, false, true},
		{"its session asking un-settles", st, SessionAsked, onlyForHim, false, true},
		{"its session halting un-settles", st, SessionHaltedEvent, onlyForHim, false, true},
		{"any other reply leaves a snoozed thread snoozed", sn, Reply, Options{}, false, false},
		{"his own reply leaves a snoozed thread snoozed", sn, OwnReply, Options{}, false, false},
		{"any other reply un-settles by default", st, Reply, Options{}, false, true},
		{"any other reply leaves it settled with the other pick", st, Reply, onlyForHim, false, false},
		{"his own reply un-settles with either pick", st, OwnReply, onlyForHim, false, true},
		{"nothing to bring back in the list", list, MentionArrived, Options{}, false, false},
	}
	for _, c := range cases {
		wake, unsettle := Returns(c.t, c.e, c.o)
		if wake != c.wake || unsettle != c.unsettle {
			t.Errorf("%s: wake %v unsettle %v, want %v %v", c.name, wake, unsettle, c.wake, c.unsettle)
		}
	}
}

func TestTheOpenRowHoldsItsSlotWhileHeReadsIt(t *testing.T) {
	o := Options{}
	s := Order(day(), nil, now, o)
	h := HoldAt(s, key("middle"))
	if *h != (Held{Key: key("middle"), Group: List, Index: 1}) {
		t.Fatalf("hold %+v", *h)
	}
	t.Run("its own news does not move it", func(t *testing.T) {
		ts := with(day(), "middle", unread(3), newest(now))
		assertWhere(t, Order(ts, h, now, o), "middle", "list", 1)
		ts = with(day(), "middle", mention("Priya Raman", "thoughts?", now))
		assertWhere(t, Order(ts, h, now, o), "middle", "list", 1)
		if w := WordOf(ts[3], now); w.Kind != KindMentioned {
			t.Errorf("its word changes in place: %+v", w)
		}
		if l := ThirdLineOf(ts[3], now); l.Text != "thoughts?" {
			t.Errorf("its third line changes in place: %+v", l)
		}
		ts = with(day(), "middle", agent(AgentWorking))
		assertWhere(t, Order(ts, h, now, o), "middle", "list", 1)
	})
	t.Run("other rows move around it", func(t *testing.T) {
		ts := with(day(), "bottom", newest(now))
		s := Order(ts, h, now, o)
		assertWhere(t, s, "middle", "list", 1)
		assertWhere(t, s, "bottom", "list", 0)
		assertWhere(t, s, "top", "list", 2)
	})
	t.Run("a halted session in the list's thread goes to Needs above it anyway", func(t *testing.T) {
		ts := with(day(), "top", halted("the Mac went to sleep", now))
		s := Order(ts, h, now, o)
		assertWhere(t, s, "top", "needs", 0)
		assertWhere(t, s, "middle", "list", 1)
	})
	t.Run("it takes its real place when he leaves", func(t *testing.T) {
		ts := with(day(), "middle", newest(now))
		assertWhere(t, Order(ts, nil, now, o), "middle", "list", 0)
	})
	t.Run("his own move takes it to its new place at once", func(t *testing.T) {
		ts := with(day(), "middle", settledAt(now))
		h := HoldAt(Order(ts, nil, now, o), key("middle"))
		assertWhere(t, Order(ts, h, now, o), "middle", "settled", 0)
	})
	t.Run("a hold on a thread no longer pinned changes nothing", func(t *testing.T) {
		gone := &Held{Key: key("gone"), Group: List, Index: 0}
		if got := Order(day(), gone, now, o); !sidebarsEqual(got, s) {
			t.Errorf("order %+v", got)
		}
	})
}

func TestAHaltedSessionSortsAboveAHeldRow(t *testing.T) {
	o := Options{}
	ts := []Thread{
		th("open", mention("Ines Okafor", "can you sign off?", at(9, 12, 0)), newest(at(9, 12, 0))),
		th("asks", asks("Two lines or one?", at(9, 58, 0)), newest(at(8, 0, 0))),
		th("other", mention("Priya Raman", "thoughts?", at(8, 0, 0)), newest(at(8, 0, 0))),
	}
	s := Order(ts, nil, now, o)
	h := HoldAt(s, key("open"))
	if *h != (Held{Key: key("open"), Group: Needs, Index: 1}) {
		t.Fatalf("hold %+v from %v", *h, ids(s.Top))
	}
	// A new mention, newer than the held row's, does not go above it.
	moved := append(slices.Clone(ts), th("newer", mention("Dario Whitlock", "loaner bikes?", now), newest(now)))
	assertWhere(t, Order(moved, h, now, o), "open", "needs", 1)
	// A halted session does.
	halt := append(slices.Clone(ts), th("halt", halted("the Mac went to sleep", now)), th("halt2", halted("it could not reach the API", now)))
	s = Order(halt, h, now, o)
	if want := keys("halt", "halt2", "open", "asks", "other"); !slices.Equal(s.Top, want) {
		t.Errorf("top %v, want %v", ids(s.Top), ids(want))
	}
}

func TestAHeldQuietRowStaysUnderTheQuietLabel(t *testing.T) {
	o := Options{QuietBelowWorking: true}
	ts := []Thread{
		th("news", unread(1), newest(at(9, 0, 0))),
		th("quiet-a", newest(at(9, 30, 0))),
		th("quiet-b", newest(at(8, 30, 0))),
	}
	s := Order(ts, nil, now, o)
	h := HoldAt(s, key("quiet-b"))
	if *h != (Held{Key: key("quiet-b"), Group: List, Index: 1, Quiet: true}) {
		t.Fatalf("hold %+v", *h)
	}
	assertWhere(t, Order(with(ts, "quiet-b", unread(2), newest(now)), h, now, o), "quiet-b", "quiet", 1)
	// And a row with news he opens stays above the label after he reads it.
	h = HoldAt(s, key("news"))
	assertWhere(t, Order(with(ts, "news", unread(0)), h, now, o), "news", "list", 0)
}

func sidebarsEqual(a, b Sidebar) bool {
	return slices.Equal(a.Top, b.Top) && a.Needs == b.Needs && slices.Equal(a.QuietBelow, b.QuietBelow) &&
		slices.Equal(a.Working, b.Working) && slices.Equal(a.Snoozed, b.Snoozed) && slices.Equal(a.Settled, b.Settled)
}
