package ui

import (
	"context"
	"errors"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/pinned"
)

// PinnedThreadService is what pinned threads read and write outside the
// update loop (docs/fork.md, "Pinned threads"): the pins in slk's cache
// and the threads they name, from the cache and from Slack. cmd/slk's
// pinnedThreadService implements it. Every method may block, so slk
// calls them from a tea.Cmd, never from Update.
type PinnedThreadService interface {
	// Pins is the pins of team's workspace, every column of each.
	Pins(team string) ([]pinned.Pin, error)
	// SavePin inserts or updates p's row, every column, and moves the
	// version: the write of a move of his.
	SavePin(p pinned.Pin) error
	// ChangePin writes the columns in which now differs from was, and
	// moves the version, while the thread is still pinned as was has it
	// and those columns hold what was holds; else it writes nothing. It
	// is the write of a change slk makes on its own (changePinned).
	ChangePin(was, now pinned.Pin) error
	// Unpin deletes k's row, which also removes an :agent mark, and moves
	// the version.
	Unpin(k pinned.Key) error
	// Version is the pins' version, which moves with every SavePin and
	// Unpin of any slk sharing the cache.
	Version() (int64, error)
	// OwnVersion is the version this slk's latest write moved the pins
	// to, as the write's transaction read it; 0 before it made one.
	OwnVersion() int64
	// CachedThread is k's root, its cached replies and its last_read,
	// from the cache only.
	CachedThread(k pinned.Key) (CachedThread, error)
	// ReadThread reads k from Slack (conversations.replies) and writes
	// it to the cache. It marks nothing read.
	ReadThread(ctx context.Context, k pinned.Key) (CachedThread, error)
	// Member says the user has joined the channel.
	Member(team, channel string) bool
	// UserInfo is a user's name and whether it is a bot; ok is false
	// when the cache does not know the user.
	UserInfo(userID string) (name string, isBot, ok bool)
}

// CachedThread is one thread as slk's cache or Slack has it.
type CachedThread struct {
	Root     core.MessageItem
	Replies  []core.MessageItem
	LastRead string // thread_subscriptions.last_read, "" when none
}

// PinnedThreadsLoadedMsg is a workspace's pins and their cached threads,
// read when slk starts and when it switches workspace.
type PinnedThreadsLoadedMsg struct {
	Team    string
	Pins    []pinned.Pin
	Threads map[pinned.Key]CachedThread
	Version int64
	Groups  []pinned.ThreadGroup // the workspace's thread groups (pinnedthreads_groups_fork.go)
	// GroupsListFailed says the read of the groups failed: Groups is none.
	GroupsListFailed bool
	// Unpinned is the threads listed without a pin, each one's cached
	// thread in Threads (unpinnedthreads_fork.go).
	Unpinned []pinned.Unpinned
	Err      error
}

// PinnedThreadReadMsg is one paced read of a pinned thread from Slack.
type PinnedThreadReadMsg struct {
	Key    pinned.Key
	Thread CachedThread
	Err    error
}

// PinnedVersionMsg says the pins' version moved: another slk sharing the
// cache, or this one, wrote a pin.
type PinnedVersionMsg struct{ Version int64 }

// SetPinnedThreadService installs the pins' store and reader. Unset,
// nothing is pinned and every action on a pinned thread is refused.
func (a *App) SetPinnedThreadService(s PinnedThreadService) { a.pinnedThreads.svc = s }

// loadPinnedThreads reads team's pins and their cached threads off the
// update loop and answers with a PinnedThreadsLoadedMsg; nil while no
// service is installed.
func (a *App) loadPinnedThreads(team string) tea.Cmd {
	svc := a.pinnedThreads.svc
	if svc == nil || team == "" {
		return nil
	}
	return func() tea.Msg { return loadPinnedThreadsFrom(svc, team) }
}

