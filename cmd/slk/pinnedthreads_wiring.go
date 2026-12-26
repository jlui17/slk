package main

import (
	"context"
	"errors"
	"fmt"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui"
	"github.com/gammons/slk/internal/usernames"
)

// pinnedReadGap is the least time from the end of one read of a pinned
// thread from Slack to the start of the next: 50 pins take about 75 s
// after a start or a socket gap. A 429 doubles it for the rest of the
// run.
const pinnedReadGap = 1500 * time.Millisecond

// pinnedVersionEvery is how often slk reads the pins' version, to see
// another slk's pin, change or unpin.
const pinnedVersionEvery = 2 * time.Second

// pinnedThreadService is pinned threads' ui.PinnedThreadService: the
// pins in slk's cache, and the threads they name from the cache and from
// the workspace the pin is in (docs/fork.md, "Pinned threads").
type pinnedThreadService struct {
	router   *workspaceRouter
	db       *cache.DB
	tsFormat string
	pace     *pinnedReadPace
}

var _ ui.PinnedThreadService = pinnedThreadService{}
var _ ui.UnpinnedThreadService = pinnedThreadService{}

// errNoSlackThread refuses a read of a thread with no Slack thread
// (docs/fork.md, "A thread with no Slack thread"): there is nothing in
// the cache or at Slack under its key, and slk asks for neither. This is
// the last stop before Slack, should a caller forget to ask HasSlack.
var errNoSlackThread = errors.New("that thread has no Slack thread to read")

func newPinnedThreadService(router *workspaceRouter, db *cache.DB, tsFormat string) pinnedThreadService {
	return pinnedThreadService{router: router, db: db, tsFormat: tsFormat, pace: newPinnedReadPace(pinnedReadGap)}
}

func (s pinnedThreadService) Pins(team string) ([]pinned.Pin, error) { return s.db.PinnedThreads(team) }

func (s pinnedThreadService) SavePin(p pinned.Pin) error { return s.db.SavePinnedThread(p) }

func (s pinnedThreadService) ChangePin(was, now pinned.Pin) error {
	return s.db.ChangePinnedThread(was, now)
}

func (s pinnedThreadService) Unpin(k pinned.Key) error {
	return s.db.UnpinThread(k.Team, k.Channel, k.Thread)
}

// The threads listed without a pin (ui.UnpinnedThreadService).
func (s pinnedThreadService) PinsAndUnpinned(team string) ([]pinned.Pin, []pinned.Unpinned, error) {
	return s.db.PinnedAndUnpinnedThreads(team)
}

func (s pinnedThreadService) ShowUnpinned(u pinned.Unpinned) error {
	return s.db.ShowUnpinnedThread(u)
}

func (s pinnedThreadService) PutUnpinnedBack(u pinned.Unpinned) error {
	return s.db.PutUnpinnedThreadBack(u)
}

func (s pinnedThreadService) CloseUnpinned(k pinned.Key) error {
	return s.db.CloseUnpinnedThread(k)
}

func (s pinnedThreadService) UnpinInPlace(u pinned.Unpinned) error {
	return s.db.UnpinThreadInPlace(u)
}

func (s pinnedThreadService) UndoPinOfUnpinned(u pinned.Unpinned) error {
	return s.db.UndoPinOfUnpinnedThread(u)
}

func (s pinnedThreadService) Version() (int64, error) { return s.db.PinnedThreadsVersion() }

func (s pinnedThreadService) OwnVersion() int64 { return s.db.PinnedThreadsOwnVersion() }

// CachedThread is k's thread as the thread panel's cache-first paint
// reads it (loadCachedThreadReplies), and its read cursor as the panel's
// "new" line takes it (threadLastRead). A thread with nothing cached is
// the zero CachedThread.
func (s pinnedThreadService) CachedThread(k pinned.Key) (ui.CachedThread, error) {
	if !k.HasSlack() {
		return ui.CachedThread{}, errNoSlackThread
	}
	self, names := "", usernames.NewStore()
	if wctx := s.router.ByID(k.Team); wctx != nil && wctx.Client != nil {
		self, names = wctx.Client.UserID(), wctx.UserNames
	}
	items := loadCachedThreadReplies(s.db, self, k.Channel, k.Thread, names, s.tsFormat, s.router)
	var th ui.CachedThread
	if len(items) > 0 && items[0].TS == k.Thread {
		th.Root, items = items[0], items[1:]
	} else if root, err := s.db.GetMessage(k.Channel, k.Thread); err == nil && !root.IsDeleted {
		// A root first cached from the socket has no thread_ts until a
		// fetch writes it, and GetThreadReplies leaves it out.
		fill := newUserNameFill(names)
		th.Root = enrichCachedRow(s.db, self, k.Channel, root, fill, s.tsFormat, "pinnedThreadService", s.router, nil)
		fill.apply()
	}
	th.Replies = items
	th.LastRead = threadLastRead(s.db, k.Team, k.Channel, k.Thread)
	return th, nil
}

// ReadThread reads k from Slack, writes it to the cache and answers with
// the cache's thread. Reads wait their turn on the pace; a 429 comes
// back as a *core.RateLimitedError.
func (s pinnedThreadService) ReadThread(ctx context.Context, k pinned.Key) (ui.CachedThread, error) {
	if !k.HasSlack() {
		return ui.CachedThread{}, errNoSlackThread
	}
	wctx := s.router.ByID(k.Team)
	if wctx == nil || wctx.Client == nil {
		return ui.CachedThread{}, fmt.Errorf("reading a pinned thread: workspace %s is not connected", k.Team)
	}
	if err := s.pace.do(ctx, func() error { return readPinnedThread(ctx, wctx, s.db, s.router, k) }); err != nil {
		return ui.CachedThread{}, coreRateLimit(err)
	}
	return s.CachedThread(k)
}

