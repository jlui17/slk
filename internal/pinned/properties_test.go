package pinned

import (
	"fmt"
	"math/rand/v2"
	"slices"
	"strings"
	"testing"
	"time"
)

func within(r *rand.Rand, d time.Duration) time.Duration {
	return time.Duration(r.Int64N(int64(d/time.Minute)+1)) * time.Minute
}

func oneOf[T any](r *rand.Rand, xs ...T) T { return xs[r.IntN(len(xs))] }

// randomThread is a pinned thread in any state the types allow.
func randomThread(r *rand.Rand, id string) Thread {
	t := Thread{Pin: Pin{Key: key(id), PinnedAt: now.Add(-within(r, 30*24*time.Hour))}}
	f := &t.Facts
	f.Checked = r.IntN(5) != 0
	f.Title = "Thread " + id
	if r.IntN(3) != 0 {
		f.AgentName = "Claude"
	}
	f.Agent = oneOf(r, AgentNone, AgentWorking, AgentBlocked, AgentIdle)
	f.AgentAsk, f.AgentAskAt = "Two lines or one?", now.Add(-within(r, 3*24*time.Hour))
	f.AgentSince = now.Add(-within(r, 2*time.Hour))
	f.NewestAt = now.Add(-within(r, 12*24*time.Hour))
	if r.IntN(5) == 0 {
		f.VerdictPending, f.GroupBefore, f.PendingAt = true, Group(r.IntN(6)), now.Add(-within(r, time.Minute))
	}
	if r.IntN(4) == 0 {
		f.AgentDoneAt = now.Add(-within(r, 4*24*time.Hour))
	}
	if r.IntN(2) == 0 {
		f.Unread = r.IntN(5)
	}
	if r.IntN(5) == 0 {
		f.Mention = &Mention{Name: "Ines Okafor", Text: "can you sign off?", At: now.Add(-within(r, 24*time.Hour))}
	}
	if r.IntN(6) == 0 {
		f.VerdictAt = now.Add(-within(r, 24*time.Hour))
	}
	if r.IntN(2) == 0 {
		t.Session = Session{
			State:     oneOf(r, StateCatchingUp, StateFollowing, StateReading, StateWorking, StateAsks, StateHalted, StateStopped),
			Since:     now.Add(-within(r, 48*time.Hour)),
			HaltCause: oneOf(r, "the Mac went to sleep", "it could not reach the API"),
			Question:  "May I run the full build on this computer?",
		}
	}
	switch r.IntN(8) {
	case 0:
		t.SnoozeUntil = now.Add(-24*time.Hour + within(r, 11*24*time.Hour))
	case 1:
		t.UntilWoken = true
	case 2:
		t.SettledAt = now.Add(-within(r, 10*24*time.Hour))
	case 3:
		t.WokeAt = now.Add(-within(r, 24*time.Hour))
	}
	if r.IntN(10) == 0 {
		t.UnsettledAt = now.Add(-within(r, 5*24*time.Hour))
	}
	return t
}

func randomThreads(r *rand.Rand) []Thread {
	ts := make([]Thread, r.IntN(26))
	for i := range ts {
		ts[i] = randomThread(r, fmt.Sprintf("t%02d", i))
	}
	return ts
}

func randomOptions(r *rand.Rand) Options {
	return Options{QuietBelowWorking: r.IntN(2) == 0, SettledReturnsOnlyForHim: r.IntN(2) == 0, HaltRingsHerdr: r.IntN(2) == 0}
}

// refreshed gives every thread new facts, a new session and a new
// place, keeping its key: anything may have happened while he read.
func refreshed(r *rand.Rand, ts []Thread) []Thread {
	out := make([]Thread, len(ts))
	for i, t := range ts {
		out[i] = randomThread(r, t.Thread)
	}
	return out
}

func allKeys(s Sidebar) []Key {
	return slices.Concat(s.Top, s.QuietBelow, s.Working, s.Snoozed, s.Settled)
}

