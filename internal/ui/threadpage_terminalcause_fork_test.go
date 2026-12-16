package ui

import (
	"fmt"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/apphome"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/pinsbookmarks"
)

// terminalClock pins slk's clock, and moves it by wait.
func terminalClock(w *parityWorld) (wait func(time.Duration)) {
	var mu sync.Mutex // the store reads the clock on its server's goroutine
	now := time.Date(2026, 3, 4, 10, 0, 0, 0, time.UTC)
	clock := func() time.Time {
		mu.Lock()
		defer mu.Unlock()
		return now
	}
	w.app.SetNowFunc(clock)
	w.app.threadPage.store.SetNowFunc(clock)
	return func(d time.Duration) {
		mu.Lock()
		defer mu.Unlock()
		now = now.Add(d)
	}
}

// commitLine is a commit as a test reads it: its author, its age when it
// has one, and whether it moved slk's place.
func commitLines(cs []gui.Commit, place uint64) []string {
	var out []string
	for _, c := range cs {
		line := fmt.Sprintf("by %q", c.By)
		if c.Age != nil {
			line += fmt.Sprintf(" age %d", *c.Age)
		}
		if c.Place.N != place {
			line += " moved"
			place = c.Place.N
		}
		out = append(out, line)
	}
	return out
}

// A key or click in slk's terminal is the author of what its commands'
// answers change, down the chain: the conversation switch of Enter in the
// sidebar and of ctrl+p's finder, and the workspace switch of a number
// key, land in a later update, authored terminal, with an age that counts
// from the key to the page's fetch: every commit of the key's chain has
// the same.
func TestTerminalKeysAuthorTheirLateSwitches(t *testing.T) {
	noToastTimers(t)
	for _, c := range []struct {
		name  string
		setup func(w *parityWorld)
		last  tea.KeyMsg
		where func(a *App) string
		want  string
	}{
		{
			name: "Enter in the sidebar",
			setup: func(w *parityWorld) {
				w.app.focusedPanel = PanelSidebar
				w.app.sidebar.SelectByID("C3")
			},
			last:  tea.KeyPressMsg{Code: tea.KeyEnter},
			where: func(a *App) string { return a.activeChannelID },
			want:  "C3",
		},
		{
			name: "ctrl+p",
			setup: func(w *parityWorld) {
				w.key(tea.KeyPressMsg{Code: 'p', Mod: tea.ModCtrl})
				w.typeText("random")
			},
			last:  tea.KeyPressMsg{Code: tea.KeyEnter},
			where: func(a *App) string { return a.activeChannelID },
			want:  "C3",
		},
		{
			name:  "a workspace's number",
			last:  keyPress('2'),
			where: func(a *App) string { return a.activeTeamID },
			want:  "T2",
		},
	} {
		t.Run(c.name, func(t *testing.T) {
			w := parityApp(t, &parityOutside{})
			wait := terminalClock(w)
			if c.setup != nil {
				c.setup(w)
			}
			store := w.app.threadPage.store
			v, place := store.Version(), w.app.threadPage.placeGen
			cmd := w.update(c.last)
			wait(3 * time.Second)
			w.drain(cmd)
			if got := c.where(w.app); got != c.want {
				t.Fatalf("slk is at %s, want %s", got, c.want)
			}
			got := commitLines(fetchCommits(t, w.url, v).Commits, place)
			moved := slices.IndexFunc(got, func(l string) bool { return l == `by "terminal" age 3000 moved` })
			if moved < 0 {
				t.Errorf("the key's commits %q: none moved the place by terminal 3000 ms after the key", got)
			}
			for _, l := range got {
				if l != `by "terminal" age 3000` && l != `by "terminal" age 3000 moved` {
					t.Errorf("an answer of the key committed %q among %q", l, got)
				}
			}
		})
	}
}

