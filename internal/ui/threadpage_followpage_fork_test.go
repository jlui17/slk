package ui

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// The header's control: none with no claude host, the button that says
// [claude_code] is not set, the Follow button, or the chip with the
// session's word in each state stage 2 knows.
func TestFollowControlOf(t *testing.T) {
	at := func(st pinned.SessionState) pinned.Session {
		return pinned.Session{State: st, Since: fixAgo(4 * time.Minute), StartedAt: fixAgo(25 * time.Minute), Folder: "/src/kiosk"}
	}
	for _, c := range []struct {
		name                string
		hasHost, configured bool
		s                   pinned.Session
		want                gui.Follow
		word                string
	}{
		{"no host", false, true, pinned.Session{}, gui.FollowNone, ""},
		{"no host, a session", false, true, at(pinned.StateWorking), gui.FollowNone, ""},
		{"not configured", true, false, pinned.Session{}, gui.FollowUnset, ""},
		{"no session", true, true, pinned.Session{}, gui.FollowStart, ""},
		{"following", true, true, at(pinned.StateFollowing), gui.FollowChip, "Following"},
		{"working", true, true, at(pinned.StateWorking), gui.FollowChip, "Working"},
		{"asks", true, true, at(pinned.StateAsks), gui.FollowChip, "Waits for you"},
		{"stopped", true, true, at(pinned.StateStopped), gui.FollowChip, "Stopped"},
		// A pane adopted before [claude_code] was unset still shows.
		{"a session, not configured", true, false, at(pinned.StateFollowing), gui.FollowChip, "Following"},
	} {
		f, w := followControlOf(c.hasHost, c.configured, c.s, fixNow)
		if f != c.want || w.Text != c.word {
			t.Errorf("%s: %q %q; want %q %q", c.name, f, w.Text, c.want, c.word)
		}
	}
}