func TestOrderPlacesEveryKeyExactlyOnce(t *testing.T) {
	r := rand.New(rand.NewPCG(1, 2))
	for range 5000 {
		ts, o := randomThreads(r), randomOptions(r)
		var held *Held
		switch r.IntN(3) {
		case 0:
			if len(ts) > 0 {
				held = HoldAt(Order(ts, nil, now, o), ts[r.IntN(len(ts))].Key)
				ts = refreshed(r, ts)
			}
		case 1:
			// A hold that no longer matches anything sensible.
			held = &Held{Key: key(fmt.Sprintf("t%02d", r.IntN(30))), Group: Group(r.IntN(7)), Index: r.IntN(40) - 5, Quiet: r.IntN(2) == 0}
		}
		s := Order(ts, held, now, o)
		got := allKeys(s)
		want := make([]Key, len(ts))
		for i, t := range ts {
			want[i] = t.Key
		}
		slices.SortFunc(got, cmpKey)
		slices.SortFunc(want, cmpKey)
		if !slices.Equal(got, want) || s.Needs > len(s.Top) {
			t.Fatalf("keys %v, want %v (needs %d of %d), held %+v", ids(got), ids(want), s.Needs, len(s.Top), held)
		}
	}
}

func cmpKey(a, b Key) int {
	if keyLess(a, b) {
		return -1
	}
	if a == b {
		return 0
	}
	return 1
}

func TestAHeldKeyKeepsItsIndexUnlessAHaltedRowGoesAbove(t *testing.T) {
	r := rand.New(rand.NewPCG(3, 4))
	tried := 0
	for range 5000 {
		ts, o := randomThreads(r), randomOptions(r)
		if len(ts) == 0 {
			continue
		}
		k := ts[r.IntN(len(ts))].Key
		h := HoldAt(Order(ts, nil, now, o), k)
		after := refreshed(r, ts)
		s := Order(after, h, now, o)

		part := map[Group]string{Needs: "needs", List: "list", Working: "working", Snoozed: "snoozed", Settled: "settled"}[h.Group]
		if h.Quiet {
			part = "quiet"
		}
		gotPart, pos := where(s, k)
		if gotPart != part {
			t.Fatalf("held %+v moved to %s", *h, gotPart)
		}
		section := map[string][]Key{
			"needs": s.Top[:s.Needs], "list": s.Top[s.Needs:], "quiet": s.QuietBelow,
			"working": s.Working, "snoozed": s.Snoozed, "settled": s.Settled,
		}[part]
		others := len(section) - 1
		i := min(h.Index, others)
		if part != "needs" {
			if pos != i {
				t.Fatalf("held %+v at %d, want %d", *h, pos, i)
			}
			tried++
			continue
		}
		cause := map[Key]Cause{}
		for _, t := range after {
			cause[t.Key] = CauseOf(t)
		}
		halted := 0
		for j, x := range section {
			if x != k && cause[x] == SessionHalted {
				halted++
				if j > pos {
					t.Fatalf("halted %s below the held row %s", x.Thread, k.Thread)
				}
			}
		}
		if pos != max(i, halted) {
			t.Fatalf("held %+v at %d with %d halted rows, want %d", *h, pos, halted, max(i, halted))
		}
		tried++
	}
	if tried < 4000 {
		t.Fatalf("only %d holds tried", tried)
	}
}

