package gui

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"
)

// batchedStore is a store a page reads, batched as slk's feeder has it.
func batchedStore() *Store {
	s := NewStore()
	s.join()
	s.Batch()
	return s
}

func partNames(c Commit) []string {
	var out []string
	for name := range c.Parts {
		out = append(out, name)
	}
	slices.Sort(out)
	return out
}

// What one update changes is one commit: until Commit, nothing of it can
// be read and nothing wakes; at Commit, the version moves once, the
// stream wakes once, and the commit holds every part the update changed.
func TestCommitHoldsAWholeUpdate(t *testing.T) {
	s := batchedStore()
	changed := s.Changed()
	s.SetThread(testThread())
	s.SetToasts([]Toast{{ID: 1, Text: "Copied the text"}})
	s.SetLinks(Links{Domains: []string{"acme"}})
	select {
	case <-changed:
		t.Error("the stream woke before the commit")
	default:
	}
	if cs, snapshot := s.Commits(0, true); snapshot || len(cs) != 0 {
		t.Errorf("before the commit a fetch got %d commits (snapshot %v)", len(cs), snapshot)
	}
	if _, _, ok := s.Part("head"); ok {
		t.Error("before the commit the head part can be read")
	}
	s.Commit("p1", time.Time{}, 0, 1)
	select {
	case <-changed:
	default:
		t.Fatal("the commit did not wake the stream")
	}
	cs, _ := s.Commits(0, true)
	if len(cs) != 1 || s.Version() != 1 {
		t.Fatalf("one update made %d commits, version %d", len(cs), s.Version())
	}
	c := cs[0]
	if want := []string{"head", "links", "thread", "toasts"}; !slices.Equal(partNames(c), want) || c.By != "p1" || c.Before != PlaceCounterAt(0) || c.Place != PlaceCounterAt(1) {
		t.Errorf("commit %+v, parts %v, want %v by p1 from place 0 to 1", c, partNames(c), want)
	}
	if html, _, _ := s.Part("thread"); html != c.Parts["thread"] {
		t.Error("the commit's thread is not the part's")
	}
}

// Two updates between two fetches come back as two commits, in order,
// each with its own author and place, and only the parts it changed. A
// commit that moves the place and changes no part is still a commit, and
// one that changes neither is none.
func TestCommitsComeInOrderWithTheirAuthors(t *testing.T) {
	s := batchedStore()
	s.SetThread(testThread())
	s.Commit("", time.Time{}, 0, 0)
	v := s.Version()
	th := testThread()
	th.Replies = append(th.Replies, th.Replies[0])
	th.Replies[len(th.Replies)-1].TS, th.Replies[len(th.Replies)-1].Text = "9.0", "one more"
	s.SetThread(th)
	s.Commit("p7", time.Time{}, 0, 1)
	s.SetToasts([]Toast{{ID: 1, Text: "Switched"}})
	s.Commit(Terminal, time.Now(), 1, 2)
	s.Commit("", time.Time{}, 2, 3) // the place alone
	s.Commit("p8", time.Time{}, 3, 3)
	cs, snapshot := s.Commits(v, true)
	var got []string
	for _, c := range cs {
		key := "no key"
		if !c.keyAt.IsZero() {
			key = "key"
		}
		if c.Age != nil {
			key += " with an age" // only the handler writes it
		}
		got = append(got, fmt.Sprintf("%d %q %s %d-%d %v", c.Version, c.By, key, c.Before.N, c.Place.N, partNames(c)))
	}
	want := []string{`2 "p7" no key 0-1 [head thread]`, `3 "terminal" key 1-2 [toasts]`, `4 "" no key 2-3 []`}
	if snapshot || !slices.Equal(got, want) {
		t.Errorf("commits since %d (snapshot %v):\n  got  %q\n  want %q", v, snapshot, got, want)
	}
	if cs, _ := s.Commits(s.Version(), true); len(cs) != 0 {
		t.Errorf("a page at the last version got %d commits", len(cs))
	}
}

// A page the log does not reach back to, with no version, or with a
// version slk never made, gets one snapshot of every part with no
// author; so does one that kept a version across the last reader
// leaving, as the parts were emptied then.
func TestCommitsGiveASnapshotToAPageTooFarBehind(t *testing.T) {
	s := batchedStore()
	s.SetThread(testThread())
	s.SetLinks(Links{Domains: []string{"acme"}})
	s.Commit("p1", time.Time{}, 0, 1)
	for i := range commitsKept {
		s.SetToasts([]Toast{{ID: uint64(i), Text: fmt.Sprint("toast ", i)}})
		s.Commit("p2", time.Time{}, 1, 2)
	}
	last := s.Version()
	check := func(name string, since uint64, has bool) {
		t.Helper()
		cs, snapshot := s.Commits(since, has)
		if !snapshot || len(cs) != 1 {
			t.Fatalf("%s: snapshot %v, %d commits", name, snapshot, len(cs))
		}
		c := cs[0]
		if want := []string{"head", "links", "thread", "toasts"}; c.By != "" || c.Age != nil || c.Version != s.Version() || c.Before != PlaceCounterAt(2) || c.Place != PlaceCounterAt(2) || !slices.Equal(partNames(c), want) {
			t.Errorf("%s: snapshot %d by %q from place %d to %d with %v, want %d by \"\" from place 2 to 2 with %v", name, c.Version, c.By, c.Before.N, c.Place.N, partNames(c), s.Version(), want)
		}
	}
	check("a page at version 0, a commit further back than the log", 0, true)
	if cs, snapshot := s.Commits(last-commitsKept, true); snapshot || len(cs) != commitsKept {
		t.Errorf("a page as far behind as the log reaches got %d commits (snapshot %v)", len(cs), snapshot)
	}
	check("a page with no version", 0, false)
	check("a page ahead of slk", last+1, true)
	s.leave()
	s.join()
	s.SetThread(testThread())
	s.SetLinks(Links{Domains: []string{"acme"}})
	s.Commit("", time.Time{}, 2, 2)
	check("a page that kept its version while no page read", last, true)
}

