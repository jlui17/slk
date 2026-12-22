package ui

import (
	"context"
	"errors"
	"fmt"
	"reflect"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/pinned"
)

// storeService is a PinnedThreadService over fixed pins and threads
// that records every call slk makes of it. limited names how many times
// in a row a thread's read answers with a rate limit.
type storeService struct {
	pins    []pinned.Pin
	threads map[pinned.Key]CachedThread
	failing map[pinned.Key]error // CachedThread errors
	pinsErr error
	limited map[pinned.Key]int
	calls   []string
}

func (s *storeService) note(format string, args ...any) {
	s.calls = append(s.calls, fmt.Sprintf(format, args...))
}

func (s *storeService) Pins(team string) ([]pinned.Pin, error) {
	s.note("Pins %s", team)
	return s.pins, s.pinsErr
}
func (s *storeService) SavePin(p pinned.Pin) error { s.note("SavePin %s", p.Thread); return nil }
func (s *storeService) ChangePin(was, now pinned.Pin) error {
	s.note("ChangePin %s", was.Thread)
	return nil
}
func (s *storeService) Unpin(k pinned.Key) error { s.note("Unpin %s", k.Thread); return nil }
func (s *storeService) OwnVersion() int64        { return 0 }
func (s *storeService) Version() (int64, error)  { s.note("Version"); return 7, nil }
func (s *storeService) CachedThread(k pinned.Key) (CachedThread, error) {
	s.note("CachedThread %s", k.Thread)
	return s.threads[k], s.failing[k]
}
func (s *storeService) ReadThread(_ context.Context, k pinned.Key) (CachedThread, error) {
	s.note("ReadThread %s", k.Thread)
	if s.limited[k] > 0 {
		s.limited[k]--
		return CachedThread{}, &core.RateLimitedError{}
	}
	return s.threads[k], nil
}
func (s *storeService) Member(team, channel string) bool {
	s.note("Member %s %s", team, channel)
	return true
}
func (s *storeService) UserInfo(id string) (string, bool, bool) {
	s.note("UserInfo %s", id)
	return "", false, false
}

func storeKey(thread string) pinned.Key { return pinned.Key{Team: "T1", Channel: "C1", Thread: thread} }

func storeThread(thread string) CachedThread {
	return CachedThread{Root: core.MessageItem{TS: thread, Text: "root " + thread}, LastRead: thread}
}

// The load reads the version, then the pins, then each pin's cached
// thread, all inside its tea.Cmd; a thread the cache cannot read is left
// out. With no service there is no load.
func TestLoadPinnedThreads_ReadsTheVersionThenThePinsThenEachThread(t *testing.T) {
	app := newTestApp(t, withActiveTeam("T1"))
	if cmd := app.loadPinnedThreads("T1"); cmd != nil {
		t.Error("a load with no service installed")
	}
	a, b := storeKey("1.0"), storeKey("2.0")
	svc := &storeService{
		pins:    []pinned.Pin{{Key: a}, {Key: b}},
		threads: map[pinned.Key]CachedThread{a: storeThread("1.0")},
		failing: map[pinned.Key]error{b: errors.New("disk")},
	}
	app.SetPinnedThreadService(svc)
	cmd := app.loadPinnedThreads("T1")
	if len(svc.calls) != 0 {
		t.Fatalf("loadPinnedThreads called %v on the update loop", svc.calls)
	}
	got := cmd().(PinnedThreadsLoadedMsg)
	want := PinnedThreadsLoadedMsg{Team: "T1", Pins: svc.pins, Version: 7,
		Threads: map[pinned.Key]CachedThread{a: storeThread("1.0")}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("loaded %+v, want %+v", got, want)
	}
	if want := []string{"Version", "Pins T1", "CachedThread 1.0", "CachedThread 2.0"}; !reflect.DeepEqual(svc.calls, want) {
		t.Errorf("calls %v, want %v", svc.calls, want)
	}

	svc.pinsErr = errors.New("locked")
	if got := app.loadPinnedThreads("T1")().(PinnedThreadsLoadedMsg); got.Err != svc.pinsErr || got.Threads != nil {
		t.Errorf("a failed load answered %+v", got)
	}
}

// A round reads the open thread first when it is pinned, then the
// sidebar's rows in their order: those that need the user, the list, the
// quiet list, working, snoozed, settled.
func TestPinnedReadOrder_OpenFirstThenTheSidebar(t *testing.T) {
	k := func(s string) pinned.Key { return storeKey(s) }
	s := pinned.Sidebar{
		Top:        []pinned.Key{k("needs"), k("list"), k("open")},
		Needs:      1,
		QuietBelow: []pinned.Key{k("quiet")},
		Working:    []pinned.Key{k("working")},
		Snoozed:    []pinned.Key{k("snoozed")},
		Settled:    []pinned.Key{k("settled")},
	}
	for _, c := range []struct {
		open pinned.Key
		want []string
	}{
		{k("open"), []string{"open", "needs", "list", "quiet", "working", "snoozed", "settled"}},
		{k("settled"), []string{"settled", "needs", "list", "open", "quiet", "working", "snoozed"}},
		{k("not pinned"), []string{"needs", "list", "open", "quiet", "working", "snoozed", "settled"}},
		{pinned.Key{}, []string{"needs", "list", "open", "quiet", "working", "snoozed", "settled"}},
	} {
		var got []string
		for _, key := range pinnedReadOrder(c.open, s) {
			got = append(got, key.Thread)
		}
		if !reflect.DeepEqual(got, c.want) {
			t.Errorf("open %q: order %v, want %v", c.open.Thread, got, c.want)
		}
	}
}

