package ui

import (
	"testing"
	"time"
)

// A stamp heard as it was made says how far Slack's clock is ahead of
// this machine's; Slack's time later is this machine's clock plus that.
// Of several stamps the one that arrived fastest counts.
func TestSlackClock_ReadsSlacksTimeFromStampsHeardAsTheyWereMade(t *testing.T) {
	var c slackClock
	at := time.Date(2026, 3, 1, 9, 0, 0, 0, time.UTC)
	if ts, known := c.at(at); known {
		t.Fatalf("with no stamp heard slk reads Slack's time as %q, want none", ts)
	}
	// Slack's clock is 2.5 s ahead, and this stamp took 0.8 s to arrive.
	c.heard("1772355601.700000", at)
	if got, _ := c.at(at.Add(time.Minute)); got != "1772355661.700000" {
		t.Errorf("a stamp 1.7 s ahead of this clock, and Slack's time a minute later reads %q, want %q", got, "1772355661.700000")
	}
	// One that took 0.1 s: Slack's clock is at least 2.4 s ahead.
	c.heard("1772355632.400000", at.Add(30*time.Second))
	if got, _ := c.at(at.Add(time.Minute)); got != "1772355662.400000" {
		t.Errorf("a second stamp 2.4 s ahead, and Slack's time reads %q, want %q: the stamp that arrived fastest counts", got, "1772355662.400000")
	}
	// An old message the socket brings late changes nothing.
	c.heard("1772350000.000000", at.Add(40*time.Second))
	c.heard("not a ts", at.Add(41*time.Second))
	c.heard("local:3", at.Add(41*time.Second))
	if got, _ := c.at(at.Add(time.Minute)); got != "1772355662.400000" {
		t.Errorf("after an old stamp heard late, Slack's time reads %q, want %q still", got, "1772355662.400000")
	}
}

// This machine's clock is set forward by an hour. The stamps heard
// before put Slack's clock an hour too far ahead; they are dropped once
// two newer spans of readings have begun.
func TestSlackClock_AClockSetForwardIsForgottenAfterTwoSpans(t *testing.T) {
	var c slackClock
	at := time.Date(2026, 3, 1, 9, 0, 0, 0, time.UTC)
	c.heard("1772355602.000000", at) // Slack is 2 s ahead
	set := at.Add(time.Hour)         // the same moment, on the clock as it is set now: Slack is an hour less 2 s behind
	c.heard("1772355612.000000", set.Add(10*time.Second))
	if got, _ := c.at(set.Add(20 * time.Second)); got != "1772359222.000000" {
		t.Errorf("right after the clock was set forward Slack's time reads %q, want %q: the old reading still counts, and puts it an hour ahead", got, "1772359222.000000")
	}
	c.heard("1772356300.000000", set.Add(10*time.Second+slackClockSpan+time.Minute+38*time.Second))
	if got, _ := c.at(set.Add(30 * time.Minute)); got != "1772357402.000000" {
		t.Errorf("two spans after the clock was set forward Slack's time reads %q, want %q: only the readings since count", got, "1772357402.000000")
	}
}

// A clock set back mends itself at the next stamp: that one puts
// Slack's clock further ahead than any before.
func TestSlackClock_AClockSetBackMendsAtTheNextStamp(t *testing.T) {
	var c slackClock
	at := time.Date(2026, 3, 1, 9, 0, 0, 0, time.UTC)
	c.heard("1772355602.000000", at)
	set := at.Add(-time.Hour)
	c.heard("1772355612.000000", set.Add(10*time.Second))
	if got, _ := c.at(set.Add(20 * time.Second)); got != "1772355622.000000" {
		t.Errorf("after the clock was set back and a stamp heard, Slack's time reads %q, want %q", got, "1772355622.000000")
	}
}
