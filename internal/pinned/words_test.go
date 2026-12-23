package pinned

import (
	"testing"
	"time"
)

func TestTheRowsSlotTakesTheFirstWordThatMatches(t *testing.T) {
	m := mention("Ines Okafor", "can you sign off?", at(9, 12, 0))
	h := halted("the Mac went to sleep", at(16, 0, 1))
	woke := func(t *Thread) { t.WokeAt = at(9, 0, 0) }
	done := func(t *Thread) { t.Facts.AgentDoneAt = at(9, 44, 0) }
	// Each row matches its own rule and every rule after it that can
	// hold at the same time, so it shows that its rule comes first.
	cases := []struct {
		name string
		t    Thread
		want Word
	}{
		{"the snooze time before settled", th("a", snoozedUntil(at(13, 0, 0)), settledAt(at(16, 0, 1)), m, unread(1)),
			Word{KindSnoozed, "1:00 PM", ShapeAlarm, ToneBlue, 600, false}},
		{"settled before Checking", th("a", settledAt(at(16, 0, 1)), agent(AgentBlocked), notChecked(), m),
			Word{KindSettled, "18h", ShapeNone, ToneGrey, 400, false}},
		{"Checking before Mentioned you", th("a", agent(AgentBlocked), notChecked(), m, h),
			Word{KindChecking, "Checking", ShapeDottedRing, ToneGrey, 500, false}},
		{"Slack's Waits for you before Mentioned you and the Halted chip", th("a", asks("Two lines or one?", at(9, 58, 0)), m, h, unread(1)),
			Word{KindAgentWaits, "Waits for you", ShapePause, ToneAmber, 600, false}},
		{"Mentioned you before the Halted chip", th("a", m, h, agent(AgentWorking)),
			Word{KindMentioned, "Mentioned you", ShapeAt, ToneAmber, 600, false}},
		{"the Halted chip before 1 new", th("a", h, pending(List, at(10, 1, 0)), agent(AgentWorking), woke, done, unread(2)),
			Word{KindHalted, "Halted 18 h", ShapeTriangle, ToneAmber, 650, true}},
		{"the session's Waits for you before 1 new", th("a", session(StateAsks, at(10, 0, 0)), pending(List, at(10, 1, 0)), agent(AgentWorking)),
			Word{KindSessionWaits, "Waits for you", ShapePause, ToneAmber, 600, false}},
		{"1 new before Working", th("a", agent(AgentWorking), pending(Working, at(10, 1, 0)), woke, done, unread(3)),
			Word{KindPending, "1 new", ShapeDot, ToneInk, 600, false}},
		{"Working before Woke", th("a", agent(AgentWorking), woke, done, unread(3)),
			Word{KindWorking, "Working", ShapeArc, ToneBlue, 600, false}},
		{"Woke before Done", th("a", woke, done, unread(3)),
			Word{KindWoke, "Woke", ShapeAlarm, ToneInk, 600, false}},
		{"Done before N new", th("a", done, unread(3)),
			Word{KindDone, "Done", ShapeCheck, ToneInk, 600, false}},
		{"N new before the time", th("a", unread(3)),
			Word{KindNew, "3 new", ShapeDot, ToneInk, 600, false}},
		{"the time since its activity, last", th("a", newest(at(9, 40, 0))),
			Word{KindTime, "22m", ShapeNone, ToneGrey, 400, false}},
	}
	for _, c := range cases {
		if got := WordOf(c.t, now); got != c.want {
			t.Errorf("%s:\n got %+v\nwant %+v", c.name, got, c.want)
		}
	}
}

func TestASettledRowWithUnreadRepliesReadsNNew(t *testing.T) {
	got := WordOf(th("a", settledAt(at(16, 0, 1)), unread(2)), now)
	if want := (Word{KindSettled, "2 new", ShapeDot, ToneInk, 600, false}); got != want {
		t.Errorf("got %+v, want %+v", got, want)
	}
}

