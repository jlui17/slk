package ui

import (
	"time"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// The open thread's state on the page (docs/fork.md, "Pinned threads",
// P1.6): the thread-state part, its header's controls, the sentence under
// it and the New line. It reads the open thread through pinnedThread and
// words it with pinned.SentenceOf, so the sentence and the sidebar row's
// word come from one state. The controls send P1.4's moves and P1.5's
// pin-thread-in-place; this file adds no action.

// threadStateFed is what the part was last fed from: the pinned threads'
// generation, the minute (the sentence's times), the open thread, what
// the thread shows (its title, for a thread that is not pinned) and the
// pane's unread boundary (the New line). A cursor move changes none of it.
type threadStateFed struct {
	team     string
	gen      uint64
	minute   int64
	ch, ts   string
	content  int64
	boundary string
}

// threadStatePart feeds the thread-state part.
type threadStatePart struct {
	fed bool
	key threadStateFed
}

func (g *threadStatePart) forget() { g.fed = false }

func (g *threadStatePart) feed(a *App) {
	if !a.pinnedActive() {
		if !g.fed || g.key != (threadStateFed{}) {
			g.fed, g.key = true, threadStateFed{}
			a.threadPage.store.SetThreadState(gui.ThreadState{})
		}
		return
	}
	now := a.threadPage.now
	_, _, gen := a.pinnedView(now)
	key := threadStateFed{team: a.activeTeamID, gen: gen, minute: now.Unix() / 60}
	if a.threadVisible && !a.threadPanel.IsEmpty() {
		key.ch, key.ts = a.threadPanel.ChannelID(), a.threadPanel.ThreadTS()
		key.content, key.boundary = a.threadPanel.ContentVersion(), a.threadPanel.LastReadTS()
	}
	if g.fed && key == g.key {
		return
	}
	g.fed, g.key = true, key
	a.threadPage.store.SetThreadState(a.buildThreadState(key, now))
}

// buildThreadState is the part for the thread slk's panel shows, as key
// names it, at now.
func (a *App) buildThreadState(key threadStateFed, now time.Time) gui.ThreadState {
	v := gui.ThreadState{TeamID: a.activeTeamID}
	if key.ts == "" {
		return v
	}
	v.ChannelID, v.ThreadTS = key.ch, key.ts
	v.NewTS = a.threadPanel.NewLineTS()
	name, kind := a.pinnedChannel(key.ch)
	v.Where, v.Glyph = name, pinnedGlyph(kind)
	t, ok := a.pinnedThread(pinned.Key{Team: a.activeTeamID, Channel: key.ch, Thread: key.ts})
	if !ok {
		// Not pinned: the sentence says so, and Pin is the one control.
		v.Title = a.flattenWith(a.pinnedUserInfo, a.threadPanel.ParentMsg().Text)
		v.Sentence = pinned.SentenceOf(pinned.Thread{}, now, a.pinnedOptions())
		if i := a.unpinnedIndex(pinned.Key{Team: a.activeTeamID, Channel: key.ch, Thread: key.ts}); i >= 0 {
			// Listed without a pin (unpinnedthreads_fork.go): the
			// sentence says where it is, and it has the Claude Code
			// control, whose start or continue pins it first.
			u := a.unpinnedThreadOf(a.pinnedThreads.unpinned[i])
			v.Listed = true
			v.Sentence = pinned.UnpinnedSentence()
			v.Follow, v.Session = a.followControl(u.Session, now) // threadpage_followpage_fork.go
			v.Line = pinned.SessionLineOf(u, now)
		}
		return v
	}
	v.Pinned = true
	v.Title = t.Facts.Title
	v.Root = t.Facts.Root // the header's tooltip
	v.Sentence = pinned.SentenceOf(t, now, a.pinnedOptions())
	v.Snoozed = pinned.GroupOf(t, now) == pinned.Snoozed
	v.Settled = !t.SettledAt.IsZero()
	v.Follow, v.Session = a.followControl(t.Session, now) // threadpage_followpage_fork.go
	v.Session = chipWordOf(v.Session, a.followTranscript(pinned.Key{Team: a.activeTeamID, Channel: key.ch, Thread: key.ts}))
	v.Line = pinned.SessionLineOf(t, now)
	return v
}

// pinnedGlyph is the glyph beside a conversation of kind k.
func pinnedGlyph(k pinned.ChannelKind) string {
	switch k {
	case pinned.Private:
		return "lock"
	case pinned.Direct:
		return "person"
	}
	return "hash"
}