func TestATickOfNowAloneChangesTheOrderOnlyWhereASnoozeRunsOut(t *testing.T) {
	r := rand.New(rand.NewPCG(5, 6))
	expiries := 0
	for range 5000 {
		ts, o := randomThreads(r), randomOptions(r)
		var held *Held
		if len(ts) > 0 && r.IntN(2) == 0 {
			held = HoldAt(Order(ts, nil, now, o), ts[r.IntN(len(ts))].Key)
		}
		later := now.Add(within(r, 10*24*time.Hour))
		var ranOut []Key
		for _, t := range ts {
			if !t.UntilWoken && t.SnoozeUntil.After(now) && !t.SnoozeUntil.After(later) {
				ranOut = append(ranOut, t.Key)
			}
		}
		a, b := Order(ts, held, now, o), Order(ts, held, later, o)
		if len(ranOut) == 0 {
			if !sidebarsEqual(a, b) {
				t.Fatalf("a tick from %v to %v moved rows:\n%+v\n%+v", now, later, a, b)
			}
			continue
		}
		expiries++
		// The held row keeps its index as woken rows leave its group, so
		// it is left out here; its slot has its own test.
		drop := func(ks []Key) []Key {
			return slices.DeleteFunc(slices.Clone(ks), func(k Key) bool {
				return slices.Contains(ranOut, k) || (held != nil && held.Key == k)
			})
		}
		for _, p := range [][2][]Key{{a.Top, b.Top}, {a.QuietBelow, b.QuietBelow}, {a.Working, b.Working}, {a.Snoozed, b.Snoozed}, {a.Settled, b.Settled}} {
			if !slices.Equal(drop(p[0]), drop(p[1])) {
				t.Fatalf("rows other than the woken ones %v moved: %v / %v\nheld %+v opts %+v\n%+v\n%+v", ids(ranOut), ids(p[0]), ids(p[1]), held, o, a, b)
			}
		}
		for _, k := range ranOut {
			if held == nil || held.Key != k {
				if slices.Contains(b.Snoozed, k) {
					t.Fatalf("%s is still snoozed after its snooze ran out", k.Thread)
				}
			}
		}
	}
	if expiries < 100 {
		t.Fatalf("only %d ticks crossed a snooze", expiries)
	}
}

func TestEachOpenPickChangesOnlyWhatTheSpecSays(t *testing.T) {
	r := rand.New(rand.NewPCG(7, 8))
	events := []Event{Reply, OwnReply, AgentAsked, MentionArrived, SessionAsked, SessionHaltedEvent}
	for range 3000 {
		ts, base := randomThreads(r), randomOptions(r)
		pick := func(set func(*Options, bool)) (Options, Options) {
			off, on := base, base
			set(&off, false)
			set(&on, true)
			return off, on
		}

		// Pick 1: list rows with no news go below Working; nothing else changes.
		off, on := pick(func(o *Options, v bool) { o.QuietBelowWorking = v })
		a, b := Order(ts, nil, now, off), Order(ts, nil, now, on)
		news := map[Key]bool{}
		for _, t := range ts {
			news[t.Key] = HasNews(t, now)
		}
		list := a.Top[a.Needs:]
		withNews := slices.DeleteFunc(slices.Clone(list), func(k Key) bool { return !news[k] })
		quiet := slices.DeleteFunc(slices.Clone(list), func(k Key) bool { return news[k] })
		if len(a.QuietBelow) != 0 || a.Needs != b.Needs || !slices.Equal(a.Top[:a.Needs], b.Top[:b.Needs]) ||
			!slices.Equal(withNews, b.Top[b.Needs:]) || !slices.Equal(nilIfEmpty(quiet), b.QuietBelow) ||
			!slices.Equal(a.Working, b.Working) || !slices.Equal(a.Snoozed, b.Snoozed) || !slices.Equal(a.Settled, b.Settled) {
			t.Fatalf("quiet below working:\n off %+v\n  on %+v", a, b)
		}
		assertSameOutside(t, ts, off, on, "quiet below working", true, true, true)

		// Pick 3: any other reply no longer brings a settled thread back,
		// and the settled sentence says so; nothing else changes.
		off, on = pick(func(o *Options, v bool) { o.SettledReturnsOnlyForHim = v })
		for _, th := range ts {
			for _, e := range events {
				w0, u0 := Returns(th, e, off)
				w1, u1 := Returns(th, e, on)
				changes := e == Reply && !th.SettledAt.IsZero()
				if w0 != w1 || (u0 != u1) != changes || (changes && (!u0 || u1)) {
					t.Fatalf("settled pick, event %d on %+v: %v %v / %v %v", e, th.Pin, w0, u0, w1, u1)
				}
			}
			s0, s1 := SentenceOf(th, now, off), SentenceOf(th, now, on)
			if GroupOf(th, now) == Settled {
				if s0.Word != s1.Word || s0.Button != s1.Button || s0.Text == s1.Text {
					t.Fatalf("settled pick, sentence %+v / %+v", s0, s1)
				}
			} else if s0 != s1 {
				t.Fatalf("settled pick changed an unsettled sentence: %+v / %+v", s0, s1)
			}
		}
		if !sidebarsEqual(Order(ts, nil, now, off), Order(ts, nil, now, on)) {
			t.Fatal("settled pick changed the order")
		}
		assertSameOutside(t, ts, off, on, "settled", false, false, true)

		// Pick 4: only herdr's entry, and only when a halted session leads it.
		off, on = pick(func(o *Options, v bool) { o.HaltRingsHerdr = v })
		s0, t0, ok0 := HerdrEntry(ts, now, off)
		s1, t1, ok1 := HerdrEntry(ts, now, on)
		if s0 != s1 || t0 != t1 || ok0 != ok1 {
			if !ok1 || !strings.HasPrefix(t1, "Session halted ") {
				t.Fatalf("halt pick changed herdr without a halt: %q %v / %q %v", t0, ok0, t1, ok1)
			}
		}
		if !sidebarsEqual(Order(ts, nil, now, off), Order(ts, nil, now, on)) {
			t.Fatal("halt pick changed the order")
		}
		assertSameOutside(t, ts, off, on, "halt", true, true, false)
	}
}

