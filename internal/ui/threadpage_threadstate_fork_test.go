package ui

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/messages"
)

// Invented content only: the bike shop's workspace "Tidewater Bikes",
// its agent Claude and its people.

func threadStateHTML(a *App) (string, uint64) {
	html, v, _ := a.threadPage.store.Part("thread-state")
	return html, v
}

var (
	tsThreadRe   = regexp.MustCompile(`<div class="ts" data-team="[^"]*" data-thread="([^"]*)"`)
	tsKindRe     = regexp.MustCompile(`<p class="ts-sentence" data-slot="sentence" data-kind="([^"]*)">`)
	tsOpenKindRe = regexp.MustCompile(`data-key="[^"]*" data-channel="[^"]*" data-thread="[^"]*" data-rank="[^"]*" data-kind="([^"]*)"[^>]* aria-current="true"`)
)

func firstGroup(re *regexp.Regexp, s string) string {
	if m := re.FindStringSubmatch(s); m != nil {
		return m[1]
	}
	return "<none>"
}

// The sentence under the header and the sidebar row's word say one
// state: for every state of a pinned thread internal/pinned knows, the
// sentence's word is the row's word's kind (a row that shows its time
// has a sentence with no word), and where both draw a shape it is the
// same shape in the same colour, but for a settled thread, whose row
// shows its age or its new replies and whose sentence says it is
// settled.
func TestThreadState_TheSentenceAndTheRowSayOneState(t *testing.T) {
	now := fixNow
	o := pinned.DefaultOptions()
	n := 0
	for _, snooze := range []func(*pinned.Thread){nil, fxSnooze(now.Add(3*time.Hour), false), fxSnooze(time.Time{}, true), fxSnooze(now.Add(-time.Hour), false)} {
		for _, settled := range []bool{false, true} {
			for _, checked := range []bool{true, false} {
				for _, agent := range []pinned.AgentState{pinned.AgentNone, pinned.AgentWorking, pinned.AgentBlocked, pinned.AgentIdle} {
					for _, pending := range []bool{false, true} {
						for _, mention := range []bool{false, true} {
							for _, unread := range []int{0, 1, 3} {
								for _, woke := range []bool{false, true} {
									for _, session := range []pinned.SessionState{pinned.NoSession, pinned.StateHalted, pinned.StateAsks, pinned.StateFollowing} {
										th := fixThread(1, "kiosk-app", pinned.Public, "Receipt printer retries on a paper jam", 40*time.Minute)
										if snooze != nil {
											snooze(&th)
										}
										if settled {
											fxSettled(2 * time.Hour)(&th)
										}
										th.Facts.Checked = checked
										if agent != pinned.AgentNone {
											fxAgent(agent)(&th)
											if agent == pinned.AgentBlocked {
												fxAsk("Should the printer retry twice?", 5*time.Minute)(&th)
											}
											if agent == pinned.AgentIdle {
												fxDone(20 * time.Minute)(&th)
											}
										}
										if pending {
											th.Facts.VerdictPending, th.Facts.PendingAt = true, fixAgo(time.Minute)
										}
										if mention {
											fxMention("Mei-Lin Castell", "can you look at this?", 15*time.Minute)(&th)
										}
										th.Facts.Unread = max(th.Facts.Unread, unread)
										if woke {
											fxWoke(10 * time.Minute)(&th)
										}
										if session != pinned.NoSession {
											th.Session = pinned.Session{State: session, Since: fixAgo(18 * time.Hour), HaltCause: "the Mac went to sleep", Question: "May I run the build?"}
										}
										n++
										row, s := pinned.WordOf(th, now), pinned.SentenceOf(th, now, o)
										want := row.Kind
										if want == pinned.KindTime {
											want = ""
										}
										if s.Word.Kind != want {
											t.Fatalf("state %d: the row says %q (%s), the sentence %q (%s): %+v", n, row.Text, row.Kind, s.Word.Text, s.Word.Kind, th)
										}
										if row.Kind != pinned.KindSettled && row.Shape != pinned.ShapeNone && (row.Shape != s.Word.Shape || row.Tone != s.Word.Tone) {
											t.Fatalf("state %d: the row draws %s %s, the sentence %s %s", n, row.Shape, row.Tone, s.Word.Shape, s.Word.Tone)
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
	t.Logf("%d states", n)
}

// The part follows slk: it names the open thread, says what the row
// says, and changes when the thread changes or another opens, never on
// a cursor move; once the thread is unpinned it says so and offers Pin.
func TestThreadState_FollowsTheOpenThreadAndNotACursorMove(t *testing.T) {
	svc := newFakePinned()
	k := personPin(svc, 300, "who has the van keys?")
	other := personPin(svc, 200, "the label printer jams")
	a, pageURL, _ := pinnedPageApp(t, svc)

	html, _ := threadStateHTML(a)
	if got := firstGroup(tsThreadRe, html); got != "C1/1.0" || strings.Contains(html, "data-pinned") || !strings.Contains(html, `data-action="pin-thread-in-place"`) {
		t.Fatalf("a thread that is not pinned: thread %q, part:\n%s", got, html)
	}
	if !strings.Contains(html, "Not pinned.") {
		t.Errorf("the sentence of a thread that is not pinned:\n%s", html)
	}

	if state, why := postPinned(t, a, pageURL, "o1", gui.ActionOpenPinnedThread, "T1", k, ``); state != "done" {
		t.Fatalf("open: %s %q", state, why)
	}
	a.Update(threadPageNoopMsg{})
	html, v := threadStateHTML(a)
	if got := firstGroup(tsThreadRe, html); got != "C1/"+k.Thread || !strings.Contains(html, "data-pinned") {
		t.Fatalf("the open pinned thread: thread %q, part:\n%s", got, html)
	}
	for _, act := range []string{`data-action="snooze"`, `data-action="settle-thread"`, `data-action="unpin-thread"`} {
		if !strings.Contains(html, act) {
			t.Errorf("the controls have no %s:\n%s", act, html)
		}
	}
	side, _ := pinnedHTML(a)
	if row, sentence := firstGroup(tsOpenKindRe, side), firstGroup(tsKindRe, html); row != "time" || sentence != "" {
		t.Errorf("a quiet thread: the row's kind %q, the sentence's %q; want time and none", row, sentence)
	}

	for _, key := range []rune{'j', 'k', 'j'} {
		a.Update(keyPress(key))
		if _, now := threadStateHTML(a); now != v {
			t.Fatalf("a cursor move (%c) drew the part again: version %d -> %d", key, v, now)
		}
	}

	if state, why := postPinned(t, a, pageURL, "s1", gui.ActionSettleThread, "T1", k, ``); state != "done" {
		t.Fatalf("settle: %s %q", state, why)
	}
	a.Update(threadPageNoopMsg{})
	html, _ = threadStateHTML(a)
	side, _ = pinnedHTML(a)
	if row, sentence := firstGroup(tsOpenKindRe, side), firstGroup(tsKindRe, html); row != "settled" || sentence != "settled" || !strings.Contains(html, `data-action="unsettle-thread"`) {
		t.Errorf("settled: the row's kind %q, the sentence's %q; part:\n%s", row, sentence, html)
	}

	if state, why := postPinned(t, a, pageURL, "o2", gui.ActionOpenPinnedThread, "T1", other, ``); state != "done" {
		t.Fatalf("open the other: %s %q", state, why)
	}
	a.Update(threadPageNoopMsg{})
	html, _ = threadStateHTML(a)
	if got := firstGroup(tsThreadRe, html); got != "C1/"+other.Thread {
		t.Fatalf("after slk opened another thread the part names %q", got)
	}

	if state, why := postPinned(t, a, pageURL, "u1", gui.ActionUnpinThread, "T1", other, ``); state != "done" {
		t.Fatalf("unpin: %s %q", state, why)
	}
	a.Update(threadPageNoopMsg{})
	html, _ = threadStateHTML(a)
	if strings.Contains(html, "data-pinned") || !strings.Contains(html, "Not pinned.") || !strings.Contains(html, `data-action="pin-thread-in-place"`) {
		t.Errorf("after the unpin the part is:\n%s", html)
	}
}

// The New line is the thread pane's own: the part names the reply the
// pane draws its "new" landmark above, and a read mark (which the open
// does) does not move it.
func TestThreadState_TheNewLineIsThePanesLandmark(t *testing.T) {
	svc := newFakePinned()
	personPin(svc, 300, "who has the van keys?")
	a, _, _ := pinnedPageApp(t, svc)
	parent := messages.MessageItem{TS: "1.0", UserName: "Nadia", Text: "the receipt total is wrong"}
	replies := []messages.MessageItem{
		{TS: "2.0", ThreadTS: "1.0", UserName: "Owen", Text: "looking"},
		{TS: "3.0", ThreadTS: "1.0", UserName: "Owen", Text: "found it"},
		{TS: "4.0", ThreadTS: "1.0", UserName: "Owen", Text: "fixed"},
	}
	a.threadPanel.SetThread(parent, replies, "C1", "1.0")
	a.threadPanel.SetLastReadTS("2.0")
	a.Update(threadPageNoopMsg{})
	html, _ := threadStateHTML(a)
	if !strings.Contains(html, `data-new="3.0"`) || a.threadPanel.NewLineTS() != "3.0" {
		t.Fatalf("the New line: pane %q, part:\n%s", a.threadPanel.NewLineTS(), html)
	}
	a.markAgentThreadRead("T1", "C1", "1.0")
	a.Update(threadPageNoopMsg{})
	if html, _ := threadStateHTML(a); !strings.Contains(html, `data-new="3.0"`) {
		t.Errorf("a read mark moved the New line:\n%s", html)
	}
	a.threadPanel.SetLastReadTS("4.0")
	a.Update(threadPageNoopMsg{})
	if html, _ := threadStateHTML(a); !strings.Contains(html, `data-new=""`) {
		t.Errorf("with every reply read there is a New line:\n%s", html)
	}
}

// With no pinned threads service the part is empty: the page draws
// nothing of it.
func TestThreadState_NoServiceDrawsNothing(t *testing.T) {
	a, _, _ := pageApp(t, nil)
	a.Update(threadPageNoopMsg{})
	if html, _ := threadStateHTML(a); html != "" {
		t.Errorf("with no pinned threads the part is %q; want empty", html)
	}
}

// ---------- Fixtures for tools/pagetest/threadstate.mjs ----------

// threadStateFixture is one state the page check draws: the sidebar, the
// thread-state part, and the thread's header, messages and reply box.
type threadStateFixture struct {
	pinned, state, head, thread, box string
}

// fixOpenTS is the open thread's root in the fixtures: 70 minutes
// before fixNow, so it reads "Today".
var fixOpenTS = fmt.Sprintf("%d.000100", fixAgo(70*time.Minute).Unix())

// fixMessages is the open thread's messages: Mei-Lin's root (the
// thread's title), Rowan asking Claude, and Claude's posts.
func fixMessages(title, rootTS string) (core.MessageItem, []core.MessageItem) {
	ts := func(ago time.Duration) string { return fmt.Sprintf("%d.000100", fixAgo(ago).Unix()) }
	root := core.MessageItem{TS: rootTS, UserID: "UMEI", UserName: "Mei-Lin Castell", Text: title + ". The kiosk at Dockside shows it twice this morning."}
	return root, []core.MessageItem{
		{TS: ts(62 * time.Minute), ThreadTS: rootTS, UserID: "UROWAN", UserName: "Rowan Ashby", Text: "Claude, can you look at this? *Two lines at most* in the fix."},
		{TS: ts(60 * time.Minute), ThreadTS: rootTS, UserID: "UBOT", BotID: "B1", UserName: "Claude", Text: "On it. Reading the printer driver first."},
		{TS: ts(14 * time.Minute), ThreadTS: rootTS, UserID: "UMEI", UserName: "Mei-Lin Castell", Text: "It happened again on kiosk 2."},
		{TS: ts(12 * time.Minute), ThreadTS: rootTS, UserID: "UOWEN", UserName: "Owen Pike", Text: "Same on kiosk 4, after a card tap."},
		{TS: ts(10 * time.Minute), ThreadTS: rootTS, UserID: "UBOT", BotID: "B1", UserName: "Claude", Text: "The driver retries five times on a jam. Should the printer retry twice, or fail at once and say so on the screen?"},
	}
}

// threadStateFixtures is every state threadstate.mjs draws, by folder:
// the open thread is one of the day's, at fixOpenTS, in that state.
func threadStateFixtures(t *testing.T) map[string]threadStateFixture {
	t.Helper()
	a, _, _ := pageApp(t, nil)
	store := a.threadPage.store
	o := pinned.DefaultOptions()
	part := func(name string) string {
		commitParts(a)
		html, _, _ := store.Part(name)
		return html
	}
	// also, when not -1, is a day's thread that keeps the open thread's
	// root (fixOpenTS) while another is open.
	also := -1
	// build opens day[i] (made into state by fn) at fixOpenTS; i < 0 adds
	// the thread to the day instead.
	build := func(i int, title string, open, isPinned bool, newTS string, side func(*gui.PinnedSidebar), fn ...func(*pinned.Thread)) threadStateFixture {
		day := fixDay()
		if also >= 0 {
			day[also].Key.Thread = fixOpenTS
		}
		var th pinned.Thread
		if i >= 0 {
			th = day[i]
		} else {
			th = fixThread(99, "kiosk-app", pinned.Public, title, 10*time.Minute)
		}
		th.Key.Thread = fixOpenTS
		if title != "" {
			th.Facts.Title = title
		}
		for _, f := range fn {
			f(&th)
		}
		if i >= 0 {
			day[i] = th
		} else if isPinned {
			day = append(day, th)
		}
		openKey := ""
		if open && isPinned {
			openKey = gui.PinnedKey(th.Key)
		}
		v := fixSidebar(day, openKey, nil, o)
		if side != nil {
			side(&v)
		}
		store.SetPinned(v)
		st := gui.ThreadState{TeamID: "T1"}
		root, replies := fixMessages(th.Facts.Title, th.Key.Thread)
		gt, box := gui.Thread{}, gui.Box{}
		if open {
			st.ChannelID, st.ThreadTS, st.Title, st.Where, st.Glyph, st.NewTS = th.Key.Channel, th.Key.Thread, th.Facts.Title, th.Facts.ChannelName, pinnedGlyph(th.Facts.ChannelKind), newTS
			st.Pinned = isPinned
			if isPinned {
				st.Sentence = pinned.SentenceOf(th, fixNow, o)
				st.Snoozed = pinned.GroupOf(th, fixNow) == pinned.Snoozed
				st.Settled = !th.SettledAt.IsZero()
			} else {
				st.Sentence = pinned.SentenceOf(pinned.Thread{}, fixNow, o)
			}
			gt = gui.Thread{
				TeamID: "T1", ChannelID: th.Key.Channel, ThreadTS: th.Key.Thread, Parent: root, Replies: replies,
				ChannelNames: map[string]string{th.Key.Channel: th.Facts.ChannelName}, Now: fixNow,
			}
			box = gui.Box{TeamID: "T1", ChannelID: th.Key.Channel, ThreadTS: th.Key.Thread, Channel: th.Facts.ChannelName}
		}
		store.SetThreadState(st)
		store.SetThread(gt)
		store.SetBox(box)
		return threadStateFixture{pinned: part("pinned"), state: part("thread-state"), head: part("head"), thread: part("thread"), box: part("box")}
	}
	newTS := func(ago time.Duration) string { return fmt.Sprintf("%d.000100", fixAgo(ago).Unix()) }
	sessionAsks := func(th *pinned.Thread) {
		th.Session = pinned.Session{State: pinned.StateAsks, Since: fixAgo(4 * time.Minute), Question: "May I run the full build on this computer?"}
	}
	pending := func(th *pinned.Thread) {
		fxAgent(pinned.AgentIdle)(th)
		th.Facts.VerdictPending, th.Facts.PendingAt = true, fixAgo(time.Minute)
	}
	offline := func(v *gui.PinnedSidebar) { v.Offline = "Reconnecting. Rows show what slk knew at 9:48 AM." }
	// another is a second open thread, for slk opening another under the
	// header: day[4], its root three hours ago, with the agent-waits
	// thread still at fixOpenTS in the sidebar.
	also = 1
	another := build(4, "", true, true, "", nil, func(th *pinned.Thread) { th.Key.Thread = newTS(3 * time.Hour) })
	also = -1
	return map[string]threadStateFixture{
		"agent-waits":   build(1, "", true, true, "", nil),
		"mentioned":     build(2, "", true, true, "", nil),
		"halted":        build(0, "", true, true, "", nil),
		"session-waits": build(-1, "Kiosk receipt layout", true, true, "", nil, sessionAsks),
		"pending":       build(-1, "Kiosk receipt layout", true, true, "", nil, pending),
		"working":       build(10, "", true, true, "", nil),
		"done":          build(4, "", true, true, "", nil),
		"woke":          build(5, "", true, true, "", nil),
		"new-3":         build(3, "", true, true, newTS(14*time.Minute), nil),
		"new-1":         build(-1, "Kiosk receipt layout", true, true, newTS(10*time.Minute), nil, fxUnread(1)),
		"quiet":         build(6, "", true, true, "", nil),
		"snoozed":       build(12, "", true, true, "", nil),
		"snoozed-woken": build(13, "", true, true, "", nil),
		"settled":       build(16, "", true, true, "", nil),
		"checking":      build(1, "", true, true, "", nil, fxNotChecked),
		"offline":       build(1, "", true, true, "", offline),
		"not-pinned":    build(-1, "Kiosk receipt layout", true, false, "", nil),
		"none":          build(1, "", false, true, "", nil),
		"another":       another,
	}
}

// TestThreadStateFixtures holds tools/pagetest/fixture/threadstate to
// what slk renders for each state above; write them again with
//
//	tools/go.sh test ./internal/ui -run TestThreadStateFixtures -args -write-fixtures
func TestThreadStateFixtures(t *testing.T) {
	dir := filepath.Join("..", "..", "tools", "pagetest", "fixture", "threadstate")
	for name, fx := range threadStateFixtures(t) {
		for file, html := range map[string]string{"pinned.html": fx.pinned, "thread-state.html": fx.state, "head.html": fx.head, "thread.html": fx.thread, "box.html": fx.box} {
			path := filepath.Join(dir, name, file)
			if *writeFixtures {
				if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(path, []byte(html), 0o644); err != nil {
					t.Fatal(err)
				}
				continue
			}
			if got, err := os.ReadFile(path); err != nil || string(got) != html {
				t.Errorf("%s/%s is not what slk renders (err %v); write it again with -write-fixtures", name, file, err)
			}
		}
	}
}

// The fixtures are in the states they are named for: the sentence's
// kind, and the row of the open thread says the same.
func TestThreadStateFixtures_ShowTheirStates(t *testing.T) {
	want := map[string]string{
		"agent-waits": "agent-waits", "mentioned": "mentioned", "halted": "halted", "session-waits": "session-waits",
		"pending": "pending", "working": "working", "done": "done", "woke": "woke", "new-3": "new", "new-1": "new",
		"quiet": "", "snoozed": "snoozed", "snoozed-woken": "snoozed", "settled": "settled", "checking": "checking",
		"offline": "agent-waits", "not-pinned": "not-pinned", "another": "done",
	}
	for name, fx := range threadStateFixtures(t) {
		if name == "none" {
			if !strings.Contains(fx.state, "No thread is open.") || strings.Contains(fx.pinned, `aria-current="true"`) {
				t.Errorf("none: the part is %q", fx.state)
			}
			continue
		}
		if got := firstGroup(tsKindRe, fx.state); got != want[name] {
			t.Errorf("%s: the sentence's kind is %q; want %q", name, got, want[name])
		}
		row := firstGroup(tsOpenKindRe, fx.pinned)
		if name == "not-pinned" {
			row = "not-pinned"
		}
		if row == "time" {
			row = ""
		}
		if row != want[name] {
			t.Errorf("%s: the open row's kind is %q; want %q", name, row, want[name])
		}
	}
}
