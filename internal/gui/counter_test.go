package gui

import (
	"net/http"
	"strings"
	"testing"
)

// An action carries the page's place counter to slk on both doors: an
// action's body names it as "place", as a commit does, an upload's query
// as place.process and place.n. One the page left out arrives as the
// zero counter, which is never slk's (its process id is never ""), so
// slk refuses it as it refuses an old one.
func TestActionsCarryThePagesCounter(t *testing.T) {
	_, srv := serveTest(t, nil)
	body := strings.Replace(replyBody, `"id":"p1",`, `"id":"p1","place":{"process":"9f3c1a7be2d40c58","n":4},`, 1)
	if code, text := write(t, srv, body, nil); code != http.StatusAccepted {
		t.Fatalf("write: %d %q", code, text)
	}
	if code, text := upload(t, srv, uploadQuery+"&place.process=9f3c1a7be2d40c58&place.n=4", strings.NewReader("a,b\n"), nil); code != http.StatusAccepted {
		t.Fatalf("upload: %d %q", code, text)
	}
	if code, text := write(t, srv, replyBody, nil); code != http.StatusAccepted {
		t.Fatalf("write without a counter: %d %q", code, text)
	}
	if code, _ := upload(t, srv, uploadQuery+"&place.process=9f3c1a7be2d40c58&place.n=x", strings.NewReader("a,b\n"), nil); code != http.StatusBadRequest {
		t.Errorf("upload with a counter that is not a number: %d, want 400", code)
	}
	if code, _ := write(t, srv, strings.Replace(replyBody, `"id":"p1",`, `"id":"p1","place":{"process":"9f3c1a7be2d40c58","n":"x"},`, 1), nil); code != http.StatusBadRequest {
		t.Errorf("write with a counter that is not a number: %d, want 400", code)
	}
	got := queued(srv)
	want := []PlaceCounter{{Process: "9f3c1a7be2d40c58", N: 4}, {Process: "9f3c1a7be2d40c58", N: 4}, {}}
	if len(got) != len(want) {
		t.Fatalf("queued %d actions, want %d", len(got), len(want))
	}
	for i, act := range got {
		if act.PlaceCounter != want[i] {
			t.Errorf("action %d (%s) carries %+v, want %+v", i, act.Type, act.PlaceCounter, want[i])
		}
	}
	if (PlaceCounter{}) == PlaceCounterAt(0) {
		t.Error("the zero counter is slk's counter at 0")
	}
}
