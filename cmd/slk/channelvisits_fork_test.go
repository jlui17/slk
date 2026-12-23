package main

import (
	"database/sql"
	"path/filepath"
	"testing"
	"time"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/sharedmap"
)

// visitingSlk is one slk on the cache file at path: its cache handle,
// its visit writer and its workspace, as main wires them.
func visitingSlk(t *testing.T, path string) (*cache.DB, *channelVisitWriter, *WorkspaceContext) {
	t.Helper()
	db, err := cache.New(path)
	if err != nil {
		t.Fatalf("cache.New: %v", err)
	}
	t.Cleanup(func() { db.Close() })
	return db, newChannelVisitWriter(db), &WorkspaceContext{TeamID: "T1", LastVisitedByChannel: sharedmap.New[string, int64]()}
}

// restoredConversation is the conversation the next launch opens when
// no pane state names one: the newest visit the cache holds, read by a
// slk that starts now.
func restoredConversation(t *testing.T, path string) string {
	t.Helper()
	db, err := cache.New(path)
	if err != nil {
		t.Fatalf("cache.New: %v", err)
	}
	defer db.Close()
	visits, err := db.GetChannelVisits("T1")
	if err != nil {
		t.Fatalf("GetChannelVisits: %v", err)
	}
	return mostRecentlyVisitedChannel(visits)
}

// visitsStored waits until the cache holds n visits.
func visitsStored(t *testing.T, db *cache.DB, n int) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for {
		visits, err := db.GetChannelVisits("T1")
		if err != nil {
			t.Fatalf("GetChannelVisits: %v", err)
		}
		if len(visits) == n {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("the cache holds %d visits after 10 s, want %d", len(visits), n)
		}
		time.Sleep(time.Millisecond)
	}
}

// Two conversations visited one after the other, inside one second: the
// second is the last visited, in the running slk and in the cache the
// next launch reads.
func TestChannelVisits_TheLaterOfTwoVisitsInOneSecondIsTheLastVisited(t *testing.T) {
	const rounds = 20
	wrongNow, wrongNext := 0, 0
	for range rounds {
		path := filepath.Join(t.TempDir(), "cache.db")
		db, w, wctx := visitingSlk(t, path)
		w.Record(wctx, "C0FIRST")
		w.Record(wctx, "C0SECOND")
		visitsStored(t, db, 2)
		if got := mostRecentlyVisitedChannel(wctx.LastVisitedByChannel.Current()); got != "C0SECOND" {
			wrongNow++
		}
		if got := restoredConversation(t, path); got != "C0SECOND" {
			wrongNext++
		}
	}
	if wrongNow > 0 || wrongNext > 0 {
		t.Errorf("C0FIRST then C0SECOND visited inside one second, %d times: the running slk took C0FIRST for the last visited %d times, and the next launch %d times; want 0 and 0", rounds, wrongNow, wrongNext)
	}
}

// Two slks on one cache, each visiting a conversation inside the same
// second: the next launch restores the one visited second.
func TestChannelVisits_TheLaterVisitOfTwoSlksInOneSecondIsTheLastVisited(t *testing.T) {
	const rounds = 20
	wrong := 0
	for range rounds {
		path := filepath.Join(t.TempDir(), "cache.db")
		db, first, firstWS := visitingSlk(t, path)
		_, second, secondWS := visitingSlk(t, path)
		first.Record(firstWS, "C0FIRST")
		visitsStored(t, db, 1)
		second.Record(secondWS, "C0SECOND")
		visitsStored(t, db, 2)
		if got := restoredConversation(t, path); got != "C0SECOND" {
			wrong++
		}
	}
	if wrong > 0 {
		t.Errorf("one slk visited C0FIRST and another C0SECOND inside one second, %d times: the next launch restored C0FIRST %d times, want 0", rounds, wrong)
	}
}

// A quit right after a visit waits for the visit's write: here another
// slk holds the cache's write lock while the conversation is visited
// and slk quits, and the next launch still restores it.
func TestChannelVisits_AQuitWaitsForTheLastVisitsWrite(t *testing.T) {
	path := filepath.Join(t.TempDir(), "cache.db")
	db, w, wctx := visitingSlk(t, path)
	w.Record(wctx, "C0FIRST")
	visitsStored(t, db, 1)

	other, err := sql.Open("sqlite", path+"?_pragma=busy_timeout(5000)")
	if err != nil {
		t.Fatal(err)
	}
	defer other.Close()
	other.SetMaxOpenConns(1)
	if _, err := other.Exec(`BEGIN IMMEDIATE`); err != nil {
		t.Fatal(err)
	}
	w.Record(wctx, "C0SECOND")
	quit := make(chan struct{})
	go func() {
		w.Close()
		close(quit)
	}()
	select {
	case <-quit:
		t.Errorf("slk quit while the write of its last visit waited for another slk's write")
	case <-time.After(300 * time.Millisecond):
	}
	if _, err := other.Exec(`COMMIT`); err != nil {
		t.Fatal(err)
	}
	<-quit
	if got := restoredConversation(t, path); got != "C0SECOND" {
		t.Errorf("C0FIRST then C0SECOND visited, then a quit: at the quit the next launch would restore %q, want C0SECOND", got)
	}
}

// A quit writes one visit, the newest still queued, so under another
// process's write it waits for one write and not for one per visit made
// meanwhile. Three visits are made while another process holds the
// write lock; slk quits, and then the lock is let go.
func TestChannelVisits_AQuitWritesOnlyTheNewestQueuedVisit(t *testing.T) {
	path := filepath.Join(t.TempDir(), "cache.db")
	db, w, wctx := visitingSlk(t, path)

	other, err := sql.Open("sqlite", path+"?_pragma=busy_timeout(5000)")
	if err != nil {
		t.Fatal(err)
	}
	defer other.Close()
	other.SetMaxOpenConns(1)
	if _, err := other.Exec(`BEGIN IMMEDIATE`); err != nil {
		t.Fatal(err)
	}
	w.Record(wctx, "C0FIRST")
	// The writer takes up the first visit's write, which waits.
	time.Sleep(50 * time.Millisecond)
	w.Record(wctx, "C0SECOND")
	w.Record(wctx, "C0THIRD")
	quit := make(chan struct{})
	go func() {
		w.Close()
		close(quit)
	}()
	time.Sleep(100 * time.Millisecond)
	if _, err := other.Exec(`COMMIT`); err != nil {
		t.Fatal(err)
	}
	<-quit

	visits, err := db.GetChannelVisits("T1")
	if err != nil {
		t.Fatalf("GetChannelVisits: %v", err)
	}
	if _, written := visits["C0SECOND"]; written {
		t.Errorf("three visits made under another process's write, then a quit: the quit wrote the second visit too, want only the write under way and the newest (stored %v)", visits)
	}
	if got := mostRecentlyVisitedChannel(visits); got != "C0THIRD" {
		t.Errorf("after the quit the next launch would restore %q, want C0THIRD (stored %v)", got, visits)
	}
}
