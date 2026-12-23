package main

import (
	"context"
	"database/sql"
	"errors"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/slackhttp"
	"github.com/gammons/slk/internal/ui"
	"github.com/gammons/slk/internal/usernames"
)

const pinnedRepliesPath = "/api/conversations.replies"

// pinnedTransport sits between slk's client and the fake Slack: it notes
// when each request left, can answer one with Slack's 429 in Slack's
// place, and can run a write while a request is out.
type pinnedTransport struct {
	inner  http.RoundTripper
	mu     sync.Mutex
	sent   []time.Time
	paths  []string
	limit  map[int]string // request index -> Retry-After of the 429 answering it
	during func()
}

func (tr *pinnedTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	tr.mu.Lock()
	n := len(tr.sent)
	tr.sent = append(tr.sent, time.Now())
	tr.paths = append(tr.paths, req.URL.Path)
	retryAfter, limited := tr.limit[n]
	during := tr.during
	tr.mu.Unlock()
	if during != nil {
		during()
	}
	if limited {
		return &http.Response{
			StatusCode: http.StatusTooManyRequests,
			Header:     http.Header{"Retry-After": {retryAfter}, "Content-Type": {"application/json"}},
			Body:       io.NopCloser(strings.NewReader(`{"ok":false,"error":"ratelimited"}`)),
			Request:    req,
		}, nil
	}
	return tr.inner.RoundTrip(req)
}

// gaps is the time between each request and the one before it.
func (tr *pinnedTransport) gaps() []time.Duration {
	tr.mu.Lock()
	defer tr.mu.Unlock()
	var out []time.Duration
	for i := 1; i < len(tr.sent); i++ {
		out = append(out, tr.sent[i].Sub(tr.sent[i-1]))
	}
	return out
}

// pinnedSlack is a workspace T1 whose Slack is a newFakeSlack answering
// bodies, reached in-process so synctest's clock runs the pace, with
// slk's cache in a file of the test's own.
type pinnedSlack struct {
	slack *fakeSlack
	tr    *pinnedTransport
	db    *cache.DB
	path  string // db's file
	wctx  *WorkspaceContext
}

