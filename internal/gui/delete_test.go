package gui

import (
	"net/http"
	"reflect"
	"strings"
	"testing"
)

// The page's delete arrives with the message it names.
func TestDeleteActionIsQueued(t *testing.T) {
	_, srv := serveTest(t, nil)
	body := `{"type":"delete","id":"d1","team":"T1","channel":"C1","thread":"1.0","message":"3.0"}`
	if code, text := write(t, srv, body, nil); code != http.StatusAccepted {
		t.Fatalf("%d %q", code, text)
	}
	want := Action{Type: ActionDelete, ID: "d1", Target: Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", MessageTS: "3.0"}, Args: &Delete{}}
	if got := queued(srv); len(got) != 1 || !reflect.DeepEqual(got[0], want) {
		t.Errorf("queued %+v, want %+v", got, want)
	}
}

// The gone part says the thread was deleted, or nothing.
func TestGonePart(t *testing.T) {
	store, srv := serveTest(t, nil)
	store.SetGone(true)
	if _, body := get(t, srv.URL()+"part/gone"); !strings.Contains(body, "This thread was deleted.") {
		t.Errorf("gone: %q", body)
	}
	store.SetGone(false)
	if _, body := get(t, srv.URL()+"part/gone"); body != `<div></div>` {
		t.Errorf("not gone: %q", body)
	}
}