// The fetch serves the commits as JSON, the parts' HTML as it is.
func TestServerServesCommits(t *testing.T) {
	store, srv := serveTest(t, nil)
	store.Batch()
	store.SetThread(testThread())
	store.Commit("p1", time.Time{}, 0, 1)
	for _, c := range []struct {
		query    string
		snapshot bool
		versions []uint64
	}{{"commits?since=0", false, []uint64{1}}, {"commits?since=1", false, nil}, {"commits", true, []uint64{1}}, {"commits?since=x", true, []uint64{1}}} {
		resp, body := get(t, srv.URL()+c.query)
		var got struct {
			Snapshot bool     `json:"snapshot"`
			Commits  []Commit `json:"commits"`
		}
		if err := json.Unmarshal([]byte(body), &got); err != nil {
			t.Fatalf("%s: %v: %s", c.query, err, body)
		}
		var versions []uint64
		for _, cm := range got.Commits {
			versions = append(versions, cm.Version)
		}
		if got.Snapshot != c.snapshot || !slices.Equal(versions, c.versions) || resp.Header.Get("Content-Type") != "application/json" {
			t.Errorf("%s: snapshot %v versions %v (%s), want %v %v", c.query, got.Snapshot, versions, resp.Header.Get("Content-Type"), c.snapshot, c.versions)
		}
		if c.versions != nil && !strings.Contains(body, `<span class=`) {
			t.Errorf("%s: the HTML is escaped:\n%.300s", c.query, body)
		}
	}
	now := time.Date(2026, 3, 4, 10, 0, 0, 0, time.UTC)
	store.SetNowFunc(func() time.Time { return now })
	store.SetToasts([]Toast{{ID: 1, Text: "Switched"}})
	store.Commit(Terminal, now.Add(-250*time.Millisecond), 1, 2)
	_, body := get(t, srv.URL()+"commits?since=0")
	p := process
	if !strings.Contains(body, `"version":1,"by":"p1","before":{"process":"`+p+`","n":0},"place":{"process":"`+p+`","n":1},`) ||
		!strings.Contains(body, `"version":2,"by":"terminal","age":250,"before":{"process":"`+p+`","n":1},"place":{"process":"`+p+`","n":2},`) {
		t.Errorf("the age is not on the terminal's commit alone, or the counters are not as the wire has them:\n%.600s", body)
	}
}

// A terminal commit's age is reckoned as the answer is written, from the
// key's time on the store's clock: the same commit fetched again later
// is older by the time between, and no answer is kept to be served
// again.
func TestCommitAgeIsWrittenWithTheAnswer(t *testing.T) {
	store, srv := serveTest(t, nil)
	key := time.Date(2026, 3, 4, 10, 0, 0, 0, time.UTC)
	clockAt := func(now time.Time) { store.SetNowFunc(func() time.Time { return now }) } // a new clock each time: the handler reads it on its own goroutine
	clockAt(key)
	store.Batch()
	store.SetThread(testThread())
	store.Commit(Terminal, key, 0, 1)
	ages := func() (out []int64) {
		resp, body := get(t, srv.URL()+"commits?since=0")
		if got := resp.Header.Get("Cache-Control"); got != "no-store" {
			t.Errorf("Cache-Control %q, want no-store", got)
		}
		var got struct{ Commits []Commit }
		if err := json.Unmarshal([]byte(body), &got); err != nil {
			t.Fatal(err)
		}
		for _, c := range got.Commits {
			if c.Age == nil {
				t.Fatalf("a terminal commit without an age: %.300s", body)
			}
			out = append(out, *c.Age)
		}
		return out
	}
	first := ages()
	clockAt(key.Add(1700 * time.Millisecond))
	second := ages()
	if !slices.Equal(first, []int64{0}) || !slices.Equal(second, []int64{1700}) {
		t.Errorf("ages %v then %v, want [0] then [1700]", first, second)
	}
	if cs, _ := store.Commits(0, true); cs[0].Age != nil {
		t.Error("the store keeps an age with the commit; only the answer may carry one")
	}
}

// The counter's process id is the same in every counter of this slk, and
// is 16 hex characters: a page compares it whole.
func TestPlaceCounterNamesThisProcess(t *testing.T) {
	a, b := PlaceCounterAt(3), PlaceCounterAt(3)
	if a != b || a.N != 3 {
		t.Errorf("two counters at 3: %+v and %+v", a, b)
	}
	if len(process) != 16 || strings.Trim(process, "0123456789abcdef") != "" {
		t.Errorf("process id %q, want 16 lowercase hex characters", process)
	}
}