// slk stamps a terminal key when App.Update takes it, before any reducer
// runs, so the time slk spends handling the key never makes the key look
// newer to the page. Here every read of slk's clock is a millisecond
// after the one before, as if slk's work took time, and the page fetches
// a minute after the key: every commit of the key reads 60000 ms, its
// own update's and its answers'. Enter on an app's Home link button reads
// slk's clock in its own update (the click's client token) and moves
// slk's place there (the link's navigation, set up for later), so a stamp
// taken after the reducers reads 59999.
func TestTerminalKeyTimeIsWhenSlkTookTheKey(t *testing.T) {
	noToastTimers(t)
	took := time.Date(2026, 3, 4, 10, 0, 0, 0, time.UTC)
	const want = `by "terminal" age 60000`
	// stepping gives w a clock that moves a millisecond on each read, and
	// the page's fetch a minute after took; fromNow sets it back to took.
	stepping := func(w *parityWorld) (fromNow func()) {
		var mu sync.Mutex // the store's server reads its own clock, not this one
		next := took
		w.app.SetNowFunc(func() time.Time {
			mu.Lock()
			defer mu.Unlock()
			at := next
			next = next.Add(time.Millisecond)
			return at
		})
		w.app.threadPage.store.SetNowFunc(func() time.Time { return took.Add(time.Minute) })
		return func() {
			mu.Lock()
			defer mu.Unlock()
			next = took
		}
	}
	allTheKeys := func(t *testing.T, got []string) {
		t.Helper()
		if !slices.Contains(got, want+" moved") {
			t.Errorf("the key's commits %q: none moved the place by terminal 60000 ms after the key", got)
		}
		for _, l := range got {
			if l != want && l != want+" moved" {
				t.Errorf("a commit of the key read %q among %q, want %q", l, got, want)
			}
		}
	}

	t.Run("Enter in the sidebar, whose switch lands later", func(t *testing.T) {
		w := parityApp(t, &parityOutside{})
		fromNow := stepping(w)
		w.app.focusedPanel = PanelSidebar
		w.app.sidebar.SelectByID("C3")
		v, place := w.app.threadPage.store.Version(), w.app.threadPage.placeGen
		fromNow()
		w.drain(w.update(tea.KeyPressMsg{Code: tea.KeyEnter}))
		if w.app.activeChannelID != "C3" {
			t.Fatalf("slk is at %s, want C3", w.app.activeChannelID)
		}
		allTheKeys(t, commitLines(fetchCommits(t, w.url, v).Commits, place))
	})

	t.Run("Enter on a Home link button, which reads slk's clock and moves the place in its own update", func(t *testing.T) {
		w := parityApp(t, &parityOutside{})
		w.app.SetAppHomeService(parityHome{o: w.out, view: homeWithLink(t, parityLaunchLink)})
		w.drain(func() tea.Msg { return ChannelSelectedMsg{ID: "D5", Name: "Pilot", Type: "app"} })
		w.app.focusedPanel = PanelMessages
		_, link := homeLinkStop(t, w.app)
		_, blocks := w.app.appHome.model.Page()
		var order []apphome.PageStop
		for _, b := range blocks {
			order = append(order, b.Stops...)
		}
		at := slices.IndexFunc(order, func(s apphome.PageStop) bool { return s.BlockID == link.BlockID && s.ActionID == link.ActionID })
		for range at {
			w.key(shortcutKey("j"))
		}
		fromNow := stepping(w)
		v, place := w.app.threadPage.store.Version(), w.app.threadPage.placeGen
		clicks := len(w.app.appHome.clicks)
		fromNow()
		cmd := w.update(kEnter)
		if len(w.app.appHome.clicks) != clicks+1 || w.app.pendingLinkNav == nil {
			t.Fatalf("set-up: Enter made %d clicks and navigation %v; want the link button pressed", len(w.app.appHome.clicks)-clicks, w.app.pendingLinkNav)
		}
		var read int64
		token := w.app.appHome.clicks[clicks].token
		if _, err := fmt.Sscanf(token, "web-%d", &read); err != nil || read <= took.UnixMilli() {
			t.Errorf("the click read slk's clock as %s, want after web-%d, where App.Update stamped the key", token, took.UnixMilli())
		}
		own := commitLines(fetchCommits(t, w.url, v).Commits, place)
		if !slices.Equal(own, []string{want + " moved"}) {
			t.Errorf("the key's own update committed %q, want [%q]", own, want+" moved")
		}
		w.drain(cmd)
		allTheKeys(t, commitLines(fetchCommits(t, w.url, v).Commits, place))
	})
}

