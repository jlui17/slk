package ui

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// ---------- Fixtures for tools/pagetest/unpinned.mjs ----------

// unpinnedFixtures is every state unpinned.mjs draws, by folder: the
// sidebar with its "Not pinned" part, and the open thread's parts. The
// thread he opens is threadstate's "Kiosk receipt layout" (fixOpenTS in
// kiosk-app), so a check walks from fixture/threadstate/not-pinned (it
// is open and not listed) through these and on to its pin.
func unpinnedFixtures(t *testing.T) map[string]threadStateFixture {
	t.Helper()
	a, _, _ := pageApp(t, nil)
	store := a.threadPage.store
	o := pinned.DefaultOptions()
	part := func(name string) string {
		commitParts(a)
		html, _, _ := store.Part(name)
		return html
	}
	kiosk := fixThread(99, "kiosk-app", pinned.Public, "Kiosk receipt layout", 10*time.Minute)
	kiosk.Key.Thread = fixOpenTS
	// others is four more threads he opened and did not pin, the one
	// opened last first; next is a sixth.
	others := []pinned.Thread{
		fixThread(201, "rentals", pinned.Public, "Ferry pass refunds for the cancelled Sunday sailing", 40*time.Minute),
		fixThread(202, "shop-floor", pinned.Private, "Helmet stock count", 2*time.Hour),
		fixThread(203, "Priya Raman", pinned.Direct, "Route map reprint", 5*time.Hour),
		fixThread(204, "weekend-crew", pinned.Public, "Saturday shift swap", 26*time.Hour),
	}
	next := fixThread(205, "rentals", pinned.Public, "Loaner bike returns", time.Minute)
	rowOf := func(th pinned.Thread) gui.UnpinnedRow {
		return gui.UnpinnedRow{Key: th.Key, Glyph: pinnedGlyph(th.Facts.ChannelKind), Where: th.Facts.ChannelName, Title: th.Facts.Title}
	}
	// buildOn draws day's pinned threads with listed under "Not
	// pinned" and open (a listed thread, a pinned one, or nil) in the
	// thread's parts; pinnedToo pins the kiosk thread, as open has it.
	buildOn := func(day, listed []pinned.Thread, open *pinned.Thread, pinnedToo bool, n *gui.PinnedNotice) threadStateFixture {
		if pinnedToo {
			day = append(day, *open)
		}
		openKey := ""
		if open != nil {
			openKey = gui.PinnedKey(open.Key)
		}
		v := fixSidebar(day, openKey, n, o)
		isListed, isPinned := false, false
		for _, th := range day {
			isPinned = isPinned || (open != nil && th.Key == open.Key)
		}
		if !isPinned {
			v.Open = ""
		}
		for _, th := range listed {
			v.Unpinned = append(v.Unpinned, rowOf(th))
			isListed = isListed || (open != nil && th.Key == open.Key)
		}
		if isListed {
			v.Open = openKey
			v.Titles.Thread = pinned.TabTitle(day, open.Facts.Title, fixNow)
		}
		store.SetPinned(v)
		st := gui.ThreadState{TeamID: "T1"}
		gt, box := gui.Thread{}, gui.Box{}
		if open != nil {
			th := *open
			st.ChannelID, st.ThreadTS, st.Title, st.Where, st.Glyph = th.Key.Channel, th.Key.Thread, th.Facts.Title, th.Facts.ChannelName, pinnedGlyph(th.Facts.ChannelKind)
			if isListed || isPinned {
				st.Follow, st.Session = followControlOf(true, true, th.Session, fixNow)
				st.Line = pinned.SessionLineOf(th, fixNow)
			}
			if isListed {
				st.Listed = true
				st.Sentence = pinned.UnpinnedSentence()
			} else if isPinned {
				st.Pinned = true
				st.Sentence = pinned.SentenceOf(th, fixNow, o)
			} else {
				// Open, and not in the sidebar.
				st.Sentence = pinned.SentenceOf(pinned.Thread{}, fixNow, o)
			}
			root, replies := fixMessages(th.Facts.Title, th.Key.Thread)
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
	// build is buildOn the day's pinned threads.
	build := func(listed []pinned.Thread, open *pinned.Thread, pinnedToo bool, n *gui.PinnedNotice) threadStateFixture {
		return buildOn(fixDay(), listed, open, pinnedToo, n)
	}
	with := func(s pinned.Session) pinned.Thread {
		th := kiosk
		th.Session = s
		return th
	}
	notice := func(m pinned.Move, th pinned.Thread, id int) *gui.PinnedNotice {
		what, title := pinned.Notice(m, th, pinned.List, fixNow)
		return &gui.PinnedNotice{ID: id, What: what, Title: title, Ring: gui.PinnedKey(th.Key), Undo: true}
	}
	one := []pinned.Thread{kiosk}
	five := append([]pinned.Thread{kiosk}, others...)
	away := fixDay()[4]
	// A session needs a pin: started on the listed thread, it runs on a
	// pinned one, and the unpin that lists the thread again stops it.
	starting := with(pinned.Session{State: pinned.StateCatchingUp, Since: fixNow})
	working := with(pinned.Session{State: pinned.StateWorking, Since: fixAgo(2 * time.Minute)})
	stopped := with(pinned.Session{State: pinned.StateStopped, Since: fixNow})
	forSession := notice(pinned.MovePin, starting, 75)
	forSession.What = pinned.PinnedForSession
	return map[string]threadStateFixture{
		// He opened it in the thread view: listed, and marked.
		"listed": build(one, &kiosk, false, nil),
		// Listed, with a pinned thread open: its row is not marked.
		"listed-away": build(one, &away, false, nil),
		// A pinned thread open in the thread view, and nothing listed:
		// where he opens a Slack link from (unpinned.mjs).
		"away": build(nil, &away, false, nil),
		// Listed, and no thread open.
		"listed-none": build(one, nil, false, nil),
		// Five, the one opened last first; then a sixth, which took the
		// place of the one opened longest ago.
		"five":      build(five, &kiosk, false, nil),
		"five-next": build(append([]pinned.Thread{next}, five[:4]...), &next, false, nil),
		// A row keeps the place it came in at. He opened the one listed
		// longest ago again, and its row is where it was; the sixth then
		// took the place of another, the one opened longest ago by then.
		"five-oldest":      build(five, &others[3], false, nil),
		"five-oldest-next": build([]pinned.Thread{next, kiosk, others[0], others[1], others[3]}, &next, false, nil),
		// Pinned from there, in place: its row is under "Pinned".
		"pinned": build(nil, &kiosk, true, notice(pinned.MovePin, kiosk, 71)),
		// The same with nothing pinned yet: listed, then his first pin.
		"listed-first": buildOn(nil, one, &kiosk, false, nil),
		"pinned-first": buildOn(nil, nil, &kiosk, true, notice(pinned.MovePin, kiosk, 71)),
		// He started a Claude Code session on the listed thread: it is
		// pinned for it, and the notice says so. Undo of that pin lists it
		// again, its session stopped.
		"session-pinned":      build(nil, &starting, true, forSession),
		"session-pin-undone":  build([]pinned.Thread{stopped}, &stopped, false, nil),
		"pinned-with-session": build(nil, &working, true, nil),
		// Unpinned while he is in it: listed again, and the notice says
		// what an unpin's says; with a session, that it stopped.
		"unpinned-in-place":         build(one, &kiosk, false, notice(pinned.MoveUnpinInPlace, kiosk, 72)),
		"unpinned-in-place-session": build([]pinned.Thread{stopped}, &stopped, false, notice(pinned.MoveUnpinInPlace, working, 76)),
		// Taken out of the sidebar and still open: what slk shows between
		// the two requests of a q, the close's first.
		"unlisted": build(nil, &kiosk, false, notice(pinned.MoveClose, kiosk, 73)),
		// Closed: no row and no thread, and the notice offers Undo.
		"closed": build(nil, nil, false, notice(pinned.MoveClose, kiosk, 73)),
	}
}

// TestUnpinnedFixtures holds tools/pagetest/fixture/unpinned to what slk
// renders for each state above; write them again with
//
//	tools/go.sh test ./internal/ui -run TestUnpinnedFixtures -args -write-fixtures
func TestUnpinnedFixtures(t *testing.T) {
	dir := filepath.Join("..", "..", "tools", "pagetest", "fixture", "unpinned")
	for name, fx := range unpinnedFixtures(t) {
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