// loadPinnedThreadsFrom reads the version before the pins, so a write
// that lands between the two moves the version past Version and the
// version poll reports it. A thread the cache cannot read is left out of
// Threads, as one it has nothing of is: its paced read fills it.
func loadPinnedThreadsFrom(svc PinnedThreadService, team string) PinnedThreadsLoadedMsg {
	msg := PinnedThreadsLoadedMsg{Team: team}
	if msg.Version, msg.Err = svc.Version(); msg.Err != nil {
		return msg
	}
	// The pins and the threads listed without one, in one read.
	if msg.Pins, msg.Unpinned, _, msg.Err = readPinsAndUnpinned(svc, team); msg.Err != nil { // unpinnedthreads_fork.go
		return msg
	}
	msg.Groups, msg.GroupsListFailed = loadThreadGroups(svc, team)
	msg.Threads = make(map[pinned.Key]CachedThread, len(msg.Pins))
	for _, p := range msg.Pins {
		if !p.HasSlack() { // pinnedthreads_noslack_fork.go
			continue
		}
		th, err := svc.CachedThread(p.Key)
		if err != nil {
			debuglog.Cache("loadPinnedThreads: %+v: %v", p.Key, err)
			continue
		}
		msg.Threads[p.Key] = th
	}
	cacheUnpinnedThreads(svc, msg.Unpinned, nil, msg.Threads)
	return msg
}

// pinnedReadTries is how many times a round reads a thread Slack keeps
// answering with a 429 before its message carries the 429. Each try
// waits the gap the 429 before it doubled.
const pinnedReadTries = 3

// pinnedReads is the round of paced reads in progress (appFork.pinnedReads).
type pinnedReads struct {
	cancel context.CancelFunc // stops the round in progress; nil when none
}

// readPinnedThreads reads every pinned thread of the active workspace
// from Slack again, one at a time and at the service's pace, in the
// order open, needs, list, working, snoozed, settled; each read answers
// with a PinnedThreadReadMsg. Tracking calls it once the pins are seeded
// from the cache and when the socket comes back after a gap. A round
// still in progress stops: it reads nothing more, and the new round
// reads every thread again.
func (a *App) readPinnedThreads() tea.Cmd {
	svc := a.pinnedThreads.svc
	if svc == nil {
		return nil
	}
	sidebar, _, _ := a.pinnedView(a.now())
	var open pinned.Key
	if !a.threadPanel.IsEmpty() {
		open = pinned.Key{Team: a.activeTeamID, Channel: a.threadPanel.ChannelID(), Thread: a.threadPanel.ThreadTS()}
	}
	return a.pinnedReads.round(svc, pinnedReadOrder(open, sidebar))
}

// pinnedReadOrder is the sidebar's threads in the order a round reads
// them: open first when it is pinned, then the sidebar's own order.
func pinnedReadOrder(open pinned.Key, s pinned.Sidebar) []pinned.Key {
	var keys []pinned.Key
	pinnedOpen := false
	for _, group := range [][]pinned.Key{s.Top, s.QuietBelow, s.Working, s.Snoozed, s.Settled} {
		for _, k := range group {
			if !k.HasSlack() { // pinnedthreads_noslack_fork.go
				continue
			}
			if k == open {
				pinnedOpen = true
				continue
			}
			keys = append(keys, k)
		}
	}
	if pinnedOpen {
		keys = append([]pinned.Key{open}, keys...)
	}
	return keys
}

// round stops the round in progress and starts one that reads keys in
// order, each read after the one before has answered.
func (r *pinnedReads) round(svc PinnedThreadService, keys []pinned.Key) tea.Cmd {
	if r.cancel != nil {
		r.cancel()
		r.cancel = nil
	}
	if len(keys) == 0 {
		return nil
	}
	ctx, cancel := context.WithCancel(context.Background())
	r.cancel = cancel
	reads := make([]tea.Cmd, len(keys))
	for i, k := range keys {
		reads[i] = func() tea.Msg { return readPinnedThread(ctx, svc, k) }
	}
	return tea.Sequence(reads...)
}

// readPinnedThread is one read of a round: nil once the round stopped,
// else k's thread or the error that ended its tries.
func readPinnedThread(ctx context.Context, svc PinnedThreadService, k pinned.Key) tea.Msg {
	var th CachedThread
	var err error
	for range pinnedReadTries {
		if ctx.Err() != nil {
			return nil
		}
		th, err = svc.ReadThread(ctx, k)
		var limited *core.RateLimitedError
		if !errors.As(err, &limited) {
			break
		}
	}
	if errors.Is(err, context.Canceled) {
		return nil
	}
	return PinnedThreadReadMsg{Key: k, Thread: th, Err: err}
}
