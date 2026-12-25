package ui

import (
	"errors"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/messages"
)

// Invented content only: the bike shop's kiosk threads. No test here
// calls a model: the generator is titleCalls, and each answer is a
// PinnedTitleMsg the test writes.

// titleService is fakePinnedService with the store's titles, as
// internal/cache keeps them: a pin's save keeps the titles stored, a
// claim holds for the wait, an automatic title lands only on a thread
// with none.
type titleService struct {
	*fakePinnedService
	tmu       sync.Mutex
	claims    []pinned.Key
	refuse    bool // every claim is another slk's
	claimedAt map[pinned.Key]time.Time
	failures  map[pinned.Key]int
	uncached  map[pinned.Key]bool
}

func newTitleService() *titleService {
	return &titleService{fakePinnedService: newFakePinned(), claimedAt: map[pinned.Key]time.Time{}, failures: map[pinned.Key]int{}}
}

func (s *titleService) SavePin(p pinned.Pin) error {
	s.mu.Lock()
	old, had := s.pins[p.Key]
	s.mu.Unlock()
	if had && (old.AutoTitle != "" || old.TypedTitle != "") {
		p.AutoTitle, p.TypedTitle = old.AutoTitle, old.TypedTitle
	}
	return s.fakePinnedService.SavePin(p)
}

// ClaimTitle holds as cache.ClaimPinnedThreadTitle does: the wait doubles
// for each failure after the first, up to most.
func (s *titleService) ClaimTitle(k pinned.Key, now time.Time, wait, most time.Duration) (bool, error) {
	s.tmu.Lock()
	defer s.tmu.Unlock()
	s.claims = append(s.claims, k)
	if s.refuse {
		return false, nil
	}
	if f := s.failures[k]; f > 1 {
		wait = min(wait<<min(f-1, 20), most)
	}
	if at, ok := s.claimedAt[k]; ok && now.Sub(at) < wait {
		return false, nil
	}
	s.claimedAt[k] = now
	return true, nil
}

// CachedThread is the fake's, but nothing for a thread in uncached (slk
// has not cached it yet; Slack still has it).
func (s *titleService) CachedThread(k pinned.Key) (CachedThread, error) {
	if s.uncached[k] {
		return CachedThread{}, nil
	}
	return s.fakePinnedService.CachedThread(k)
}

func (s *titleService) TitleFailed(k pinned.Key) error {
	s.tmu.Lock()
	defer s.tmu.Unlock()
	s.failures[k]++
	return nil
}

func (s *titleService) SaveAutoTitle(k pinned.Key, title string, asked bool) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	p, ok := s.pins[k]
	if !ok || !asked && p.AutoTitle != "" {
		return false, nil
	}
	p.AutoTitle = title
	if asked {
		p.TypedTitle = ""
	}
	s.pins[k] = p
	s.moved()
	s.writes = append(s.writes, "auto title "+k.Thread)
	return true, nil
}

func (s *titleService) SaveTypedTitle(k pinned.Key, typed string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	p := s.pins[k]
	p.TypedTitle = typed
	s.pins[k] = p
	s.moved()
	s.writes = append(s.writes, "typed title "+k.Thread)
	return nil
}

func (s *titleService) claimed() int {
	s.tmu.Lock()
	defer s.tmu.Unlock()
	return len(s.claims)
}

// titleCall is one request to the fake generator.
type titleCall struct {
	key                    pinned.Key
	transcript, fallbackID string
	gen                    uint64
	reviewOpen             bool
}

type titleCalls []titleCall

// answer is the generator's answer to call n: id and label, or err.
func (c titleCalls) answer(n int, id, label string, err error) PinnedTitleMsg {
	call := c[n]
	return PinnedTitleMsg{Key: call.key, Gen: call.gen, TaskID: id, FallbackTaskID: call.fallbackID, ReviewOpen: call.reviewOpen, Label: label, Err: err}
}

// titledApp is pinnedApp over ts, in herdr, with the fake generator
// installed (none when off) before the pins load.
func titledApp(t *testing.T, ts *titleService, on bool) (*App, *titleCalls, *time.Time) {
	t.Helper()
	return titledAppIn(t, ts, on, true)
}

