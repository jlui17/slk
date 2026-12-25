package foldrules

import (
	"fmt"
	"testing"
)

// A message a Set was asked about is not read again until something its
// answer rests on is another: its text, sender, place or mention.
func TestMatch_AMessageAskedAboutAgainIsNotReadAgain(t *testing.T) {
	r := review()
	r.SenderStarts, r.FromApp, r.TextContains = "", false, "round"
	set := Compile([]Rule{r})
	read := 0
	ask := func(m Message, p Place) {
		text := m.Source
		m.Text = func() string { read++; return text }
		set.Match(p, m)
	}
	m := Message{Sender: "Noor Haddad", Source: "Round 1 is clean."}
	other, app, mention, edited := m, m, m, m
	other.Sender, app.FromApp, mention.MentionsReader, edited.Source = "Sam Okoro", true, true, "Round 2 is clean."
	thread := kiosk
	thread.ThreadTS = "1765400999.000100"
	for i, tc := range []struct {
		m Message
		p Place
	}{{m, kiosk}, {other, kiosk}, {app, kiosk}, {mention, kiosk}, {edited, kiosk}, {m, thread}} {
		for range 3 {
			ask(tc.m, tc.p)
		}
		if read != i+1 {
			t.Fatalf("message %d: the texts were read %d times, want once for each message", i, read)
		}
	}
}

// A Set remembers the messages it was asked about last, and a bounded
// number of them.
func TestMatch_WhatIsRememberedIsBounded(t *testing.T) {
	r := review()
	r.SenderStarts, r.FromApp, r.TextContains = "", false, "round"
	set := Compile([]Rule{r})
	read := 0
	ask := func(i int) {
		text := fmt.Sprintf("Round %d", i)
		set.Match(kiosk, Message{Source: text, Text: func() string { read++; return text }})
	}
	for i := range 5 * maxRemembered {
		ask(i)
	}
	if n := len(set.answers.newer) + len(set.answers.older); n > 2*maxRemembered {
		t.Errorf("%d answers are remembered, want at most %d", n, 2*maxRemembered)
	}
	before := read
	for i := 4 * maxRemembered; i < 5*maxRemembered; i++ {
		ask(i)
	}
	if read != before {
		t.Errorf("%d of the last %d messages were read again", read-before, maxRemembered)
	}
}

// Counting again over the same messages, as the dialog does at each key,
// reads none of them again.
func TestCountOf_ReadsAMessageOnceForAllCounts(t *testing.T) {
	read := 0
	msgs := []Placed{{Place: kiosk, Message: Message{Sender: "Noor Haddad", Text: func() string { read++; return "Round 1 is clean." }}}}
	for typed, want := range map[string]int{"r": 1, "ro": 1, "Round 1": 1, "round 2": 0} {
		if c := CountOf(Rule{Name: "Rounds", Where: WhereEverywhere, TextContains: typed}, msgs); c.Matches != want {
			t.Errorf("%q matches %d, want %d", typed, c.Matches, want)
		}
	}
	if read != 1 {
		t.Errorf("the message was read %d times, want once", read)
	}
}
