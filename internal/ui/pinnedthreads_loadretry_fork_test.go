package ui

import (
	"errors"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/pinned"
)

// Invented content only: the bike shop's workspace.

// A first read of the pins that fails is not silent and not for good:
// the terminal says so once, the page's sidebar says so on its status
// line while it lasts, Pin is refused for that reason (not "another
// workspace"), and slk reads again on its own; once a read works, the
// pins show and the line goes.
func TestPinnedThreads_AFailedFirstLoadSaysSoAndTriesAgain(t *testing.T) {
	svc := newFakePinned()
	k := personPin(svc, 300, "who has the van keys?")
	a, _, _ := pageApp(t, nil)
	now := pinClock
	a.SetNowFunc(func() time.Time { return now })
	a.channelNames = map[string]string{"C1": "kiosk-app"}
	a.currentUserID = "USELF"
	ticks := &pinTicks{}
	a.pinnedThreads.after = func(d time.Duration, fn func(time.Time) tea.Msg) tea.Cmd {
		ticks.at = append(ticks.at, now.Add(d))
		ticks.fn = append(ticks.fn, fn)
		return nil
	}
	a.SetPinnedThreadService(svc)

	failed := reducePinnedOnly(a, PinnedThreadsLoadedMsg{Team: "T1", Err: errors.New("database is locked")})
	if toast := a.statusbar.Toast(); !strings.Contains(toast, "could not read the pinned threads") {
		t.Errorf("the terminal says %q of the failed read", toast)
	}
	runPinned(a, failed)
	a.Update(threadPageNoopMsg{})
	html, _ := pinnedHTML(a)
	if !strings.Contains(html, `class="pn-conn"`) || !strings.Contains(html, "could not read the pinned threads") || !strings.Contains(html, "database is locked") {
		t.Errorf("the page's sidebar does not say the read failed:\n%s", html)
	}
	if _, _, err := a.pinnedMove(pinned.MovePin, pinKey("1638950000.000100"), ""); err == nil || !strings.Contains(pinnedRefusal(err), "could not read the pinned threads") {
		t.Errorf("Pin while the pins could not be read: %v; want the failed read named", err)
	}

	if len(ticks.fn) == 0 {
		t.Fatal("slk armed no second read of the pins")
	}
	fire := ticks.fn
	ticks.at, ticks.fn = nil, nil
	for _, fn := range fire {
		runPinned(a, reducePinnedOnly(a, fn(now)))
	}
	a.Update(threadPageNoopMsg{})
	if _, ok := a.pinnedThread(k); !ok {
		t.Fatal("the second read did not load the pins")
	}
	if html, _ := pinnedHTML(a); strings.Contains(html, "could not read the pinned threads") || !strings.Contains(html, `data-key="C1/`+k.Thread+`"`) {
		t.Errorf("after the second read the sidebar is:\n%s", html)
	}
}