// titledAppIn is titledApp in herdr (its agent reporter installed, as
// slk in a herdr pane has it) or with no herdr at all.
func titledAppIn(t *testing.T, ts *titleService, on, herdr bool) (*App, *titleCalls, *time.Time) {
	t.Helper()
	a := newHarnessApp(t, withApp(func(a *App) { a.activeTeamID = "T1" }))
	if herdr {
		a, _, _ = newAgentTestApp(t)
		recordAgentCalls(a)
	}
	now := pinClock
	a.SetNowFunc(func() time.Time { return now })
	a.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	a.channelNames = map[string]string{"C1": "kiosk-app"}
	a.currentUserID = "USELF"
	calls := &titleCalls{}
	if on {
		a.SetPinnedTitler(func(k pinned.Key, transcript, fallbackID string, gen uint64, reviewOpen bool) {
			*calls = append(*calls, titleCall{k, transcript, fallbackID, gen, reviewOpen})
		})
	}
	a.SetPinnedThreadService(ts)
	pins, _ := ts.Pins("T1")
	runPinned(a, reducePinnedOnly(a, PinnedThreadsLoadedMsg{Team: "T1", Pins: pins, Threads: ts.threads, Version: ts.version}))
	return a, calls, &now
}

func titleAction(typ string, k pinned.Key, args any) gui.Action {
	return gui.Action{Type: typ, Target: gui.Target{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread}, Args: args}
}

// slk asks the model once per pinned thread with no title, one request
// at a time, with the herdr tab label's transcript; each title shows in
// place of the root's line, rendered as the tab label is ("[id] name"),
// and is stored for every slk. Nothing more is asked once each has one.
func TestPinnedTitles_EachUntitledThreadIsAskedOnceOneAtATime(t *testing.T) {
	ts := newTitleService()
	keys := personPin(ts.fakePinnedService, 300, "who has the van keys?")
	printer := agentPin(ts.fakePinnedService, 120, "KIOSK-12 the label printer jams on wide labels", "on it")
	a, calls, now := titledApp(t, ts, true)
	if len(*calls) != 1 || (*calls)[0].key != keys || ts.claimed() != 1 {
		t.Fatalf("after the load: %d calls %+v, %d claims; want one, for the oldest key", len(*calls), *calls, ts.claimed())
	}
	if c := (*calls)[0]; !strings.Contains(c.transcript, "who has the van keys?") || c.fallbackID != "" {
		t.Errorf("transcript %q fallback %q", c.transcript, c.fallbackID)
	}
	if got := pinnedFacts(t, a, keys).Facts.Title; got != "who has the van keys?" {
		t.Errorf("title while the request is out: %q; want the root's line", got)
	}
	runPinned(a, reducePinnedOnly(a, calls.answer(0, "", "van keys", nil)))
	waitPinnedWrites(a)
	if f := pinnedFacts(t, a, keys).Facts; f.Title != "van keys" || f.Root != "who has the van keys?" {
		t.Errorf("after the answer: title %q root %q", f.Title, f.Root)
	}
	if got := ts.stored(keys).AutoTitle; got != "van keys" {
		t.Errorf("stored auto title %q", got)
	}
	if len(*calls) != 2 || (*calls)[1].key != printer {
		t.Fatalf("after the first answer: calls %+v; want the second thread asked next", *calls)
	}
	if c := (*calls)[1]; !strings.Contains(c.transcript, "on it") || strings.Contains(c.transcript, "<@UBOT>") || c.fallbackID != "KIOSK-12" {
		t.Errorf("agent thread transcript %q fallback %q; want the reply, the bot's mention dropped, the root's id", c.transcript, c.fallbackID)
	}
	runPinned(a, reducePinnedOnly(a, calls.answer(1, "", "label printer", nil)))
	if got := pinnedFacts(t, a, printer).Facts.Title; got != "[KIOSK-12] label printer" {
		t.Errorf("printer title %q", got)
	}
	runPinned(a, reducePinnedOnly(a, PinnedThreadReadMsg{Key: printer, Thread: ts.threads[printer]}))
	*now = now.Add(3 * time.Hour)
	runPinned(a, reducePinnedOnly(a, PinnedThreadReadMsg{Key: keys, Thread: ts.threads[keys]}))
	if len(*calls) != 2 {
		t.Errorf("slk asked again by itself: %+v", (*calls)[2:])
	}
	// The row, the notice and the open thread's tab show the title.
	n, cmd, err := a.pinnedMove(pinned.MoveSettle, keys, "")
	if err != nil {
		t.Fatal(err)
	}
	drainCmds(cmd)
	if n.Title != "van keys" {
		t.Errorf("notice title %q", n.Title)
	}
	v := a.buildPinned(*now)
	var row gui.PinnedRow
	for _, s := range v.Shelves {
		for _, r := range s.Rows {
			if r.Key == keys {
				row = r
			}
		}
	}
	if row.Title != "van keys" || row.Root != "who has the van keys?" {
		t.Errorf("row title %q root %q", row.Title, row.Root)
	}
}

