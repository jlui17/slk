package ui

import (
	"context"
	"crypto/sha256"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"maps"
	"reflect"
	"slices"
	"sort"
	"strconv"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/cache/pinnedmodel"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/messages"
)

// Two slks on one cache, in every order of their steps (docs/fork.md,
// "Two slks on one cache"): his terminal panes and slk gui are separate
// processes that each keep the pins in memory, write the same store and
// learn of each other's writes from one integer read every two seconds.
// The check below runs two slks breadth-first through every order of a
// small set of events and holds five sentences at every state it
// reaches:
//
//   - Own: a slk never takes another slk's write for its own (so it never
//     skips the read that write needed). Held at every state.
//   - Same: once every write has landed and every slk has read, each slk
//     shows what the store holds. Held at every quiet state.
//   - Kept: a move he made is never lost. At every quiet state the store
//     holds each thread as his last move on it left it in the slk where
//     he made it: pinned or not, settled, snoozed, woken. Only a later
//     move of his changes that, or a change slk made on its own on a
//     column that held what his move left: the timer ending the very
//     snooze he set, a mention waking it, "Woke" cleared by opening the
//     thread, a quiet thread settling. A drop is a move of his too: the
//     store holds each thread in the group, and each thread and group
//     at the place, that his last drop to land left it, the rows that
//     drop moved to make room among them.
//   - Gone: a thread he unpinned never comes back by itself. Kept's case
//     for an unpin, named on its own because its harm is its own: the
//     thread's session was stopped.
//   - Held: a read of the pins never puts back, on his screen, a thread
//     this slk changed after it queued the read. Held at every step
//     that lands a read.
//
// What is real and what is modelled. Each slk is a real App: the check
// puts a state into its pinnedThreads, calls the method the event stands
// for (pinnedMove, notePinnedVerdict, pinnedTick, pinnedReturns,
// notePinnedOpen, the page's group and place actions, reducePinnedMsg
// for a version, a reload and a load), and
// reads the state back out. The writer's queue holds the real jobs
// (pinnedWrite's, pinnedVersionMoved's). A run marked fine takes a job
// one store call per step, so the other slk's step can land between a
// job's read of the version and its write; the other runs take a job as
// one step, which keeps them small. The store is pinnedmodel.Store, which
// internal/cache's walk holds to the real one. Modelled here: the
// version poll (cmd/slk's pollPinnedVersion: send the version when it
// differs from the last one read) and the service (cmd/slk's
// pinnedThreadService: each method one call of the store's).
//
// What the check assumes, which the code does not promise:
//
//   - He is one person: he makes a move only once his move before it is
//     written, which takes milliseconds. He may well make it in a slk
//     that has not yet read the other's write: that takes two seconds.
//   - A slk is not killed in the milliseconds one of his moves waits in
//     its queue.
//
// The tests at the end of the file fail when the code gains a move, a
// caller of a write, a field of the state or a method of the service
// that the check does not know.

var (
	twoSlkNow = pinClock
	twoSlkX   = pinned.Key{Team: "T1", Channel: "C1", Thread: "100.000001"}
	twoSlkY   = pinned.Key{Team: "T1", Channel: "C1", Thread: "200.000002"}
	twoSlkZ   = pinned.Key{Team: "T1", Channel: "C1", Thread: "300.000003"}
)

// twoSlkPlaceNanos is a place as the check prints and compares it:
// nanoseconds from the check's clock, 0 for none.
func twoSlkPlaceNanos(at time.Time) int64 {
	if at.IsZero() {
		return 0
	}
	return at.UnixNano() - twoSlkNow.UnixNano()
}

// twoSlkPlaceText is a place and the room written with it, as the
// check names a place's store call.
func twoSlkPlaceText(at time.Time, room []pinned.Place) string {
	out := make([]string, len(room))
	for i, r := range room {
		if r.Group != 0 {
			out[i] = fmt.Sprintf("group %d at %+d", r.Group, twoSlkPlaceNanos(r.At))
		} else {
			out[i] = fmt.Sprintf("%s at %+d", r.Key.Thread[:3], twoSlkPlaceNanos(r.At))
		}
	}
	return fmt.Sprintf("at %+d room [%s]", twoSlkPlaceNanos(at), strings.Join(out, ", "))
}

func twoSlkPlaceThreadCall(k pinned.Key, group int64, at time.Time, room []pinned.Place) string {
	return fmt.Sprintf("PlaceThread %s in %d %s", k.Thread[:3], group, twoSlkPlaceText(at, room))
}

func twoSlkPlaceGroupCall(group int64, at time.Time, room []pinned.Place) string {
	return fmt.Sprintf("PlaceThreadGroup %d %s", group, twoSlkPlaceText(at, room))
}

func twoSlkPinText(p pinned.Pin) string {
	u := func(t time.Time) int64 {
		if t.IsZero() {
			return 0
		}
		return t.Unix() - twoSlkNow.Unix()
	}
	if p.Key == (pinned.Key{}) {
		return "{not pinned}"
	}
	var b strings.Builder
	fmt.Fprintf(&b, "%s", p.Thread[:3])
	for _, f := range []struct {
		name string
		at   time.Time
	}{{"settled", p.SettledAt}, {"unsettled", p.UnsettledAt}, {"snoozed-until", p.SnoozeUntil}, {"woke", p.WokeAt}} {
		if !f.at.IsZero() {
			fmt.Fprintf(&b, " %s=%+d", f.name, u(f.at))
		}
	}
	if p.PinnedAt.IsZero() {
		b.WriteString(" pinned-at-none")
	} else if at := u(p.PinnedAt); at != -3600 {
		fmt.Fprintf(&b, " pinned=%+d", at)
	}
	if p.AutoSettled {
		b.WriteString(" auto-settled")
	}
	if p.UntilWoken {
		b.WriteString(" snoozed-until-woken")
	}
	if p.VerdictKey != "" || p.VerdictState != "" {
		fmt.Fprintf(&b, " verdict=%s/%s", twoSlkVerdictName(p.VerdictKey), p.VerdictState)
	}
	if p.ThreadGroup != 0 {
		fmt.Fprintf(&b, " group=%d", p.ThreadGroup)
	}
	if !p.PlaceAt.IsZero() {
		fmt.Fprintf(&b, " place=%+d", twoSlkPlaceNanos(p.PlaceAt))
	}
	if p.AutoTitle != "" || p.TypedTitle != "" || p.FirstPrompt != "" {
		fmt.Fprintf(&b, " titles=%q,%q,%q", p.AutoTitle, p.TypedTitle, p.FirstPrompt)
	}
	return "{" + b.String() + "}"
}

// twoSlkLast is the newest message of a thread, whose text is the
// verdict's name: the judge's key for it is the pin's VerdictKey.
func twoSlkLast(name string) agentLastMsg {
	return agentLastMsg{ts: "101.000001", authorID: "UBOT", text: name}
}

func twoSlkVerdictName(key string) string {
	for _, name := range []string{"m1", "m2"} {
		if key == workingJudgeKey(twoSlkLast(name)) {
			return name
		}
	}
	return key
}

// twoSlkPause stops a job at its next store call, in a run that takes a
// job one store call per step (twoSlkRun.fine).
type twoSlkPause struct{}

// twoSlkService is one slk's PinnedThreadService and
// PinnedThreadGroupService over the check's store. A job's store calls
// are answered from answers while it is run again up to where it
// stopped, then one is made on the store, then the job is paused.
type twoSlkService struct {
	c       *twoSlkCheck
	i       int // which slk's
	answers []any
	next    int
	replay  bool     // the job is run again whole: it makes no call of its own
	saw     []string // the calls it made of its own in this step
	said    []string // each with the store's answer
}

func (s *twoSlkService) call(text string, live func(*pinnedmodel.Store) any) any {
	if !s.c.inJob {
		panic("the pinned store was read or written on the update loop (" + text + "): every call of the service belongs in a tea.Cmd")
	}
	i := s.next
	s.next++
	if i < len(s.answers) {
		return s.answers[i]
	}
	if s.replay {
		panic("a job run again with the store's answers to it asked the store for more (" + text + "): the same answers must make the same job")
	}
	if len(s.saw) > 0 && s.c.fine {
		panic(twoSlkPause{})
	}
	before := s.c.w.version()
	answer := live(s.c.w.store)
	if after := s.c.w.version(); after != before {
		// The handle keeps the version its write moved the store to.
		s.c.w.slk[s.i].ownVersion = after
	}
	s.answers = append(s.answers, answer)
	s.saw, s.said = append(s.saw, text), append(s.said, text+" → "+twoSlkAnswerText(answer))
	return answer
}

func twoSlkErr(answer any) error {
	if answer == nil {
		return nil
	}
	return answer.(error)
}

func (s *twoSlkService) Pins(team string) ([]pinned.Pin, error) {
	return s.call("Pins", func(st *pinnedmodel.Store) any { pins, _ := st.PinnedThreads(team); return pins }).([]pinned.Pin), nil
}

func (s *twoSlkService) SavePin(p pinned.Pin) error {
	return twoSlkErr(s.call("SavePin "+twoSlkPinText(p), func(st *pinnedmodel.Store) any {
		if err := st.SavePinnedThread(p); err != nil {
			return err
		}
		return nil
	}))
}

func (s *twoSlkService) ChangePin(was, now pinned.Pin) error {
	return twoSlkErr(s.call("ChangePin "+twoSlkPinText(was)+" to "+twoSlkPinText(now), func(st *pinnedmodel.Store) any {
		if err := st.ChangePinnedThread(was, now); err != nil {
			return err
		}
		return nil
	}))
}

func (s *twoSlkService) Unpin(k pinned.Key) error {
	return twoSlkErr(s.call("Unpin "+k.Thread[:3], func(st *pinnedmodel.Store) any {
		if err := st.UnpinThread(k.Team, k.Channel, k.Thread); err != nil {
			return err
		}
		return nil
	}))
}

// OwnVersion is the slk's handle's: the version its latest write moved
// the store to.
func (s *twoSlkService) OwnVersion() int64 { return s.c.w.slk[s.i].ownVersion }

func (s *twoSlkService) Version() (int64, error) {
	return s.call("Version", func(st *pinnedmodel.Store) any { v, _ := st.PinnedThreadsVersion(); return v }).(int64), nil
}

// The calls below read no store: the threads' messages are no part of
// the check.
func (s *twoSlkService) CachedThread(pinned.Key) (CachedThread, error) { return CachedThread{}, nil }
func (s *twoSlkService) ReadThread(context.Context, pinned.Key) (CachedThread, error) {
	return CachedThread{}, nil
}
func (s *twoSlkService) Member(string, string) bool           { return true }
func (s *twoSlkService) UserInfo(string) (string, bool, bool) { return "", false, false }

func (s *twoSlkService) ThreadGroups(team string) ([]pinned.ThreadGroup, error) {
	return s.call("ThreadGroups", func(st *pinnedmodel.Store) any { gs, _ := st.PinnedThreadGroups(team); return gs }).([]pinned.ThreadGroup), nil
}

func (s *twoSlkService) PlaceThread(k pinned.Key, group int64, at time.Time, room ...pinned.Place) error {
	return twoSlkErr(s.call(twoSlkPlaceThreadCall(k, group, at, room), func(st *pinnedmodel.Store) any {
		if err := st.PlacePinnedThread(k, group, at, room...); err != nil {
			return err
		}
		return nil
	}))
}

