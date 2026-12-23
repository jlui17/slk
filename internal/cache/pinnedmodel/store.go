// Package pinnedmodel is the cache's store of pinned threads as plain Go
// maps: what each exported pinned method of cache.DB does to the rows of
// agent_thread_marks and pinned_thread_groups and to the version, one
// method here per method there, with the same name and arguments, and
// MarkAsOlderBuild for the one write an older build makes differently.
//
// Two tests keep it true and use it. internal/cache's walk
// (pinnedwalk_fork_test.go) runs seeded random calls against the real
// store on a database file and against a Store, and compares after
// every call. internal/ui's two-slk check
// (pinnedthreads_twoslks_fork_test.go) runs two slks over a Store in
// every order of their steps, which a database file is too slow for.
// Only tests import it.
package pinnedmodel

import (
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// noSlackWorkspace is cache.noSlackWorkspace: the workspace_id prefix of
// a thread with no Slack thread.
const noSlackWorkspace = "t3:"

var (
	errNotPinned = errors.New("that thread is not pinned")
	errGroupGone = errors.New("that group is gone")
	errThreadKey = errors.New("workspace and thread required")
	errNoRoom    = errors.New("making room: an entry is not in the list")
)

// rowKey is a row's primary key as stored.
type rowKey struct{ ws, ch, ts string }

// row is one row of agent_thread_marks: Columns names its fields.
type row struct {
	markedAt        int64
	pinnedAt        int64
	settledAt       int64
	autoSettled     bool
	unsettledAt     int64
	snoozeUntil     int64
	untilWoken      bool
	wokeAt          int64
	verdictKey      string
	verdictState    string
	autoTitle       string
	typedTitle      string
	titleAskedAt    int64
	titleFailures   int64
	verdictAskedKey string
	verdictAskedAt  int64
	threadGroup     int64
	firstPrompt     string
	placeAt         int64 // Unix nanoseconds, where the other times are seconds
}

// pinned is when the row was pinned, as a reader takes it: an older
// build's mark has pinned_at 0 and is pinned at its marked_at.
func (r row) pinned() int64 {
	if r.pinnedAt == 0 {
		return r.markedAt
	}
	return r.pinnedAt
}

// Columns is the columns of agent_thread_marks the model keeps, the
// key's first. The walk compares it with the table's own.
func Columns() []string {
	return []string{"workspace_id", "channel_id", "thread_ts",
		"marked_at", "pinned_at", "settled_at", "auto_settled", "unsettled_at", "snooze_until",
		"until_woken", "woke_at", "verdict_key", "verdict_state", "auto_title", "typed_title",
		"title_asked_at", "title_failures", "verdict_asked_key", "verdict_asked_at",
		"thread_group", "first_prompt", "place_at"}
}

// GroupColumns is the columns of pinned_thread_groups the model keeps.
// created_at is written and never read, so the model has no field for it.
func GroupColumns() []string {
	return []string{"id", "workspace_id", "name", "icon", "created_at", "place_at"}
}

type group struct {
	ws, name, icon string
	placeAt        int64 // Unix nanoseconds
}

// Store is the model. The zero value is not ready: use New.
type Store struct {
	rows      map[rowKey]row
	groups    map[int64]group
	lastGroup int64 // AUTOINCREMENT: the highest id ever given
	version   int64
	// Now is the clock MarkAgentThread reads, as the cache reads
	// time.Now.
	Now func() time.Time
	// OlderChanged counts the changes that landed on an older build's
	// mark (pinned_at 0), for the walk to say it reached one.
	OlderChanged int
	// Remade counts the groups PlacePinnedThreadBack made again, for the
	// walk to say it reached one.
	Remade int
}

// New is an empty store at version 0.
func New() *Store {
	return &Store{rows: map[rowKey]row{}, groups: map[int64]group{}, Now: time.Now}
}

// Clone is a copy of s that shares nothing with it.
func (s *Store) Clone() *Store {
	c := &Store{rows: make(map[rowKey]row, len(s.rows)), groups: make(map[int64]group, len(s.groups)),
		lastGroup: s.lastGroup, version: s.version, Now: s.Now}
	for k, r := range s.rows {
		c.rows[k] = r
	}
	for id, g := range s.groups {
		c.groups[id] = g
	}
	return c
}

// String is every row, group and counter of s in one fixed order: two
// stores are the same exactly when their strings are.
func (s *Store) String() string {
	var b strings.Builder
	fmt.Fprintf(&b, "v%d g%d", s.version, s.lastGroup)
	keys := make([]rowKey, 0, len(s.rows))
	for k := range s.rows {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool {
		a, c := keys[i], keys[j]
		if a.ws != c.ws {
			return a.ws < c.ws
		}
		if a.ch != c.ch {
			return a.ch < c.ch
		}
		return a.ts < c.ts
	})
	for _, k := range keys {
		fmt.Fprintf(&b, "\n%s/%s/%s %+v", k.ws, k.ch, k.ts, s.rows[k])
	}
	ids := make([]int64, 0, len(s.groups))
	for id := range s.groups {
		ids = append(ids, id)
	}
	sort.Slice(ids, func(i, j int) bool { return ids[i] < ids[j] })
	for _, id := range ids {
		fmt.Fprintf(&b, "\ngroup %d %+v", id, s.groups[id])
	}
	return b.String()
}

// threadWorkspace is cache.threadWorkspace.
func threadWorkspace(ws, ch string) string {
	if ch == "" {
		return noSlackWorkspace + ws
	}
	return ws
}

// stored is k's row key under cache.storedKey.
func stored(k pinned.Key) rowKey {
	return rowKey{threadWorkspace(k.Team, k.Channel), k.Channel, k.Thread}
}

// unix is cache.pinUnix; at is cache.pinTime.
func unix(t time.Time) int64 {
	if t.IsZero() {
		return 0
	}
	return t.Unix()
}

func at(s int64) time.Time {
	if s == 0 {
		return time.Time{}
	}
	return time.Unix(s, 0)
}

// placeUnix is cache.placeUnix; placeTime is cache.placeTime.
func placeUnix(t time.Time) int64 {
	if t.IsZero() {
		return 0
	}
	return t.UnixNano()
}

func placeTime(ns int64) time.Time {
	if ns == 0 {
		return time.Time{}
	}
	return time.Unix(0, ns)
}

// inWorkspace says a row stored under k is one of ws's threads
// (cache.workspaceThreads).
func inWorkspace(k rowKey, ws string) bool {
	return k.ws == ws && k.ch != "" || k.ws == noSlackWorkspace+ws && k.ch == ""
}

// PinnedThreadsVersion is the version.
func (s *Store) PinnedThreadsVersion() (int64, error) { return s.version, nil }

// PinnedThreads is ws's pins, oldest pin first, then by channel and thread.
func (s *Store) PinnedThreads(ws string) ([]pinned.Pin, error) {
	type listed struct {
		pinned int64
		pin    pinned.Pin
	}
	var rows []listed
	for k, r := range s.rows {
		if !inWorkspace(k, ws) {
			continue
		}
		p := pinned.Pin{Key: pinned.Key{Team: ws, Channel: k.ch, Thread: k.ts}}
		pinnedAt := r.pinned()
		p.PinnedAt, p.SettledAt, p.UnsettledAt = at(pinnedAt), at(r.settledAt), at(r.unsettledAt)
		p.SnoozeUntil, p.WokeAt = at(r.snoozeUntil), at(r.wokeAt)
		p.AutoSettled, p.UntilWoken = r.autoSettled, r.untilWoken
		p.VerdictKey, p.VerdictState = r.verdictKey, pinned.AgentState(r.verdictState)
		p.AutoTitle, p.TypedTitle, p.ThreadGroup = r.autoTitle, r.typedTitle, r.threadGroup
		p.PlaceAt = placeTime(r.placeAt)
		if k.ch == "" {
			p.FirstPrompt = r.firstPrompt
		}
		rows = append(rows, listed{pinnedAt, p})
	}
	sort.Slice(rows, func(i, j int) bool {
		a, b := rows[i], rows[j]
		if a.pinned != b.pinned {
			return a.pinned < b.pinned
		}
		if a.pin.Channel != b.pin.Channel {
			return a.pin.Channel < b.pin.Channel
		}
		return a.pin.Thread < b.pin.Thread
	})
	var out []pinned.Pin
	for _, r := range rows {
		out = append(out, r.pin)
	}
	return out, nil
}

// SavePinnedThread inserts p's row or writes its nine move and verdict
// columns; the group and the place are written on an insert only, the
// titles and the first prompt only where the row has none.
func (s *Store) SavePinnedThread(p pinned.Pin) error {
	if p.Team == "" || p.Thread == "" || !p.HasSlack() && !pinned.IsThreadID(p.Thread) {
		return errThreadKey
	}
	k := stored(p.Key)
	was, ok := s.rows[k]
	r := was
	r.pinnedAt, r.settledAt, r.autoSettled, r.unsettledAt = unix(p.PinnedAt), unix(p.SettledAt), p.AutoSettled, unix(p.UnsettledAt)
	r.snoozeUntil, r.untilWoken, r.wokeAt = unix(p.SnoozeUntil), p.UntilWoken, unix(p.WokeAt)
	r.verdictKey, r.verdictState = p.VerdictKey, string(p.VerdictState)
	// The nine columns are written together, and only when one differs,
	// the pin time compared as a reader takes it: an older build's mark
	// saved as read keeps its pinned_at 0.
	if same := r; ok && was.pinned() == unix(p.PinnedAt) {
		same.pinnedAt = was.pinnedAt
		if same == was {
			r = was
		}
	}
	if !ok {
		r.markedAt, r.threadGroup, r.placeAt = unix(p.PinnedAt), p.ThreadGroup, placeUnix(p.PlaceAt)
	}
	if (p.AutoTitle != "" || p.TypedTitle != "") && r.autoTitle == "" && r.typedTitle == "" {
		r.autoTitle, r.typedTitle = p.AutoTitle, p.TypedTitle
	}
	if p.FirstPrompt != "" && r.firstPrompt == "" {
		r.firstPrompt = p.FirstPrompt
	}
	s.rows[k] = r
	if !ok || r != was {
		s.version++
	}
	return nil
}

// ChangePinnedThread writes the move and verdict columns in which now
// differs from was, while the row is pinned at was's time and those
// columns still hold what was holds.
func (s *Store) ChangePinnedThread(was, now pinned.Pin) error {
	k := stored(was.Key)
	r, ok := s.rows[k]
	if !ok || r.pinned() != unix(was.PinnedAt) {
		return nil
	}
	var sets []func()
	for _, c := range []struct {
		held     bool // the column holds what was holds
		was, now any
		set      func()
	}{
		{r.settledAt == unix(was.SettledAt), unix(was.SettledAt), unix(now.SettledAt), func() { r.settledAt = unix(now.SettledAt) }},
		{r.autoSettled == was.AutoSettled, was.AutoSettled, now.AutoSettled, func() { r.autoSettled = now.AutoSettled }},
		{r.unsettledAt == unix(was.UnsettledAt), unix(was.UnsettledAt), unix(now.UnsettledAt), func() { r.unsettledAt = unix(now.UnsettledAt) }},
		{r.snoozeUntil == unix(was.SnoozeUntil), unix(was.SnoozeUntil), unix(now.SnoozeUntil), func() { r.snoozeUntil = unix(now.SnoozeUntil) }},
		{r.untilWoken == was.UntilWoken, was.UntilWoken, now.UntilWoken, func() { r.untilWoken = now.UntilWoken }},
		{r.wokeAt == unix(was.WokeAt), unix(was.WokeAt), unix(now.WokeAt), func() { r.wokeAt = unix(now.WokeAt) }},
		{r.verdictKey == was.VerdictKey, was.VerdictKey, now.VerdictKey, func() { r.verdictKey = now.VerdictKey }},
		{r.verdictState == string(was.VerdictState), string(was.VerdictState), string(now.VerdictState), func() { r.verdictState = string(now.VerdictState) }},
	} {
		if c.was == c.now {
			continue
		}
		if !c.held {
			return nil
		}
		sets = append(sets, c.set)
	}
	if len(sets) == 0 {
		return nil
	}
	for _, set := range sets {
		set()
	}
	if r.pinnedAt == 0 {
		s.OlderChanged++
	}
	s.rows[k] = r
	s.version++
	return nil
}

// UnpinThread deletes the thread's row.
func (s *Store) UnpinThread(ws, ch, ts string) error {
	k := rowKey{threadWorkspace(ws, ch), ch, ts}
	if _, ok := s.rows[k]; ok {
		delete(s.rows, k)
		s.version++
	}
	return nil
}

// MarkAgentThread pins a thread that is not pinned, at Now. Its key is
// taken as given: :agent marks Slack threads only.
func (s *Store) MarkAgentThread(ws, ch, ts string) error {
	k := rowKey{ws, ch, ts}
	if _, ok := s.rows[k]; !ok {
		now := s.Now().Unix()
		s.rows[k] = row{markedAt: now, pinnedAt: now}
		s.version++
	}
	return nil
}

// MarkAsOlderBuild is the :agent mark of a build from before pinned_at,
// which cache.DB has no method for: a row with marked_at at and
// pinned_at 0 for a thread that has none. That build knows no version,
// so none moves.
func (s *Store) MarkAsOlderBuild(ws, ch, ts string, at int64) {
	k := rowKey{ws, ch, ts}
	if _, ok := s.rows[k]; !ok {
		s.rows[k] = row{markedAt: at}
	}
}

// UnmarkAgentThread is UnpinThread.
func (s *Store) UnmarkAgentThread(ws, ch, ts string) error { return s.UnpinThread(ws, ch, ts) }

// AgentThreadMarked says the thread has a row, its key taken as given.
func (s *Store) AgentThreadMarked(ws, ch, ts string) (bool, error) {
	_, ok := s.rows[rowKey{ws, ch, ts}]
	return ok, nil
}

// listed says group id holds a pinned thread of its workspace, of either
// kind (cache.groupMember).
func (s *Store) listed(id int64) bool {
	g, ok := s.groups[id]
	if !ok {
		return false
	}
	for k, r := range s.rows {
		if r.threadGroup == id && (k.ws == g.ws || k.ws == noSlackWorkspace+g.ws) {
			return true
		}
	}
	return false
}

// groupThere refuses a group that is not team's or is not listed
// (cache.threadGroupExists).
func (s *Store) groupThere(team string, id int64) error {
	if g, ok := s.groups[id]; !ok || g.ws != team || !s.listed(id) {
		return errGroupGone
	}
	return nil
}

// dropEmpty deletes team's groups that are not listed, but for keep (0:
// none): the group the write in hand took a thread out of, whose row
// stays until the next group write so that the move's Undo finds it.
func (s *Store) dropEmpty(team string, keep int64) {
	for id, g := range s.groups {
		if g.ws == team && id != keep && !s.listed(id) {
			delete(s.groups, id)
		}
	}
}

// PinnedThreadGroups is ws's listed groups by name, case ignored, then id.
func (s *Store) PinnedThreadGroups(ws string) ([]pinned.ThreadGroup, error) {
	var out []pinned.ThreadGroup
	for id, g := range s.groups {
		if g.ws == ws && s.listed(id) {
			out = append(out, pinned.ThreadGroup{ID: id, Team: ws, Name: g.name, Icon: g.icon, PlaceAt: placeTime(g.placeAt)})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	sort.SliceStable(out, func(i, j int) bool { return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name) })
	return out, nil
}

// PlacePinnedThread puts the pinned thread k in group (0: none) at the
// place at (zero: none), and gives room's entries their places, all of
// it or nothing. The group may be one that is not listed: the group k
// left keeps its row until the next group write, so putting k back
// finds it.
func (s *Store) PlacePinnedThread(k pinned.Key, group int64, at time.Time, room ...pinned.Place) error {
	return s.placePinnedThread(k, pinned.ThreadGroup{ID: group}, at, room)
}

// PlacePinnedThreadBack is PlacePinnedThread for an Undo: a group with a
// name whose row is gone is made again, with its id, name, icon and
// place.
func (s *Store) PlacePinnedThreadBack(k pinned.Key, g pinned.ThreadGroup, at, _ time.Time, room ...pinned.Place) error {
	return s.placePinnedThread(k, g, at, room)
}

func (s *Store) placePinnedThread(k pinned.Key, to pinned.ThreadGroup, at time.Time, room []pinned.Place) error {
	g, there := s.groups[to.ID]
	if to.ID != 0 && (there && g.ws != k.Team || !there && to.Name == "") {
		return errGroupGone
	}
	// The group is made again first, so room may name it, and goes again
	// with a write that is refused.
	remade := to.ID != 0 && !there
	if remade {
		s.groups[to.ID] = group{ws: k.Team, name: to.Name, icon: to.Icon, placeAt: placeUnix(to.PlaceAt)}
	}
	r, ok := s.rows[stored(k)]
	err := errNotPinned
	if ok {
		err = s.roomThere(k.Team, room)
	}
	if err != nil {
		if remade {
			delete(s.groups, to.ID)
		}
		return err
	}
	if remade {
		s.lastGroup = max(s.lastGroup, to.ID) // AUTOINCREMENT counts an id given by hand
		s.Remade++
	}
	was := r.threadGroup
	changed := was != to.ID || r.placeAt != placeUnix(at)
	r.threadGroup, r.placeAt = to.ID, placeUnix(at)
	s.rows[stored(k)] = r
	if s.makeRoom(room) || changed || remade {
		s.version++
	}
	s.dropEmpty(k.Team, was)
	return nil
}

// PlacePinnedThreadGroup gives ws's listed group id the place at (zero:
// none), and room's entries theirs, all of it or nothing.
func (s *Store) PlacePinnedThreadGroup(ws string, id int64, at time.Time, room ...pinned.Place) error {
	if err := s.groupThere(ws, id); err != nil {
		return err
	}
	if err := s.roomThere(ws, room); err != nil {
		return err
	}
	g := s.groups[id]
	changed := g.placeAt != placeUnix(at)
	g.placeAt = placeUnix(at)
	s.groups[id] = g
	if s.makeRoom(room) || changed {
		s.version++
	}
	return nil
}

// roomThere refuses room when one of its entries is not team's or is
// not in the store: a group by its row, listed or not, a thread by its
// pin.
func (s *Store) roomThere(team string, room []pinned.Place) error {
	for _, r := range room {
		if r.Group != 0 {
			if g, ok := s.groups[r.Group]; !ok || g.ws != team {
				return errNoRoom
			}
			continue
		}
		if _, ok := s.rows[stored(r.Key)]; !ok || r.Key.Team != team {
			return errNoRoom
		}
	}
	return nil
}

// makeRoom writes room's places, which roomThere passed, and says
// whether one of them was new to its row.
func (s *Store) makeRoom(room []pinned.Place) (changed bool) {
	for _, r := range room {
		if r.Group != 0 {
			g := s.groups[r.Group]
			changed = changed || g.placeAt != placeUnix(r.At)
			g.placeAt = placeUnix(r.At)
			s.groups[r.Group] = g
			continue
		}
		row := s.rows[stored(r.Key)]
		changed = changed || row.placeAt != placeUnix(r.At)
		row.placeAt = placeUnix(r.At)
		s.rows[stored(r.Key)] = row
	}
	return changed
}

// NewPinnedThreadGroup puts the pinned thread k in the listed group of
// its workspace named name, case ignored, or in a new one.
func (s *Store) NewPinnedThreadGroup(k pinned.Key, name string, _ time.Time) (int64, error) {
	r, ok := s.rows[stored(k)]
	if !ok {
		return 0, errNotPinned
	}
	var id int64
	ids := make([]int64, 0, len(s.groups))
	for gid := range s.groups {
		ids = append(ids, gid)
	}
	sort.Slice(ids, func(i, j int) bool { return ids[i] < ids[j] })
	for _, gid := range ids {
		if g := s.groups[gid]; id == 0 && g.ws == k.Team && s.listed(gid) && strings.EqualFold(g.name, name) {
			id = gid
		}
	}
	changed := id == 0
	if id == 0 {
		s.lastGroup++
		id = s.lastGroup
		s.groups[id] = group{ws: k.Team, name: name}
	}
	was := r.threadGroup
	if was != id {
		r.threadGroup = id
		s.rows[stored(k)] = r
		changed = true
	}
	s.dropEmpty(k.Team, was)
	if changed {
		s.version++
	}
	return id, nil
}

// EditPinnedThreadGroup gives g's group g's name and icon.
func (s *Store) EditPinnedThreadGroup(g pinned.ThreadGroup) error {
	if err := s.groupThere(g.Team, g.ID); err != nil {
		return err
	}
	if was := s.groups[g.ID]; was.name != g.Name || was.icon != g.Icon {
		was.name, was.icon = g.Name, g.Icon
		s.groups[g.ID] = was
		s.version++
	}
	return nil
}

// UngroupPinnedThreads takes every thread out of ws's group id, which goes.
func (s *Store) UngroupPinnedThreads(ws string, id int64) error {
	if err := s.groupThere(ws, id); err != nil {
		return err
	}
	for k, r := range s.rows {
		if r.threadGroup == id && (k.ws == ws || k.ws == noSlackWorkspace+ws) {
			r.threadGroup = 0
			s.rows[k] = r
		}
	}
	s.version++
	s.dropEmpty(ws, 0)
	return nil
}

// ClaimPinnedThreadTitle claims the model's request for k's title.
func (s *Store) ClaimPinnedThreadTitle(k pinned.Key, now time.Time, wait, most time.Duration) (bool, error) {
	r, ok := s.rows[stored(k)]
	if !ok || r.autoTitle != "" || r.typedTitle != "" {
		return false, nil
	}
	if r.titleAskedAt > now.Unix()-min(int64(wait/time.Second)<<min(max(r.titleFailures-1, 0), 20), int64(most/time.Second)) {
		return false, nil
	}
	r.titleAskedAt = now.Unix()
	s.rows[stored(k)] = r
	return true, nil
}

// NotePinnedThreadTitleFailed counts a request that ended with no title.
func (s *Store) NotePinnedThreadTitleFailed(k pinned.Key) error {
	if r, ok := s.rows[stored(k)]; ok {
		r.titleFailures++
		s.rows[stored(k)] = r
	}
	return nil
}

// SavePinnedThreadAutoTitle stores the model's title for k.
func (s *Store) SavePinnedThreadAutoTitle(k pinned.Key, title string, asked bool) (bool, error) {
	r, ok := s.rows[stored(k)]
	was := r
	if !ok || !asked && r.autoTitle != "" {
		return false, nil
	}
	r.autoTitle = title
	if asked {
		r.typedTitle = ""
	}
	if r == was {
		return false, nil
	}
	s.rows[stored(k)] = r
	s.version++
	return true, nil
}

// SavePinnedThreadTypedTitle stores the title the reader typed for k.
func (s *Store) SavePinnedThreadTypedTitle(k pinned.Key, typed string) error {
	r, ok := s.rows[stored(k)]
	if !ok {
		return nil
	}
	if r.typedTitle != typed {
		r.typedTitle = typed
		s.version++
	}
	if typed == "" {
		r.titleAskedAt, r.titleFailures = 0, 0
	}
	s.rows[stored(k)] = r
	return nil
}

// VerdictClaim is cache.PinnedVerdictClaim.
type VerdictClaim struct {
	Pinned  bool
	Verdict string
	Claimed bool
}

// ClaimPinnedThreadVerdict claims the judge's request for message key of
// k, whose key is taken as given: only a Slack thread is judged.
func (s *Store) ClaimPinnedThreadVerdict(k pinned.Key, key string, now time.Time, stale time.Duration) (VerdictClaim, error) {
	rk := rowKey{k.Team, k.Channel, k.Thread}
	r, ok := s.rows[rk]
	if !ok {
		return VerdictClaim{}, nil
	}
	if !(r.verdictKey == key && r.verdictState != "") &&
		(r.verdictAskedKey != key || r.verdictAskedAt <= now.Unix()-int64(stale/time.Second)) {
		r.verdictAskedKey, r.verdictAskedAt = key, now.Unix()
		s.rows[rk] = r
		return VerdictClaim{Pinned: true, Claimed: true}, nil
	}
	c := VerdictClaim{Pinned: true}
	if r.verdictKey == key {
		c.Verdict = r.verdictState
	}
	return c, nil
}

// ReleasePinnedThreadVerdict lets go of the claim on message key of k.
func (s *Store) ReleasePinnedThreadVerdict(k pinned.Key, key string) error {
	rk := rowKey{k.Team, k.Channel, k.Thread}
	if r, ok := s.rows[rk]; ok && r.verdictAskedKey == key {
		r.verdictAskedAt = 0
		s.rows[rk] = r
	}
	return nil
}