func TestARowsTimeIsTheAgeOfItsActivity(t *testing.T) {
	for _, c := range []struct {
		at   time.Time
		want string
	}{
		{now, "now"}, {now.Add(-59 * time.Second), "now"}, {now.Add(-2 * time.Minute), "2m"},
		{now.Add(-59 * time.Minute), "59m"}, {now.Add(-3*time.Hour - 59*time.Minute), "3h"},
		{now.Add(-47 * time.Hour), "1d"}, {now.Add(-49 * time.Hour), "2d"},
	} {
		if got := WordOf(th("a", newest(c.at), func(t *Thread) { t.PinnedAt = time.Time{} }), now); got.Text != c.want {
			t.Errorf("activity %v ago: %q, want %q", now.Sub(c.at), got.Text, c.want)
		}
	}
}

func TestASnoozedRowSaysWhenItWakes(t *testing.T) {
	for _, c := range []struct {
		t    Thread
		want string
	}{
		{th("a", snoozedUntil(at(18, 0, 0))), "6:00 PM"},
		{th("a", snoozedUntil(at(9, 0, -1))), "Tomorrow"},
		{th("a", snoozedUntil(at(9, 0, -5))), "Mon"},
		{th("a", untilWoken()), "Until you wake it"},
		{th("a", snoozedUntil(at(9, 0, -30))), "Jan 8"},
	} {
		if got := WordOf(c.t, now).Text; got != c.want {
			t.Errorf("snoozed until %v: %q, want %q", c.t.SnoozeUntil, got, c.want)
		}
	}
}

func sentence(s Sentence) string {
	if s.Word.Text == "" {
		return s.Text
	}
	return s.Word.Text + " " + s.Text
}