// What Slack changes right after a terminal key has no author, even with
// the key's answers still to come; what a page's request starts stays the
// request's even when a key is pressed in between.
func TestTerminalChainHoldsOnlyTheKeysAnswers(t *testing.T) {
	noToastTimers(t)
	w := parityApp(t, &parityOutside{})
	wait := terminalClock(w)
	store := w.app.threadPage.store

	id, answers := w.postUnanswered(gui.ActionOpenLink, onChannelOf("6.0"), &gui.OpenLink{URL: parityLaunchLink})
	w.app.focusedPanel = PanelMessages
	w.key(keyPress('j'))
	v, place := store.Version(), w.app.threadPage.placeGen
	w.answer(answers)
	got := commitLines(fetchCommits(t, w.url, v).Commits, place)
	if !slices.Contains(got, fmt.Sprintf("by %q moved", id)) {
		t.Errorf("the link's switch committed %q, want it by %s", got, id)
	}
	for _, l := range got {
		if l != fmt.Sprintf("by %q", id) && l != fmt.Sprintf("by %q moved", id) {
			t.Errorf("an answer of the page's %s committed %q among %q", id, l, got)
		}
	}

	w.app.focusedPanel = PanelSidebar
	w.app.sidebar.SelectByID("C3")
	cmd := w.update(tea.KeyPressMsg{Code: tea.KeyEnter})
	wait(time.Second)
	v, place = store.Version(), w.app.threadPage.placeGen
	w.drain(w.update(NewMessageMsg{ChannelID: "C2", Message: messages.MessageItem{TS: "99.0", UserID: "U9", UserName: "Nadia", Text: "anyone?"}}))
	slack := commitLines(fetchCommits(t, w.url, v).Commits, place)
	v, place = store.Version(), w.app.threadPage.placeGen
	w.drain(cmd)
	key := commitLines(fetchCommits(t, w.url, v).Commits, place)
	if !slices.Equal(slack, []string{`by ""`}) {
		t.Errorf("a message from Slack after the key committed %q, want one with no author", slack)
	}
	if !slices.Contains(key, `by "terminal" age 1000 moved`) {
		t.Errorf("the key's switch after the message committed %q, want it by terminal", key)
	}
}

// An event from Slack is no one's, and so is every change its answers
// make, a step after the event: a pin added in a conversation whose pins
// slk's dialog shows makes slk read the pins again, and the page's pins
// change when the read lands. A message with buttons that arrives while
// the terminal writes waits, and slk's toast says so a step later; the
// page draws only its own requests' toasts, so that step commits nothing.
func TestSlackEventsAnswersAreNoOnes(t *testing.T) {
	noOnes := func(t *testing.T, cs []gui.Commit) {
		t.Helper()
		for i, c := range cs {
			if c.By != "" || c.Age != nil {
				t.Errorf("commit %d of the event %s, want no one", i, commitLines([]gui.Commit{c}, c.Place.N)[0])
			}
		}
	}
	t.Run("a pin event", func(t *testing.T) {
		a, f, _, pageURL := pinsPageApp(t)
		pinsPageAct(t, a, pinsList("p1"))
		a.focusedPanel = PanelSidebar
		_, cmd := a.Update(keyPress('p'))
		for _, m := range drainCmds(cmd) { // openDialog, with the page reading
			switch m.(type) {
			case pinsBookmarksLoadedMsg, pinsReadDueMsg, PinCountMsg:
				_, next := a.Update(m)
				settle(t, a, next)
			}
		}
		if !a.dialogShows(pinsKey{"T1", "C1"}) {
			t.Fatal("set-up: the terminal's dialog does not show C1's pins")
		}
		f.mu.Lock()
		f.pins["C1"] = append(f.pins["C1"], pinsbookmarks.Pin{TS: "1700000950.000000", UserID: "U9", Text: "Freeze starts Friday"})
		f.mu.Unlock()

		v := a.threadPage.store.Version()
		_, cmd = a.Update(PinsChangedMsg{TeamID: "T1", ChannelID: "C1", Added: true})
		answers := drainCaused(cmd)
		if len(answers) == 0 {
			t.Fatal("set-up: the pin event started no read")
		}
		for ; len(answers) > 0; answers = answers[1:] {
			if _, ok := answers[0].(threadPageReaderMsg); !ok {
				_, next := a.Update(answers[0])
				answers = append(answers, drainCaused(next)...)
			}
		}
		cs := fetchCommits(t, pageURL, v).Commits
		noOnes(t, cs)
		if len(cs) < 2 || !strings.Contains(cs[len(cs)-1].Parts["pins"], "Freeze starts Friday") {
			t.Errorf("the read's commit, after the event's own, did not draw the new pin: %d commits", len(cs))
		}
	})
	t.Run("a message that waits for the terminal", func(t *testing.T) {
		noToastTimers(t)
		w := parityApp(t, &parityOutside{})
		w.app.focusedPanel = PanelMessages
		w.key(keyPress('i'))
		w.typeText("half a thought")
		v := w.app.threadPage.store.Version()
		w.drain(w.update(NewMessageMsg{ChannelID: "C1", Message: mentionEphemeral("50.0")}))
		if got := w.app.statusbar.Toast(); got != "Slackbot: press b to respond" {
			t.Fatalf("set-up: slk's toast %q", got)
		}
		cs := fetchCommits(t, w.url, v).Commits
		noOnes(t, cs)
		if len(cs) != 1 {
			t.Errorf("the message and its toast made %d commits, want the message's alone", len(cs))
		}
	})
}