// With no herdr (slk running headless, the page its only face), a pinned
// thread with no title is asked for, and its title shows and is stored.
func TestPinnedTitles_WithoutHerdrAThreadGetsItsTitle(t *testing.T) {
	ts := newTitleService()
	keys := personPin(ts.fakePinnedService, 300, "who has the van keys?")
	a, calls, _ := titledAppIn(t, ts, true, false)
	if a.agentSidebar.report != nil || a.agentSidebar.userInfo != nil {
		t.Fatal("the app has herdr's reporter")
	}
	if len(*calls) != 1 || (*calls)[0].key != keys || !strings.Contains((*calls)[0].transcript, "who has the van keys?") {
		t.Fatalf("calls %+v; want one, for the thread, with its root", *calls)
	}
	runPinned(a, reducePinnedOnly(a, calls.answer(0, "", "van keys", nil)))
	waitPinnedWrites(a)
	if f := pinnedFacts(t, a, keys).Facts; f.Title != "van keys" || f.Root != "who has the van keys?" {
		t.Errorf("title %q root %q", f.Title, f.Root)
	}
	if got := ts.stored(keys).AutoTitle; got != "van keys" {
		t.Errorf("stored auto title %q", got)
	}
}

// Another slk holding the claim, or a request that fails, leaves the row
// as it was, and this slk does not ask for it again by itself within the
// wait.
func TestPinnedTitles_ALostClaimOrAFailureLeavesTheRowAndWaits(t *testing.T) {
	ts := newTitleService()
	ts.refuse = true
	keys := personPin(ts.fakePinnedService, 300, "who has the van keys?")
	a, calls, now := titledApp(t, ts, true)
	if len(*calls) != 0 || ts.claimed() != 1 {
		t.Fatalf("with the claim another slk's: %d calls, %d claims; want none and one", len(*calls), ts.claimed())
	}
	runPinned(a, reducePinnedOnly(a, PinnedThreadReadMsg{Key: keys, Thread: ts.threads[keys]}))
	if ts.claimed() != 1 {
		t.Errorf("claimed again within the wait: %d claims", ts.claimed())
	}
	ts.refuse = false
	*now = now.Add(pinnedTitleWait)
	runPinned(a, reducePinnedOnly(a, PinnedThreadReadMsg{Key: keys, Thread: ts.threads[keys]}))
	if len(*calls) != 1 {
		t.Fatalf("after the wait: %d calls; want one", len(*calls))
	}
	runPinned(a, reducePinnedOnly(a, calls.answer(0, "", "", errors.New("overloaded"))))
	if got := pinnedFacts(t, a, keys).Facts.Title; got != "who has the van keys?" {
		t.Errorf("title after a failure %q; want the root's line", got)
	}
	if got := ts.stored(keys); got.AutoTitle != "" {
		t.Errorf("stored after a failure: %+v", got)
	}
	*now = now.Add(time.Minute)
	runPinned(a, reducePinnedOnly(a, PinnedThreadReadMsg{Key: keys, Thread: ts.threads[keys]}))
	if len(*calls) != 1 {
		t.Errorf("asked again a minute after a failure: %d calls", len(*calls))
	}
}

