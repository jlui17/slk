package pinned

import (
	"slices"
	"testing"
	"time"
)

func TestIsThreadID(t *testing.T) {
	for s, want := range map[string]bool{
		"t-k3m9x2p7q1bz":     true,
		"t-000000000000":     true,
		"":                   false,
		"t-":                 false,
		"t-k3m9x2p7q1b":      false, // eleven
		"t-k3m9x2p7q1bzz":    false, // thirteen
		"t-K3M9X2P7Q1BZ":     false, // upper case makes no worktree name
		"t-k3m9/2p7q1bz":     false, // a slash would split the page's and the host's key
		"t-k3m9x2p7q1b\n":    false,
		"1765300000.000100":  false, // a Slack timestamp
		"T-k3m9x2p7q1bz":     false,
		" t-k3m9x2p7q1bz":    false,
		"C1/1765300000.0001": false,
	} {
		if got := IsThreadID(s); got != want {
			t.Errorf("IsThreadID(%q) = %v, want %v", s, got, want)
		}
	}
}

func TestKeyHasSlack(t *testing.T) {
	if !(Key{Team: "T1", Channel: "C1", Thread: "1765300000.000100"}).HasSlack() {
		t.Error("a pinned Slack thread has a Slack thread")
	}
	if (Key{Team: "T1", Thread: "t-k3m9x2p7q1bz"}).HasSlack() {
		t.Error("a thread with no channel has no Slack thread")
	}
}

// noSlack is a thread with no Slack thread as slk hands it to the rules:
// its pin, its title from his first prompt, and no fact from Slack.
func noSlack(id string, opts ...func(*Thread)) Thread {
	t := Thread{
		Pin:   Pin{Key: Key{Team: "T1", Thread: id}, PinnedAt: at(9, 0, 2), FirstPrompt: "Tidy the kiosk app's build"},
		Facts: Facts{Checked: true, Title: "Tidy the kiosk app's build", Root: "Tidy the kiosk app's build"},
	}
	for _, o := range opts {
		o(&t)
	}
	return t
}

// A thread with no Slack thread goes through the rules a pinned Slack
// thread does: it is never Checking, it needs him when its session asks,
// and he settles and snoozes it the same way.
func TestThreadWithNoSlack_ReadsByTheSameRules(t *testing.T) {
	const id = "t-k3m9x2p7q1bz"
	cases := []struct {
		name  string
		t     Thread
		group Group
		kind  Kind
		cause Cause
	}{
		{"quiet", noSlack(id), List, KindTime, NoCause},
		{"session asks", noSlack(id, session(StateAsks, at(9, 50, 0))), Needs, KindSessionWaits, SessionAsks},
		{"session halted", noSlack(id, session(StateHalted, at(9, 50, 0))), Needs, KindHalted, SessionHalted},
		{"session stopped", noSlack(id, session(StateStopped, at(9, 50, 0))), List, KindTime, NoCause},
		{"settled", noSlack(id, func(t *Thread) { t.SettledAt = at(9, 30, 0) }), Settled, KindSettled, NoCause},
		{"snoozed", noSlack(id, func(t *Thread) { t.SnoozeUntil = at(17, 0, 0) }), Snoozed, KindSnoozed, NoCause},
		{"woke", noSlack(id, func(t *Thread) { t.WokeAt = at(9, 30, 0) }), List, KindWoke, NoCause},
	}
	for _, c := range cases {
		if got := GroupOf(c.t, now); got != c.group {
			t.Errorf("%s: group %v, want %v", c.name, got, c.group)
		}
		if got := WordOf(c.t, now); got.Kind != c.kind {
			t.Errorf("%s: word %q of kind %q, want kind %q", c.name, got.Text, got.Kind, c.kind)
		}
		if got := CauseOf(c.t); got != c.cause {
			t.Errorf("%s: cause %v, want %v", c.name, got, c.cause)
		}
		if s := SentenceOf(c.t, now, DefaultOptions()); s.Word.Kind == KindChecking || s.Word.Kind == KindNotPinned {
			t.Errorf("%s: the sentence reads %q", c.name, s.Word.Text)
		}
	}
}

// It takes its place among pinned Slack threads by the same order: one
// whose session asks is among the rows that need him, a quiet one in
// the list by its newest activity, here the time it was made.
func TestThreadWithNoSlack_OrdersAmongSlackThreads(t *testing.T) {
	asksHim := noSlack("t-aaaaaaaaaaaa", session(StateAsks, at(9, 50, 0)))
	quiet := noSlack("t-bbbbbbbbbbbb", func(t *Thread) { t.PinnedAt = at(8, 0, 0) })
	slackNew := th("300.0", newest(at(9, 0, 0)))
	slackOld := th("100.0", newest(at(9, 0, 3)))
	s := Order([]Thread{slackOld, quiet, slackNew, asksHim}, nil, now, DefaultOptions())
	want := []Key{asksHim.Key, slackNew.Key, quiet.Key, slackOld.Key}
	if !slices.Equal(s.Top, want) || s.Needs != 1 {
		t.Fatalf("order %v with %d needing him, want %v with 1", s.Top, s.Needs, want)
	}
	if got := ActivityAt(quiet); !got.Equal(at(8, 0, 0)) {
		t.Errorf("its activity is %v, want when it was made", got.Format(time.Kitchen))
	}
}

// Its title is the one he typed, else the model's, else his first
// prompt's line.
func TestThreadWithNoSlack_TitleFallsBackToTheFirstPrompt(t *testing.T) {
	p := Pin{Key: Key{Team: "T1", Thread: "t-k3m9x2p7q1bz"}, FirstPrompt: "Tidy the kiosk app's build"}
	if got := TitleOf(p, p.FirstPrompt); got != "Tidy the kiosk app's build" {
		t.Errorf("title %q, want the first prompt", got)
	}
	p.AutoTitle = "Kiosk build tidy"
	if got := TitleOf(p, p.FirstPrompt); got != "Kiosk build tidy" {
		t.Errorf("title %q, want the model's", got)
	}
}