func (s *twoSlkService) PlaceThreadBack(k pinned.Key, group pinned.ThreadGroup, at time.Time, room ...pinned.Place) error {
	return twoSlkErr(s.call("back: "+twoSlkPlaceThreadCall(k, group.ID, at, room), func(st *pinnedmodel.Store) any {
		if err := st.PlacePinnedThreadBack(k, group, at, time.Time{}, room...); err != nil {
			return err
		}
		return nil
	}))
}

func (s *twoSlkService) PlaceThreadGroup(team string, group int64, at time.Time, room ...pinned.Place) error {
	return twoSlkErr(s.call(twoSlkPlaceGroupCall(group, at, room), func(st *pinnedmodel.Store) any {
		if err := st.PlacePinnedThreadGroup(team, group, at, room...); err != nil {
			return err
		}
		return nil
	}))
}

func (s *twoSlkService) NewThreadGroup(k pinned.Key, name string) error {
	return twoSlkErr(s.call(fmt.Sprintf("NewThreadGroup %s %q", k.Thread[:3], name), func(st *pinnedmodel.Store) any {
		if _, err := st.NewPinnedThreadGroup(k, name, twoSlkNow); err != nil {
			return err
		}
		return nil
	}))
}

func (s *twoSlkService) EditThreadGroup(g pinned.ThreadGroup) error {
	return twoSlkErr(s.call(fmt.Sprintf("EditThreadGroup %+v", g), func(st *pinnedmodel.Store) any {
		if err := st.EditPinnedThreadGroup(g); err != nil {
			return err
		}
		return nil
	}))
}

func (s *twoSlkService) Ungroup(team string, group int64) error {
	return twoSlkErr(s.call(fmt.Sprintf("Ungroup %d", group), func(st *pinnedmodel.Store) any {
		if err := st.UngroupPinnedThreads(team, group); err != nil {
			return err
		}
		return nil
	}))
}

// twoSlkStoreCalls is the service's methods that read or write the
// store, each one step of a job; twoSlkLocalCalls is the ones the check
// answers with nothing. TestPinnedTwoSlks_KnowsEveryServiceMethod holds
// both to the interfaces.
var (
	twoSlkStoreCalls = []string{"Pins", "SavePin", "ChangePin", "Unpin", "Version", "ThreadGroups", "PlaceThread", "PlaceThreadBack", "PlaceThreadGroup", "NewThreadGroup", "EditThreadGroup", "Ungroup"}
	twoSlkLocalCalls = []string{"CachedThread", "ReadThread", "Member", "UserInfo", "OwnVersion"}
)

// twoSlkCall is one call of the real code that queued jobs on a slk's
// writer: the slk as it was, and the call. A job of the writer's queue
// answers into a channel that takes one answer, and the check runs one
// job in many worlds, so for each run it makes the call again and takes
// the job from the queue the call filled.
type twoSlkCall struct {
	pre twoSlkSlk
	do  func(a *App) (tea.Cmd, bool)
}

// twoSlkJob is one job of a slk's writer queue, with the store's answers
// to the calls it has made so far.
type twoSlkJob struct {
	label   string      // what it is, with what it captured; a write's is its store call
	his     bool        // the write of a move of his
	stamp   uint64      // a read's stamp
	call    *twoSlkCall // the call that queued it
	at, of  int         // it is job at of the of jobs the call queued
	answers []any       // the store's answers so far
	before  [][]any     // the answers to the call's jobs before it, which the call's Cmd waits for too
	// What the check keeps of a write, to judge Kept when it lands.
	k        pinned.Key
	want     twoSlkWant  // his: the thread as the move left it
	own      bool        // a change slk made on its own
	was, now pinned.Pin  // own: the pin as slk held it, and as the change left it
	drop     *twoSlkDrop // his: the drop the write stores, nil for a move that is none
}

// twoSlkDrop is a drop of his as its write stores it: the thread k in
// the group in, or the group whose block he dropped, at the place at,
// with the entries the drop moved to make room.
type twoSlkDrop struct {
	k     pinned.Key
	in    int64
	group int64
	at    time.Time
	room  []pinned.Place
}

// twoSlkEntry names a thread or a group whose place the check keeps.
type twoSlkEntry struct {
	k     pinned.Key
	group int64
}

// twoSlkLoad is a slk's load of the pins: loadPinnedThreads' Cmd, and
// the store's answers to it so far.
type twoSlkLoad struct {
	run     tea.Cmd
	answers []any
}

// twoSlkWant is a thread as his last move on it left it.
type twoSlkWant struct {
	pinned                                     bool
	pinnedAt, settled, unsettled, snooze, woke int64
	autoSettled, untilWoken                    bool
}

func twoSlkWantOf(p pinned.Pin) twoSlkWant {
	u := func(t time.Time) int64 {
		if t.IsZero() {
			return 0
		}
		return t.Unix()
	}
	return twoSlkWant{true, u(p.PinnedAt), u(p.SettledAt), u(p.UnsettledAt), u(p.SnoozeUntil), u(p.WokeAt), p.AutoSettled, p.UntilWoken}
}

// twoSlkSlk is one slk: what the check carries of its pinnedThreads and
// its writer between steps, its queue, its poll and the messages on
// their way to its update loop.
type twoSlkSlk struct {
	loaded               bool
	version              int64
	edits                uint64
	entries              map[pinned.Key]pinned.Pin
	editedAt             map[pinned.Key]uint64
	groups               []pinned.ThreadGroup
	reloading, reloadDue bool
	missed               int64
	own                  map[int64]bool
	queue                []twoSlkJob
	load                 *twoSlkLoad
	inbox                []tea.Msg
	pollLast             int64
	ownVersion           int64 // its handle's: the version its latest write moved the store to
}

// twoSlkWorld is one state: the store, the two slks, and what the check
// keeps to judge it (who moved the store to each version, his last move
// on each thread, the events still allowed).
type twoSlkWorld struct {
	store *pinnedmodel.Store
	slk   [2]twoSlkSlk
	wrote map[int64]int
	want  map[pinned.Key]twoSlkWant
	left  map[string]int
	// What his drops left, for Kept: the group of each thread he dropped,
	// and the place of each thread and group a drop of his placed or
	// moved to make room, in nanoseconds from the check's clock.
	in     map[pinned.Key]int64
	places map[twoSlkEntry]int64
}

func (w *twoSlkWorld) clone() *twoSlkWorld {
	c := &twoSlkWorld{store: w.store.Clone(), wrote: maps.Clone(w.wrote), want: maps.Clone(w.want), left: maps.Clone(w.left),
		in: maps.Clone(w.in), places: maps.Clone(w.places)}
	for i, s := range w.slk {
		s.entries, s.editedAt, s.own = maps.Clone(s.entries), maps.Clone(s.editedAt), maps.Clone(s.own)
		s.groups, s.queue, s.inbox = slices.Clone(s.groups), slices.Clone(s.queue), slices.Clone(s.inbox)
		if s.load != nil {
			load := *s.load
			s.load = &load
		}
		c.slk[i] = s
	}
	return c
}

func (w *twoSlkWorld) version() int64 {
	v, _ := w.store.PinnedThreadsVersion()
	return v
}

func (w *twoSlkWorld) stored(k pinned.Key) (pinned.Pin, bool) {
	pins, _ := w.store.PinnedThreads(k.Team)
	for _, p := range pins {
		if p.Key == k {
			return p, true
		}
	}
	return pinned.Pin{}, false
}

func twoSlkAnswerText(answer any) string {
	switch a := answer.(type) {
	case nil:
		return "ok"
	case error:
		return "refused: " + a.Error()
	case []pinned.Pin:
		out := make([]string, len(a))
		for i, p := range a {
			out[i] = twoSlkPinText(p)
		}
		return "[" + strings.Join(out, " ") + "]"
	}
	return fmt.Sprint(answer)
}

func twoSlkMsgText(m tea.Msg, rank func(uint64) int) string {
	switch m := m.(type) {
	case pinnedReloadedMsg:
		return fmt.Sprintf("reloaded stamp=%d %s %v err=%v", rank(m.stamp), twoSlkAnswerText(m.pins), m.groups, m.err)
	case PinnedThreadsLoadedMsg:
		return fmt.Sprintf("loaded v=%d %s %v err=%v", m.Version, twoSlkAnswerText(m.Pins), m.Groups, m.Err)
	case pinnedWriteFailedMsg:
		return "write failed: " + m.err.Error()
	}
	return fmt.Sprintf("%T", m)
}

// key names the state: two worlds with one key go on alike. A slk's
// count of edits only ever matters by its order against the stamps of
// its reads, so the key holds each by its rank; a version a slk holds
// as its own matters only while it is past the one the slk has read;
// and the two slks are alike, so a world and the same world with the
// two slks swapped have one key.
func (w *twoSlkWorld) key() [sha256.Size]byte {
	var slk [2]string
	for i := range w.slk {
		var b strings.Builder
		s := &w.slk[i]
		counts := []uint64{s.edits}
		for _, at := range s.editedAt {
			counts = append(counts, at)
		}
		for _, j := range s.queue {
			counts = append(counts, j.stamp)
		}
		for _, m := range s.inbox {
			if r, ok := m.(pinnedReloadedMsg); ok {
				counts = append(counts, r.stamp)
			}
		}
		slices.Sort(counts)
		counts = slices.Compact(counts)
		rank := func(n uint64) int { return slices.Index(counts, n) }
		fmt.Fprintf(&b, "\n|slk loaded=%v v=%d edits=%d reloading=%v due=%v poll=%d groups=%v", s.loaded, s.version, rank(s.edits), s.reloading, s.reloadDue, s.pollLast, s.groups)
		if s.missed > 0 {
			fmt.Fprintf(&b, " missed=%d", s.missed)
		}
		if s.ownVersion > s.version {
			fmt.Fprintf(&b, " handle=%d", s.ownVersion)
		}
		keys := slices.Collect(maps.Keys(s.entries))
		sort.Slice(keys, func(x, y int) bool { return keys[x].Thread < keys[y].Thread })
		for _, k := range keys {
			fmt.Fprintf(&b, " %s", twoSlkPinText(s.entries[k]))
		}
		edited := slices.Collect(maps.Keys(s.editedAt))
		sort.Slice(edited, func(x, y int) bool { return edited[x].Thread < edited[y].Thread })
		for _, k := range edited {
			fmt.Fprintf(&b, " edited:%s=%d", k.Thread, rank(s.editedAt[k]))
		}
		b.WriteString(" own=")
		for _, v := range slices.Sorted(maps.Keys(s.own)) {
			if v > s.version {
				fmt.Fprintf(&b, "%d,", v)
			}
		}
		b.WriteString(" wrote=")
		for _, v := range slices.Sorted(maps.Keys(w.wrote)) {
			if w.wrote[v] == i {
				fmt.Fprintf(&b, "%d,", v)
			}
		}
		if s.load != nil {
			b.WriteString("\n load:")
			for _, a := range s.load.answers {
				b.WriteString(" " + twoSlkAnswerText(a))
			}
		}
		for _, j := range s.queue {
			fmt.Fprintf(&b, "\n job %q stamp=%d his=%v %d/%d:", j.label, rank(j.stamp), j.his, j.at, j.of)
			for _, answers := range append(slices.Clone(j.before), j.answers) {
				b.WriteString(" |")
				for _, a := range answers {
					b.WriteString(" " + twoSlkAnswerText(a))
				}
			}
		}
		for _, m := range s.inbox {
			fmt.Fprintf(&b, "\n msg %s", twoSlkMsgText(m, rank))
		}
		slk[i] = b.String()
	}
	if slk[1] < slk[0] {
		slk[0], slk[1] = slk[1], slk[0]
	}
	var b strings.Builder
	b.WriteString(w.store.String() + slk[0] + slk[1])
	fmt.Fprintf(&b, "\n|left=%v", w.left)
	wants := slices.Collect(maps.Keys(w.want))
	sort.Slice(wants, func(x, y int) bool { return wants[x].Thread < wants[y].Thread })
	for _, k := range wants {
		fmt.Fprintf(&b, " want:%s=%+v", k.Thread, w.want[k])
	}
	for _, k := range slices.SortedFunc(maps.Keys(w.in), func(x, y pinned.Key) int { return strings.Compare(x.Thread, y.Thread) }) {
		fmt.Fprintf(&b, " in:%s=%d", k.Thread, w.in[k])
	}
	for _, e := range slices.SortedFunc(maps.Keys(w.places), func(x, y twoSlkEntry) int {
		return strings.Compare(fmt.Sprint(x), fmt.Sprint(y))
	}) {
		fmt.Fprintf(&b, " place:%v=%d", e, w.places[e])
	}
	return sha256.Sum256([]byte(b.String()))
}