func TestEverySentenceUnderTheHeaderIsTheSpecs(t *testing.T) {
	onlyForHim := Options{SettledReturnsOnlyForHim: true}
	cases := []struct {
		name   string
		t      Thread
		o      Options
		want   string
		button string
	}{
		{"Slack's agent asks", th("a", asks("Two lines or one?", at(9, 58, 0))), Options{},
			"Waits for you. Claude in Slack asked you a question at 9:58 AM.", ""},
		{"Slack's agent asked yesterday", th("a", asks("Two lines or one?", at(16, 10, 1))), Options{},
			"Waits for you. Claude in Slack asked you a question yesterday at 4:10 PM.", ""},
		{"its session asks", th("a", session(StateAsks, at(10, 3, 0))), Options{},
			"Waits for you. Your Claude Code session asked you a question at 10:03 AM.", ""},
		{"a mention", th("a", mention("Ines Okafor", "can you sign off?", at(9, 12, 0))), Options{},
			"Mentioned you. Ines Okafor mentioned you at 9:12 AM.", ""},
		{"its session halted", th("a", halted("the Mac went to sleep", at(16, 2, 1))), Options{},
			"Halted 18 h. Your Claude Code session is not following this thread.", ""},
		{"a post waits for its verdict", th("a", pending(List, at(10, 1, 0))), Options{},
			"1 new. Claude in Slack posted at 10:01 AM. slk is reading whether it asks you something.", ""},
		{"Slack's agent works", th("a", agent(AgentWorking), func(t *Thread) { t.Facts.AgentSince = at(9, 50, 0) }), Options{},
			"Working. Claude in Slack has been working since 9:50 AM.", ""},
		{"Slack's agent has worked since yesterday", th("a", agent(AgentWorking), func(t *Thread) { t.Facts.AgentSince = at(16, 10, 1) }), Options{},
			"Working. Claude in Slack has been working since yesterday at 4:10 PM.", ""},
		{"Slack's agent has worked for days", th("a", agent(AgentWorking), func(t *Thread) { t.Facts.AgentSince = at(16, 10, 3) }), Options{},
			"Working. Claude in Slack has been working for 3 days.", ""},
		{"Slack's agent finished today", th("a", func(t *Thread) { t.Facts.AgentName = "Claude"; t.Facts.AgentDoneAt = at(9, 44, 0) }), Options{},
			"Done. Claude in Slack finished at 9:44 AM.", ""},
		{"Slack's agent finished yesterday", th("a", func(t *Thread) { t.Facts.AgentName = "Claude"; t.Facts.AgentDoneAt = at(16, 40, 1) }), Options{},
			"Done. Claude in Slack finished yesterday at 4:40 PM.", ""},
		{"Slack's agent finished days ago", th("a", func(t *Thread) { t.Facts.AgentName = "Claude"; t.Facts.AgentDoneAt = at(16, 40, 3) }), Options{},
			"Done. Claude in Slack finished 3 days ago.", ""},
		{"its snooze ended", th("a", func(t *Thread) { t.WokeAt = at(9, 0, 0) }), Options{},
			"Woke. Its snooze ended at 9:00 AM.", ""},
		{"three replies since he looked", th("a", unread(3)), Options{},
			"3 new. 3 replies since you last looked, under the New line.", ""},
		{"one reply since he looked", th("a", unread(1)), Options{},
			"1 new. One reply since you last looked, under the New line.", ""},
		{"nothing new", th("a", newest(at(9, 58, 0))), Options{},
			"Nothing new since 9:58 AM.", ""},
		{"nothing new since yesterday", th("a", newest(at(16, 10, 1))), Options{},
			"Nothing new since yesterday at 4:10 PM.", ""},
		{"nothing new for days", th("a", newest(at(16, 10, 3))), Options{},
			"Nothing new for 3 days.", ""},
		{"slk restarted", th("a", agent(AgentIdle), notChecked()), Options{},
			"Checking. slk restarted and is reading this thread again.", ""},
		{"snoozed until later today", th("a", snoozedUntil(at(11, 2, 0))), Options{},
			"Snoozed until 11:02 AM. It stays out of your list until then. A question for you or a mention wakes it sooner; other replies do not.", "Wake"},
		{"snoozed until tomorrow", th("a", snoozedUntil(at(9, 0, -1))), Options{},
			"Snoozed until tomorrow, 9:00 AM. It stays out of your list until then. A question for you or a mention wakes it sooner; other replies do not.", "Wake"},
		{"snoozed until next week", th("a", snoozedUntil(at(9, 0, -5))), Options{},
			"Snoozed until Monday, 9:00 AM. It stays out of your list until then. A question for you or a mention wakes it sooner; other replies do not.", "Wake"},
		{"snoozed for longer than a week", th("a", snoozedUntil(at(9, 0, -12))), Options{},
			"Snoozed until Dec 21, 9:00 AM. It stays out of your list until then. A question for you or a mention wakes it sooner; other replies do not.", "Wake"},
		{"snoozed until he wakes it", th("a", untilWoken()), Options{},
			"Snoozed until you wake it. It stays out of your list until then. A question for you or a mention wakes it sooner; other replies do not.", "Wake"},
		{"settled, any reply brings it back", th("a", settledAt(at(9, 20, 0))), Options{},
			"Settled at 9:20 AM. It stays pinned, out of the way. Any new reply brings it back.", "Un-settle"},
		{"settled, only a message for him brings it back", th("a", settledAt(at(9, 20, 0))), onlyForHim,
			"Settled at 9:20 AM. It stays pinned, out of the way. A question for you or a mention brings it back; other replies do not.", "Un-settle"},
		{"not pinned", th("a", func(t *Thread) { t.PinnedAt = time.Time{} }), Options{},
			"Not pinned. It is not in your sidebar.", ""},
	}
	for _, c := range cases {
		s := SentenceOf(c.t, now, c.o)
		if got := sentence(s); got != c.want || s.Button != c.button {
			t.Errorf("%s:\n got %q [%s]\nwant %q [%s]", c.name, got, s.Button, c.want, c.button)
		}
	}
}

func TestTheHaltedSentenceWearsTheChip(t *testing.T) {
	// Spec section 4 lists the sentence among the places the chip is
	// drawn; the mock draws the sentence's word without it.
	s := SentenceOf(th("a", halted("the Mac went to sleep", at(16, 2, 1))), now, Options{})
	if !s.Word.Chip || s.Word.Shape != ShapeTriangle || s.Word.Tone != ToneAmber {
		t.Errorf("word %+v", s.Word)
	}
}

