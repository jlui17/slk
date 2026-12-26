package gui

import (
	"cmp"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"slices"
	"strconv"
	"time"
)

// The page applies slk's changes one commit at a time: everything one
// App.Update changed, and who made it. slk's feeder batches the store
// (Batch) and commits once at the end of every Update (Commit), so a
// commit never holds half an update, and the event stream wakes once
// for it. The page asks for every commit after the version it has, and
// names the slk that version is of (GET commits?since=N&process=P), and
// applies each as its own; the store keeps the last commitsKept for
// that, while a page reads. A page further behind, with no version, or
// with a version of another slk (it was open while slk restarted), gets
// one snapshot of every part with no author.

// commitsKept is how many commits the store keeps for a page that is
// behind. A page fetches as soon as the stream says a commit is out, so
// it lags by the commits of one fetch's round trip; the measurements are
// in docs/fork.md ("One update is one commit").
const commitsKept = 16

// Terminal is the author of a commit that slk's terminal made: an update
// that handled one of its keys or clicks, or an answer down that key's
// chain.
const Terminal = "terminal"

// PlaceCounter is slk's place counter as the page holds it: this
// process's random id beside the number, which moves each time slk's
// place moves. The id makes a counter from another slk (a restart)
// differ whatever its number.
type PlaceCounter struct {
	Process string `json:"process"`
	N       uint64 `json:"n"`
}

// process is this slk's id in every PlaceCounter: 8 random bytes, drawn
// once.
var process = func() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b) // never fails (crypto/rand)
	return hex.EncodeToString(b)
}()

// PlaceCounterAt is slk's place counter at n.
func PlaceCounterAt(n uint64) PlaceCounter { return PlaceCounter{Process: process, N: n} }

// Commit is one commit as the page fetches it: its version, who made it
// (the id of the page's request whose update made it, Terminal, or ""
// for anything else), for Terminal how many milliseconds before the
// answer slk handled the key or click (written by the handler, as it
// answers), slk's place counter when the update began and after it, and
// the HTML of each part it changed.
type Commit struct {
	Version uint64            `json:"version"`
	By      string            `json:"by"`
	Age     *int64            `json:"age,omitempty"`
	Before  PlaceCounter      `json:"before"`
	Place   PlaceCounter      `json:"place"`
	Parts   map[string]string `json:"parts"`

	// keyAt is when slk handled the terminal's key or click, on slk's
	// monotonic clock, for Age; zero for any other author.
	keyAt time.Time
	// was is each part it changed as it stood before it.
	was map[string]part
}

// sentCommit is a commit as a page that takes lines gets it: Parts holds
// sentLines for the session's part while it has lines, else a part's HTML.
type sentCommit struct {
	Commit
	Parts map[string]any `json:"parts"`
}

// inLines is c for a page that takes lines. The session's part goes out as
// the lines c changed in it, all of them in a snapshot, which has no
// commit before it. No other part is read for lines, so what its text
// holds is never taken for the mark between two.
func (c Commit) inLines() sentCommit {
	out := sentCommit{c, make(map[string]any, len(c.Parts))}
	for name, html := range c.Parts {
		out.Parts[name] = html
	}
	was := c.was[partSession]
	if l, ok := changedLines(was.html, c.Parts[partSession]); ok {
		l.From = was.set
		out.Parts[partSession] = l
	}
	return out
}

// Batch has every change wait for the next Commit. slk's feeder calls it
// once, before it feeds.
func (s *Store) Batch() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.batched = true
}

// Commit makes every change kept since the last commit one commit, made
// by by, with the time slk handled the key or click when by is Terminal
// (keyAt, on slk's clock: SetNowFunc), with slk's place counter at
// before when the update began and at place after it, and wakes the
// event stream once. It commits nothing when no part changed and the
// place did not move.
func (s *Store) Commit(by string, keyAt time.Time, before, place uint64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.commit(by, keyAt, before, place)
}