// quiet says every write has landed and every slk has read: no job
// waits, no message is on its way, and each poll has seen the store's
// version.
func (w *twoSlkWorld) quiet() bool {
	for i := range w.slk {
		s := &w.slk[i]
		if !s.loaded || len(s.queue) > 0 || s.load != nil || len(s.inbox) > 0 || s.reloading || s.pollLast != w.version() {
			return false
		}
	}
	return true
}

// twoSlkCheck runs the worlds: two real Apps, one per slk, that every
// world borrows for a step.
type twoSlkCheck struct {
	t       *testing.T
	apps    [2]*App
	svcs    [2]*twoSlkService
	writers [2]*pinnedWriter
	w       *twoSlkWorld // the world being stepped
	fine    bool         // the run takes a job one store call per step
	inJob   bool
	broke   map[string]string // the sentences the step being taken broke, each with how
	reached map[string]int
}

func newTwoSlkCheck(t *testing.T) *twoSlkCheck {
	t.Helper()
	c := &twoSlkCheck{t: t, reached: map[string]int{}}
	for i := range c.apps {
		a := newHarnessApp(t, withApp(func(a *App) {
			a.activeTeamID = "T1"
			a.currentUserID = "USELF"
		}))
		a.SetNowFunc(func() time.Time { return twoSlkNow })
		c.apps[i] = a
		c.svcs[i] = &twoSlkService{c: c, i: i}
		// running: the check runs the queue's jobs itself, a store call
		// at a time, so the writer must never start its own goroutine.
		c.writers[i] = &pinnedWriter{running: true}
	}
	return c
}

func (c *twoSlkCheck) note(what string) { c.reached[what]++ }

// enter puts s, slk i, into its App and answers the App.
func (c *twoSlkCheck) enter(s *twoSlkSlk, i int) *App {
	a, wr := c.apps[i], c.writers[i]
	wr.queue, wr.own = nil, maps.Clone(s.own)
	p := &a.pinnedThreads
	*p = pinnedThreads{svc: c.svcs[i], writer: wr, missed: s.missed,
		after: func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }}
	if !s.loaded {
		return a
	}
	p.team, p.version, p.edits = "T1", s.version, s.edits
	p.reloading, p.reloadDue = s.reloading, s.reloadDue
	p.groups, p.editedAt = slices.Clone(s.groups), maps.Clone(s.editedAt)
	p.entries = make(map[pinned.Key]*pinnedEntry, len(s.entries))
	for k, pin := range s.entries {
		p.entries[k] = &pinnedEntry{pin: pin}
	}
	return a
}

// act makes do, a call of the real code on the update loop, in slk i of
// w, reads the slk back out of its App, and queues the jobs the call
// queued on the writer, which jobs describes. It answers how many, or
// -1 when do says the call was refused.
func (c *twoSlkCheck) act(w *twoSlkWorld, i int, do func(a *App) (tea.Cmd, bool), jobs func(s *twoSlkSlk, n int) []twoSlkJob) int {
	c.t.Helper()
	c.w = w
	s, wr := &w.slk[i], c.writers[i]
	call := &twoSlkCall{pre: *s, do: do}
	call.pre.queue, call.pre.inbox, call.pre.load = nil, nil, nil
	a := c.enter(s, i)
	root, ok := do(a)
	if !ok {
		return -1
	}
	p := &a.pinnedThreads
	s.loaded = p.team != ""
	s.version, s.edits, s.reloading, s.reloadDue, s.missed = p.version, p.edits, p.reloading, p.reloadDue, p.missed
	s.groups, s.editedAt, s.own = slices.Clone(p.groups), maps.Clone(p.editedAt), maps.Clone(wr.own)
	s.entries = make(map[pinned.Key]pinned.Pin, len(p.entries))
	for k, e := range p.entries {
		s.entries[k] = e.pin
	}
	queued := len(wr.queue)
	wr.queue = nil
	if queued == 0 {
		c.take(w, i, root)
		return 0
	}
	described := jobs(s, queued)
	if len(described) != queued {
		c.t.Fatalf("the call queued %d jobs on the writer and the check describes %d: say what the new job is where the check makes this call", queued, len(described))
	}
	for j := range described {
		described[j].call, described[j].at, described[j].of = call, j, queued
	}
	s.queue = append(slices.Clone(s.queue), described...)
	return queued
}

// take runs root, the Cmd a call answered with, once every job it waits
// for has run, and keeps the messages the check follows.
func (c *twoSlkCheck) take(w *twoSlkWorld, i int, root tea.Cmd) {
	c.t.Helper()
	for _, m := range drainCmds(root) {
		switch m.(type) {
		case pinnedReloadedMsg, pinnedWriteFailedMsg, pinnedChangeFailedMsg, PinnedThreadsLoadedMsg:
			w.slk[i].inbox = append(slices.Clone(w.slk[i].inbox), m)
		case pinnedUsersMsg:
			c.t.Fatalf("a message waits for a user lookup: the check's threads have no messages, so no user is to look up")
		}
	}
}

// reads describes the read of the pins a call may have queued.
func twoSlkReads(s *twoSlkSlk, n int) []twoSlkJob {
	if n != 1 {
		return nil
	}
	known := slices.Collect(maps.Keys(s.entries))
	sort.Slice(known, func(x, y int) bool { return known[x].Thread < known[y].Thread })
	return []twoSlkJob{{label: fmt.Sprintf("read known=%v", known), stamp: s.edits}}
}

// run runs a job's closure with the store's answers to it so far. When
// live it then makes one more store call and stops at the one after.
// It answers whether the job ran to its end.
func (c *twoSlkCheck) run(i int, closure func(), answers []any, live bool) (done bool) {
	svc := c.svcs[i]
	svc.answers, svc.next, svc.replay, svc.saw, svc.said = slices.Clone(answers), 0, !live, nil, nil
	c.inJob = true
	defer func() {
		c.inJob = false
		if r := recover(); r != nil {
			if _, paused := r.(twoSlkPause); !paused {
				panic(r)
			}
		}
	}()
	closure()
	return true
}

// step runs job, slk i's, on: one store call of it in a fine run, all of
// it in the others. It says what the job did and whether it is done. A job that ends as the last its call queued
// puts the call's messages on their way to the slk's update loop.
func (c *twoSlkCheck) step(w *twoSlkWorld, i int, job *twoSlkJob) (text string, done bool) {
	c.t.Helper()
	svc, wr, s := c.svcs[i], c.writers[i], &w.slk[i]
	c.w = w
	root, _ := job.call.do(c.enter(&job.call.pre, i))
	queue := wr.queue
	wr.queue = nil
	if len(queue) != job.of {
		c.t.Fatalf("the call that queued job %q queued %d jobs and now queues %d: the same slk and the same call must queue the same jobs", job.label, job.of, len(queue))
	}
	last := job.at == job.of-1
	if last {
		wr.own = map[int64]bool{} // what the jobs before it noted is in s.own already
		for j, answers := range job.before {
			if !c.run(i, queue[j], answers, false) {
				c.t.Fatalf("job %d of the call that queued %q did not end on the answers it ended on before", j, job.label)
			}
		}
	}
	wr.own = maps.Clone(s.own)
	before := w.version()
	done = c.run(i, queue[job.at], job.answers, true)
	if len(svc.saw) == 0 {
		c.t.Fatalf("job %q made no store call in its step", job.label)
	}
	job.answers = svc.answers
	s.own = maps.Clone(wr.own)
	wrote := slices.ContainsFunc(svc.saw, func(call string) bool { return !slices.Contains([]string{"Version", "Pins", "ThreadGroups"}, call) })
	switch landed := w.version() != before; {
	case wrote && job.his && job.drop != nil:
		if slices.ContainsFunc(job.answers, func(a any) bool { _, refused := a.(error); return refused }) {
			// The store kept what it held: what his drops before left
			// still stands.
			c.note("a drop the store refused")
			break
		}
		w.dropLanded(*job.drop)
		if len(job.drop.room) > 0 {
			c.note("a drop that made room")
		}
	case wrote && job.his:
		// His save has landed: the store holds the thread as his move
		// left it, whatever landed before it.
		w.want[job.k] = job.want
	case wrote && job.own && landed:
		w.ownChangeLanded(job.k, job.was, job.now)
		if stored, _ := w.stored(job.k); !samePin(stored, job.now) {
			c.note("a change slk made on its own that landed beside a write it had not read")
		}
	case wrote && job.own:
		c.note("a change slk made on its own that the store refused")
	}
	if after := w.version(); after != before {
		w.wrote[after] = i
	} else if wrote {
		c.note("a write that changed nothing")
		for v, by := range w.wrote {
			if by != i && v > s.version {
				c.note("a write that changed nothing while the store held a write of the other slk this one had not read")
			}
		}
	}
	for _, saw := range svc.saw {
		if job.own && strings.HasPrefix(saw, "SavePin") {
			c.t.Fatalf("slk %d saved the whole pin (%s) for a change it made on its own. %s", i+1, saw, twoSlkOwnChange)
		}
		if isRead := slices.Contains([]string{"Version", "Pins", "ThreadGroups"}, saw); !isRead && saw != job.label {
			c.t.Fatalf("the check described a job as %q and it wrote %q: the description is what tells two states apart", job.label, saw)
		}
	}
	text = strings.Join(svc.said, ", ")
	if done && last {
		c.take(w, i, root)
	}
	return text, done
}

// twoSlkEvent is one step a world can take: do answers what happened,
// and false when the world cannot take it.
type twoSlkEvent struct {
	kind string
	do   func(c *twoSlkCheck, w *twoSlkWorld) (string, bool)
}

