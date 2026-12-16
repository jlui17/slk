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
// other threads of the day.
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
	// with no rows, the open thread's alone.
	build := func(configured bool, s pinned.Session, rows ...followRow) followPageFixture {
		day := fixDay()
		day[6].Key = open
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
		v := fixSidebar(day, gui.PinnedKey(th.Key), nil, o)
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
		"start":     {`data-action="start-session" data-key="session"`, `data-kind="time" aria-current="true"`, `data-slot="sessions"></div>`},
		"unset":     {`class="ts-ctl ts-unset"`, `data-slot="sessions"></div>`},
		"following": {`data-s="following"`, `<span class="nm">1 session</span>`},
		"working":   {`data-s="session-working"`, `<span class="nm">1 session</span>`},
		"asks":      {`data-s="session-waits"`, `data-kind="session-waits" aria-current="true"`, "<b>Your session asks:</b> May it run Bash: make build?", `class="ts-sline"`},
		"stopped":   {`data-action="start-session" data-key="session" data-s="stopped"`, `<span class="nm">1 stopped session</span>`},
		"many":      {`<span class="nm">2 sessions</span>`, "started 25 min ago", "started 2 h ago"},
	} {
		fx := all[name]
		for _, w := range want {
			if !strings.Contains(fx.state+fx.pinned, w) {
				t.Errorf("%s: no %s", name, w)
			}
		}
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
