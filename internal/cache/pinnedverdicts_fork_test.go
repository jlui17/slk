package cache

import (
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// Invented content only: the bike shop's kiosk threads.

// One claim per message among the slks sharing the cache: the first
// wins, the next loses until the claim is let go or goes stale; once the
// verdict is stored nobody claims and each reads it; another message is
// a new claim; a thread that is not pinned is not the store's to claim.
// No claim moves the version.
func TestPinnedThreadVerdicts_OneClaimPerMessage(t *testing.T) {
	path := oldMarksDB(t)
	a, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { a.Close() })
	b, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { b.Close() })
	k := pinned.Key{Team: "T1", Channel: "C1", Thread: "100.000001"}
	pin := pinned.Pin{Key: k, PinnedAt: time.Unix(1700000000, 0)}
	if err := a.SavePinnedThread(pin); err != nil {
		t.Fatal(err)
	}
	v := pinnedVersion(t, a)
	now := time.Unix(1700000100, 0)
	const stale = 40 * time.Second
	claim := func(db *DB, key string, at time.Time, want PinnedVerdictClaim) {
		t.Helper()
		got, err := db.ClaimPinnedThreadVerdict(k, key, at, stale)
		if err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Errorf("claim of %s at %s: %+v, want %+v", key, at.Sub(now), got, want)
		}
	}
	waits := PinnedVerdictClaim{Pinned: true}
	claim(a, "m1", now, PinnedVerdictClaim{Pinned: true, Claimed: true})
	claim(b, "m1", now, waits)
	claim(b, "m1", now.Add(stale-time.Second), waits)
	claim(b, "m1", now.Add(stale), PinnedVerdictClaim{Pinned: true, Claimed: true})
	if err := b.ReleasePinnedThreadVerdict(k, "m1"); err != nil {
		t.Fatal(err)
	}
	claim(a, "m1", now.Add(stale), PinnedVerdictClaim{Pinned: true, Claimed: true})

	pin.VerdictKey, pin.VerdictState = "m1", pinned.AgentBlocked
	if err := a.SavePinnedThread(pin); err != nil {
		t.Fatal(err)
	}
	v++ // the verdict's save
	claim(b, "m1", now.Add(2*stale), PinnedVerdictClaim{Pinned: true, Verdict: string(pinned.AgentBlocked)})
	claim(b, "m2", now.Add(2*stale), PinnedVerdictClaim{Pinned: true, Claimed: true})
	claim(a, "m2", now.Add(2*stale), waits)

	other := pinned.Key{Team: "T1", Channel: "C1", Thread: "200.000001"}
	if got, err := a.ClaimPinnedThreadVerdict(other, "m1", now, stale); err != nil || got != (PinnedVerdictClaim{}) {
		t.Errorf("a thread that is not pinned: %+v, %v; want nothing", got, err)
	}
	if got := pinnedVersion(t, b); got != v {
		t.Errorf("claims moved the version to %d, want %d", got, v)
	}
}