// hisWriteWaits says a move of his is still to be written.
func (w *twoSlkWorld) hisWriteWaits() bool {
	for i := range w.slk {
		for _, j := range w.slk[i].queue {
			if j.his {
				return true
			}
		}
	}
	return false
}

func (w *twoSlkWorld) spend(kind string) bool {
	// What slk does on its own (a verdict, the timer, a mention) waits
	// for nothing. What he does waits for his move before it.
	if w.left[kind] == 0 || w.hisWriteWaits() && kind != "verdict" && kind != "timer" && kind != "return" {
		return false
	}
	w.left[kind]--
	return true
}

// twoSlkMoves is how the check makes each of his moves that pinnedMove
// makes, and twoSlkDrops is the moves it makes through the page's own
// actions in its place (hePlaces, and heGroups for a group picked from
// the menu). A test at the end of the file holds both to pinned's own.
var (
	twoSlkMoves = map[pinned.Move]pinned.SnoozeChoice{
		pinned.MovePin:      "",
		pinned.MoveUnpin:    "",
		pinned.MoveSettle:   "",
		pinned.MoveUnsettle: "",
		pinned.MoveSnooze:   pinned.Snooze1h,
		pinned.MoveWake:     "",
	}
	twoSlkDrops = []pinned.Move{pinned.MovePlace}
	// twoSlkMovesLeftOut is his moves the check does not make, each with
	// why: they write the list of threads without a pin, which the
	// check's store (pinnedmodel.Store) does not keep. Two slks making
	// them are held on two Apps over one real cache
	// (unpinnedthreads_fork_test.go).
	twoSlkMovesLeftOut = map[pinned.Move]string{
		pinned.MoveUnpinInPlace: "to the pins it is an unpin, which the check makes; it lists the thread without a pin in the same store write (TestUnpinnedTwoSlks_AnUnpinInPlaceKeepsTheRowInBoth)",
		pinned.MoveClose:        "pinnedMove does not make it, and it writes no pin: it takes a thread out of the list (TestUnpinnedTwoSlks_ACloseTakesTheRowOutOfBothAndStopsNothing)",
	}
)

// dropLanded takes a drop of his that the store took into what his
// drops left: the thread's group, its place or the group's, and the
// places of the entries it moved to make room.
func (w *twoSlkWorld) dropLanded(d twoSlkDrop) {
	if d.group != 0 {
		w.places[twoSlkEntry{group: d.group}] = twoSlkPlaceNanos(d.at)
	} else {
		w.in[d.k], w.places[twoSlkEntry{k: d.k}] = d.in, twoSlkPlaceNanos(d.at)
	}
	for _, r := range d.room {
		w.places[twoSlkEntry{k: r.Key, group: r.Group}] = twoSlkPlaceNanos(r.At)
	}
}

// forgetDrops drops what his drops left of k: he unpinned it, and a pin
// of it again is a new row.
func (w *twoSlkWorld) forgetDrops(k pinned.Key) {
	delete(w.in, k)
	delete(w.places, twoSlkEntry{k: k})
}

// heMoves is his move m on k in slk i.
func heMoves(i int, m pinned.Move, k pinned.Key) twoSlkEvent {
	return twoSlkEvent{"move", func(c *twoSlkCheck, w *twoSlkWorld) (string, bool) {
		if !w.slk[i].loaded || !w.spend("move") {
			return "", false
		}
		stored, isStored := w.stored(k)
		shown, isShown := w.slk[i].entries[k]
		if c.act(w, i, func(a *App) (tea.Cmd, bool) {
			_, cmd, err := a.pinnedMove(m, k, twoSlkMoves[m])
			return cmd, err == nil
		}, func(s *twoSlkSlk, n int) []twoSlkJob {
			if n != 1 {
				return nil
			}
			if m == pinned.MoveUnpin {
				return []twoSlkJob{{label: "Unpin " + k.Thread[:3], his: true}}
			}
			return []twoSlkJob{{label: "SavePin " + twoSlkPinText(s.entries[k]), his: true}}
		}) < 0 {
			return "", false
		}
		w.want[k] = twoSlkWant{}
		if after, ok := w.slk[i].entries[k]; ok {
			w.want[k] = twoSlkWantOf(after)
		} else {
			w.forgetDrops(k)
		}
		if q := w.slk[i].queue; len(q) > 0 && q[len(q)-1].his {
			q[len(q)-1].k, q[len(q)-1].want = k, w.want[k]
		}
		if isStored != isShown || isStored && !samePin(stored, shown) {
			c.note("a move of his in a slk that had not read the other's write")
		}
		return fmt.Sprintf("slk %d: he makes the move %q on %s", i+1, m, k.Thread[:3]), true
	}}
}

// aVerdictLands is the judge's verdict on k's newest message, named
// name, landing in slk i: a change slk makes on its own.
func aVerdictLands(i int, k pinned.Key, name string) twoSlkEvent {
	return twoSlkEvent{"verdict", func(c *twoSlkCheck, w *twoSlkWorld) (string, bool) {
		was, pinnedHere := w.slk[i].entries[k]
		if !pinnedHere || !w.spend("verdict") {
			return "", false
		}
		stored, isStored := w.stored(k)
		// notePinnedVerdict has no Cmd to answer with: its write's
		// goes out with the update's (pinnedOwed).
		if c.act(w, i, func(a *App) (tea.Cmd, bool) {
			e := a.pinnedThreads.entries[k]
			e.bot, e.track.lastMsg = "UBOT", twoSlkLast(name)
			a.notePinnedVerdict(AgentWorkingVerdictMsg{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread,
				Key: workingJudgeKey(e.track.lastMsg), State: AgentIdle})
			return a.pinnedOwed(nil), true
		}, func(s *twoSlkSlk, n int) []twoSlkJob { return twoSlkOwnWrites(n, k, was, s.entries[k]) }) < 1 {
			return "", false
		}
		if !isStored || !samePin(stored, was) {
			c.note("a change slk made on its own in a slk that had not read the other's write")
		}
		return fmt.Sprintf("slk %d: the verdict %s lands on %s", i+1, name, k.Thread[:3]), true
	}}
}

// aMentionArrives is a message that mentions him arriving on k in slk
// i: a snoozed thread wakes and a settled one comes back to the list
// (pinnedReturns), a change slk makes on its own.
func aMentionArrives(i int, k pinned.Key) twoSlkEvent {
	return twoSlkEvent{"return", func(c *twoSlkCheck, w *twoSlkWorld) (string, bool) {
		was, pinnedHere := w.slk[i].entries[k]
		if !pinnedHere || !w.spend("return") {
			return "", false
		}
		stored, isStored := w.stored(k)
		if c.act(w, i, func(a *App) (tea.Cmd, bool) {
			a.pinnedReturns(a.pinnedThreads.entries[k], pinned.MentionArrived, twoSlkNow)
			return a.pinnedOwed(nil), true
		}, func(s *twoSlkSlk, n int) []twoSlkJob { return twoSlkOwnWrites(n, k, was, s.entries[k]) }) < 1 {
			return "", false
		}
		if !isStored || !samePin(stored, was) {
			c.note("a change slk made on its own in a slk that had not read the other's write")
		}
		return fmt.Sprintf("slk %d: a mention arrives on %s and brings it back", i+1, k.Thread[:3]), true
	}}
}

// heOpens is him opening k in slk i's thread panel: a thread that woke
// no longer reads "Woke" (notePinnedOpen), a change slk makes on its
// own, at his act.
func heOpens(i int, k pinned.Key) twoSlkEvent {
	return twoSlkEvent{"open", func(c *twoSlkCheck, w *twoSlkWorld) (string, bool) {
		was, pinnedHere := w.slk[i].entries[k]
		if !pinnedHere || !w.spend("open") {
			return "", false
		}
		stored, isStored := w.stored(k)
		if c.act(w, i, func(a *App) (tea.Cmd, bool) {
			a.notePinnedOpen(messages.MessageItem{}, nil, k.Channel, k.Thread)
			return a.pinnedOwed(nil), true
		}, func(s *twoSlkSlk, n int) []twoSlkJob { return twoSlkOwnWrites(n, k, was, s.entries[k]) }) < 1 {
			return "", false
		}
		if !isStored || !samePin(stored, was) {
			c.note("a change slk made on its own in a slk that had not read the other's write")
		}
		return fmt.Sprintf("slk %d: he opens %s, which no longer reads Woke", i+1, k.Thread[:3]), true
	}}
}

// ownChangeLanded takes a change slk made on its own, which the store
// took, into what his last move on k left, when every column it wrote
// held what his move left. When one did not, the change was made on a
// thread he has moved since: it lands only ahead of his save, which
// then stands, and anything else Kept fails on.
func (w *twoSlkWorld) ownChangeLanded(k pinned.Key, was, now pinned.Pin) {
	want, ok := w.want[k]
	if !ok || !want.pinned {
		return
	}
	a, b := twoSlkWantOf(was), twoSlkWantOf(now)
	after := want
	for _, f := range []struct{ after, want, was, now *int64 }{
		{&after.settled, &want.settled, &a.settled, &b.settled}, {&after.unsettled, &want.unsettled, &a.unsettled, &b.unsettled},
		{&after.snooze, &want.snooze, &a.snooze, &b.snooze}, {&after.woke, &want.woke, &a.woke, &b.woke},
	} {
		if *f.was == *f.now {
			continue
		}
		if *f.want != *f.was {
			return
		}
		*f.after = *f.now
	}
	for _, f := range []struct{ after, want, was, now *bool }{
		{&after.autoSettled, &want.autoSettled, &a.autoSettled, &b.autoSettled}, {&after.untilWoken, &want.untilWoken, &a.untilWoken, &b.untilWoken},
	} {
		if *f.was == *f.now {
			continue
		}
		if *f.want != *f.was {
			return
		}
		*f.after = *f.now
	}
	w.want[k] = after
}

// twoSlkOwnWrites describes the one write a change slk made on its own
// on k queued: the pin as it was and as the change left it.
func twoSlkOwnWrites(n int, k pinned.Key, was, now pinned.Pin) []twoSlkJob {
	if n != 1 {
		return nil
	}
	return []twoSlkJob{{label: "ChangePin " + twoSlkPinText(was) + " to " + twoSlkPinText(now), own: true, k: k, was: was, now: now}}
}