func TestThirdLinesSayWhatARowNeeds(t *testing.T) {
	cases := []struct {
		name string
		t    Thread
		want ThirdLine
	}{
		{"Slack's agent asks", th("a", asks("Should this ship in 4.8.2, or wait for 4.9?", at(9, 58, 0))),
			ThirdLine{By: "Claude:", Text: "Should this ship in 4.8.2, or wait for 4.9?", Lines: 2}},
		{"a mention, by first name", th("a", mention("Mei-Lin Castell", "can you look at this before the stand-up?", at(9, 12, 0))),
			ThirdLine{By: "Mei-Lin:", Text: "can you look at this before the stand-up?", Lines: 2}},
		{"its session asks", th("a", session(StateAsks, at(10, 0, 0)), func(t *Thread) {
			t.Session.Question = "May I run the full build on this computer? It takes about four minutes."
		}), ThirdLine{By: "Session:", Text: "May I run the full build on this computer? It takes about four minutes.", Lines: 2}},
		{"its session halted when the Mac slept", th("a", halted("the Mac went to sleep", at(16, 2, 1))),
			ThirdLine{Text: "Its session stopped by itself when the Mac went to sleep.", Continue: true, Lines: 3}},
		{"its session halted off the API", th("a", halted("it could not reach the API", at(9, 20, 0))),
			ThirdLine{Text: "Its session stopped by itself when it could not reach the API.", Continue: true, Lines: 3}},
		// A halt whose source has a sentence of its own says that, in two lines as every other row.
		{"its session halted with a sentence of its own", th("a", session(StateHalted, at(16, 2, 1)), func(t *Thread) {
			t.Session.HaltSentence = "slk lost its session in the middle of a turn."
		}), ThirdLine{Text: "slk lost its session in the middle of a turn.", Continue: true, Lines: 2}},
		{"a row that does not need him has none", th("a", unread(3)), ThirdLine{}},
		{"a snoozed row has none until it comes back", th("a", untilWoken(), mention("Ines Okafor", "can you sign off?", at(9, 12, 0))), ThirdLine{}},
	}
	for _, c := range cases {
		if got := ThirdLineOf(c.t, now); got != c.want {
			t.Errorf("%s:\n got %+v\nwant %+v", c.name, got, c.want)
		}
	}
}

func TestTheRowWhereSlackWaitsAndTheSessionIsHaltedShowsBoth(t *testing.T) {
	for _, slack := range []struct {
		name     string
		opt      func(*Thread)
		word     Kind
		sentence string
	}{
		{"Slack's agent waits", asks("Two lines or one?", at(9, 58, 0)), KindAgentWaits, "Waits for you. Claude in Slack asked you a question at 9:58 AM."},
		{"a mention", mention("Ines Okafor", "can you sign off?", at(9, 12, 0)), KindMentioned, "Mentioned you. Ines Okafor mentioned you at 9:12 AM."},
	} {
		both := th("both", slack.opt, halted("the Mac went to sleep", at(16, 2, 1)))
		if w := WordOf(both, now); w.Kind != slack.word {
			t.Errorf("%s: line one %+v, want Slack's word", slack.name, w)
		}
		l := ThirdLineOf(both, now)
		if l.Chip != haltedWord(both.Session, now) || l.Text != "Its session stopped by itself when the Mac went to sleep." || !l.Continue || l.Lines != 3 {
			t.Errorf("%s: line three %+v, want the halted chip, the cause and Continue", slack.name, l)
		}
		if got := sentence(SentenceOf(both, now, Options{})); got != slack.sentence {
			t.Errorf("%s: sentence %q", slack.name, got)
		}
		if w := SessionWord(both.Session, now); w.Text != "Halted 18 h" || !w.Chip {
			t.Errorf("%s: header chip %+v", slack.name, w)
		}
		if sl := SessionLineOf(both, now); sl.Lead != "Your session halted 18 h ago." || sl.Button != "Continue" {
			t.Errorf("%s: line above the box %+v", slack.name, sl)
		}
		if CauseOf(both) != SessionHalted {
			t.Errorf("%s: it does not sort as halted", slack.name)
		}
		s := Order([]Thread{th("ask", asks("Fixes or Known issues?", now)), both}, nil, now, Options{})
		assertWhere(t, s, "both", "needs", 0)
	}
	// A halted row alone has no chip on line three: line one carries it.
	if l := ThirdLineOf(th("a", halted("the Mac went to sleep", at(16, 2, 1))), now); l.Chip != (Word{}) {
		t.Errorf("chip on a halted row alone: %+v", l.Chip)
	}
}