// With no generator (no herdr.tab_name_model, no key, no login), slk
// asks nothing, and the row menu has Rename… but no Auto rename.
// Both hold with herdr and without it.
func TestPinnedTitles_UnconfiguredAsksNothingAndOffersNoAutoRename(t *testing.T) {
	for _, c := range []struct{ on, herdr bool }{{false, true}, {true, true}, {false, false}, {true, false}} {
		on := c.on
		ts := newTitleService()
		personPin(ts.fakePinnedService, 300, "who has the van keys?")
		a, calls, now := titledAppIn(t, ts, on, c.herdr)
		if !on && (len(*calls) != 0 || ts.claimed() != 0) {
			t.Errorf("unconfigured, herdr=%v: %d calls, %d claims", c.herdr, len(*calls), ts.claimed())
		}
		var labels []string
		for _, it := range a.buildPinned(*now).Top[0].Menu {
			labels = append(labels, it.Label)
		}
		want := "Snooze…|Settle|Add to group…|Rename…|Unpin"
		if on {
			want = "Snooze…|Settle|Add to group…|Rename…|Auto rename|Unpin"
		}
		if got := strings.Join(labels, "|"); got != want {
			t.Errorf("on=%v herdr=%v: menu %s; want %s", on, c.herdr, got, want)
		}
	}
}

// A typed title shows everywhere at once and is stored; the request in
// flight lands under it (the model's title is kept, the typed one
// shows); an empty one takes the typed title away and the model's shows,
// or with none slk asks for one as for a new pin. A title with a line
// break or over 80 characters is refused.
func TestPinnedTitles_ATypedTitleWinsAndEmptyGoesBack(t *testing.T) {
	ts := newTitleService()
	keys := personPin(ts.fakePinnedService, 300, "who has the van keys?")
	printer := personPin(ts.fakePinnedService, 200, "the label printer jams")
	a, calls, _ := titledApp(t, ts, true)
	typed := `Van <keys> & "Tuesday" 🚐 مفاتيح`
	rename := func(k pinned.Key, title string) gui.Outcome {
		t.Helper()
		cmd, out := a.pageRenameThread(titleAction(gui.ActionRenameThread, k, &gui.RenameThread{Title: title}))
		runPinned(a, cmd)
		waitPinnedWrites(a)
		return out.Outcome
	}
	if out := rename(keys, "  "+typed+" "); out.State != gui.Done || pinnedFacts(t, a, keys).Facts.Title != typed || ts.stored(keys).TypedTitle != typed {
		t.Fatalf("after Rename: %+v, title %q, stored %+v", out, pinnedFacts(t, a, keys).Facts.Title, ts.stored(keys))
	}
	if out := rename(printer, "Printer"); out.State != gui.Done {
		t.Fatalf("Rename of the printer: %+v", out)
	}
	runPinned(a, reducePinnedOnly(a, calls.answer(0, "", "van keys", nil)))
	waitPinnedWrites(a)
	if f, s := pinnedFacts(t, a, keys), ts.stored(keys); f.Facts.Title != typed || f.AutoTitle != "van keys" || s.AutoTitle != "van keys" || s.TypedTitle != typed {
		t.Errorf("the request in flight: title %q, auto %q, stored %+v; want it kept under the typed title", f.Facts.Title, f.AutoTitle, s)
	}
	if len(*calls) != 1 {
		t.Errorf("a thread with a typed title was asked for: %+v", (*calls)[1:])
	}
	for _, bad := range []string{"two\nlines", strings.Repeat("x", 81)} {
		if out := rename(keys, bad); out.State != gui.Refused {
			t.Errorf("Rename %q: %+v; want refused", bad, out)
		}
	}
	if pinnedFacts(t, a, keys).Facts.Title != typed {
		t.Error("a refused Rename changed the title")
	}
	rename(keys, "")
	if got := pinnedFacts(t, a, keys).Facts.Title; got != "van keys" || ts.stored(keys).TypedTitle != "" {
		t.Errorf("after an empty Rename: title %q, stored %+v; want the model's title", got, ts.stored(keys))
	}
	rename(printer, "")
	if got := pinnedFacts(t, a, printer).Facts.Title; got != "the label printer jams" {
		t.Errorf("after an empty Rename with no model title: %q", got)
	}
	if len(*calls) != 2 || (*calls)[1].key != printer {
		t.Errorf("after an empty Rename with no model title: calls %+v; want it asked for", *calls)
	}
}