func (s *Store) commit(by string, keyAt time.Time, before, place uint64) {
	if s.readers == 0 {
		s.place, s.pending = place, nil
		return
	}
	if len(s.pending) == 0 && place == s.place {
		return
	}
	s.version++
	s.place = place
	c := Commit{Version: s.version, By: by, Before: PlaceCounterAt(before), Place: PlaceCounterAt(place), Parts: make(map[string]string, len(s.pending)), was: make(map[string]part, len(s.pending))}
	if by == Terminal {
		c.keyAt = keyAt
	}
	for name, r := range s.pending {
		c.was[name] = s.parts[name]
		s.parts[name] = part{html: r.html, images: r.images, version: s.parts[name].version + 1, set: s.version}
		c.Parts[name] = r.html
	}
	s.pending = nil
	s.log = append(s.log, c)
	if len(s.log) > commitsKept {
		s.log = slices.Delete(s.log, 0, 1)
	}
	close(s.changed)
	s.changed = make(chan struct{})
}

// held is the HTML the next commit leaves a part at, and whether it has
// one.
func (s *Store) held(name string) (string, bool) {
	if r, ok := s.pending[name]; ok {
		return r.html, true
	}
	p, ok := s.parts[name]
	return p.html, ok
}

// SetNowFunc sets the clock a terminal commit's age is reckoned on: the
// clock slk stamps its keys with (time.Now unless a test sets both).
func (s *Store) SetNowFunc(now func() time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.now = now
}

// clock is the time on the store's clock.
func (s *Store) clock() time.Time {
	s.mu.Lock()
	now := s.now
	s.mu.Unlock()
	if now == nil {
		return time.Now()
	}
	return now()
}

// Version is the version of the last commit.
func (s *Store) Version() uint64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.version
}

// Commits is every commit after version since, in order, or, when the
// log does not reach back to it (or has is false), one snapshot: every
// part at the last commit's version and place, with no author.
func (s *Store) Commits(since uint64, has bool) (cs []Commit, snapshot bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if has && since == s.version {
		return []Commit{}, false
	}
	if has && since < s.version && len(s.log) > 0 && s.log[0].Version <= since+1 {
		i, _ := slices.BinarySearchFunc(s.log, since+1, func(c Commit, v uint64) int { return cmp.Compare(c.Version, v) })
		return slices.Clone(s.log[i:]), false
	}
	c := Commit{Version: s.version, Before: PlaceCounterAt(s.place), Place: PlaceCounterAt(s.place), Parts: make(map[string]string, len(s.parts))}
	for name, p := range s.parts {
		c.Parts[name] = p.html
	}
	return []Commit{c}, true
}

// commits serves Commits: GET commits?since=N&process=P, or with no
// since for a snapshot. A version counts only in the slk that made it:
// a page that names another process held its version across a restart,
// and gets a snapshot whatever the two numbers are (this slk's commits
// after that number are not what the page lacks). An ask that names no
// process is answered by its number: the page has applied no commit and
// asks from 0. A terminal commit's age is reckoned here, as the answer
// is written, on the same clock as its key time: the page reads it
// against the time it sent this request, so an age kept from an earlier
// answer, or served from a cache, would make the key look later than it
// was. A page that says lines=2 gets the session's part in lines
// (partlines.go). One an older slk served says lines=1, for a form of
// the lines slk no longer sends, or nothing: it gets every part whole.
func (s *Server) commits(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query().Get("since")
	since, err := strconv.ParseUint(q, 10, 64)
	of := r.URL.Query().Get("process")
	cs, snapshot := s.store.Commits(since, q != "" && err == nil && (of == "" || of == process))
	now := s.store.clock()
	for i := range cs {
		if !cs[i].keyAt.IsZero() {
			ms := now.Sub(cs[i].keyAt).Milliseconds()
			cs[i].Age = &ms
		}
	}
	w.Header().Set("Content-Type", "application/json")
	// The parts are HTML: escaping every < and > as \u003c would make the
	// answer about a fifth larger for nothing.
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	if r.URL.Query().Get("lines") == "2" {
		sent := make([]sentCommit, len(cs))
		for i, c := range cs {
			sent[i] = c.inLines()
		}
		_ = enc.Encode(struct {
			Snapshot bool         `json:"snapshot"`
			Commits  []sentCommit `json:"commits"`
		}{snapshot, sent})
		return
	}
	_ = enc.Encode(struct {
		Snapshot bool     `json:"snapshot"`
		Commits  []Commit `json:"commits"`
	}{snapshot, cs})
}
