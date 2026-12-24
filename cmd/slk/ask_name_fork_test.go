package main

import (
	"fmt"
	"maps"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/slack/edge"
	"github.com/gammons/slk/internal/ui"
)

// The UI asks for the name of someone it shows no message of (a hidden
// person in the list of hidden people). The question goes through the
// resolver a message's author goes through, once, and the answer
// reaches the UI as that person's name. Someone slk has a name for
// costs nothing.
func TestAskNameAsksSlackForAPerson(t *testing.T) {
	db := newTestDB(t)
	if err := db.UpsertUser(cache.User{ID: "U0ANA", WorkspaceID: "T1", Name: "ana", DisplayName: "Ana"}); err != nil {
		t.Fatal(err)
	}
	batcher := &fakeBatcher{res: []edge.User{edgeUserRecord("U0DANA", "dana", "Dana Ito", "", "T1", 1, false)}}
	watch := newResolvedWatch(1, func(u ui.UserResolvedMsg) bool { return u.UserID == "U0DANA" && u.DisplayName == "Dana Ito" })
	r := newUserResolver("T1", nil, db, nil, watch.send, batcher, nil)

	askName(r, "U0DANA")
	askName(r, "U0ANA")
	askName(r, "U0DANA")
	select {
	case <-watch.done:
	case <-time.After(5 * time.Second):
		t.Fatalf("the UI was not told Dana's name; slk asked Slack for %v", batcher.calls())
	}
	var asked [][]string
	for _, c := range batcher.calls() {
		asked = append(asked, slices.Sorted(maps.Keys(c)))
	}
	if len(asked) != 1 || !slices.Equal(asked[0], []string{"U0DANA"}) {
		t.Errorf("slk asked Slack for %v, want one question, for U0DANA alone", asked)
	}
}

// Many people asked for at once (the thirty reactors of a message, in
// who reacted) go to Slack in the resolver's batch, one request for
// them all, however often each is asked for.
func TestAskNameSendsManyPeopleInOneBatch(t *testing.T) {
	var people []edge.User
	var ids []string
	for i := range 30 {
		id := fmt.Sprintf("U0GUEST%02d", i+1)
		ids = append(ids, id)
		people = append(people, edgeUserRecord(id, fmt.Sprintf("guest%d", i+1), fmt.Sprintf("Guest %d", i+1), "", "T1", 1, false))
	}
	batcher := &fakeBatcher{res: people}
	watch := newResolvedWatch(30, func(u ui.UserResolvedMsg) bool { return strings.HasPrefix(u.UserID, "U0GUEST") })
	r := newUserResolver("T1", nil, newTestDB(t), nil, watch.send, batcher, nil)

	for range 2 {
		for _, id := range ids {
			askName(r, id)
		}
	}
	select {
	case <-watch.done:
	case <-time.After(5 * time.Second):
		t.Fatalf("the UI was not told the thirty names; slk asked Slack for %v", batcher.calls())
	}
	calls := batcher.calls()
	if len(calls) != 1 || !slices.Equal(slices.Sorted(maps.Keys(calls[0])), ids) {
		t.Errorf("slk asked Slack %d times, for %v; want one question, for the thirty", len(calls), calls)
	}
}

// A hidden bot is listed by its bot id and the name it posted under;
// it is asked for as a bot's message is, through bots.info, and never
// through users.info.
func TestAskNameAsksSlackForABot(t *testing.T) {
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
	batcher := &fakeBatcher{}
	watch := newResolvedWatch(1, func(u ui.UserResolvedMsg) bool { return u.UserID == "B1/Dockhand" && u.DisplayName == "Dockhand" })
	r := newUserResolver("T1", newTestClient(t, srv), newTestDB(t), nil, watch.send, batcher, nil)

	askName(r, "B1/Dockhand")
	select {
	case <-watch.done:
	case <-time.After(5 * time.Second):
		t.Fatal("the UI was not told the bot's name")
	}
	if n := bots.Load(); n != 1 || len(batcher.calls()) != 0 {
		t.Errorf("bots.info was asked %d times and users were asked for %v; want one bots.info and no user", n, batcher.calls())
	}
}