// theTimerFires is slk i's pinned timer: a snooze that ran out wakes,
// and a thread quiet for seven days settles.
func theTimerFires(i int) twoSlkEvent {
	return twoSlkEvent{"timer", func(c *twoSlkCheck, w *twoSlkWorld) (string, bool) {
		s := &w.slk[i]
		if !s.loaded || !w.spend("timer") {
			return "", false
		}
		was := maps.Clone(s.entries)
		var changed []pinned.Key
		if c.act(w, i, func(a *App) (tea.Cmd, bool) {
			// Slk settles a thread by itself only once it has read it
			// again since it started: here it has.
			for _, e := range a.pinnedThreads.entries {
				e.checked = true
			}
			a.pinnedTick(pinnedTickMsg{gen: a.pinnedThreads.tickGen})
			return a.pinnedOwed(nil), true
		}, func(s *twoSlkSlk, n int) []twoSlkJob {
			var jobs []twoSlkJob
			for _, k := range []pinned.Key{twoSlkX, twoSlkY} {
				if now, ok := s.entries[k]; ok && !samePin(was[k], now) {
					changed = append(changed, k)
					jobs = append(jobs, twoSlkOwnWrites(1, k, was[k], now)...)
				}
			}
			return jobs
		}) < 1 {
			return "", false
		}
		var did []string
		for _, k := range changed {
			now := s.entries[k]
			if stored, isStored := w.stored(k); !isStored || !samePin(stored, was[k]) {
				c.note("a change slk made on its own in a slk that had not read the other's write")
			}
			if now.AutoSettled && !was[k].AutoSettled {
				c.note("the timer settling a thread quiet for seven days")
				did = append(did, "settles "+k.Thread[:3])
				continue
			}
			did = append(did, "wakes "+k.Thread[:3])
			// The timer ends the snooze this slk shows, which is his
			// only while it is still the snooze he last set.
			if want, until := w.want[k], was[k].SnoozeUntil.Unix(); !want.pinned || want.snooze != until || want.untilWoken {
				c.note("the timer ending a snooze he had since changed")
			}
		}
		return fmt.Sprintf("slk %d: its timer fires and %s", i+1, strings.Join(did, ", ")), true
	}}
}

// aJobSteps is one store call of the job at the head of slk i's queue.
func aJobSteps(i int) twoSlkEvent {
	return twoSlkEvent{"job", func(c *twoSlkCheck, w *twoSlkWorld) (string, bool) {
		s := &w.slk[i]
		if len(s.queue) == 0 {
			return "", false
		}
		job := s.queue[0]
		text, done := c.step(w, i, &job)
		if !done {
			s.queue[0] = job
			return fmt.Sprintf("slk %d: its job %q: %s", i+1, job.label, text), true
		}
		s.queue = slices.Clone(s.queue[1:])
		if job.at < job.of-1 {
			s.queue[0].before = append(slices.Clone(job.before), job.answers)
		}
		return fmt.Sprintf("slk %d: its job %q: %s, and ends", i+1, job.label, text), true
	}}
}

// aMessageArrives is message n of those on their way to slk i's update
// loop arriving: a reload's pins, a failed write, a load.
func aMessageArrives(i, n int) twoSlkEvent {
	return twoSlkEvent{"message", func(c *twoSlkCheck, w *twoSlkWorld) (string, bool) {
		s := &w.slk[i]
		if n >= len(s.inbox) {
			return "", false
		}
		m := s.inbox[n]
		s.inbox = slices.Delete(slices.Clone(s.inbox), n, n+1)
		was, edited := maps.Clone(s.entries), maps.Clone(s.editedAt)
		if c.act(w, i, func(a *App) (tea.Cmd, bool) { return reducePinnedMsg(a, m) }, twoSlkReads) < 0 {
			c.t.Fatalf("reducePinnedMsg did not take a %T", m)
		}
		switch m := m.(type) {
		case pinnedReloadedMsg:
			for k, at := range edited {
				before, wasShown := was[k]
				after, isShown := s.entries[k]
				if at > m.stamp && (wasShown != isShown || wasShown && !samePin(before, after)) {
					c.broke["Held"] = fmt.Sprintf("slk %d changed %s after it queued a read of the pins, and the read, landing, put the thread back as the store had it: %s became %s", i+1, k.Thread[:3], twoSlkPinText(before), twoSlkPinText(after))
				}
			}
			for _, pin := range m.pins {
				if edited[pin.Key] > m.stamp && !samePin(was[pin.Key], pin) {
					c.note("a reload that left alone a thread this slk changed after the read was queued")
				}
			}
			if !maps.EqualFunc(was, s.entries, samePin) {
				c.note("a reload that brought another slk's change")
			}
			if s.reloading {
				c.note("a second reload for a version that moved during the first")
			}
		case PinnedThreadsLoadedMsg:
			c.note("a slk that started again and loaded")
		}
		return fmt.Sprintf("slk %d: its update loop takes %s", i+1, twoSlkMsgText(m, func(n uint64) int { return int(n) })), true
	}}
}

// itsPollReads is slk i's version poll reading a version it has not
// seen, and the update loop taking the message it sends. This is
// cmd/slk's pollPinnedVersion: it sends a version only when it differs
// from the one it read last.
func itsPollReads(i int) twoSlkEvent {
	return twoSlkEvent{"poll", func(c *twoSlkCheck, w *twoSlkWorld) (string, bool) {
		s, v := &w.slk[i], w.version()
		if v == s.pollLast {
			return "", false
		}
		s.pollLast = v
		was := s.version
		queued := c.act(w, i, func(a *App) (tea.Cmd, bool) {
			cmd, _ := reducePinnedMsg(a, PinnedVersionMsg{Version: v})
			return cmd, true
		}, twoSlkReads)
		what := "reads the pins again"
		switch {
		case !s.loaded:
			what = "has no pins loaded yet"
		case queued == 0 && s.reloading:
			what = "is reading already, and will read once more"
		case queued == 0 && was == v:
			what = "has that version already"
		case queued == 0:
			what = "takes it for its own write's echo and reads nothing"
			c.note("an echo that read nothing")
		}
		return fmt.Sprintf("slk %d: its poll reads version %d, and it %s", i+1, v, what), true
	}}
}

// itStartsAgain is slk i quitting and starting: everything it held in
// memory is gone, its poll starts at the store's version, and it loads.
func itStartsAgain(i int) twoSlkEvent {
	return twoSlkEvent{"restart", func(c *twoSlkCheck, w *twoSlkWorld) (string, bool) {
		for _, j := range w.slk[i].queue {
			if j.his {
				return "", false
			}
		}
		if !w.spend("restart") {
			return "", false
		}
		w.slk[i] = twoSlkSlk{pollLast: w.version()}
		w.slk[i].load = &twoSlkLoad{run: c.enter(&w.slk[i], i).loadPinnedThreads("T1")}
		return fmt.Sprintf("slk %d: it quits and starts again", i+1), true
	}}
}

// itsLoadSteps is one store call of slk i's load.
func itsLoadSteps(i int) twoSlkEvent {
	return twoSlkEvent{"load", func(c *twoSlkCheck, w *twoSlkWorld) (string, bool) {
		s := &w.slk[i]
		if s.load == nil {
			return "", false
		}
		load, svc := *s.load, c.svcs[i]
		c.w = w
		var loaded tea.Msg
		done := c.run(i, func() { loaded = load.run() }, load.answers, true)
		load.answers = svc.answers
		text := strings.Join(svc.said, ", ")
		if !done {
			s.load = &load
			return fmt.Sprintf("slk %d: its load: %s", i+1, text), true
		}
		s.load = nil
		s.inbox = append(slices.Clone(s.inbox), loaded)
		return fmt.Sprintf("slk %d: its load: %s, and ends", i+1, text), true
	}}
}

// heGroups is one of his acts on thread groups in slk i, through the
// page's own actions: a new group for k, k into group (0: out of its
// group), or the group ungrouped.
func heGroups(i int, what string, k pinned.Key, group int) twoSlkEvent {
	return twoSlkEvent{"group", func(c *twoSlkCheck, w *twoSlkWorld) (string, bool) {
		s := &w.slk[i]
		if _, pinnedHere := s.entries[k]; !pinnedHere || !w.spend("group") {
			return "", false
		}
		// group is the place of a group in this slk's list, 0 for none.
		var id int64
		if group > 0 {
			if group > len(s.groups) {
				return "", false
			}
			id = s.groups[group-1].ID
		}
		target := gui.Target{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread}
		var (
			label string
			drop  *twoSlkDrop
			do    func(a *App) (tea.Cmd, pageOutcome)
		)
		switch what {
		case "new":
			label = fmt.Sprintf("NewThreadGroup %s %q", k.Thread[:3], "Bikes")
			do = func(a *App) (tea.Cmd, pageOutcome) {
				return a.pageNewThreadGroup(gui.Action{Target: target, Args: &gui.NewThreadGroup{Name: "Bikes"}})
			}
		case "set":
			// The menu's group item is a drop that keeps the row's place.
			at := s.entries[k].PlaceAt
			label, drop = twoSlkPlaceThreadCall(k, id, at, nil), &twoSlkDrop{k: k, in: id, at: at}
			do = func(a *App) (tea.Cmd, pageOutcome) {
				return a.pageSetThreadGroup(gui.Action{Target: target, Args: &gui.SetThreadGroup{Group: id}})
			}
		case "ungroup":
			if id == 0 {
				return "", false
			}
			label = fmt.Sprintf("Ungroup %d", id)
			do = func(a *App) (tea.Cmd, pageOutcome) {
				return a.pageUngroupThreads(gui.Action{Target: target, Args: &gui.UngroupThreads{Group: id}})
			}
		}
		// A group's write and the read that follows it: the read is
		// left out when the slk is reading already.
		if c.act(w, i, func(a *App) (tea.Cmd, bool) {
			cmd, out := do(a)
			return cmd, out.State == gui.Done
		}, func(s *twoSlkSlk, n int) []twoSlkJob {
			jobs := []twoSlkJob{{label: label, his: true, drop: drop}}
			if n == 2 {
				jobs = append(jobs, twoSlkReads(s, 1)...)
			}
			return jobs
		}) < 1 {
			return "", false // refused, or the thread was there already
		}
		if drop == nil {
			// A new group and an ungroup move threads between groups the
			// check does not follow: what his drops left of groups ends.
			clear(w.in)
		}
		return fmt.Sprintf("slk %d: he groups: %s", i+1, label), true
	}}
}