// The sessions list: the follows in their order, each with its thread's
// title; a follow whose thread was unpinned is left out, and a pane
// found again after a restart says no start.
func TestPinnedSessionsFrom(t *testing.T) {
	day := fixDay()
	threads := map[pinned.Key]pinned.Thread{}
	for _, th := range day {
		threads[th.Key] = th
	}
	gone := pinned.Key{Team: "T1", Channel: "C12", Thread: "1.000100"}
	rows := []followRow{
		{Key: day[1].Key, Session: pinned.Session{State: pinned.StateAsks, StartedAt: fixAgo(3 * time.Hour), Folder: "/src/kiosk"}},
		{Key: gone, Session: pinned.Session{State: pinned.StateWorking, StartedAt: fixAgo(time.Hour), Folder: "/src/gone"}},
		{Key: day[6].Key, Session: pinned.Session{State: pinned.StateFollowing, Folder: "/src/tidewater"}},
		{Key: day[8].Key, Session: pinned.Session{State: pinned.StateStopped, StartedAt: fixAgo(26 * time.Hour), Folder: "/src/tidewater"}},
	}
	v := pinnedSessionsFrom(rows, threads, fixNow)
	if v.Line != "2 sessions" || v.Word.Text != "Waits for you" {
		t.Errorf("line %q %q; want 2 sessions, Waits for you", v.Line, v.Word.Text)
	}
	var got []string
	for _, r := range v.Rows {
		got = append(got, fmt.Sprintf("%s|%s|%s|%s", r.Title, r.Word.Text, r.Folder, r.Started))
	}
	want := []string{
		"Receipt printer retries on a paper jam|Waits for you|/src/kiosk|started 3 h ago",
		"Bike rack quote from Harbor Loop|Following|/src/tidewater|",
		"Staff discount policy draft|Stopped|/src/tidewater|started 1 d ago",
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Errorf("rows\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	if v := pinnedSessionsFrom(nil, threads, fixNow); v.Line != "" || len(v.Rows) != 0 {
		t.Errorf("with no follow: %+v; want no line", v)
	}
}

// slk's own App draws what the follows say: the control in each of its
// states and the sessions line once a follow starts.
func TestFollowPage_TheAppDrawsItsFollows(t *testing.T) {
	for _, c := range []struct {
		hasHost, configured bool
		want                gui.Follow
	}{{false, false, gui.FollowNone}, {true, false, gui.FollowUnset}, {true, true, gui.FollowStart}} {
		app, _, k, _, now := followApp(t, c.hasHost, c.configured)
		if f, _ := app.followControl(app.followSession(k), *now); f != c.want {
			t.Errorf("host %v, configured %v: %q; want %q", c.hasHost, c.configured, f, c.want)
		}
		if got := app.buildPinned(*now).Sessions.Line; got != "" {
			t.Errorf("host %v, configured %v: sessions line %q before any follow", c.hasHost, c.configured, got)
		}
	}
	app, _, k, now := followStarted(t)
	if f, w := app.followControl(app.followSession(k), *now); f != gui.FollowChip || w.Text != "Working" {
		t.Errorf("after the start: %q %q; want the chip, Working", f, w.Text)
	}
	s := app.buildPinned(*now).Sessions
	if s.Line != "1 session" || s.Word.Text != "Working" || len(s.Rows) != 1 || s.Rows[0].Key != k || s.Rows[0].Started != "started a moment ago" {
		t.Errorf("sessions %+v; want 1 session, Working, its row started a moment ago", s)
	}
}

// ---------- Fixtures for tools/pagetest/followpage.mjs ----------

// followPageFixture is one state followpage.mjs draws: the sidebar and
// the thread-state part. The thread's header, messages and box are
// threadstate's "quiet" fixture's.
type followPageFixture struct {
	pinned, state string
}

// followPageFixtures is every state followpage.mjs draws, by folder: the
// open thread is the day's quiet one at fixOpenTS, as in threadstate's
// "quiet", with a claude host, with its session in state s; others are sessions on
// other threads of the day. He opened the thread while it was quiet, so
// its row keeps that slot in the list (pinned.Held), as slk keeps it,
// whatever the thread and its session do since.
func followPageFixtures(t *testing.T) map[string]followPageFixture {
	t.Helper()
	a, _, _ := pageApp(t, nil)
	store := a.threadPage.store
	o := pinned.DefaultOptions()
	part := func(name string) string {
		commitParts(a)
		html, _, _ := store.Part(name)
		return html
	}
	open := fixDay()[6].Key
	open.Thread = fixOpenTS
	// build has the open thread's follow in state s, and rows the
	// follows in followSessions' order, the open thread's among them;
	// with no rows, the open thread's alone. slack, when set, is what
	// Slack says of the open thread beyond the quiet day's.
	// others, when set, is what happened to the rest of the day. With
	// noOpen he is in a Slack conversation: no thread is open, so no row
	// is held and none is the current one.
	var slack func(*pinned.Thread)
	var others func(day []pinned.Thread)
	noOpen := false
	build := func(configured bool, s pinned.Session, rows ...followRow) followPageFixture {
		day := fixDay()
		day[6].Key = open
		if slack != nil {
			slack(&day[6])
		}
		if others != nil {
			others(day)
		}
		if len(rows) == 0 && s.State != pinned.NoSession {
			rows = []followRow{{Key: open, Session: s}}
		}
		threads := map[pinned.Key]pinned.Thread{}
		for i := range day {
			for _, r := range rows {
				if r.Key == day[i].Key {
					day[i].Session = r.Session
				}
			}
			threads[day[i].Key] = day[i]
		}
		th := day[6]
		v := fixSidebarHeld(day, gui.PinnedKey(th.Key), fixHeldQuiet(open, o), nil, o)
		if noOpen {
			v = fixSidebar(day, "", nil, o)
		}
		v.Sessions = pinnedSessionsFrom(rows, threads, fixNow)
		store.SetPinned(v)
		st := gui.ThreadState{
			TeamID: "T1", ChannelID: th.Key.Channel, ThreadTS: th.Key.Thread, Title: th.Facts.Title,
			Where: th.Facts.ChannelName, Glyph: pinnedGlyph(th.Facts.ChannelKind), Pinned: true,
			Sentence: pinned.SentenceOf(th, fixNow, o), Snoozed: pinned.GroupOf(th, fixNow) == pinned.Snoozed,
			Settled: !th.SettledAt.IsZero(), Line: pinned.SessionLineOf(th, fixNow),
		}
		st.Follow, st.Session = followControlOf(true, configured, s, fixNow)
		store.SetThreadState(st)
		return followPageFixture{pinned: part("pinned"), state: part("thread-state")}
	}
	session := func(st pinned.SessionState) pinned.Session {
		return pinned.Session{State: st, Since: fixAgo(4 * time.Minute), StartedAt: fixAgo(25 * time.Minute), Folder: "/src/tidewater"}
	}
	// A session that asks says what (claudesession.Transcript.Session).
	asks := session(pinned.StateAsks)
	asks.Question = "May it run Bash: make build?"
	day := fixDay()
	// Three follows: Working on the mentioned thread, the open thread's
	// Following, and a pane found again after a restart (no start time)
	// whose Claude Code has left.
	many := build(true, session(pinned.StateFollowing),
		followRow{Key: day[2].Key, Session: pinned.Session{State: pinned.StateWorking, StartedAt: fixAgo(2 * time.Hour), Folder: "/src/refunds"}},
		followRow{Key: open, Session: session(pinned.StateFollowing)},
		followRow{Key: day[8].Key, Session: pinned.Session{State: pinned.StateStopped, Folder: "/src/tidewater"}})
	// unpinned has the open thread just unpinned with its follow in state
	// s: out of the list, Pin its one control, and the unpin's notice.
	unpinned := func(s pinned.Session) followPageFixture {
		day := fixDay()
		th := day[6]
		th.Key, th.Session = open, s
		rest := append(day[:6:6], day[7:]...)
		store.SetPinned(fixSidebar(rest, "", fixNotice(9, pinned.MoveUnpin, th, pinned.List), o))
		store.SetThreadState(gui.ThreadState{
			TeamID: "T1", ChannelID: open.Channel, ThreadTS: open.Thread, Title: th.Facts.Title,
			Where: th.Facts.ChannelName, Glyph: pinnedGlyph(th.Facts.ChannelKind),
			Sentence: pinned.SentenceOf(pinned.Thread{}, fixNow, o),
		})
		return followPageFixture{pinned: part("pinned"), state: part("thread-state")}
	}
	fx := map[string]followPageFixture{
		"start":     build(true, pinned.Session{}),
		"unset":     build(false, pinned.Session{}),
		"following": build(true, session(pinned.StateFollowing)),
		"working":   build(true, session(pinned.StateWorking)),
		"asks":      build(true, asks),
		"stopped":   build(true, session(pinned.StateStopped)),
		"many":      many,
	}
	// Either side needing him is the unit's status (pinned.UnitKind):
	// Slack's agent works in the open thread and its session asks; and
	// Slack's agent asks him, as the thread's newest message does, while
	// its session works.
	slack = func(t *pinned.Thread) {
		fxAgent(pinned.AgentWorking)(t)
		t.Facts.NewestAt = fixAgo(3 * time.Minute)
	}
	fx["working-asks"] = build(true, asks)
	slack = func(t *pinned.Thread) {
		fxAsk("Should the printer retry twice, or fail at once and say so on the screen?", 10*time.Minute)(t)
		t.Facts.NewestAt = fixAgo(10 * time.Minute)
	}
	fx["waits-working"] = build(true, session(pinned.StateWorking))
	// Both sides work: the sentence names Slack's agent, the chip the
	// session. And Slack's agent works beside an idle session, for its
	// sentence beside the session's.
	slack = func(t *pinned.Thread) {
		fxAgent(pinned.AgentWorking)(t)
		t.Facts.NewestAt = fixAgo(3 * time.Minute)
	}
	fx["both-working"] = build(true, session(pinned.StateWorking))
	fx["slack-working"] = build(true, session(pinned.StateFollowing))
	// Both sides need him: the session's question shows first.
	slack = func(t *pinned.Thread) {
		fxAsk("Should the printer retry twice, or fail at once and say so on the screen?", 10*time.Minute)(t)
		t.Facts.NewestAt = fixAgo(10 * time.Minute)
	}
	fx["both-ask"] = build(true, asks)
	slack = nil
	// A turn of the open thread's session ended, and he saw it end: the
	// unit's newest activity is the turn's end (pinned.ActivityAt), on
	// the row and in the sentence. "following" has seen no turn end (the
	// session just started, or slk restarted since): the thread's own.
	ended := session(pinned.StateFollowing)
	ended.TurnEndAt = ended.Since
	fx["turn-seen"] = build(true, ended)

	// He is in a Slack conversation, no thread open, and the quiet
	// thread's session works a turn: its row leaves the list for the
	// Working shelf. Then the turn ended and he has not opened the
	// thread: Done, with the rows that have news.
	noOpen = true
	fx["other-working"] = build(true, session(pinned.StateWorking))
	ended.DoneAt = ended.TurnEndAt
	fx["turn-done"] = build(true, ended)

	// Four parked threads, a snoozed and a settled one for each side:
	// day[14] and day[15] have sessions, day[13] and day[16] Slack's
	// agent. While that side works, each stays on its shelf.
	parked := func(sessionState pinned.SessionState, agent func(*pinned.Thread), wake bool) followPageFixture {
		day := fixDay()
		s := session(sessionState)
		if sessionState == pinned.StateAsks {
			s.Question = asks.Question
		}
		other := s
		other.StartedAt, other.Folder = fixAgo(2*time.Hour), "/src/refunds"
		others = func(day []pinned.Thread) {
			for _, i := range []int{13, 16} {
				agent(&day[i])
			}
			if !wake {
				return
			}
			// Each side's ask brought its threads back (pinned.Returns).
			for _, i := range []int{13, 14} {
				day[i].SnoozeUntil, day[i].UntilWoken = time.Time{}, false
			}
			for _, i := range []int{15, 16} {
				day[i].SettledAt, day[i].UnsettledAt = time.Time{}, fixAgo(4*time.Minute)
			}
		}
		defer func() { others = nil }()
		return build(true, pinned.Session{}, followRow{Key: day[14].Key, Session: s}, followRow{Key: day[15].Key, Session: other})
	}
	agentAsks := fxAsk("Which of the two return labels do I print?", 4*time.Minute)
	fx["parked-working"] = parked(pinned.StateWorking, fxAgent(pinned.AgentWorking), false)
	// Each side asked: all four are back among the rows that need him.
	fx["parked-asked"] = parked(pinned.StateAsks, agentAsks, true)
	// He parked them again while they wait for him: all four stay parked.
	fx["parked-again"] = parked(pinned.StateAsks, agentAsks, false)
	noOpen = false
	fx["unpinned-following"] = unpinned(session(pinned.StateFollowing))
	fx["unpinned-stopped"] = unpinned(session(pinned.StateStopped))
	return fx
}

// TestFollowPageFixtures holds tools/pagetest/fixture/follow to what slk
// renders for each state above; write them again with
//
//	tools/go.sh test ./internal/ui -run TestFollowPageFixtures -args -write-fixtures
func TestFollowPageFixtures(t *testing.T) {
	dir := filepath.Join("..", "..", "tools", "pagetest", "fixture", "follow")
	for name, fx := range followPageFixtures(t) {
		for file, html := range map[string]string{"pinned.html": fx.pinned, "thread-state.html": fx.state} {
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

// The fixtures are in the states they are named for: the header's
// control, the chip's word, the open row's kind and the sessions line.
func TestFollowPageFixtures_ShowTheirStates(t *testing.T) {
	all := followPageFixtures(t)
	for name, want := range map[string][]string{
		"start":     {`data-action="panel" data-key="session"`, `data-kind="time" aria-current="true"`, `data-slot="sessions"></div>`},
		"unset":     {`class="ts-ctl ts-unset"`, `data-slot="sessions"></div>`},
		"following": {`data-s="following"`, `<span class="nm">1 session</span>`, `data-rank="quiet" data-kind="time" aria-current="true"`, "Nothing new since yesterday at 8:02 AM."},
		// A quiet thread whose session works a turn is Working (pinned.UnitKind).
		"working": {`data-s="session-working"`, `<span class="nm">1 session</span>`, `data-rank="quiet" data-kind="working" aria-current="true"`,
			`Working.</span> <span class="tx">Your Claude Code session has been working since 9:58 AM.</span>`},
		"asks": {`data-s="session-waits"`, `data-kind="session-waits" aria-current="true"`, "<b>Your Claude Code session asks:</b> May it run Bash: make build?", `class="ts-sline"`},
		// Slack's agent works and the session asks: the unit waits for him.
		"working-asks": {`data-s="session-waits"`, `data-rank="needs" data-kind="session-waits" aria-current="true"`, `<b class="by">Session:</b> May it run Bash: make build?`,
			`Waits for you.</span> <span class="tx">Your Claude Code session asked you a question at 9:58 AM.</span>`},
		// Slack's agent asks and the session works: the unit waits for
		// him, in Slack's words, and the chip says the session works.
		"waits-working": {`data-s="session-working"`, `data-rank="needs" data-kind="agent-waits" aria-current="true"`, `<span class="why" data-lines="2"><b class="by">Claude:</b> Should the printer retry twice, or fail at once and say so on the screen?</span>`,
			`Waits for you.</span> <span class="tx">Claude in Slack asked you a question at 9:52 AM.</span>`},
		// Both work: the sentence names both sides, since the earlier start.
		"both-working":  {`data-s="session-working"`, `data-kind="working" aria-current="true"`, `Working.</span> <span class="tx">Claude in Slack and your Claude Code session have been working since 9:58 AM.</span>`},
		"slack-working": {`data-s="following"`, `data-kind="working" aria-current="true"`, `Working.</span> <span class="tx">Claude in Slack has been working since 9:59 AM.</span>`},
		// A turn ended and he saw it: the row's age and the sentence
		// count from the turn's end, not from the thread's newest message.
		"turn-seen": {`data-s="following"`, `data-rank="quiet" data-kind="time" aria-current="true"`, `<span class="st time">4m</span></span><span class="ttl">Bike rack quote from Harbor Loop</span>`, "Your Claude Code session finished a turn at 9:58 AM."},
		// Both need him: the session's question first.
		"both-ask": {`data-s="session-waits"`, `data-rank="needs" data-kind="session-waits" aria-current="true"`, `<b class="by">Session:</b> May it run Bash: make build?`,
			`Waits for you.</span> <span class="tx">Your Claude Code session asked you a question at 9:58 AM.</span>`},
		// Not the open thread: under Working while its session works, and
		// Done with the rows that have news once the turn ended unseen.
		"other-working": {`data-rank="shelf" data-kind="working"`, `<span class="nm">1 session</span>`},
		"turn-done":     {`data-rank="news" data-kind="done"`, `<span class="nm">1 session</span>`},
		"stopped":       {`data-action="panel" data-key="session" data-s="stopped"`, `<span class="nm">1 stopped session</span>`},
		"many":          {`<span class="nm">2 sessions</span>`, "started 25 min ago", "started 2 h ago"},
	} {
		fx := all[name]
		for _, w := range want {
			if !strings.Contains(fx.state+fx.pinned, w) {
				t.Errorf("%s: no %s", name, w)
			}
		}
	}
	// The open row keeps the slot it had when he opened the thread, in
	// the list, whatever the unit's status is since.
	rowsBefore := func(pinned, mark string) int {
		before, _, found := strings.Cut(pinned, mark)
		if !found {
			return -1
		}
		return strings.Count(before, `class="pn-row pn-stop"`)
	}
	slot := rowsBefore(all["following"].pinned, `aria-current="true"`)
	for _, name := range []string{"working", "asks", "working-asks", "waits-working", "both-working", "slack-working", "both-ask", "turn-seen"} {
		if got := rowsBefore(all[name].pinned, `aria-current="true"`); got != slot || slot < 0 {
			t.Errorf("%s: %d rows come before the open one, want the quiet thread's %d", name, got, slot)
		}
	}
	// A thread that is not open goes where its status puts it. shelfOf is
	// the shelf the row titled title sits on, "" for the list.
	shelfOf := func(pinned, title string) string {
		before, _, found := strings.Cut(pinned, `>`+title+`<`)
		if !found {
			t.Errorf("no row titled %s", title)
			return ""
		}
		if i := strings.LastIndex(before, `<section class="pn-shelf" data-shelf="`); i >= 0 && !strings.Contains(before[i:], `</section>`) {
			return between(before[i:], `data-shelf="`, `"`)
		}
		return ""
	}
	const (
		quietOne                   = "Bike rack quote from Harbor Loop"
		snoozedSession, snoozedBot = "Supplier call notes", "Old card terminal return"
		settledSession, settledBot = "Helmet sizes chart", "Winter hours sign"
	)
	for _, c := range []struct{ fixture, title, shelf string }{
		{"other-working", quietOne, "working"},
		{"turn-done", quietOne, ""},
		// Work lifts no snooze and no settle, either side's.
		{"parked-working", snoozedSession, "snoozed"}, {"parked-working", snoozedBot, "snoozed"},
		{"parked-working", settledSession, "settled"}, {"parked-working", settledBot, "settled"},
		// An ask from either side brought each back.
		{"parked-asked", snoozedSession, ""}, {"parked-asked", snoozedBot, ""},
		{"parked-asked", settledSession, ""}, {"parked-asked", settledBot, ""},
		// Parked again while it waits for him, each stays parked.
		{"parked-again", snoozedSession, "snoozed"}, {"parked-again", snoozedBot, "snoozed"},
		{"parked-again", settledSession, "settled"}, {"parked-again", settledBot, "settled"},
	} {
		if got := shelfOf(all[c.fixture].pinned, c.title); got != c.shelf {
			t.Errorf("%s: %q is on the shelf %q, want %q", c.fixture, c.title, got, c.shelf)
		}
	}
	if n := strings.Count(all["parked-asked"].pinned, `data-rank="needs"`) - strings.Count(all["start"].pinned, `data-rank="needs"`); n != 4 {
		t.Errorf("parked-asked: %d more rows need him than on the quiet day, want the four that were asked", n)
	}
	// Unpinning stops a running session, and the notice says so; with
	// no session running it says only that the thread is unpinned.
	for name, what := range map[string]string{
		"unpinned-following": "<b>Unpinned. Its Claude Code session stopped.</b>",
		"unpinned-stopped":   "<b>Unpinned</b>",
	} {
		fx := all[name]
		if !strings.Contains(fx.pinned, what) || strings.Contains(fx.state, `data-key="session"`) {
			t.Errorf("%s: the notice is not %s, or the header has a Claude Code control", name, what)
		}
	}
}