func TestNoticesSayWhatHappenedOverTheThreadsTitle(t *testing.T) {
	base := th("a", title("Fix the label wrap"))
	following := th("a", title("Fix the label wrap"), session(StateFollowing, at(7, 2, 0)))
	stopped := th("a", title("Fix the label wrap"), session(StateStopped, at(9, 0, 1)))
	working := th("a", title("Fix the label wrap"), session(StateWorking, at(9, 0, 1)))
	waits := th("a", title("Fix the label wrap"), session(StateAsks, at(9, 0, 1)))
	sn := th("a", title("Fix the label wrap"), snoozedUntil(at(9, 0, -1)))
	wk := th("a", title("Fix the label wrap"), untilWoken())
	cases := []struct {
		m           Move
		t           Thread
		g           Group
		what, title string
	}{
		{MovePin, base, List, "Pinned in your list", "Fix the label wrap"},
		{MovePin, base, Needs, "Pinned at the top of your list", "Fix the label wrap"},
		{MovePin, base, Working, "Pinned under Working", "Fix the label wrap"},
		{MoveUnpin, base, 0, "Unpinned", "Fix the label wrap"},
		{MoveUnpin, stopped, 0, "Unpinned", "Fix the label wrap"},
		{MoveUnpin, following, 0, "Unpinned. Its Claude Code session stopped.", "Fix the label wrap"},
		{MoveUnpin, working, 0, "Unpinned. Its Claude Code session stopped.", "Fix the label wrap"},
		{MoveUnpin, waits, 0, "Unpinned. Its Claude Code session stopped.", "Fix the label wrap"},
		{MoveSettle, base, Settled, "Settled", "Fix the label wrap"},
		{MoveSnooze, sn, Snoozed, "Snoozed until Tomorrow", "Fix the label wrap"},
		{MoveSnooze, wk, Snoozed, "Snoozed until you wake it", "Fix the label wrap"},
		{MoveUnsettle, base, List, "Back in your list", "Fix the label wrap"},
		{MoveWake, base, List, "Back in your list", "Fix the label wrap"},
		{MoveWake, base, Working, "Back under Working", "Fix the label wrap"},
	}
	for _, c := range cases {
		what, title := Notice(c.m, c.t, c.g, now)
		if what != c.what || title != c.title {
			t.Errorf("%s: %q / %q, want %q / %q", c.m, what, title, c.what, c.title)
		}
	}
}

func TestTheSessionsWordsAreTheSpecs(t *testing.T) {
	cases := []struct {
		s    Session
		want Word
	}{
		{Session{State: StateHalted, Since: at(16, 2, 1)}, Word{KindHalted, "Halted 18 h", ShapeTriangle, ToneAmber, 650, true}},
		{Session{State: StateAsks}, Word{KindSessionWaits, "Waits for you", ShapePause, ToneAmber, 600, false}},
		{Session{State: StateCatchingUp}, Word{KindCatchingUp, "Catching up", ShapeArc, ToneBlue, 600, false}},
		{Session{State: StateReading}, Word{KindReading, "Reading", ShapeArc, ToneBlue, 600, false}},
		{Session{State: StateWorking}, Word{KindSessionWorking, "Working", ShapeArc, ToneBlue, 600, false}},
		{Session{State: StateFollowing}, Word{KindFollowing, "Following", ShapeRing, ToneGrey, 500, false}},
		{Session{State: StateStopped}, Word{KindStopped, "Stopped", ShapeSquare, ToneGrey, 500, false}},
		{Session{}, Word{}},
	}
	for _, c := range cases {
		if got := SessionWord(c.s, now); got != c.want {
			t.Errorf("%q: got %+v, want %+v", c.s.State, got, c.want)
		}
	}
}

