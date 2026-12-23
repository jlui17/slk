package main

import (
	"context"
	"database/sql"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/slack/edge"
	"github.com/gammons/slk/internal/ui"
	"github.com/gammons/slk/internal/usernames"
)

// Tests batch misses over 50 ms instead of 200 ms: some twenty of them
// wait out one window each. The Requests a test makes to fill one batch
// come one after another, far inside 50 ms.
func init() { userResolverBatchWindow = 50 * time.Millisecond }

// TestUserResolver_BotsInfoPerWebhookSender is the "bots.info per webhook
// sender" case of upstream's TestUserResolver_RecordsNamesInStore, which
// the fork drops because its resolver fills the name store through the
// UserResolvedMsg (Model.PatchUserName), not a direct write. What still
// holds: two senders of one bot_id get their own users row, and they
// share one bots.info call.
func TestUserResolver_BotsInfoPerWebhookSender(t *testing.T) {
	var hits atomic.Int32
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		hits.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ok":true,"bot":{"id":"B1","name":"webhook","icons":{}}}`))
	}))
	defer srv.Close()
	db := newTestDB(t)
	watch := newResolvedWatch(2, nil)
	r := newUserResolver("T1", newTestClient(t, srv), db, nil, watch.send, nil, nil)
	r.RequestBot("B1", "Alice")
	r.RequestBot("B1", "Bob")
	<-watch.done
	for id, want := range map[string]string{"B1/Alice": "Alice", "B1/Bob": "Bob"} {
		if u, err := db.GetUser(id); err != nil || u.DisplayName != want {
			t.Errorf("users row %s = (%+v, %v); want display name %q", id, u, err, want)
		}
	}
	if _, err := db.GetUser("B1"); err == nil {
		t.Error("users has a B1 row; senders must not share the bot_id")
	}
	if n := hits.Load(); n != 1 {
		t.Errorf("bots.info called %d times for one bot, want 1", n)
	}
}

// TestUserResolved_BeforeTheRowsThatAskedForIt is the regression for an
// author shown by id ("U0BEN") in the conversation for as long as it
// was open, while the thread beside it had the name. The fetch that
// meets an unknown author asks the resolver for the name and goes on
// to write the cache; the resolver answers the App on its own. With
// another connection writing the cache as Slack answers, the fetch's
// writes wait and the name reaches the App first (20 of 20 fetches; 0
// of 20 on a quiet cache), where it patched the rows the panes held,
// which were not these. The App gets here what slk's own fetch and
// resolver send, in the order they sent it.
func TestUserResolved_BeforeTheRowsThatAskedForIt(t *testing.T) {
	path := filepath.Join(t.TempDir(), "cache.db")
	db, err := cache.New(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := db.UpsertWorkspace(cache.Workspace{ID: "T1", Name: "T"}); err != nil {
		t.Fatal(err)
	}
	if err := db.UpsertChannel(cache.Channel{ID: "C1", WorkspaceID: "T1", Name: "general", Type: "channel"}); err != nil {
		t.Fatal(err)
	}
	raw, err := sql.Open("sqlite", path+"?_pragma=busy_timeout(5000)")
	if err != nil {
		t.Fatal(err)
	}
	defer raw.Close()
	writer, err := raw.Conn(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer writer.Close()
	written := make(chan error, 1)
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if strings.HasSuffix(r.URL.Path, "auth.test") {
			_, _ = w.Write([]byte(`{"ok":true,"team_id":"T1","user_id":"USELF"}`))
			return
		}
		// The other writer takes the cache as Slack answers and keeps
		// it while the fetch writes what Slack sent.
		if _, err := writer.ExecContext(context.Background(), `BEGIN IMMEDIATE`); err != nil {
			t.Errorf("the other writer's begin: %v", err)
		}
		time.AfterFunc(150*time.Millisecond, func() {
			_, err := writer.ExecContext(context.Background(), `COMMIT`)
			written <- err
		})
		_, _ = w.Write([]byte(`{"ok":true,"messages":[
			{"type":"message","user":"U0BEN","ts":"1700000001.000100","text":"The kiosk screens arrive on Thursday."}]}`))
	}))
	defer srv.Close()
	client := newTestClient(t, srv)
	if err := client.Connect(context.Background()); err != nil {
		t.Fatal(err)
	}

	var mu sync.Mutex
	var sent []tea.Msg
	resolved := make(chan struct{}, 1)
	send := func(msg tea.Msg) {
		mu.Lock()
		sent = append(sent, msg)
		mu.Unlock()
		if _, ok := msg.(ui.UserResolvedMsg); ok {
			resolved <- struct{}{}
		}
	}
	names := usernames.NewStore()
	resolver := newUserResolver("T1", client, db, nil, send,
		&fakeBatcher{res: []edge.User{edgeUserRecord("U0BEN", "ben", "ben", "", "T1", 1, false)}}, nil)
	router := newWorkspaceRouter()
	wctx := &WorkspaceContext{TeamID: "T1", UserNames: names, UserResolver: resolver}
	router.Add(wctx)
	router.Set(wctx)

	rows := fetchChannelMessages(client, "C1", db, names, "15:04", nil, router)
	send(ui.MessagesLoadedMsg{ChannelID: "C1", Messages: rows})
	select {
	case <-resolved:
	case <-time.After(5 * time.Second):
		t.Fatal("the author never resolved")
	}
	if err := <-written; err != nil {
		t.Fatalf("the other writer's commit: %v", err)
	}

	app := ui.NewApp()
	app.Update(tea.WindowSizeMsg{Width: 120, Height: 30})
	app.Update(ui.WorkspaceSwitchedMsg{TeamID: "T1", UserNames: usernames.NewStore()})
	app.Update(ui.ChannelSelectedMsg{ID: "C1", Name: "general", Type: "channel"})
	mu.Lock()
	defer mu.Unlock()
	order := ""
	for _, msg := range sent {
		switch msg.(type) {
		case ui.UserResolvedMsg:
			order += " the name,"
		case ui.MessagesLoadedMsg:
			order += " the rows,"
		}
		app.Update(msg)
	}
	screen := ansi.Strip(app.View().Content)
	if !strings.Contains(screen, "The kiosk screens arrive on Thursday.") {
		t.Fatalf("the message is not on screen:\n%s", screen)
	}
	if strings.Contains(screen, "U0BEN") || !strings.Contains(screen, "ben") {
		t.Errorf("the App got%s and shows the author by id:\n%s", strings.TrimSuffix(order, ","), screen)
	}
}