// Auto rename asks again by name and replaces any title, a typed one
// too, which it clears. The newest wins: a second Auto rename while the
// first is out drops the first's answer and is sent after it, one
// request in flight. A failed one says so once and keeps the title.
func TestPinnedTitles_AutoRenameReplacesAndTheNewestWins(t *testing.T) {
	ts := newTitleService()
	keys := personPin(ts.fakePinnedService, 300, "who has the van keys?")
	ts.pins[keys] = pinned.Pin{Key: keys, PinnedAt: pinClock.Add(-48 * time.Hour), AutoTitle: "van keys", TypedTitle: "Keys for Tuesday"}
	a, calls, _ := titledApp(t, ts, true)
	if len(*calls) != 0 {
		t.Fatalf("a titled thread was asked for: %+v", *calls)
	}
	auto := titleAction(gui.ActionAutoRenameThread, keys, &struct{}{})
	cmd, out := a.pageAutoRenameThread(auto)
	runPinned(a, cmd)
	if out.State != gui.Done || len(*calls) != 1 || (*calls)[0].fallbackID != "" || ts.claimed() != 0 {
		t.Fatalf("Auto rename: %+v, calls %+v, claims %d", out, *calls, ts.claimed())
	}
	cmd, _ = a.pageAutoRenameThread(auto)
	runPinned(a, cmd)
	if len(*calls) != 1 {
		t.Fatalf("a second Auto rename was sent while the first is out: %+v", *calls)
	}
	runPinned(a, reducePinnedOnly(a, calls.answer(0, "", "older answer", nil)))
	if got := pinnedFacts(t, a, keys).Facts.Title; got != "Keys for Tuesday" {
		t.Errorf("the first, dropped answer landed: %q", got)
	}
	if len(*calls) != 2 {
		t.Fatalf("the newer Auto rename was not sent after: %+v", *calls)
	}
	runPinned(a, reducePinnedOnly(a, calls.answer(1, "", "van key handover", nil)))
	waitPinnedWrites(a)
	if f, s := pinnedFacts(t, a, keys), ts.stored(keys); f.Facts.Title != "van key handover" || f.TypedTitle != "" || s.AutoTitle != "van key handover" || s.TypedTitle != "" {
		t.Errorf("after Auto rename: title %q typed %q, stored %+v", f.Facts.Title, f.TypedTitle, s)
	}
	cmd, _ = a.pageAutoRenameThread(auto)
	runPinned(a, cmd)
	runPinned(a, reducePinnedOnly(a, calls.answer(2, "", "", errors.New("overloaded"))))
	n := a.threadPage.pinned.notice
	if n == nil || n.What != "Auto rename failed. The title stays." || n.Title != "van key handover" || n.Undo {
		t.Errorf("notice after a failed Auto rename: %+v", n)
	}
	if got := pinnedFacts(t, a, keys).Facts.Title; got != "van key handover" {
		t.Errorf("title after a failed Auto rename: %q", got)
	}
}