// A round reads its threads in order, one message each; a round started
// while another is in progress stops the first, which then reads
// nothing more.
func TestPinnedReadRound_ReadsInOrderAndANewRoundStopsTheOld(t *testing.T) {
	a, b, c := storeKey("1.0"), storeKey("2.0"), storeKey("3.0")
	svc := &storeService{threads: map[pinned.Key]CachedThread{a: storeThread("1.0"), b: storeThread("2.0"), c: storeThread("3.0")}}
	var r pinnedReads
	first := r.round(svc, []pinned.Key{a, b, c})
	second := r.round(svc, []pinned.Key{c, a})
	if got := drainCmds(first); len(got) != 0 || len(svc.calls) != 0 {
		t.Errorf("the stopped round answered %v and called %v", got, svc.calls)
	}
	want := []tea.Msg{
		PinnedThreadReadMsg{Key: c, Thread: storeThread("3.0")},
		PinnedThreadReadMsg{Key: a, Thread: storeThread("1.0")},
	}
	if got := drainCmds(second); !reflect.DeepEqual(got, want) {
		t.Errorf("round answered %+v, want %+v", got, want)
	}
	if want := []string{"ReadThread 3.0", "ReadThread 1.0"}; !reflect.DeepEqual(svc.calls, want) {
		t.Errorf("calls %v, want %v", svc.calls, want)
	}
	if r.round(svc, nil) != nil || r.cancel != nil {
		t.Error("an empty round is a command, or keeps a cancel")
	}
}

// A thread Slack answers with a 429 is read again, up to
// pinnedReadTries in all; past that its message carries the 429.
func TestPinnedReadRound_A429IsReadAgain(t *testing.T) {
	a, b, c := storeKey("1.0"), storeKey("2.0"), storeKey("3.0")
	svc := &storeService{
		threads: map[pinned.Key]CachedThread{a: storeThread("1.0"), b: storeThread("2.0")},
		limited: map[pinned.Key]int{a: pinnedReadTries - 1, c: pinnedReadTries},
	}
	var r pinnedReads
	msgs := drainCmds(r.round(svc, []pinned.Key{a, b, c}))
	want := []string{"ReadThread 1.0", "ReadThread 1.0", "ReadThread 1.0", "ReadThread 2.0", "ReadThread 3.0", "ReadThread 3.0", "ReadThread 3.0"}
	if !reflect.DeepEqual(svc.calls, want) {
		t.Errorf("calls %v, want %v", svc.calls, want)
	}
	if len(msgs) != 3 {
		t.Fatalf("answered %v", msgs)
	}
	var limited *core.RateLimitedError
	if m := msgs[0].(PinnedThreadReadMsg); m.Err != nil || !reflect.DeepEqual(m.Thread, storeThread("1.0")) {
		t.Errorf("thread read on its last try answered %+v", m)
	}
	if m := msgs[2].(PinnedThreadReadMsg); !errors.As(m.Err, &limited) {
		t.Errorf("thread limited on every try answered %+v", m)
	}
}

// A round's reads and their messages through slk's update loop open
// nothing in the thread panel and write nothing: the service is asked
// for reads only.
func TestPinnedReadRound_OpensNothingAndWritesNothing(t *testing.T) {
	for _, open := range []bool{false, true} {
		app := newTestApp(t, withSize(120, 30), withActiveTeam("T1"))
		if open {
			openTestThread(app, "a reply")
		}
		a, b := pinned.Key{Team: "T1", Channel: "C2", Thread: "5.0"}, pinned.Key{Team: "T1", Channel: "C3", Thread: "6.0"}
		svc := &storeService{threads: map[pinned.Key]CachedThread{a: storeThread("5.0"), b: storeThread("6.0")}}
		app.SetPinnedThreadService(svc)
		panel := func() string {
			return fmt.Sprintf("empty %v %s/%s visible %v", app.threadPanel.IsEmpty(), app.threadPanel.ChannelID(), app.threadPanel.ThreadTS(), app.threadVisible)
		}
		before := panel()
		for _, msg := range drainCmds(app.pinnedReads.round(svc, []pinned.Key{a, b})) {
			_, cmd := app.Update(msg)
			for _, follow := range drainSkippingTimers(cmd) {
				app.Update(follow)
			}
		}
		if after := panel(); after != before {
			t.Errorf("thread panel %q became %q", before, after)
		}
		var reads []string
		for _, call := range svc.calls {
			if strings.HasPrefix(call, "SavePin") || strings.HasPrefix(call, "Unpin") {
				t.Errorf("open %v: a round's reads wrote a pin: %s", open, call)
			}
			if strings.HasPrefix(call, "ReadThread") {
				reads = append(reads, call)
			}
		}
		if want := []string{"ReadThread 5.0", "ReadThread 6.0"}; !reflect.DeepEqual(reads, want) {
			t.Errorf("open %v: reads %v, want %v", open, reads, want)
		}
	}
}