// Member says the user has joined the channel: it is one of the
// workspace's conversations, as users.conversations and the join events
// keep them. A channel left during this run stays in until the next
// connect, as it stays in the sidebar.
func (s pinnedThreadService) Member(team, channel string) bool {
	return s.router.ByID(team).HasConversation(channel)
}

// UserInfo answers as the tracked agent thread's lookup does
// (agentUserInfo), from the cache's users table.
func (s pinnedThreadService) UserInfo(userID string) (name string, isBot, ok bool) {
	return agentUserInfo(s.db)(userID)
}

// readPinnedThread reads k's root and replies from Slack and writes them
// to the cache as the thread panel's fetch does (fetchThreadReplies),
// but for the read cursor: Slack's cursor on the root is written only
// when no mark or event wrote the thread's cursor while the request was
// out, as the answer is older than such a write. It marks nothing read,
// in Slack or in the cache.
func readPinnedThread(ctx context.Context, wctx *WorkspaceContext, db *cache.DB, router *workspaceRouter, k pinned.Key) error {
	client := wctx.Client
	start := time.Now()
	history, err := client.GetReplies(ctx, k.Channel, k.Thread)
	if err != nil {
		return err
	}
	if len(history) > 0 && history[0].Timestamp == k.Thread && history[0].Subscribed && history[0].LastRead != "" {
		if err := db.UpdateThreadLastReadUnlessChangedSince(k.Team, k.Channel, k.Thread, history[0].LastRead, start.Unix()); err != nil {
			debuglog.Cache("readPinnedThread: cursor %s/%s: %v", k.Channel, k.Thread, err)
		}
	}
	returned := make([]string, 0, len(history))
	for _, m := range history {
		returned = append(returned, m.Timestamp)
	}
	if _, err := db.PruneThreadReplies(k.Channel, k.Thread, returned, start.Unix()); err != nil {
		debuglog.Cache("readPinnedThread: PruneThreadReplies %s/%s: %v", k.Channel, k.Thread, err)
	}
	fill := newUserNameFill(wctx.UserNames)
	resolver := messageUserResolver(router, k.Team)
	batch := make([]cache.Message, 0, len(history))
	latestTS := ""
	for _, m := range history {
		latestTS = max(latestTS, m.Timestamp)
		raw, _ := marshalWithRoom(client, k.Channel, m)
		authorID, _ := messageAuthor(m, fill, db, resolver)
		batch = append(batch, cache.Message{
			TS:          m.Timestamp,
			ChannelID:   k.Channel,
			WorkspaceID: k.Team,
			UserID:      authorID,
			Text:        m.Text,
			ThreadTS:    m.ThreadTimestamp,
			ReplyCount:  m.ReplyCount,
			Subtype:     m.SubType,
			RawJSON:     string(raw),
			CreatedAt:   time.Now().Unix(),
		})
		for _, r := range m.Reactions {
			_ = db.UpsertReaction(m.Timestamp, k.Channel, r.Name, r.Users, r.Count)
		}
	}
	// A batch the cache took in part still answers the thread, from
	// the rows it took (keepFetched logs the rest); one that wrote
	// nothing is the read's error.
	keepErr := keepFetched(db, k.Channel, batch)
	if keepErr != nil && !errors.Is(keepErr, cache.ErrMessagesRefused) {
		return keepErr
	}
	fill.apply()
	noteFetchedLatestIfKept(db, k.Channel, latestTS, keepErr)
	return nil
}

// pinnedReadPace keeps pinned threads' reads from Slack one at a time
// and gap apart, from the end of one to the start of the next. A 429
// doubles gap for every read after it, and the next read also waits out
// Slack's Retry-After.
type pinnedReadPace struct {
	slot chan struct{} // full while a read waits its turn or runs
	gap  time.Duration // guarded by slot
	next time.Time     // guarded by slot: no read starts before it
}

func newPinnedReadPace(gap time.Duration) *pinnedReadPace {
	return &pinnedReadPace{slot: make(chan struct{}, 1), gap: gap}
}

// do runs read in its turn. ctx ends the wait, not a read that started.
func (p *pinnedReadPace) do(ctx context.Context, read func() error) error {
	select {
	case p.slot <- struct{}{}:
	case <-ctx.Done():
		return ctx.Err()
	}
	defer func() { <-p.slot }()
	if wait := time.Until(p.next); wait > 0 {
		timer := time.NewTimer(wait)
		defer timer.Stop()
		select {
		case <-timer.C:
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	err := read()
	wait := p.gap
	var rl *slack.RateLimitedError
	if errors.As(err, &rl) {
		p.gap *= 2
		wait = max(p.gap, rl.RetryAfter)
	}
	p.next = time.Now().Add(wait)
	return err
}

// startPinnedVersionPoll reads the pins' version every
// pinnedVersionEvery and sends a ui.PinnedVersionMsg when it moved. The
// returned func stops the poll and waits for it to end.
func startPinnedVersionPoll(db *cache.DB, send func(tea.Msg)) (stop func()) {
	return pollPinnedVersion(db.PinnedThreadsVersion, pinnedVersionEvery, send)
}

func pollPinnedVersion(version func() (int64, error), every time.Duration, send func(tea.Msg)) (stop func()) {
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		last, err := version()
		known := err == nil
		ticker := time.NewTicker(every)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			}
			v, err := version()
			if err != nil {
				debuglog.Cache("pollPinnedVersion: %v", err)
				continue
			}
			if known && v != last {
				send(ui.PinnedVersionMsg{Version: v})
			}
			last, known = v, true
		}
	}()
	return func() {
		cancel()
		<-done
	}
}