// A session slk has not heard about from the claude host says Connecting
// as its own word, grey with the dotted ring, whatever slk last saw it
// do. The thread's row and its place still go by what slk last saw: they
// do not jump for the few seconds it lasts.
func TestSessionWord_ConnectingUntilTheHostAnswers(t *testing.T) {
	want := Word{Kind: KindConnecting, Text: "Connecting", Shape: ShapeDottedRing, Tone: ToneGrey, Weight: 500}
	for _, st := range []SessionState{StateFollowing, StateWorking, StateAsks} {
		if got := SessionWord(Session{State: st, Since: now, Connecting: true}, now); got != want {
			t.Errorf("%s: %+v", st, got)
		}
		was, is := th("a", session(st, now)), th("a", session(st, now), func(t *Thread) { t.Session.Connecting = true })
		if WordOf(was, now) != WordOf(is, now) || GroupOf(was, now) != GroupOf(is, now) {
			t.Errorf("%s: the row reads %+v in %d while connecting, %+v in %d otherwise", st, WordOf(is, now), GroupOf(is, now), WordOf(was, now), GroupOf(was, now))
		}
		if _, top := SessionsLine([]Session{{State: st, Connecting: true}}, now); top != want {
			t.Errorf("%s: the sessions line says %+v", st, top)
		}
	}
	if got := SessionWord(Session{Connecting: true}, now); got != (Word{}) {
		t.Errorf("no session: %+v", got)
	}
}

func TestTheLineAboveTheBoxShowsOnlyAnAskOrAHalt(t *testing.T) {
	ask := th("a", session(StateAsks, now), func(t *Thread) { t.Session.Question = "May I clear the test queue on this Mac?" })
	if got, want := SessionLineOf(ask, now), (SessionLine{"Your Claude Code session asks:", "May I clear the test queue on this Mac?", "Answer"}); got != want {
		t.Errorf("asks: %+v", got)
	}
	halt := th("a", halted("the Mac went to sleep", at(16, 2, 1)))
	if got, want := SessionLineOf(halt, now), (SessionLine{"Your session halted 18 h ago.", "It stopped by itself when the Mac went to sleep.", "Continue"}); got != want {
		t.Errorf("halted: %+v", got)
	}
	own := th("a", session(StateHalted, at(16, 2, 1)), func(t *Thread) { t.Session.HaltSentence = "slk lost its session while it waited for your answer." })
	if got, want := SessionLineOf(own, now), (SessionLine{"Your session halted 18 h ago.", "slk lost its session while it waited for your answer.", "Continue"}); got != want {
		t.Errorf("halted, with a sentence of its own: %+v", got)
	}
	for _, st := range []SessionState{NoSession, StateCatchingUp, StateFollowing, StateReading, StateWorking, StateStopped} {
		if got := SessionLineOf(th("a", session(st, now)), now); got != (SessionLine{}) {
			t.Errorf("%q: %+v", st, got)
		}
	}
}

func TestTheSessionMarkShowsWhileItFollowsAndNeedsNothing(t *testing.T) {
	want := map[SessionState]bool{
		NoSession: false, StateCatchingUp: true, StateFollowing: true, StateReading: true,
		StateWorking: true, StateAsks: false, StateHalted: false, StateStopped: false,
	}
	for st, w := range want {
		if got := ShowsSessionMark(th("a", session(st, now))); got != w {
			t.Errorf("%q: mark %v, want %v", st, got, w)
		}
	}
}

func TestASessionThatNeedsNothingNeverTakesTheRowsWord(t *testing.T) {
	for _, st := range []SessionState{StateCatchingUp, StateFollowing, StateReading, StateStopped} {
		for _, base := range []Thread{th("a"), th("a", unread(2)), th("a", agent(AgentWorking))} {
			with := base
			session(st, now)(&with)
			if WordOf(with, now) != WordOf(base, now) || GroupOf(with, now) != GroupOf(base, now) {
				t.Errorf("%q changed the row: %+v", st, WordOf(with, now))
			}
		}
	}
}