func newPinnedSlack(t *testing.T, bodies map[string]string) *pinnedSlack {
	t.Helper()
	f := newFakeSlack(t, bodies)
	client := newTestClient(t, f.Server)
	tr := &pinnedTransport{inner: handlerTransport{f.Config.Handler}}
	client.HTTPClient().Transport.(*slackhttp.BrowserTransport).Inner = tr
	path := filepath.Join(t.TempDir(), "cache.db")
	db, err := cache.New(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	wctx := &WorkspaceContext{Client: client, TeamID: "T1", UserNames: usernames.NewStore()}
	return &pinnedSlack{slack: f, tr: tr, db: db, path: path, wctx: wctx}
}

// service is the pinned threads' service over s, made inside the
// synctest bubble so its pace runs on the bubble's clock.
func (s *pinnedSlack) service() pinnedThreadService {
	router := newWorkspaceRouter()
	router.Add(s.wctx)
	return newPinnedThreadService(router, s.db, "3:04 PM")
}

// asked is each request the fake Slack answered: its path, channel and
// thread.
func (s *pinnedSlack) asked() []string {
	s.slack.mu.Lock()
	defer s.slack.mu.Unlock()
	var out []string
	for _, r := range s.slack.reqs {
		ch, ts := r.form.Get("channel"), r.form.Get("ts")
		if ch == "" {
			ch, ts = r.query.Get("channel"), r.query.Get("ts")
		}
		out = append(out, r.path+" "+ch+" "+ts)
	}
	return out
}

const pinnedRepliesBody = `{"ok":true,"has_more":false,"messages":[
	{"type":"message","ts":"100.000001","thread_ts":"100.000001","user":"U2","text":"root","reply_count":2,
	 "subscribed":true,"last_read":"100.000002"},
	{"type":"message","ts":"100.000002","thread_ts":"100.000001","user":"U2","text":"first reply"},
	{"type":"message","ts":"100.000003","thread_ts":"100.000001","user":"U3","text":"second reply",
	 "reactions":[{"name":"eyes","users":["U2"],"count":1}]}
]}`

var pinnedKeys = []pinned.Key{
	{Team: "T1", Channel: "C1", Thread: "100.000001"},
	{Team: "T1", Channel: "C2", Thread: "200.000001"},
	{Team: "T1", Channel: "C3", Thread: "300.000001"},
}

// Three pinned threads read again, as a round asks for them: three
// conversations.replies requests in that order, each pinnedReadGap
// after the one before, and not one other request to Slack: no
// subscriptions.thread.mark, no conversations.mark, no write. newFakeSlack
// fails the test on any path it was not given.
func TestPinnedReads_ThreeThreadsAreReadInOrderAtThePace(t *testing.T) {
	s := newPinnedSlack(t, map[string]string{pinnedRepliesPath: pinnedRepliesBody})
	synctest.Test(t, func(t *testing.T) {
		svc := s.service()
		for _, k := range pinnedKeys {
			if _, err := svc.ReadThread(context.Background(), k); err != nil {
				t.Fatalf("reading %+v: %v", k, err)
			}
		}
		want := []string{
			pinnedRepliesPath + " C1 100.000001",
			pinnedRepliesPath + " C2 200.000001",
			pinnedRepliesPath + " C3 300.000001",
		}
		if got := s.asked(); strings.Join(got, "\n") != strings.Join(want, "\n") {
			t.Errorf("Slack was asked\n%s\nwant exactly\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
		}
		if got := s.tr.gaps(); len(got) != 2 || got[0] != pinnedReadGap || got[1] != pinnedReadGap {
			t.Errorf("gaps between requests %v, want [%v %v]", got, pinnedReadGap, pinnedReadGap)
		}
	})
}

// Reads asked for at once, as a round's read and a picker's preview can
// be, still go one at a time and the gap apart.
func TestPinnedReads_ReadsAskedForAtOnceWaitTheirTurn(t *testing.T) {
	s := newPinnedSlack(t, map[string]string{pinnedRepliesPath: pinnedRepliesBody})
	synctest.Test(t, func(t *testing.T) {
		svc := s.service()
		var wg sync.WaitGroup
		for _, k := range pinnedKeys {
			wg.Add(1)
			go func() {
				defer wg.Done()
				if _, err := svc.ReadThread(context.Background(), k); err != nil {
					t.Errorf("reading %+v: %v", k, err)
				}
			}()
		}
		wg.Wait()
		if got := s.tr.gaps(); len(got) != 2 || got[0] != pinnedReadGap || got[1] != pinnedReadGap {
			t.Errorf("gaps between requests %v, want [%v %v]", got, pinnedReadGap, pinnedReadGap)
		}
	})
}

// A 429 doubles the gap for every read after it, comes back to the UI
// as a *core.RateLimitedError, and the next read also waits out a
// Retry-After longer than the gap.
func TestPinnedReads_A429DoublesTheGapForTheRest(t *testing.T) {
	s := newPinnedSlack(t, map[string]string{pinnedRepliesPath: pinnedRepliesBody})
	s.tr.limit = map[int]string{1: "1", 4: "10"}
	synctest.Test(t, func(t *testing.T) {
		svc := s.service()
		read := func(k pinned.Key) error {
			_, err := svc.ReadThread(context.Background(), k)
			return err
		}
		if err := read(pinnedKeys[0]); err != nil {
			t.Fatal(err)
		}
		var rl *core.RateLimitedError
		if err := read(pinnedKeys[1]); !errors.As(err, &rl) || rl.RetryAfter != time.Second {
			t.Fatalf("a 429 came back as %v; want a *core.RateLimitedError of 1s", err)
		}
		for _, k := range []pinned.Key{pinnedKeys[1], pinnedKeys[2]} { // the round reads the limited thread again
			if err := read(k); err != nil {
				t.Fatal(err)
			}
		}
		if err := read(pinnedKeys[0]); !errors.As(err, &rl) {
			t.Fatalf("second 429 came back as %v", err)
		}
		if err := read(pinnedKeys[0]); err != nil {
			t.Fatal(err)
		}
		g := pinnedReadGap
		want := []time.Duration{g, 2 * g, 2 * g, 2 * g, 10 * time.Second}
		got := s.tr.gaps()
		if len(got) != len(want) {
			t.Fatalf("gaps %v, want %v", got, want)
		}
		for i := range want {
			if got[i] != want[i] {
				t.Errorf("gaps %v, want %v (1.5s; a 429 makes it 3s; a second makes it 6s, but its Retry-After of 10s is longer)", got, want)
				break
			}
		}
		if n := len(s.asked()); n != 4 {
			t.Errorf("Slack answered %d requests, want the 4 not limited", n)
		}
	})
}

// A read writes the thread to the cache as the thread panel's fetch does
// and answers with it, and Slack's cursor; it changes nothing the
// terminal shows for the channel's read state (its last read, its
// unread dot, its mention count). The channel's newest message time
// moves to the newest reply, as a live reply moves it.
func TestPinnedRead_WritesTheThreadAndMarksNothing(t *testing.T) {
	s := newPinnedSlack(t, map[string]string{pinnedRepliesPath: pinnedRepliesBody})
	synctest.Test(t, func(t *testing.T) {
		if err := s.db.UpsertWorkspace(cache.Workspace{ID: "T1", Name: "Acme"}); err != nil {
			t.Fatal(err)
		}
		if err := s.db.UpsertChannel(cache.Channel{ID: "C1", WorkspaceID: "T1", Name: "general", Type: "channel", IsMember: true}); err != nil {
			t.Fatal(err)
		}
		if err := s.db.UpdateChannelReadState("C1", "99.000001", true); err != nil {
			t.Fatal(err)
		}
		if err := s.db.SetChannelMentionCount("C1", 2); err != nil {
			t.Fatal(err)
		}
		before, err := s.db.GetChannelReadState("C1")
		if err != nil {
			t.Fatal(err)
		}
		th, err := s.service().ReadThread(context.Background(), pinnedKeys[0])
		if err != nil {
			t.Fatal(err)
		}
		if th.Root.TS != "100.000001" || th.Root.Text != "root" || len(th.Replies) != 2 ||
			th.Replies[0].Text != "first reply" || th.Replies[1].Text != "second reply" ||
			len(th.Replies[1].Reactions) != 1 || th.LastRead != "100.000002" {
			t.Errorf("read answered %+v", th)
		}
		after, err := s.db.GetChannelReadState("C1")
		if err != nil {
			t.Fatal(err)
		}
		if after.LastReadTS != before.LastReadTS || after.HasUnread != before.HasUnread || after.MentionCount != before.MentionCount {
			t.Errorf("channel read state %+v became %+v", before, after)
		}
		if after.LatestTS != "100.000003" {
			t.Errorf("channel's newest message %q, want the newest reply 100.000003", after.LatestTS)
		}
		if got := s.asked(); len(got) != 1 {
			t.Errorf("Slack was asked %v", got)
		}
	})
}

// A read whose write the cache partly refused still answers the thread,
// with the messages the cache took, and does not move the channel's
// newest message time: the cache is not whole up to the newest reply.
// The refusal is logged (keepFetched). Answered as an error, the read
// failed for a thread Slack had just sent.
func TestPinnedRead_AnswersTheThreadWhenTheCacheRefusedOneMessage(t *testing.T) {
	s := newPinnedSlack(t, map[string]string{pinnedRepliesPath: pinnedRepliesBody})
	raw, err := sql.Open("sqlite", s.path+"?_pragma=busy_timeout(5000)")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := raw.Exec(`
		CREATE TRIGGER refuse_one BEFORE INSERT ON messages WHEN new.ts = '100.000003'
		BEGIN SELECT RAISE(ABORT, 'refused by the test'); END`); err != nil {
		t.Fatal(err)
	}
	raw.Close()
	synctest.Test(t, func(t *testing.T) {
		if err := s.db.UpsertWorkspace(cache.Workspace{ID: "T1", Name: "Acme"}); err != nil {
			t.Fatal(err)
		}
		if err := s.db.UpsertChannel(cache.Channel{ID: "C1", WorkspaceID: "T1", Name: "general", Type: "channel", IsMember: true}); err != nil {
			t.Fatal(err)
		}

		th, err := s.service().ReadThread(context.Background(), pinnedKeys[0])
		if err != nil {
			t.Fatalf("the read answered %v; want the thread, with the messages the cache took", err)
		}
		if th.Root.Text != "root" || len(th.Replies) != 1 || th.Replies[0].Text != "first reply" {
			t.Errorf("read answered %+v; want the root and the first reply", th)
		}
		if state, _ := s.db.GetChannelReadState("C1"); state.LatestTS != "" {
			t.Errorf("channel's newest message %q with the newest reply not in the cache, want none", state.LatestTS)
		}
	})
}

// A mark slk makes while a read is out (or a thread_marked event that
// lands then) is newer than Slack's answer, so the answer's cursor does
// not replace it, and the read answers with the newer cursor. Written
// with UpdateThreadLastRead, as the thread panel's fetch writes it, the
// thread would read unread again.
func TestPinnedRead_AMarkMadeWhileTheReadIsOutKeepsItsCursor(t *testing.T) {
	s := newPinnedSlack(t, map[string]string{pinnedRepliesPath: pinnedRepliesBody})
	synctest.Test(t, func(t *testing.T) {
		k := pinnedKeys[0]
		if err := s.db.UpsertThreadSubscription(k.Team, k.Channel, k.Thread, "100.000001", true); err != nil {
			t.Fatal(err)
		}
		time.Sleep(time.Minute) // the cursor was written well before the read
		s.tr.during = func() {
			if err := s.db.UpdateThreadLastReadIfExists(k.Team, k.Channel, k.Thread, "100.000003"); err != nil {
				t.Error(err)
			}
		}
		th, err := s.service().ReadThread(context.Background(), k)
		if err != nil {
			t.Fatal(err)
		}
		got, _ := s.db.GetThreadLastRead(k.Team, k.Channel, k.Thread)
		if got != "100.000003" || th.LastRead != "100.000003" {
			t.Errorf("cursor %q, read answered %q; want the mark made during the read, 100.000003 (Slack said 100.000002)", got, th.LastRead)
		}
	})
}

// Without a mark during the read, Slack's cursor replaces an older one.
func TestPinnedRead_SlacksCursorReplacesAnOlderOne(t *testing.T) {
	s := newPinnedSlack(t, map[string]string{pinnedRepliesPath: pinnedRepliesBody})
	synctest.Test(t, func(t *testing.T) {
		k := pinnedKeys[0]
		if err := s.db.UpsertThreadSubscription(k.Team, k.Channel, k.Thread, "100.000003", true); err != nil {
			t.Fatal(err)
		}
		time.Sleep(time.Minute) // marked unread elsewhere since: Slack's cursor is older
		th, err := s.service().ReadThread(context.Background(), k)
		if err != nil {
			t.Fatal(err)
		}
		if got, _ := s.db.GetThreadLastRead(k.Team, k.Channel, k.Thread); got != "100.000002" || th.LastRead != "100.000002" {
			t.Errorf("cursor %q, read answered %q; want Slack's 100.000002", got, th.LastRead)
		}
	})
}

// CachedThread reads only the cache: a thread whose root and replies
// are cached comes back whole with its cursor, and a root cached from
// the socket alone (no thread_ts yet) still comes back as the root.
// Slack is asked nothing: the fake has no path to answer.
func TestCachedThread_AsksSlackNothing(t *testing.T) {
	s := newPinnedSlack(t, nil)
	svc := s.service()
	msg := func(ts, threadTS, text string) cache.Message {
		return cache.Message{TS: ts, ChannelID: "C1", WorkspaceID: "T1", UserID: "U2", Text: text, ThreadTS: threadTS}
	}
	if err := s.db.UpsertMessages([]cache.Message{
		msg("100.000001", "100.000001", "root"),
		msg("100.000002", "100.000001", "a reply"),
		msg("200.000001", "", "a root seen on the socket"),
		msg("200.000002", "200.000001", "its reply"),
	}); err != nil {
		t.Fatal(err)
	}
	if err := s.db.UpdateThreadLastRead("T1", "C1", "100.000001", "100.000002"); err != nil {
		t.Fatal(err)
	}
	th, err := svc.CachedThread(pinnedKeys[0])
	if err != nil || th.Root.Text != "root" || len(th.Replies) != 1 || th.Replies[0].Text != "a reply" || th.LastRead != "100.000002" {
		t.Errorf("CachedThread = %+v, %v", th, err)
	}
	th, err = svc.CachedThread(pinned.Key{Team: "T1", Channel: "C1", Thread: "200.000001"})
	if err != nil || th.Root.Text != "a root seen on the socket" || len(th.Replies) != 1 || th.LastRead != "" {
		t.Errorf("CachedThread of a socket root = %+v, %v", th, err)
	}
	th, err = svc.CachedThread(pinned.Key{Team: "T1", Channel: "C1", Thread: "300.000001"})
	if err != nil || th.Root.TS != "" || len(th.Replies) != 0 {
		t.Errorf("CachedThread of an uncached thread = %+v, %v", th, err)
	}
	if got := s.asked(); len(got) != 0 {
		t.Errorf("Slack was asked %v", got)
	}
}

// Member is the workspace's conversations; a workspace slk does not
// know has none.
func TestPinnedThreadService_Member(t *testing.T) {
	s := newPinnedSlack(t, nil)
	s.wctx.MarkConversation("C1")
	svc := s.service()
	if !svc.Member("T1", "C1") || svc.Member("T1", "C9") || svc.Member("T9", "C1") {
		t.Errorf("Member: C1 %v, C9 %v, another workspace %v; want true, false, false",
			svc.Member("T1", "C1"), svc.Member("T1", "C9"), svc.Member("T9", "C1"))
	}
}

// The poll sends nothing while the version stands, one message when it
// moves, and ends with stop: synctest fails the test if its goroutine
// were still waiting when the bubble ends.
func TestPinnedVersionPoll_SendsOnlyAChangeAndStops(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var mu sync.Mutex
		version := int64(4)
		var sent []tea.Msg
		stop := pollPinnedVersion(func() (int64, error) {
			mu.Lock()
			defer mu.Unlock()
			return version, nil
		}, pinnedVersionEvery, func(m tea.Msg) {
			mu.Lock()
			defer mu.Unlock()
			sent = append(sent, m)
		})
		time.Sleep(3*pinnedVersionEvery + time.Millisecond)
		synctest.Wait()
		mu.Lock()
		if len(sent) != 0 {
			t.Errorf("sent %v while the version stood", sent)
		}
		version = 5
		mu.Unlock()
		time.Sleep(3 * pinnedVersionEvery)
		synctest.Wait()
		stop()
		mu.Lock()
		defer mu.Unlock()
		if len(sent) != 1 || sent[0] != (ui.PinnedVersionMsg{Version: 5}) {
			t.Errorf("sent %v, want one PinnedVersionMsg{5}", sent)
		}
	})
}

