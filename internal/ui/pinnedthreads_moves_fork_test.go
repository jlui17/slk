package ui

import (
	"strings"
	"testing"
)

// Another slk unpinned the thread (the unpin reaches this slk from
// the store): its session stops here as it does for this slk's own
// Unpin.
func TestUnpinFromTheStore_StopsTheThreadsSession(t *testing.T) {
	app, fakes, k, _ := followStarted(t)
	svc := app.pinnedThreads.svc.(*fakePinnedService)
	if err := svc.Unpin(k); err != nil {
		t.Fatal(err)
	}
	runPinned(app, reducePinnedOnly(app, PinnedVersionMsg{Version: svc.version}))
	if _, ok := app.pinnedThread(k); ok {
		t.Fatal("still pinned")
	}
	if got := fakes.calls(); !strings.HasSuffix(got, "stop "+sessionKey(k)+"]") {
		t.Errorf("calls %s; want a stop last", got)
	}
}