// hePlaces is a drop of his in slk i, through the page's own actions,
// aimed at the list as that slk draws it: k at the top of the list's
// top level ("top"), at its bottom ("bottom"), between its first two
// entries ("between"), on the header of the group at place group of
// this slk's list ("join"), or back in activity order ("auto"); with no
// k, that group's block at the top or the bottom of the list.
func hePlaces(i int, where string, k pinned.Key, group int) twoSlkEvent {
	return twoSlkEvent{"place", func(c *twoSlkCheck, w *twoSlkWorld) (string, bool) {
		s := &w.slk[i]
		if !s.loaded || !w.spend("place") {
			return "", false
		}
		var id int64
		if group > 0 {
			if group > len(s.groups) {
				return "", false
			}
			id = s.groups[group-1].ID
		}
		_, pinnedHere := s.entries[k]
		if k != (pinned.Key{}) && !pinnedHere {
			return "", false
		}
		stored, isStored := w.stored(k)
		shown := s.entries[k]
		var (
			label string
			drop  twoSlkDrop
		)
		if c.act(w, i, func(a *App) (tea.Cmd, bool) {
			moving := pinnedGroupItemID(id)
			if k != (pinned.Key{}) {
				moving = gui.PinnedKey(k)
			}
			// The two rows the drop lands between, as the page names them.
			items, _, _ := a.pinnedSlotItems(0, moving, a.now())
			above, below := "", ""
			switch {
			case where == "between" && len(items) < 2:
				return nil, false
			case where == "between":
				above, below = items[0].id, items[1].id
			case where == "top" && len(items) > 0:
				below = items[0].id
			case where == "bottom" && len(items) > 0:
				above = items[len(items)-1].id
			}
			var (
				cmd tea.Cmd
				out pageOutcome
			)
			switch target := (gui.Target{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread}); {
			case k == (pinned.Key{}):
				cmd, out = a.pagePlaceThreadGroup(gui.Action{Args: &gui.PlaceThreadGroup{Group: id, Above: above, Below: below}})
			case where == "join":
				cmd, out = a.pagePlaceThread(gui.Action{Target: target, Args: &gui.PlaceThread{Group: id}})
			case where == "auto":
				cmd, out = a.pagePlaceThread(gui.Action{Target: target, Args: &gui.PlaceThread{Auto: true}})
			default:
				cmd, out = a.pagePlaceThread(gui.Action{Target: target, Args: &gui.PlaceThread{Above: above, Below: below}})
			}
			// What the drop stores is what Undo's record of it holds.
			if moves := a.pinnedThreads.moves; out.State == gui.Done && len(moves) > 0 {
				r := moves[len(moves)-1]
				if r.group != 0 {
					label, drop = twoSlkPlaceGroupCall(r.group, r.groupAfter, r.room), twoSlkDrop{group: r.group, at: r.groupAfter, room: r.room}
				} else {
					label = twoSlkPlaceThreadCall(r.key, r.after.ThreadGroup, r.after.PlaceAt, r.room)
					drop = twoSlkDrop{k: r.key, in: r.after.ThreadGroup, at: r.after.PlaceAt, room: r.room}
				}
			}
			return cmd, out.State == gui.Done
		}, func(s *twoSlkSlk, n int) []twoSlkJob {
			jobs := []twoSlkJob{{label: label, his: true, drop: &drop}}
			if n == 2 {
				jobs = append(jobs, twoSlkReads(s, 1)...)
			}
			return jobs
		}) < 1 {
			return "", false // refused, or it was there already
		}
		if k != (pinned.Key{}) && (!isStored || !samePin(stored, shown)) {
			c.note("a drop of his in a slk that had not read the other's write")
		}
		return fmt.Sprintf("slk %d: he drops: %s", i+1, label), true
	}}
}

// twoSlkRun is one small run: the store both slks start with loaded,
// how many of each kind of event may happen, the events, and what the
// run must reach.
type twoSlkRun struct {
	name   string
	fine   bool // a job takes one step per store call, where the others take one step per job
	start  []pinned.Pin
	groups [][]pinned.Key // each a group of start's threads, named for its place here
	left   map[string]int
	events []twoSlkEvent
	reach  []string
}

// twoSlkFinding is the first state found that breaks a sentence, with
// the steps that led to it.
type twoSlkFinding struct {
	sentence string
	what     string
	steps    []string
}

func (f twoSlkFinding) String() string {
	var b strings.Builder
	fmt.Fprintf(&b, "%s: %s\n", f.sentence, f.what)
	for i, s := range f.steps {
		fmt.Fprintf(&b, "  %2d. %s\n", i+1, s)
	}
	return b.String()
}

// judge is the sentences w breaks, each with what breaks it.
func (w *twoSlkWorld) judge() map[string]string {
	broken := map[string]string{}
	for i := range w.slk {
		for v := range w.slk[i].own {
			if v <= w.slk[i].version {
				continue // read already: slk never asks about it again
			}
			if by, ok := w.wrote[v]; !ok || by != i {
				broken["Own"] = fmt.Sprintf("slk %d holds version %d as its own write, and slk %d moved the store to it: slk %d will read nothing when its poll reports it", i+1, v, by+1, i+1)
			}
		}
	}
	if !w.quiet() {
		return broken
	}
	pins, _ := w.store.PinnedThreads("T1")
	stored := map[pinned.Key]pinned.Pin{}
	for _, p := range pins {
		stored[p.Key] = p
	}
	groups, _ := w.store.PinnedThreadGroups("T1")
	for i := range w.slk {
		s := &w.slk[i]
		if !maps.EqualFunc(s.entries, stored, samePin) {
			broken["Same"] = fmt.Sprintf("every write has landed and every slk has read, and slk %d shows %s where the store holds %s", i+1, twoSlkPinsText(s.entries), twoSlkPinsText(stored))
		} else if shown := s.groupsShown(); !slices.Equal(shown, groups) {
			broken["Same"] = fmt.Sprintf("every write has landed and every slk has read, and slk %d shows the groups %v where the store lists %v", i+1, shown, groups)
		}
	}
	for k, want := range w.want {
		pin, isStored := stored[k]
		switch {
		case !want.pinned && isStored:
			broken["Gone"] = fmt.Sprintf("he unpinned %s and made no move on it since, and the store holds it again: %s", k.Thread[:3], twoSlkPinText(pin))
		case want.pinned && !isStored:
			broken["Kept"] = fmt.Sprintf("his last move left %s pinned, and the store no longer holds it", k.Thread[:3])
		case want.pinned && twoSlkWantOf(pin) != want:
			broken["Kept"] = fmt.Sprintf("his last move left %s as %+v, and the store holds %s", k.Thread[:3], want, twoSlkPinText(pin))
		}
	}
	// A thread no longer pinned, or a group no longer listed, has no
	// group or place to keep.
	for k, in := range w.in {
		if pin, isStored := stored[k]; isStored && pin.ThreadGroup != in {
			broken["Kept"] = fmt.Sprintf("his last drop of %s left it in group %d, and the store holds %s", k.Thread[:3], in, twoSlkPinText(pin))
		}
	}
	for e, at := range w.places {
		if e.group != 0 {
			if n := slices.IndexFunc(groups, func(g pinned.ThreadGroup) bool { return g.ID == e.group }); n >= 0 && twoSlkPlaceNanos(groups[n].PlaceAt) != at {
				broken["Kept"] = fmt.Sprintf("his last drop left group %d at the place %+d, and the store holds it at %+d", e.group, at, twoSlkPlaceNanos(groups[n].PlaceAt))
			}
			continue
		}
		if pin, isStored := stored[e.k]; isStored && twoSlkPlaceNanos(pin.PlaceAt) != at {
			broken["Kept"] = fmt.Sprintf("his last drop left %s at the place %+d, and the store holds %s", e.k.Thread[:3], at, twoSlkPinText(pin))
		}
	}
	return broken
}

// groupsShown is the groups slk draws: those it holds that a thread it
// shows is in (pinnedGroupsDrawn). It goes on holding a group whose
// last thread left, as the store keeps the row, and draws it no more.
func (s *twoSlkSlk) groupsShown() []pinned.ThreadGroup {
	threads := make(map[pinned.Key]pinned.Thread, len(s.entries))
	for k, pin := range s.entries {
		threads[k] = pinned.Thread{Pin: pin}
	}
	return pinnedGroupsDrawn(s.groups, threads)
}

func twoSlkPinsText(pins map[pinned.Key]pinned.Pin) string {
	keys := slices.Collect(maps.Keys(pins))
	sort.Slice(keys, func(x, y int) bool { return keys[x].Thread < keys[y].Thread })
	out := make([]string, len(keys))
	for i, k := range keys {
		out[i] = twoSlkPinText(pins[k])
	}
	return "[" + strings.Join(out, " ") + "]"
}

// twoSlkResult is what a run found.
type twoSlkResult struct {
	states   int
	findings map[string]twoSlkFinding
	fired    map[string]int
}

// explore runs r breadth-first from its start: every event on every
// state, each new state judged once. A state that breaks a sentence is
// reported with the shortest run of steps that reaches it, and is not
// gone on from.
func (c *twoSlkCheck) explore(r twoSlkRun) twoSlkResult {
	c.t.Helper()
	c.fine = r.fine
	start := &twoSlkWorld{store: pinnedmodel.New(), wrote: map[int64]int{}, want: map[pinned.Key]twoSlkWant{}, left: maps.Clone(r.left),
		in: map[pinned.Key]int64{}, places: map[twoSlkEntry]int64{}}
	for _, p := range r.start {
		if err := start.store.SavePinnedThread(p); err != nil {
			c.t.Fatal(err)
		}
		start.want[p.Key] = twoSlkWantOf(p)
	}
	for n, members := range r.groups {
		for _, k := range members {
			if _, err := start.store.NewPinnedThreadGroup(k, fmt.Sprintf("Group %d", n+1), twoSlkNow); err != nil {
				c.t.Fatal(err)
			}
		}
	}
	pins, _ := start.store.PinnedThreads("T1")
	groups, _ := start.store.PinnedThreadGroups("T1")
	for i := range start.slk {
		s := &start.slk[i]
		s.loaded, s.version, s.pollLast = true, start.version(), start.version()
		s.groups = slices.Clone(groups)
		s.entries = map[pinned.Key]pinned.Pin{}
		for _, p := range pins {
			s.entries[p.Key] = p
		}
	}
	type node struct {
		w      *twoSlkWorld
		parent int
		step   string
	}
	nodes := []node{{w: start, parent: -1}}
	seen := map[[sha256.Size]byte]bool{start.key(): true}
	res := twoSlkResult{findings: map[string]twoSlkFinding{}, fired: map[string]int{}}
	for at := 0; at < len(nodes); at++ {
		if len(nodes) > 400000 {
			c.t.Fatalf("the run %q passed 400,000 states: it is no longer a small run. Lower what it allows (twoSlkRun.left)", r.name)
		}
		for _, e := range r.events {
			w := nodes[at].w.clone()
			c.broke = map[string]string{}
			step, ok := e.do(c, w)
			if !ok {
				continue
			}
			res.fired[e.kind]++
			for i := range w.slk {
				if len(w.slk[i].inbox) > 3 {
					c.t.Fatalf("slk %d has %d messages on their way and the runs deliver three (aMessageArrives): add the fourth to twoSlkEvents", i+1, len(w.slk[i].inbox))
				}
			}
			key := w.key()
			if seen[key] && len(c.broke) == 0 {
				continue
			}
			seen[key] = true
			broken := w.judge()
			maps.Copy(broken, c.broke)
			for sentence, what := range broken {
				if _, found := res.findings[sentence]; found {
					continue
				}
				steps := []string{step}
				for n := at; nodes[n].parent >= 0; n = nodes[n].parent {
					steps = append(steps, nodes[n].step)
				}
				slices.Reverse(steps)
				res.findings[sentence] = twoSlkFinding{sentence, what, steps}
			}
			if len(broken) > 0 {
				continue
			}
			if w.quiet() && len(w.wrote) >= 2 {
				writers := map[int]bool{}
				for _, by := range w.wrote {
					writers[by] = true
				}
				if len(writers) == 2 {
					c.note("a quiet state after both slks wrote, each showing the store")
				}
			}
			nodes = append(nodes, node{w: w, parent: at, step: step})
		}
	}
	res.states = len(seen)
	return res
}

// twoSlkEvents is the events per names for each slk, and the steps every
// run has: a job's, a message's arrival, the poll's read.
func twoSlkEvents(per func(i int) []twoSlkEvent) []twoSlkEvent {
	var out []twoSlkEvent
	for i := range 2 {
		out = append(out, per(i)...)
		out = append(out, aJobSteps(i), aMessageArrives(i, 0), aMessageArrives(i, 1), aMessageArrives(i, 2), itsPollReads(i))
	}
	return out
}