// Another slk on the same cache file pins a thread, and :agent marks
// one: this slk's poll sees each through the version.
func TestPinnedVersionPoll_SeesAnotherSlksWrites(t *testing.T) {
	dsn := filepath.Join(t.TempDir(), "cache.db")
	mine, err := cache.New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer mine.Close()
	other, err := cache.New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer other.Close()

	got := make(chan tea.Msg, 4)
	stop := pollPinnedVersion(mine.PinnedThreadsVersion, 5*time.Millisecond, func(m tea.Msg) { got <- m })
	defer stop()
	expect := func(v int64) {
		t.Helper()
		select {
		case m := <-got:
			if m != (ui.PinnedVersionMsg{Version: v}) {
				t.Errorf("got %v, want PinnedVersionMsg{%d}", m, v)
			}
		case <-time.After(5 * time.Second):
			t.Fatalf("no PinnedVersionMsg{%d}", v)
		}
	}
	time.Sleep(20 * time.Millisecond) // the poll has read its first version
	if err := other.SavePinnedThread(pinned.Pin{Key: pinnedKeys[0], PinnedAt: time.Unix(1700000000, 0)}); err != nil {
		t.Fatal(err)
	}
	expect(1)
	if err := other.MarkAgentThread("T1", "C2", "200.000001"); err != nil {
		t.Fatal(err)
	}
	expect(2)
}