// A row whose Auto rename has no answer yet says so (it is drawn busy),
// from the press until the title or the failure lands, and the sidebar is
// drawn again at both ends; a title the reader types meanwhile ends it.
func TestPinnedTitles_ARowShowsItsAutoRenameIsAsked(t *testing.T) {
	ts := newTitleService()
	keys := personPin(ts.fakePinnedService, 300, "who has the van keys?")
	ts.pins[keys] = pinned.Pin{Key: keys, PinnedAt: pinClock.Add(-48 * time.Hour), AutoTitle: "van keys"}
	a, calls, _ := titledApp(t, ts, true)
	asked := func() bool {
		v := a.buildPinned(a.now())
		rows := slices.Concat(v.Top, v.ListWorking, v.QuietBelow)
		for _, s := range v.Shelves {
			rows = append(rows, s.Rows...)
		}
		i := slices.IndexFunc(rows, func(r gui.PinnedRow) bool { return r.Key == keys })
		if i < 0 {
			t.Fatalf("no row for %v", keys)
		}
		return rows[i].Retitling
	}
	if asked() {
		t.Fatal("a row nobody asked about is drawn as asked")
	}
	auto := titleAction(gui.ActionAutoRenameThread, keys, &struct{}{})
	gen := a.pinnedThreads.gen
	cmd, _ := a.pageAutoRenameThread(auto)
	if !asked() || a.pinnedThreads.gen == gen {
		t.Errorf("at the press: asked %v, sidebar drawn again %v", asked(), a.pinnedThreads.gen != gen)
	}
	runPinned(a, cmd)
	if !asked() {
		t.Error("with the request out the row no longer says it is asked")
	}
	runPinned(a, reducePinnedOnly(a, calls.answer(0, "", "van key handover", nil)))
	if asked() {
		t.Error("the title landed and the row still says it is asked")
	}
	cmd, _ = a.pageAutoRenameThread(auto)
	runPinned(a, cmd)
	gen = a.pinnedThreads.gen
	runPinned(a, reducePinnedOnly(a, calls.answer(1, "", "", errors.New("overloaded"))))
	if asked() || a.pinnedThreads.gen == gen {
		t.Errorf("after a failed Auto rename: asked %v, sidebar drawn again %v", asked(), a.pinnedThreads.gen != gen)
	}
	cmd, _ = a.pageAutoRenameThread(auto)
	runPinned(a, cmd)
	cmd, _ = a.pageRenameThread(titleAction(gui.ActionRenameThread, keys, &gui.RenameThread{Title: "Keys for Tuesday"}))
	runPinned(a, cmd)
	if asked() {
		t.Error("the reader typed a title and the row still says its Auto rename is asked")
	}
}

// A move keeps the titles, a title that lands after a move does not stop
// its Undo, and Undo of an unpin brings the title back; another slk's
// title arrives with the version.
func TestPinnedTitles_MovesKeepTitlesAndUndoStillWorks(t *testing.T) {
	ts := newTitleService()
	keys := personPin(ts.fakePinnedService, 300, "who has the van keys?")
	printer := personPin(ts.fakePinnedService, 200, "the label printer jams")
	a, calls, _ := titledApp(t, ts, true)
	n, cmd, err := a.pinnedMove(pinned.MoveSnooze, keys, pinned.Snooze3h)
	if err != nil {
		t.Fatal(err)
	}
	drainCmds(cmd)
	runPinned(a, reducePinnedOnly(a, calls.answer(0, "", "van keys", nil)))
	waitPinnedWrites(a)
	cmd, err = a.undoPinnedMove(n.ID)
	if err != nil {
		t.Fatalf("Undo after a title landed: %v", err)
	}
	drainCmds(cmd)
	waitPinnedWrites(a)
	if f := pinnedFacts(t, a, keys); f.Facts.Title != "van keys" || !f.SnoozeUntil.IsZero() || ts.stored(keys).AutoTitle != "van keys" {
		t.Errorf("after Undo: title %q snooze %v stored %+v", f.Facts.Title, f.SnoozeUntil, ts.stored(keys))
	}
	n, cmd, _ = a.pinnedMove(pinned.MoveUnpin, keys, "")
	drainCmds(cmd)
	cmd, err = a.undoPinnedMove(n.ID)
	if err != nil {
		t.Fatal(err)
	}
	drainCmds(cmd)
	if got := pinnedFacts(t, a, keys).Facts.Title; got != "van keys" {
		t.Errorf("after Undo of the unpin: %q", got)
	}
	// Another slk's title for the printer.
	runPinned(a, reducePinnedOnly(a, calls.answer(1, "", "", errors.New("overloaded"))))
	ts.mu.Lock()
	p := ts.pins[printer]
	p.AutoTitle = "wide labels"
	ts.pins[printer] = p
	ts.version += 5
	v := ts.version
	ts.mu.Unlock()
	runPinned(a, reducePinnedOnly(a, PinnedVersionMsg{Version: v}))
	if got := pinnedFacts(t, a, printer).Facts.Title; got != "wide labels" {
		t.Errorf("another slk's title: %q", got)
	}
}

