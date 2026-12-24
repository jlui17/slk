package main

import (
	"maps"
	"net/http"
	"net/http/httptest"
	"slices"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/slack/edge"
	"github.com/gammons/slk/internal/ui"
)

// A page of the Threads view names people slk may have met in no
// conversation it showed: who started each thread and who replied last.
// Loading the page asks Slack for those slk has no name for, once each,
// by the resolver a message's author goes through, and the answer
// reaches the UI as the name of that person. Someone slk has a name for
// costs nothing, and neither does the same page loaded again.
func TestThreadsPageAsksSlackForThePeopleItNames(t *testing.T) {
	db := newTestDB(t)
	if err := db.UpsertUser(cache.User{ID: "U0ANA", WorkspaceID: "T1", Name: "ana", DisplayName: "Ana"}); err != nil {
		t.Fatal(err)
	}
	batcher := &fakeBatcher{res: []edge.User{edgeUserRecord("U0DANA", "dana", "Dana Ito", "", "T1", 1, false)}}
	watch := newResolvedWatch(1, func(u ui.UserResolvedMsg) bool { return u.UserID == "U0DANA" && u.DisplayName == "Dana Ito" })
	r := newUserResolver("T1", nil, db, nil, watch.send, batcher, nil)
	page := ui.ThreadsListLoadedMsg{TeamID: "T1", Summaries: []core.ThreadSummary{
		{ChannelID: "C0DOCK", ThreadTS: "1.0", ParentUserID: "U0DANA", LastReplyBy: "U0ANA"},
		{ChannelID: "C0DOCK", ThreadTS: "2.0", ParentUserID: "U0ANA", LastReplyBy: "U0DANA"},
	}}

	if got := askThreadsPagePeople(r, page); len(got.Summaries) != 2 || got.TeamID != "T1" {
		t.Fatalf("the page came back changed: %+v", got)
	}
	select {
	case <-watch.done:
	case <-time.After(5 * time.Second):
		t.Fatalf("the UI was not told Dana's name; slk asked Slack for %v", batcher.calls())
	}
	asked := func() [][]string {
		var out [][]string
		for _, c := range batcher.calls() {
			out = append(out, slices.Sorted(maps.Keys(c)))
		}
		return out
	}
	if got := asked(); len(got) != 1 || !slices.Equal(got[0], []string{"U0DANA"}) {
		t.Errorf("slk asked Slack for %v, want one question, for U0DANA alone", got)
	}

	askThreadsPagePeople(r, page)
	time.Sleep(3 * userResolverBatchWindow)
	if got := asked(); len(got) != 1 {
		t.Errorf("the same page loaded again asked Slack for %v, want nothing more", got[1:])
	}
}

// A thread a bot started names it by its bot id and the name it posted
// under; that author is asked for as a bot's message is, through
// bots.info, and never through users.info.
func TestThreadsPageAsksSlackForABotThatStartedAThread(t *testing.T) {
	var bots atomic.Int32
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.URL.Path != "/api/bots.info" {
			t.Errorf("slk asked Slack %s, want bots.info alone", req.URL.Path)
		}
		bots.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ok":true,"bot":{"id":"B1","name":"webhook","icons":{}}}`))
	}))
	defer srv.Close()
	db := newTestDB(t)
	batcher := &fakeBatcher{}
	watch := newResolvedWatch(1, func(u ui.UserResolvedMsg) bool { return u.UserID == "B1/Dockhand" && u.DisplayName == "Dockhand" })
	r := newUserResolver("T1", newTestClient(t, srv), db, nil, watch.send, batcher, nil)

	askThreadsPagePeople(r, ui.ThreadsListLoadedMsg{TeamID: "T1", Summaries: []core.ThreadSummary{
		{ChannelID: "C0DOCK", ThreadTS: "1.0", ParentUserID: "B1/Dockhand"},
	}})
	select {
	case <-watch.done:
	case <-time.After(5 * time.Second):
		t.Fatal("the UI was not told the bot's name")
	}
	if n := bots.Load(); n != 1 || len(batcher.calls()) != 0 {
		t.Errorf("bots.info was asked %d times and users were asked for %v; want one bots.info and no user", n, batcher.calls())
	}
}
