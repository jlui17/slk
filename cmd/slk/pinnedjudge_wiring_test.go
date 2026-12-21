package main

import (
	"errors"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/tablabel"
)

// Invented content only: the bike shop's kiosk thread. The judge is a
// fake: nothing here calls a model.

var judgedThread = pinned.Key{Team: "T1", Channel: "C1", Thread: "100.000001"}

// slksOnOneCache is n slks' handles on one cache file, the thread pinned.
func slksOnOneCache(t *testing.T, n int) []*cache.DB {
	t.Helper()
	path := filepath.Join(t.TempDir(), "cache.db")
	dbs := make([]*cache.DB, n)
	for i := range dbs {
		db, err := cache.New(path)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { db.Close() })
		dbs[i] = db
	}
	if err := dbs[0].SavePinnedThread(pinned.Pin{Key: judgedThread, PinnedAt: time.Unix(1700000000, 0)}); err != nil {
		t.Fatal(err)
	}
	return dbs
}

// noClaims is the judge as it was before the claim: no slk asked the
// store, so each asked the model.
type noClaims struct{}

func (noClaims) ClaimPinnedThreadVerdict(pinned.Key, string, time.Time, time.Duration) (cache.PinnedVerdictClaim, error) {
	return cache.PinnedVerdictClaim{}, nil
}
func (noClaims) ReleasePinnedThreadVerdict(pinned.Key, string) error { return nil }

// judgeAcross has every slk ask for the verdict on one new message of the
// pinned thread at once, each saving the verdict it gets to the pin as
// slk does (notePinnedVerdict), and answers how many model calls that
// made and what each slk got.
func judgeAcross(t *testing.T, dbs []*cache.DB, claimsOf func(*cache.DB) verdictClaims) (calls int64, got []tablabel.Verdict) {
	t.Helper()
	var n atomic.Int64
	ask := func() (tablabel.Verdict, error) {
		n.Add(1)
		time.Sleep(30 * time.Millisecond) // the model takes a while
		return tablabel.VerdictBlocked, nil
	}
	got = make([]tablabel.Verdict, len(dbs))
	var wg sync.WaitGroup
	for i, db := range dbs {
		wg.Go(func() {
			v, err := askVerdictOnce(claimsOf(db), judgedThread, "m1", 5*time.Millisecond, ask)
			if err != nil {
				t.Error(err)
				return
			}
			got[i] = v
			pin := pinned.Pin{Key: judgedThread, PinnedAt: time.Unix(1700000000, 0), VerdictKey: "m1", VerdictState: pinned.AgentState(v)}
			if err := db.SavePinnedThread(pin); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	return n.Load(), got
}

// A new message in a pinned thread costs one model call across a dozen
// slks in herdr and slk gui on one cache, where each slk asked before;
// every slk gets the verdict.
func TestAskVerdictOnce_OneCallAcrossTheSlksOnACache(t *testing.T) {
	const slks = 13 // a dozen in herdr panes, and slk gui
	for _, c := range []struct {
		name     string
		claimsOf func(*cache.DB) verdictClaims
		want     int64
	}{
		{"before: no claim", func(*cache.DB) verdictClaims { return noClaims{} }, slks},
		{"the store's claim", func(db *cache.DB) verdictClaims { return db }, 1},
	} {
		calls, got := judgeAcross(t, slksOnOneCache(t, slks), c.claimsOf)
		if calls != c.want {
			t.Errorf("%s: %d model calls, want %d", c.name, calls, c.want)
		}
		for i, v := range got {
			if v != tablabel.VerdictBlocked {
				t.Errorf("%s: slk %d got %q", c.name, i, v)
			}
		}
	}
}

// One slk alone, as in one herdr pane, makes the calls it made before
// the claim: one per message of a pinned thread, one per message of a
// thread that is not pinned (the pane's own), and after a failure the
// loop's second ask goes out at once.
func TestAskVerdictOnce_OneSlkAsksAsBefore(t *testing.T) {
	db := slksOnOneCache(t, 1)[0]
	calls := 0
	fail := true
	ask := func() (tablabel.Verdict, error) {
		calls++
		if fail {
			fail = false
			return "", errors.New("the model timed out")
		}
		return tablabel.VerdictWorking, nil
	}
	notPinned := pinned.Key{Team: "T1", Channel: "C1", Thread: "200.000001"}
	if v, err := askVerdictOnce(db, notPinned, "m1", time.Millisecond, func() (tablabel.Verdict, error) { calls++; return tablabel.VerdictIdle, nil }); err != nil || v != tablabel.VerdictIdle || calls != 1 {
		t.Fatalf("a thread not pinned: %q %v after %d calls; want idle after 1", v, err, calls)
	}
	calls = 0
	if _, err := askVerdictOnce(db, judgedThread, "m2", time.Millisecond, ask); err == nil {
		t.Fatal("the failed request answered no error")
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		if v, err := askVerdictOnce(db, judgedThread, "m2", time.Millisecond, ask); err != nil || v != tablabel.VerdictWorking {
			t.Errorf("the second ask: %q %v", v, err)
		}
	}()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("the second ask after a failure waited on the failed request's claim")
	}
	if calls != 2 {
		t.Errorf("%d model calls for a failure and its second ask, want 2", calls)
	}
}

var _ verdictJudge = (*tablabel.Client)(nil)