// The herdr tab's model label for a pinned thread with no title becomes
// its title, with no second call to the model.
func TestPinnedTitles_TheHerdrTabLabelIsReused(t *testing.T) {
	ts := newTitleService()
	ts.refuse = true // no request of its own goes out
	keys := personPin(ts.fakePinnedService, 300, "who has the van keys?")
	a, calls, _ := titledApp(t, ts, true)
	a.agentSidebar.retitleGen = 1
	cmd, _ := reduceAgentTabRelabel(a, AgentTabRelabelMsg{TeamID: "T1", ChannelID: "C1", ThreadTS: keys.Thread, TaskID: "KIOSK-7", RetitleGen: 1, Label: "van keys"})
	runPinned(a, cmd)
	waitPinnedWrites(a)
	if got := pinnedFacts(t, a, keys).Facts.Title; got != "[KIOSK-7] van keys" || ts.stored(keys).AutoTitle != "[KIOSK-7] van keys" || len(*calls) != 0 {
		t.Errorf("title %q stored %q calls %d", got, ts.stored(keys).AutoTitle, len(*calls))
	}
}

// A model that always fails, or answers nothing, is asked ever more
// seldom: the wait doubles after each failure, up to a day, for every
// slk sharing the cache. Over a week of reads every five minutes each of
// three threads is asked 11 times (hours 0, 1, 3, 7, 15, 31, 55, 79,
// 103, 127, 151), where an hourly wait would ask it 168 times.
func TestPinnedTitles_AFailingModelIsAskedEverMoreSeldom(t *testing.T) {
	ts := newTitleService()
	var keys []pinned.Key
	for i := range 3 {
		keys = append(keys, personPin(ts.fakePinnedService, 300+i, "who has the van keys?"))
	}
	a, calls, now := titledAppIn(t, ts, true, false)
	answered := 0
	answerAll := func() {
		for answered < len(*calls) {
			c := (*calls)[answered]
			m := PinnedTitleMsg{Key: c.key, Gen: c.gen, Err: errors.New("overloaded")}
			if answered%2 == 1 {
				m = PinnedTitleMsg{Key: c.key, Gen: c.gen}
			}
			answered++
			runPinned(a, reducePinnedOnly(a, m))
		}
	}
	answerAll()
	for end := now.Add(7 * 24 * time.Hour); now.Before(end); {
		*now = now.Add(5 * time.Minute)
		for _, k := range keys {
			runPinned(a, reducePinnedOnly(a, PinnedThreadReadMsg{Key: k, Thread: ts.threads[k]}))
			answerAll()
		}
	}
	per := map[pinned.Key]int{}
	for _, c := range *calls {
		per[c.key]++
	}
	for _, k := range keys {
		if per[k] != 11 {
			t.Errorf("%s asked %d times in a week; want 11", k.Thread, per[k])
		}
	}
	if got := pinnedFacts(t, a, keys[0]).Facts.Title; got != "who has the van keys?" {
		t.Errorf("title %q; want the root's line", got)
	}
}

