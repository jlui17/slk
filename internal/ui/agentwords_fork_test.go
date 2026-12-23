package ui

import (
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// herdr's row and the page's pinned row say a thread's unread replies in
// one word: the pinned sidebar's (internal/pinned/words.go), "N new".
func TestUnreadCount_HerdrSaysWhatThePinnedRowSays(t *testing.T) {
	now := time.Date(2021, 12, 8, 10, 0, 0, 0, time.UTC)
	for _, n := range []int{1, 2, 3} {
		th := pinned.Thread{Pin: pinned.Pin{Key: pinned.Key{Team: "T1", Channel: "C1", Thread: "1.0"}, PinnedAt: now.Add(-time.Hour)}, Facts: pinned.Facts{Unread: n, Checked: true}}
		row := pinned.WordOf(th, now).Text
		if got := unreadStatusMessage(n); got != row {
			t.Errorf("%d unread: herdr says %q, the pinned row %q", n, got, row)
		}
	}
}
