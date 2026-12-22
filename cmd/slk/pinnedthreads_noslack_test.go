package main

import (
	"context"
	"errors"
	"testing"
	"testing/synctest"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// A thread with no Slack thread (docs/fork.md, "A thread with no Slack
// thread") is kept through the service every pinned thread is kept
// through: made, listed with his first prompt, settled, grouped, renamed
// and removed. Neither of the service's reads takes its key: each refuses
// it before the cache or Slack is asked, where the same service reads
// the Slack thread beside it. newFakeSlack fails the test on any path it
// was not given.
func TestPinnedService_AThreadWithNoSlackThreadIsKeptAndNeverRead(t *testing.T) {
	s := newPinnedSlack(t, map[string]string{pinnedRepliesPath: pinnedRepliesBody})
	synctest.Test(t, func(t *testing.T) {
		svc := s.service()
		k := pinned.Key{Team: "T1", Thread: "t-k3m9x2p7q1bz"}
		at := time.Unix(1638957600, 0)
		must := func(what string, err error) {
			t.Helper()
			if err != nil {
				t.Fatalf("%s: %v", what, err)
			}
		}
		listed := func() pinned.Pin {
			t.Helper()
			pins, err := svc.Pins("T1")
			must("the pins", err)
			if len(pins) != 1 {
				t.Fatalf("%d pins listed; want the one thread", len(pins))
			}
			return pins[0]
		}
		must("making it", svc.SavePin(pinned.Pin{Key: k, PinnedAt: at, FirstPrompt: "tidy the label printer's driver"}))
		must("settling it", svc.SavePin(pinned.Pin{Key: k, PinnedAt: at, SettledAt: at.Add(time.Minute)}))
		must("its group", svc.NewThreadGroup(k, "Printers"))
		must("its title", svc.SaveTypedTitle(k, "Printer driver"))
		got := listed()
		if got.Key != k || !got.SettledAt.Equal(at.Add(time.Minute)) || got.ThreadGroup == 0 || got.TypedTitle != "Printer driver" || got.FirstPrompt != "tidy the label printer's driver" {
			t.Errorf("listed as %+v", got)
		}
		if groups, err := svc.ThreadGroups("T1"); err != nil || len(groups) != 1 || groups[0].ID != got.ThreadGroup {
			t.Errorf("the groups %+v, %v; want the one it is in", groups, err)
		}

		if _, err := svc.ReadThread(context.Background(), k); !errors.Is(err, errNoSlackThread) {
			t.Errorf("ReadThread: %v; want %v", err, errNoSlackThread)
		}
		if _, err := svc.CachedThread(k); !errors.Is(err, errNoSlackThread) {
			t.Errorf("CachedThread: %v; want %v", err, errNoSlackThread)
		}
		if asked := s.asked(); len(asked) != 0 {
			t.Errorf("Slack was asked %v", asked)
		}
		if _, err := svc.ReadThread(context.Background(), pinnedKeys[0]); err != nil {
			t.Fatalf("reading the Slack thread: %v", err)
		}
		if asked := s.asked(); len(asked) != 1 || asked[0] != pinnedRepliesPath+" C1 100.000001" {
			t.Errorf("for the Slack thread, Slack was asked %v", asked)
		}

		must("removing it", svc.Unpin(k))
		if pins, err := svc.Pins("T1"); err != nil || len(pins) != 0 {
			t.Errorf("after its removal the pins are %+v, %v", pins, err)
		}
	})
}