// An Auto rename that cannot send anything says so: a thread slk has not
// cached is read from Slack first and then asked for; one with no
// messages at all, or none in Slack either, gets the sidebar's notice
// "Auto rename failed. The title stays." and no call. A request lost in
// flight (no answer past a minute) does not hold the reader's back.
func TestPinnedTitles_AnAutoRenameThatSendsNothingSaysSo(t *testing.T) {
	ts := newTitleService()
	k := personPin(ts.fakePinnedService, 300, "who has the van keys?")
	p := ts.pins[k]
	p.TypedTitle = "Van rota"
	ts.pins[k] = p
	a, calls, now := titledAppIn(t, ts, true, false)
	auto := titleAction(gui.ActionAutoRenameThread, k, &struct{}{})

	ts.uncached = map[pinned.Key]bool{k: true}
	cmd, _ := a.pageAutoRenameThread(auto)
	runPinned(a, cmd)
	if len(*calls) != 1 || !strings.Contains((*calls)[0].transcript, "who has the van keys?") || len(ts.reads) == 0 || ts.reads[len(ts.reads)-1] != k {
		t.Fatalf("an uncached thread: calls %+v, reads %v; want it read from Slack, then asked", *calls, ts.reads)
	}
	runPinned(a, reducePinnedOnly(a, calls.answer(0, "", "van keys", nil)))
	waitPinnedWrites(a)

	ts.mu.Lock()
	delete(ts.threads, k)
	ts.mu.Unlock()
	cmd, out := a.pageAutoRenameThread(auto)
	runPinned(a, cmd)
	n := a.threadPage.pinned.notice
	if out.State != gui.Done || len(*calls) != 1 || n == nil || n.What != "Auto rename failed. The title stays." || n.Title != "van keys" {
		t.Errorf("no messages anywhere: outcome %+v, calls %d, notice %+v", out, len(*calls), n)
	}
	if a.pinnedTitles.asking != (pinned.Key{}) {
		t.Errorf("a request still in flight: %+v", a.pinnedTitles.asking)
	}

	ts.mu.Lock()
	ts.threads[k] = CachedThread{Root: messages.MessageItem{TS: k.Thread, UserID: "UHUMAN", Text: "who has the van keys?"}, LastRead: k.Thread}
	ts.mu.Unlock()
	cmd, _ = a.pageAutoRenameThread(auto)
	runPinned(a, cmd)
	if len(*calls) != 2 {
		t.Fatalf("calls %+v", *calls)
	}
	*now = now.Add(2 * time.Minute)
	cmd, _ = a.pageAutoRenameThread(auto)
	runPinned(a, cmd)
	if len(*calls) != 3 {
		t.Errorf("an Auto rename after the one before went unanswered for two minutes: %d calls; want it sent", len(*calls))
	}
}

// A typed title keeps the characters a model's does: a bidi override
// typed in the field is dropped before the title is stored or reaches
// herdr's agent sidebar entry, and a title of only zero-width characters
// is none, so the row shows the next title.
func TestPinnedTitles_ATypedTitleDropsWhatNoTitleKeeps(t *testing.T) {
	ts := newTitleService()
	k := agentPin(ts.fakePinnedService, 120, "bump the label driver", "on it")
	a, _, _ := titledAppIn(t, ts, false, true)
	log := recordAgentCalls(a)
	rename := func(title string) {
		t.Helper()
		cmd, out := a.pageRenameThread(titleAction(gui.ActionRenameThread, k, &gui.RenameThread{Title: title}))
		runPinned(a, cmd)
		waitPinnedWrites(a)
		if out.State != gui.Done {
			t.Fatalf("rename %q: %+v", title, out)
		}
	}
	rename("Van ‮atored ⁦rota⁩")
	a.Update(pinReply(k, 4, "UHUMAN", "<@USELF> the kiosk build is waiting on you"))
	if got := ts.stored(k).TypedTitle; got != "Van atored rota" {
		t.Errorf("stored %q", got)
	}
	reported := false
	for _, l := range log.lines {
		if strings.HasPrefix(l, "report") {
			reported = true
			if strings.ContainsAny(l, "‮⁦⁩") {
				t.Errorf("herdr report holds a bidi control: %+q", l)
			}
		}
	}
	if !reported {
		t.Error("nothing reported to herdr")
	}
	rename("​​")
	if f := pinnedFacts(t, a, k); f.TypedTitle != "" || f.Facts.Title != f.Facts.Root {
		t.Errorf("a zero-width title: typed %q, shown %q; want none, the root's line", f.TypedTitle, f.Facts.Title)
	}
}