// hisMoves is each of moves on k in slk i.
func hisMoves(i int, k pinned.Key, moves ...pinned.Move) []twoSlkEvent {
	var out []twoSlkEvent
	for _, m := range moves {
		out = append(out, heMoves(i, m, k))
	}
	return out
}

// twoSlkRuns is the small runs. Each allows few events on purpose: what
// goes wrong between two slks goes wrong within a handful of steps, and
// the check has to run with the suite.
func twoSlkRuns() []twoSlkRun {
	hourAgo := twoSlkNow.Add(-time.Hour)
	x := pinned.Pin{Key: twoSlkX, PinnedAt: hourAgo, VerdictKey: workingJudgeKey(twoSlkLast("m1")), VerdictState: pinned.AgentIdle}
	y := pinned.Pin{Key: twoSlkY, PinnedAt: hourAgo}
	z := pinned.Pin{Key: twoSlkZ, PinnedAt: hourAgo}
	snoozed := x
	snoozed.SnoozeUntil = twoSlkNow.Add(-time.Minute)
	// The threads of the changes slk makes on its own that write the
	// columns his moves write: one snoozed until woken and one settled,
	// which a mention brings back; one that woke, which he opens; one
	// quiet for eight days, which the timer settles.
	untilWoken, settled, woke, quietLong := y, y, y, y
	untilWoken.Key, settled.Key, woke.Key, quietLong.Key = twoSlkX, twoSlkX, twoSlkX, twoSlkX
	untilWoken.UntilWoken = true
	settled.SettledAt = hourAgo.Add(time.Minute)
	woke.WokeAt = twoSlkNow.Add(-time.Minute)
	quietLong.PinnedAt = twoSlkNow.Add(-8 * 24 * time.Hour)
	const (
		echo    = "an echo that read nothing"
		brought = "a reload that brought another slk's change"
		quiet   = "a quiet state after both slks wrote, each showing the store"
		unread  = "a change slk made on its own in a slk that had not read the other's write"
		refused = "a change slk made on its own that the store refused"
		beside  = "a change slk made on its own that landed beside a write it had not read"

		dropUnread = "a drop of his in a slk that had not read the other's write"
	)
	settle, unsettle, snooze, wake, unpin, pin := pinned.MoveSettle, pinned.MoveUnsettle, pinned.MoveSnooze, pinned.MoveWake, pinned.MoveUnpin, pinned.MovePin
	return []twoSlkRun{
		{
			name:  "a move of his in one slk, a verdict landing in the other",
			start: []pinned.Pin{x},
			left:  map[string]int{"move": 1, "verdict": 2},
			events: twoSlkEvents(func(i int) []twoSlkEvent {
				return append(hisMoves(i, twoSlkX, settle, snooze, unpin), aVerdictLands(i, twoSlkX, "m1"), aVerdictLands(i, twoSlkX, "m2"))
			}),
			reach: []string{echo, brought, quiet, unread, "a reload that left alone a thread this slk changed after the read was queued"},
		},
		{
			name:  "a write of one slk that changes nothing, beside a write of the other's",
			fine:  true,
			start: []pinned.Pin{x},
			left:  map[string]int{"move": 1, "verdict": 2},
			events: twoSlkEvents(func(i int) []twoSlkEvent {
				return append(hisMoves(i, twoSlkX, settle, unpin), aVerdictLands(i, twoSlkX, "m1"), aVerdictLands(i, twoSlkX, "m2"))
			}),
			reach: []string{echo, brought, "a write that changed nothing",
				"a write that changed nothing while the store held a write of the other slk this one had not read"},
		},
		{
			name:  "two moves of his, one in each slk",
			start: []pinned.Pin{x},
			left:  map[string]int{"move": 2, "verdict": 1},
			events: twoSlkEvents(func(i int) []twoSlkEvent {
				return append(hisMoves(i, twoSlkX, settle, unsettle, snooze, wake, unpin, pin), aVerdictLands(i, twoSlkX, "m2"))
			}),
			reach: []string{echo, brought, quiet, "a move of his in a slk that had not read the other's write",
				"a second reload for a version that moved during the first"},
		},
		{
			name:  "a snooze that ran out, each slk's timer, and a move of his",
			start: []pinned.Pin{snoozed},
			left:  map[string]int{"move": 2, "timer": 2},
			events: twoSlkEvents(func(i int) []twoSlkEvent {
				return append(hisMoves(i, twoSlkX, settle, wake, snooze), theTimerFires(i))
			}),
			reach: []string{echo, brought, quiet, "a write that changed nothing", "the timer ending a snooze he had since changed"},
		},
		{
			name:  "a slk that starts again while the other writes",
			fine:  true,
			start: []pinned.Pin{x},
			left:  map[string]int{"move": 1, "verdict": 1, "restart": 1},
			events: twoSlkEvents(func(i int) []twoSlkEvent {
				return append(hisMoves(i, twoSlkX, settle, unpin), aVerdictLands(i, twoSlkX, "m2"), itStartsAgain(i), itsLoadSteps(i))
			}),
			reach: []string{echo, "a slk that started again and loaded"},
		},
		{
			name:  "thread groups from both slks",
			start: []pinned.Pin{x, y},
			left:  map[string]int{"group": 2},
			events: twoSlkEvents(func(i int) []twoSlkEvent {
				return []twoSlkEvent{heGroups(i, "new", twoSlkX, 0), heGroups(i, "new", twoSlkY, 0),
					heGroups(i, "set", twoSlkY, 1), heGroups(i, "set", twoSlkX, 0), heGroups(i, "ungroup", twoSlkX, 1)}
			}),
			reach: []string{echo, brought, quiet},
		},
		{
			name:  "a drop of his in each slk, between rows that leave no room and at the list's ends",
			start: []pinned.Pin{x, y, z},
			left:  map[string]int{"place": 2},
			events: twoSlkEvents(func(i int) []twoSlkEvent {
				return []twoSlkEvent{hePlaces(i, "between", twoSlkZ, 0), hePlaces(i, "between", twoSlkX, 0),
					hePlaces(i, "top", twoSlkY, 0), hePlaces(i, "bottom", twoSlkX, 0), hePlaces(i, "auto", twoSlkX, 0)}
			}),
			reach: []string{echo, brought, quiet, dropUnread, "a drop that made room"},
		},
		{
			name:  "a drop of his in one slk, a move of his and a verdict in the other",
			start: []pinned.Pin{x, y},
			left:  map[string]int{"place": 1, "move": 1, "verdict": 1},
			events: twoSlkEvents(func(i int) []twoSlkEvent {
				return append(hisMoves(i, twoSlkX, settle, unpin), hePlaces(i, "top", twoSlkX, 0), aVerdictLands(i, twoSlkX, "m2"))
			}),
			reach: []string{echo, brought, quiet, unread, dropUnread, "a drop the store refused",
				"a move of his in a slk that had not read the other's write"},
		},
		{
			name:   "a group's drop in one slk, a thread dropped on its header or out of it in the other",
			start:  []pinned.Pin{x, y},
			groups: [][]pinned.Key{{twoSlkY}},
			left:   map[string]int{"place": 2},
			events: twoSlkEvents(func(i int) []twoSlkEvent {
				return []twoSlkEvent{hePlaces(i, "top", pinned.Key{}, 1), hePlaces(i, "bottom", pinned.Key{}, 1),
					hePlaces(i, "join", twoSlkX, 1), hePlaces(i, "top", twoSlkY, 0), hePlaces(i, "bottom", twoSlkX, 0)}
			}),
			reach: []string{echo, brought, quiet, dropUnread, "a drop the store refused"},
		},
		{
			name:  "a new group and an unpin of its thread",
			start: []pinned.Pin{x},
			left:  map[string]int{"group": 2, "move": 1},
			events: twoSlkEvents(func(i int) []twoSlkEvent {
				return append(hisMoves(i, twoSlkX, unpin), heGroups(i, "new", twoSlkX, 0))
			}),
			reach: []string{echo, brought},
		},
		{
			name:  "a mention that wakes a snoozed thread in one slk, a move of his in the other",
			start: []pinned.Pin{untilWoken},
			left:  map[string]int{"move": 1, "return": 2},
			events: twoSlkEvents(func(i int) []twoSlkEvent {
				return append(hisMoves(i, twoSlkX, snooze, wake, settle, unpin), aMentionArrives(i, twoSlkX))
			}),
			reach: []string{echo, brought, quiet, unread, refused},
		},
		{
			name:  "a mention that brings a settled thread back in one slk, a move of his in the other",
			start: []pinned.Pin{settled},
			left:  map[string]int{"move": 1, "return": 2},
			events: twoSlkEvents(func(i int) []twoSlkEvent {
				return append(hisMoves(i, twoSlkX, unsettle, snooze, unpin), aMentionArrives(i, twoSlkX))
			}),
			reach: []string{echo, brought, quiet, unread, refused},
		},
		{
			name:  "a thread that woke, opened in one slk, and a move of his in the other",
			start: []pinned.Pin{woke},
			left:  map[string]int{"move": 1, "open": 2},
			events: twoSlkEvents(func(i int) []twoSlkEvent {
				return append(hisMoves(i, twoSlkX, settle, snooze, unpin), heOpens(i, twoSlkX))
			}),
			reach: []string{echo, brought, quiet, unread, refused, beside},
		},
		{
			name:  "a thread quiet for seven days that each slk's timer settles, and a move of his",
			start: []pinned.Pin{quietLong},
			left:  map[string]int{"move": 1, "timer": 2},
			events: twoSlkEvents(func(i int) []twoSlkEvent {
				return append(hisMoves(i, twoSlkX, settle, snooze, unpin), theTimerFires(i))
			}),
			reach: []string{echo, brought, quiet, unread, refused, beside, "the timer settling a thread quiet for seven days"},
		},
	}
}

func TestPinnedTwoSlks_EveryOrderKeepsTheSentences(t *testing.T) {
	for _, r := range twoSlkRuns() {
		t.Run(r.name, func(t *testing.T) {
			c := newTwoSlkCheck(t)
			began := time.Now()
			res := c.explore(r)
			t.Logf("%d states in %s; events: %v", res.states, time.Since(began).Round(time.Millisecond), res.fired)
			for _, sentence := range []string{"Own", "Same", "Kept", "Gone", "Held"} {
				if f, found := res.findings[sentence]; found {
					t.Errorf("two slks on one cache break %s", f)
				}
			}
			// A run that reaches nothing passes whatever the code does.
			for _, what := range r.reach {
				if c.reached[what] == 0 {
					t.Errorf("the run never reached %s: it would pass whatever slk did there. Allow it more events (twoSlkRun.left) until it does", what)
				}
			}
			for _, e := range r.events {
				if res.fired[e.kind] == 0 {
					t.Errorf("no event of the kind %q ever happened in the run: it would pass whatever that event did", e.kind)
				}
			}
		})
	}
}

// The tests below hold the check to the code: each fails when the code
// gains a member the check does not know, and says where to add it.