func nilIfEmpty(ks []Key) []Key {
	if len(ks) == 0 {
		return nil
	}
	return ks
}

// assertSameOutside checks that a pick leaves the sentences, Returns and
// herdr's entry alone where the spec gives the pick no say.
func assertSameOutside(t *testing.T, ts []Thread, off, on Options, name string, sentences, returns, herdr bool) {
	t.Helper()
	for _, th := range ts {
		if sentences && SentenceOf(th, now, off) != SentenceOf(th, now, on) {
			t.Fatalf("%s pick changed a sentence", name)
		}
		if returns {
			for e := Reply; e <= SessionHaltedEvent; e++ {
				w0, u0 := Returns(th, e, off)
				w1, u1 := Returns(th, e, on)
				if w0 != w1 || u0 != u1 {
					t.Fatalf("%s pick changed Returns", name)
				}
			}
		}
	}
	if herdr {
		s0, t0, ok0 := HerdrEntry(ts, now, off)
		s1, t1, ok1 := HerdrEntry(ts, now, on)
		if s0 != s1 || t0 != t1 || ok0 != ok1 {
			t.Fatalf("%s pick changed herdr's entry", name)
		}
	}
}

// everyState calls f with a thread in every combination of the states
// the rules read.
func everyState(f func(Thread)) {
	parks := []func(*Thread){
		func(*Thread) {},
		snoozedUntil(at(13, 0, 0)),
		untilWoken(),
		snoozedUntil(at(9, 0, 0)), // ran out, not recorded yet
		settledAt(at(16, 0, 1)),
	}
	pendings := []func(*Thread){
		func(*Thread) {},
		pending(List, at(10, 1, 0)),
		pending(Working, at(10, 1, 0)),
		pending(Needs, at(10, 1, 0)),
	}
	sessions := []SessionState{NoSession, StateCatchingUp, StateFollowing, StateReading, StateWorking, StateAsks, StateHalted, StateStopped}
	for _, park := range parks {
		for _, checked := range []bool{true, false} {
			for _, name := range []string{"", "Claude"} {
				for _, ag := range []AgentState{AgentNone, AgentWorking, AgentBlocked, AgentIdle} {
					for _, pend := range pendings {
						for _, m := range []bool{false, true} {
							for _, st := range sessions {
								for _, woke := range []bool{false, true} {
									for _, done := range []bool{false, true} {
										for _, n := range []int{0, 1, 3} {
											for _, pinnedNow := range []bool{true, false} {
												t := th("a", park, pend)
												t.Facts.Checked = checked
												if t.Facts.AgentName == "" {
													t.Facts.AgentName = name
												}
												t.Facts.Agent = ag
												t.Facts.AgentAsk, t.Facts.AgentAskAt = "Two lines or one?", at(9, 58, 0)
												t.Facts.AgentSince = at(9, 50, 0)
												if m {
													mention("Ines Okafor", "can you sign off?", at(9, 12, 0))(&t)
												}
												t.Session = Session{State: st, Since: at(16, 2, 1), HaltCause: "the Mac went to sleep", Question: "May I run the full build?"}
												if woke {
													t.WokeAt = at(8, 0, 0)
												}
												if done {
													t.Facts.AgentDoneAt = at(9, 44, 0)
												}
												t.Facts.Unread = n
												if !pinnedNow {
													t.PinnedAt = time.Time{}
												}
												f(t)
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
}

func TestNoStateGivesAnEmptyWord(t *testing.T) {
	n := 0
	everyState(func(th Thread) {
		n++
		w, s := WordOf(th, now), SentenceOf(th, now, Options{})
		if w.Text == "" || w.Tone == "" || w.Weight == 0 || s.Text == "" {
			t.Fatalf("empty word %+v or sentence %+v for %+v", w, s, th)
		}
		// Every colour sits beside a shape; only a time has none.
		if w.Shape == ShapeNone && (w.Tone != ToneGrey || w.Weight != 400) {
			t.Fatalf("a word without a shape: %+v", w)
		}
		// Amber means "needs you" and nothing else.
		if w.Tone == ToneAmber && CauseOf(th) == NoCause {
			t.Fatalf("amber word %+v on a thread that needs nothing: %+v", w, th)
		}
		if GroupOf(th, now) == Needs && CauseOf(th) != NoCause && ThirdLineOf(th, now).Text == "" {
			t.Fatalf("a row that needs him without a third line: %+v", th)
		}
		if sw := SessionWord(th.Session, now); th.Session.State != NoSession && sw.Text == "" {
			t.Fatalf("session %q without a word", th.Session.State)
		}
	})
	if n != 122880 {
		t.Fatalf("%d states", n)
	}
}

func TestTheRowsWordAndTheSentenceNeverDisagree(t *testing.T) {
	everyState(func(th Thread) {
		for _, o := range []Options{{}, {SettledReturnsOnlyForHim: true}} {
			w, s := WordOf(th, now), SentenceOf(th, now, o)
			if th.PinnedAt.IsZero() {
				if s.Word.Kind != KindNotPinned {
					t.Fatalf("an unpinned thread's sentence %+v", s)
				}
				continue
			}
			ok := true
			switch w.Kind {
			case KindTime:
				ok = s.Word == (Word{}) && strings.HasPrefix(s.Text, "Nothing new ") && s.Button == ""
			case KindSnoozed:
				// The sentence says the row's day in a sentence's case,
				// then the time: "Tomorrow" is "tomorrow, 9:00 AM.", "Mon"
				// is "Monday, 9:00 AM.".
				said := strings.HasPrefix(strings.ToLower(s.Word.Text), strings.ToLower("Snoozed until "+w.Text)) && strings.HasSuffix(s.Word.Text, ".")
				if w.Text == "Until you wake it" {
					said = s.Word.Text == "Snoozed until you wake it."
				}
				ok = s.Word.Kind == KindSnoozed && said && s.Word.Shape == w.Shape && s.Word.Tone == w.Tone && s.Button == "Wake"
			case KindSettled:
				ok = s.Word.Kind == KindSettled && strings.HasPrefix(s.Word.Text, "Settled ") && s.Button == "Un-settle"
			default:
				ok = s.Word == sentenceWord(w) && s.Button == ""
			}
			if !ok {
				t.Fatalf("row %+v and sentence %+v disagree on %+v", w, s, th)
			}
		}
	})
}
