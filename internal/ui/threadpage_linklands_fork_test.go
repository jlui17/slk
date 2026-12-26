package ui

import (
	"fmt"
	"path/filepath"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/messages"
)

// linkApp is moveApp's App with its pins kept in a cache file, loaded.
func linkApp(t *testing.T) (*App, string, *cachePinnedService) {
	t.Helper()
	app, pageURL, _ := moveApp(t)
	db, err := cache.New(filepath.Join(t.TempDir(), "cache.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	app.SetNowFunc(func() time.Time { return pinClock })
	app.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	svc := &cachePinnedService{db: db}
	app.SetPinnedThreadService(svc)
	runPinned(app, app.loadPinnedThreads("T1"))
	return app, pageURL, svc
}

// linkLanding is the message the page is to select, as "channel/thread message".
func linkLanding(app *App) string {
	l := partOf[*landingPart](&app.threadPage)
	if l == nil || l.at.gen == 0 {
		return "none"
	}
	return fmt.Sprintf("%s/%s %s", l.at.loc.ChannelID, l.at.loc.ThreadTS, l.at.loc.MessageTS)
}

const (
	linkToReply = "https://tidewater.slack.com/archives/C2/p1700000000000200?thread_ts=1700000000.000100"
	linkToPlain = "https://tidewater.slack.com/archives/C2/p1700000000000100"
)

var linkThread = pinned.Key{Team: "T1", Channel: "C2", Thread: "1700000000.000100"}

// A link to a reply that the page opens from its thread view (full)
// lands in its thread: slk lists the thread in the sidebar, in the
// store too, and has the page select the linked reply. Opened from the
// Slack view, the same link lists nothing and selects the same reply.
func TestPageSlackLink_FromTheThreadViewListsItsThread(t *testing.T) {
	for _, full := range []bool{true, false} {
		app, pageURL, svc := linkApp(t)
		act := slackLink("l1", linkToReply)
		act.Args.(*gui.OpenSlackLink).Full = full
		settleMoves(app, pageAct(t, app, act))
		waitPinnedWrites(app)
		if got := pageOutcomeOf(t, pageURL, "l1"); got != "done " {
			t.Fatalf("full %t: outcome %q", full, got)
		}
		if !app.threadVisible || app.threadPanel.ThreadTS() != linkThread.Thread {
			t.Fatalf("full %t: the link's thread is not open (%s)", full, moveState(app))
		}
		stored, err := svc.db.UnpinnedThreads("T1")
		if err != nil {
			t.Fatal(err)
		}
		listed := app.unpinnedIndex(linkThread) >= 0
		if listed != full || (len(stored) == 1) != full || (full && stored[0].Key != linkThread) {
			t.Errorf("full %t: listed here %t, in the store %v; want it listed only when the page showed the thread view", full, listed, stored)
		}
		if got, want := linkLanding(app), "C2/1700000000.000100 1700000000.000200"; got != want {
			t.Errorf("full %t: the page is to select %s; want %s", full, got, want)
		}
		if open := app.buildPinned(pinClock).Open; full && open != gui.PinnedKey(linkThread) {
			t.Errorf("the sidebar's open thread is %q; want the listed one, so a reload starts in the thread view", open)
		}
	}
}

// A link to a message with no thread opens the conversation, even from
// the thread view: nothing is listed, and the page is to select the
// message in the conversation. A thread that is pinned is not listed
// beside its pin.
func TestPageSlackLink_ListsNoThreadThatHasNoneOrIsPinned(t *testing.T) {
	app, pageURL, svc := linkApp(t)
	act := slackLink("l1", linkToPlain)
	act.Args.(*gui.OpenSlackLink).Full = true
	settleMoves(app, pageAct(t, app, act))
	app.Update(MessagesLoadedMsg{ChannelID: "C2", Messages: []messages.MessageItem{{TS: "1700000000.000100", UserName: "Nadia", Text: "the plan"}}})
	waitPinnedWrites(app)
	if got := pageOutcomeOf(t, pageURL, "l1"); got != "done " {
		t.Fatalf("outcome %q", got)
	}
	if stored, _ := svc.db.UnpinnedThreads("T1"); len(app.pinnedThreads.unpinned) != 0 || len(stored) != 0 {
		t.Errorf("a message with no thread is listed: here %v, in the store %v", app.pinnedThreads.unpinned, stored)
	}
	if got, want := linkLanding(app), "C2/ 1700000000.000100"; got != want {
		t.Errorf("the page is to select %s; want %s", got, want)
	}

	app, _, svc = linkApp(t)
	if err := svc.db.SavePinnedThread(pinned.Pin{Key: linkThread, PinnedAt: pinClock}); err != nil {
		t.Fatal(err)
	}
	runPinned(app, app.loadPinnedThreads("T1"))
	act = slackLink("l2", linkToReply)
	act.Args.(*gui.OpenSlackLink).Full = true
	settleMoves(app, pageAct(t, app, act))
	waitPinnedWrites(app)
	if stored, _ := svc.db.UnpinnedThreads("T1"); len(app.pinnedThreads.unpinned) != 0 || len(stored) != 0 {
		t.Errorf("a pinned thread is listed without a pin too: here %v, in the store %v", app.pinnedThreads.unpinned, stored)
	}
}

// A link that lands on a thread the sidebar lists already counts as
// opening it: the store takes when he opened it, and the row keeps the
// place it came in at.
func TestPageSlackLink_OnAListedThreadWritesWhenHeOpenedIt(t *testing.T) {
	app, _, svc := linkApp(t)
	open := func(id string) pinned.Unpinned {
		t.Helper()
		act := slackLink(id, linkToReply)
		act.Args.(*gui.OpenSlackLink).Full = true
		settleMoves(app, pageAct(t, app, act))
		waitPinnedWrites(app)
		stored, err := svc.db.UnpinnedThreads("T1")
		if err != nil || len(stored) != 1 || stored[0].Key != linkThread {
			t.Fatalf("%s: the store lists %v (%v); want the link's thread", id, stored, err)
		}
		return stored[0]
	}
	first := open("l1")
	later := pinClock.Add(time.Hour)
	app.SetNowFunc(func() time.Time { return later })
	again := open("l2")
	if !again.OpenedAt.Equal(later) || !again.ListedAt.Equal(first.ListedAt) {
		t.Errorf("after the link landed on it again the store has it opened at %s, listed at %s; want opened at %s and listed where it was, at %s",
			again.OpenedAt, again.ListedAt, later, first.ListedAt)
	}
}

// show-thread-full, as the page sends it, is taken only for the thread
// slk has open. On one that is listed already it moves no row and
// writes when he opened it, so a sixth pushes out another: the one
// opened longest ago.
func TestPageShowThreadFull_OnAListedThreadKeepsItsPlaceAndCountsAsOpened(t *testing.T) {
	app, pageURL, svc := linkApp(t)
	at := pinClock
	app.SetNowFunc(func() time.Time { at = at.Add(time.Second); return at })
	act := slackLink("l1", linkToReply)
	settleMoves(app, pageAct(t, app, act)) // the thread is open in slk, from the Slack view: not listed
	showFull := func(id string, k pinned.Key) string {
		t.Helper()
		settleMoves(app, pageAct(t, app, gui.Action{Type: gui.ActionShowThreadFull, ID: id, Args: new(struct{}),
			Target: gui.Target{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread}}))
		waitPinnedWrites(app)
		return pageOutcomeOf(t, pageURL, id)
	}
	other := pinned.Key{Team: "T1", Channel: "C2", Thread: "1600000000.000100"}
	if got := showFull("s0", other); got != "refused This thread is no longer open in slk, so nothing was sent." {
		t.Errorf("show-thread-full for a thread slk does not show: %q; want it refused", got)
	}
	if len(app.pinnedThreads.unpinned) != 0 {
		t.Fatalf("a thread slk does not show is listed: %v", app.pinnedThreads.unpinned)
	}
	if got := showFull("s1", linkThread); got != "done " {
		t.Fatalf("show-thread-full for the open thread: %q", got)
	}
	// Four more come in after it, through the same door slk's own opens
	// use: the link's thread is now the one listed first and opened
	// longest ago.
	keys := []pinned.Key{linkThread}
	for _, ts := range []string{"200.000002", "300.000003", "400.000004", "500.000005"} {
		k := pinned.Key{Team: "T1", Channel: "C2", Thread: ts}
		keys = append(keys, k)
		runPinned(app, app.showUnpinnedThread(k))
		waitPinnedWrites(app)
	}
	order := func() string {
		var out []string
		for _, u := range app.pinnedThreads.unpinned {
			out = append(out, u.Thread[:3])
		}
		return strings.Join(out, " ")
	}
	if got, want := order(), "500 400 300 200 170"; got != want {
		t.Fatalf("five listed: %q; want %q", got, want)
	}
	if got := showFull("s2", linkThread); got != "done " {
		t.Fatalf("show-thread-full for the open thread, listed already: %q", got)
	}
	if got, want := order(), "500 400 300 200 170"; got != want {
		t.Errorf("after he opened the oldest again: %q; want every row where it was, %q", got, want)
	}
	runPinned(app, app.showUnpinnedThread(pinned.Key{Team: "T1", Channel: "C2", Thread: "600.000006"}))
	waitPinnedWrites(app)
	runPinned(app, app.pinnedVersionMoved(-1))
	waitPinnedWrites(app)
	stored, err := svc.db.UnpinnedThreads("T1")
	if err != nil {
		t.Fatal(err)
	}
	var storedOrder []string
	for _, u := range stored {
		storedOrder = append(storedOrder, u.Thread[:3])
	}
	if got, want := strings.Join(storedOrder, " "), "600 500 400 300 170"; got != want {
		t.Errorf("after a sixth the store lists %q; want %q: the thread he opened again stays, and the one opened longest ago went", got, want)
	}
}

// unpin-thread with stay keeps the thread listed only while slk's thread
// panel shows it: the page's word alone, for a thread slk shows no more,
// is an unpin that takes the row out.
func TestPageUnpinThread_StayHoldsOnlyForTheThreadSlkShows(t *testing.T) {
	for _, shown := range []bool{true, false} {
		app, pageURL, svc := linkApp(t)
		if err := svc.db.SavePinnedThread(pinned.Pin{Key: linkThread, PinnedAt: pinClock}); err != nil {
			t.Fatal(err)
		}
		runPinned(app, app.loadPinnedThreads("T1"))
		if shown {
			settleMoves(app, pageAct(t, app, slackLink("l1", linkToReply)))
		}
		settleMoves(app, pageAct(t, app, gui.Action{Type: gui.ActionUnpinThread, ID: "u1", Args: &gui.UnpinThread{Stay: true},
			Target: gui.Target{TeamID: "T1", ChannelID: linkThread.Channel, ThreadTS: linkThread.Thread}}))
		waitPinnedWrites(app)
		if got := pageOutcomeOf(t, pageURL, "u1"); got != "done " {
			t.Fatalf("shown %t: unpin: %q", shown, got)
		}
		stored, err := svc.db.UnpinnedThreads("T1")
		if err != nil {
			t.Fatal(err)
		}
		if _, pinnedNow := app.pinnedThread(linkThread); pinnedNow || (app.unpinnedIndex(linkThread) >= 0) != shown || (len(stored) == 1) != shown {
			t.Errorf("shown %t: after the unpin it is pinned %t, listed here %t, in the store %v; want it listed only when slk shows it",
				shown, pinnedNow, app.unpinnedIndex(linkThread) >= 0, stored)
		}
	}
}