func TestPinnedTwoSlks_KnowsEveryMove(t *testing.T) {
	file, err := parser.ParseFile(token.NewFileSet(), "../pinned/pinned.go", nil, 0)
	if err != nil {
		t.Fatal(err)
	}
	var moves []string
	for _, d := range file.Decls {
		g, ok := d.(*ast.GenDecl)
		if !ok || g.Tok != token.CONST {
			continue
		}
		for _, spec := range g.Specs {
			v := spec.(*ast.ValueSpec)
			if id, ok := v.Type.(*ast.Ident); ok && id.Name == "Move" {
				for i := range v.Names {
					lit, _ := strconv.Unquote(v.Values[i].(*ast.BasicLit).Value)
					moves = append(moves, lit)
				}
			}
		}
	}
	var known []string
	for m := range twoSlkMoves {
		known = append(known, string(m))
	}
	for _, m := range twoSlkDrops {
		known = append(known, string(m))
	}
	for m := range twoSlkMovesLeftOut {
		known = append(known, string(m))
	}
	slices.Sort(moves)
	slices.Sort(known)
	if len(moves) == 0 || !slices.Equal(moves, known) {
		t.Errorf("internal/pinned has the moves %v and the two-slk check makes %v: add the new move to twoSlkMoves (or to twoSlkDrops, with its event, when pinnedMove does not make it) and to a run of twoSlkRuns in pinnedthreads_twoslks_fork_test.go, so two slks making it are checked", moves, known)
	}
}

func TestPinnedTwoSlks_KnowsEveryServiceMethod(t *testing.T) {
	var methods []string
	for _, iface := range []reflect.Type{reflect.TypeFor[PinnedThreadService](), reflect.TypeFor[PinnedThreadGroupService]()} {
		for i := range iface.NumMethod() {
			methods = append(methods, iface.Method(i).Name)
		}
	}
	known := append(slices.Clone(twoSlkStoreCalls), twoSlkLocalCalls...)
	slices.Sort(methods)
	slices.Sort(known)
	if !slices.Equal(methods, known) {
		t.Errorf("PinnedThreadService and PinnedThreadGroupService have the methods %v and the two-slk check's service knows %v: give twoSlkService the new method in pinnedthreads_twoslks_fork_test.go, through call when it reads or writes the pinned tables (twoSlkStoreCalls), plainly when it does not (twoSlkLocalCalls)", methods, known)
	}
}

// twoSlkWriters is every function of internal/ui that queues a job on
// the pinned writer, with the event of the check that makes it, or why
// the check leaves it out.
var twoSlkWriters = map[string]string{
	"pinnedWrite":         "the writer itself: every write of a move of his below goes through it",
	"queuePinnedWrite":    "the writer itself: pinnedWrite and changePinned go through it",
	"savePinned":          "the writer itself: every save of a move of his goes through it",
	"changePinned":        "the writer itself: every change slk makes on its own goes through it",
	"pinnedGroupWrite":    "the writer itself: every group write below goes through it",
	"pinnedMove":          "event heMoves",
	"pinnedVersionMoved":  "events itsPollReads and aMessageArrives",
	"notePinnedVerdict":   "event aVerdictLands",
	"pinnedTick":          "event theTimerFires: a snooze that ran out, and a thread quiet for seven days",
	"pinnedReturns":       "event aMentionArrives",
	"notePinnedOpen":      "event heOpens",
	"placePinnedThread":   "events hePlaces and heGroups: a thread's drop, and the menu's group item, which ends in the same write",
	"setPinnedGroupPlace": "event hePlaces: a group's drop",
	"pageNewThreadGroup":  "event heGroups",
	"pageUngroupThreads":  "event heGroups",

	"undoPinnedMove":      "left out: Undo writes the thread as it was through savePinned or Unpin, the writes of a move of his, and after an unpin that emptied a group through PlaceThreadBack, as undoPinnedPlace does",
	"undoPinnedPlace":     "left out: Undo writes the thread's group and place as they were through PlaceThreadBack: PlaceThread, the write of a drop of his, which also makes the group again when its row is gone (the store's walk in internal/cache holds that)",
	"pageEditThreadGroup": "left out: writes a group's name and icon, no pin",
	"setPinnedTitles":     "left out: writes the title columns, which no whole-pin save carries (withTitlesOf)",
	"pageRenameThread":    "left out: writes the title columns, which no whole-pin save carries (withTitlesOf)",
	"sessionWriteThen":    "left out: writes the session tables, which move the pins' version and hold no pin",
	"sessionWrite":        "left out: writes the session tables",
	"continueByItself":    "left out: writes the session tables",
	"continueFailed":      "left out: writes the session tables",
	"decisionOver":        "left out: writes the session tables",
	"lostEndedByReader":   "left out: writes the session tables",
	"lostToAskedStop":     "left out: writes the session tables",
	"waits":               "left out: writes the session tables",
	"keepSession":         "left out: writes the session tables",
	"keepRecordOption":    "left out: writes the session tables",
	"keepOwnRowOption":    "left out: writes the session tables, and the thread's options row where it has none",
	"sessionStarted":      "left out: writes the session tables",
	"sessionsUnpinned":    "left out: writes the session tables",
	"readSessionRecords":  "left out: reads the session tables",
	"pinStored":           "left out: the job it queues reads the pins after the write that pins the thread (pinnedMove's or an Undo's, event heMoves) and writes nothing (TestStartSession_OnAListedThreadWaitsForThePinsWrite, TestUndo_OfAnUnpinContinuesOnlyOnceThePinIsStored)",
	"writeUnpinned":       "left out: writes the list of threads without a pin (unpinned_threads), no pin; two slks writing it are held on two Apps over one real cache (unpinnedthreads_fork_test.go)",
}

func TestPinnedTwoSlks_KnowsEveryWriter(t *testing.T) {
	pkgs, err := parser.ParseDir(token.NewFileSet(), ".", func(f fs.FileInfo) bool { return !strings.HasSuffix(f.Name(), "_test.go") }, 0)
	if err != nil {
		t.Fatal(err)
	}
	queues := map[string]bool{"savePinned": true, "changePinned": true, "pinnedWrite": true, "queuePinnedWrite": true, "pinnedGroupWrite": true, "sessionWrite": true, "sessionWriteThen": true, "enqueue": true}
	found := map[string]bool{}
	for _, file := range pkgs["ui"].Files {
		for _, d := range file.Decls {
			fn, ok := d.(*ast.FuncDecl)
			if !ok || fn.Body == nil || fn.Name.Name == "enqueue" {
				continue
			}
			ast.Inspect(fn.Body, func(n ast.Node) bool {
				if call, ok := n.(*ast.CallExpr); ok {
					if sel, ok := call.Fun.(*ast.SelectorExpr); ok && queues[sel.Sel.Name] {
						found[fn.Name.Name] = true
					}
				}
				return true
			})
		}
	}
	for name := range found {
		if twoSlkWriters[name] == "" {
			t.Errorf("%s queues a job on the pinned writer and the two-slk check does not know it: add an event that calls it to twoSlkEvents in pinnedthreads_twoslks_fork_test.go and name it in twoSlkWriters, or name it there with why two slks need no check of it", name)
		}
	}
	for name := range twoSlkWriters {
		if !found[name] {
			t.Errorf("twoSlkWriters names %s, which queues no job on the pinned writer any more: take it out of the table in pinnedthreads_twoslks_fork_test.go", name)
		}
	}
}

// twoSlkFields is every field of the pinned state and its writer: the
// ones the check carries from step to step, and why it starts each
// other one empty at every step.
var twoSlkFields = map[string]string{
	"pinnedThreads.svc":       "carried: the check's service",
	"pinnedThreads.team":      "carried",
	"pinnedThreads.entries":   "carried: each entry's pin",
	"pinnedThreads.groups":    "carried",
	"pinnedThreads.version":   "carried",
	"pinnedThreads.edits":     "carried",
	"pinnedThreads.editedAt":  "carried",
	"pinnedThreads.reloading": "carried",
	"pinnedThreads.reloadDue": "carried",
	"pinnedThreads.missed":    "carried",
	"pinnedThreads.owed":      "carried within a step: the check takes the Cmds an event's own changes owe as the event's (pinnedOwed)",
	"pinnedThreads.writer":    "carried",
	"pinnedThreads.after":     "carried: a timer that never fires; the check fires the tick itself",
	"pinnedWriter.queue":      "carried: the jobs, as the check's own queue",
	"pinnedWriter.own":        "carried",
	"twoSlkSlk.ownVersion":    "carried: the handle's OwnVersion, which the code keeps in cache.DB",
	"pinnedWriter.running":    "always true: the check runs the queue's jobs itself",
	"pinnedWriter.mu":         "no state",

	"pinnedThreads.gen":              "empty: counts changes for the view's cache",
	"pinnedThreads.held":             "empty: where a row is drawn",
	"pinnedThreads.viewOpen":         "empty: where a row is drawn",
	"pinnedThreads.frozen":           "empty: where a row is drawn",
	"pinnedThreads.holdUntil":        "empty: where a row is drawn",
	"pinnedThreads.offline":          "empty: where a row is drawn",
	"pinnedThreads.offlineAt":        "empty: where a row is drawn",
	"pinnedThreads.moves":            "empty: Undo's records; Undo is left out (twoSlkWriters)",
	"pinnedThreads.lastMove":         "empty: Undo's records",
	"pinnedThreads.failedAsk":        "empty: which verdict to ask for, no write of a pin",
	"pinnedThreads.loadErr":          "empty: the store of the check never fails a read",
	"pinnedThreads.groupsListFailed": "empty: the store of the check never fails a read",
	"pinnedThreads.changeRetryAt":    "empty: the store of the check never fails a write",
	"pinnedThreads.changeRetry":      "empty: the store of the check never fails a write",
	"pinnedThreads.loadRetry":        "empty: the store of the check never fails a read",
	"pinnedThreads.tickGen":          "empty: the check fires the tick of the generation the state holds",
	"pinnedThreads.tickAt":           "empty: the check fires the tick itself",
	"pinnedThreads.herdrSent":        "empty: what herdr was told",
	"pinnedThreads.users":            "empty: user names, no write of a pin",
	"pinnedThreads.wantUsers":        "empty: user names, no write of a pin",
	"pinnedThreads.memo":             "empty: the view's cache",
	"pinnedThreads.unpinned":         "empty: the threads listed without a pin, which the check's store does not keep; no write of a pin reads it (unpinnedthreads_fork_test.go holds two slks on it)",
}

func TestPinnedTwoSlks_KnowsEveryField(t *testing.T) {
	found := map[string]bool{}
	for _, typ := range []reflect.Type{reflect.TypeFor[pinnedThreads](), reflect.TypeFor[pinnedWriter]()} {
		for i := range typ.NumField() {
			name := typ.Name() + "." + typ.Field(i).Name
			found[name] = true
			if twoSlkFields[name] == "" {
				t.Errorf("%s is a field the two-slk check does not know: when it decides what a slk writes or whether it reads, carry it in twoSlkSlk (enter, act and key in pinnedthreads_twoslks_fork_test.go); either way name it in twoSlkFields", name)
			}
		}
	}
	found["twoSlkSlk.ownVersion"] = true
	for name := range twoSlkFields {
		if !found[name] {
			t.Errorf("twoSlkFields names %s, which is no field any more: take it out of the table in pinnedthreads_twoslks_fork_test.go", name)
		}
	}
}
