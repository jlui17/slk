package main

import (
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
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
