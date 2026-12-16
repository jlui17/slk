package pinned

import (
	"slices"
	"testing"
	"time"
)

// Invented content only: the mock's workspace "Tidewater Bikes" and its
// agent "Claude".

var loc = time.FixedZone("PST", -8*60*60)

// now is Wednesday 9 December 2026, 10:02 AM.
var now = time.Date(2026, 12, 9, 10, 2, 0, 0, loc)

// at is a time of day, daysAgo days before now's day.
func at(h, m, daysAgo int) time.Time {
	return time.Date(2026, 12, 9-daysAgo, h, m, 0, 0, loc)
}

func key(id string) Key { return Key{Team: "T1", Channel: "C1", Thread: id} }

// th is a pinned thread, read again since slk started, pinned two days
// ago, its newest message the day before.
func th(id string, opts ...func(*Thread)) Thread {
	t := Thread{
		Pin: Pin{Key: key(id), PinnedAt: at(9, 0, 2)},
		Facts: Facts{
			Checked:     true,
			Title:       "Thread " + id,
			ChannelName: "kiosk-app",
			NewestAt:    at(9, 0, 1),
		},
	}
	for _, o := range opts {
		o(&t)
	}
	return t
}

func newest(a time.Time) func(*Thread) { return func(t *Thread) { t.Facts.NewestAt = a } }
func unread(n int) func(*Thread)       { return func(t *Thread) { t.Facts.Unread = n } }
func agent(s AgentState) func(*Thread) {
	return func(t *Thread) {
		t.Facts.AgentName = "Claude"
		t.Facts.Agent = s
	}
}
func asks(q string, a time.Time) func(*Thread) {
	return func(t *Thread) {
		agent(AgentBlocked)(t)
		t.Facts.AgentAsk = q
		t.Facts.AgentAskAt = a
	}
}
func mention(name, text string, a time.Time) func(*Thread) {
	return func(t *Thread) { t.Facts.Mention = &Mention{Name: name, Text: text, At: a} }
}
func session(s SessionState, since time.Time) func(*Thread) {
	return func(t *Thread) { t.Session.State = s; t.Session.Since = since }
}
func halted(cause string, since time.Time) func(*Thread) {
	return func(t *Thread) { session(StateHalted, since)(t); t.Session.HaltCause = cause }
}
func snoozedUntil(u time.Time) func(*Thread) { return func(t *Thread) { t.SnoozeUntil = u } }
func untilWoken() func(*Thread)              { return func(t *Thread) { t.UntilWoken = true } }
func settledAt(a time.Time) func(*Thread)    { return func(t *Thread) { t.SettledAt = a } }
func pending(before Group, a time.Time) func(*Thread) {
	return func(t *Thread) {
		t.Facts.AgentName = "Claude"
		t.Facts.VerdictPending = true
		t.Facts.GroupBefore = before
		t.Facts.PendingAt = a
	}
}
func notChecked() func(*Thread)    { return func(t *Thread) { t.Facts.Checked = false } }
func title(s string) func(*Thread) { return func(t *Thread) { t.Facts.Title = s } }

func keys(ids ...string) []Key {
	if len(ids) == 0 {
		return nil
	}
	out := make([]Key, len(ids))
	for i, id := range ids {
		out[i] = key(id)
	}
	return out
}

func ids(ks []Key) []string {
	out := make([]string, len(ks))
	for i, k := range ks {
		out[i] = k.Thread
	}
	return out
}

// where names the part of the sidebar k shows in and its index there:
// "needs", "list", "quiet", "working", "snoozed", "settled".
func where(s Sidebar, k Key) (string, int) {
	if i := slices.Index(s.Top, k); i >= 0 {
		if i < s.Needs {
			return "needs", i
		}
		return "list", i - s.Needs
	}
	for _, p := range []struct {
		name string
		ks   []Key
	}{{"quiet", s.QuietBelow}, {"working", s.Working}, {"snoozed", s.Snoozed}, {"settled", s.Settled}} {
		if i := slices.Index(p.ks, k); i >= 0 {
			return p.name, i
		}
	}
	return "", -1
}

func with(ts []Thread, id string, opts ...func(*Thread)) []Thread {
	out := slices.Clone(ts)
	for i := range out {
		if out[i].Thread == id {
			for _, o := range opts {
				o(&out[i])
			}
		}
	}
	return out
}

func assertWhere(t *testing.T, s Sidebar, id, part string, index int) {
	t.Helper()
	gotPart, gotIndex := where(s, key(id))
	if gotPart != part || gotIndex != index {
		t.Errorf("%s is at %s %d, want %s %d; sidebar top %v (needs %d), quiet %v, working %v, snoozed %v, settled %v",
			id, gotPart, gotIndex, part, index, ids(s.Top), s.Needs, ids(s.QuietBelow), ids(s.Working), ids(s.Snoozed), ids(s.Settled))
	}
}
