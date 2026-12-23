package pinned

import (
	"slices"
	"testing"
	"time"
)

func TestSnoozeChoicesBecomeTimes(t *testing.T) {
	monday := time.Date(2026, 12, 7, 8, 0, 0, 0, loc)
	sunday := time.Date(2026, 12, 13, 20, 0, 0, 0, loc)
	cases := []struct {
		name  string
		c     SnoozeChoice
		from  time.Time
		until time.Time
		woken bool
	}{
		{"in 1 hour", Snooze1h, now, at(11, 2, 0), false},
		{"in 3 hours", Snooze3h, now, at(13, 2, 0), false},
		{"this evening", SnoozeEvening, now, at(18, 0, 0), false},
		{"this evening once 6 PM has passed is tomorrow's", SnoozeEvening, at(18, 0, 0), at(18, 0, -1), false},
		{"tomorrow at 9", SnoozeTomorrow, now, at(9, 0, -1), false},
		{"next week is next Monday at 9", SnoozeNextWeek, now, at(9, 0, -5), false},
		{"next week from a Monday is a week on", SnoozeNextWeek, monday, time.Date(2026, 12, 14, 9, 0, 0, 0, loc), false},
		{"next week from a Sunday is the next day", SnoozeNextWeek, sunday, time.Date(2026, 12, 14, 9, 0, 0, 0, loc), false},
		{"until he wakes it", SnoozeWoken, now, time.Time{}, true},
		{"an unknown choice is no snooze", SnoozeChoice("forever"), now, time.Time{}, false},
	}
	for _, c := range cases {
		until, woken := SnoozeUntil(c.c, c.from)
		if !until.Equal(c.until) || woken != c.woken {
			t.Errorf("%s: %v %v, want %v %v", c.name, until, woken, c.until, c.woken)
		}
	}
}

func TestTheSnoozeMenuIsTheSpecs(t *testing.T) {
	want := []SnoozeItem{
		{Snooze1h, "In 1 hour", "11:02 AM"},
		{Snooze3h, "In 3 hours", "1:02 PM"},
		{SnoozeEvening, "This evening", "6:00 PM"},
		{SnoozeTomorrow, "Tomorrow", "9:00 AM"},
		{SnoozeNextWeek, "Next week", "Mon 9:00 AM"},
		{SnoozeWoken, "Until I wake it", ""},
	}
	if got := SnoozeMenu(now); !slices.Equal(got, want) {
		t.Errorf("menu\n got %+v\nwant %+v", got, want)
	}
	evening := SnoozeMenu(at(18, 30, 0))
	if slices.ContainsFunc(evening, func(i SnoozeItem) bool { return i.Choice == SnoozeEvening }) {
		t.Errorf("This evening offered after 6 PM: %+v", evening)
	}
}

func TestEveryTimeReadsInNowsLocation(t *testing.T) {
	utc := th("a", asks("Two lines or one?", at(9, 58, 0).UTC()))
	if got := sentence(SentenceOf(utc, now, Options{})); got != "Waits for you. Claude in Slack asked you a question at 9:58 AM." {
		t.Errorf("sentence %q", got)
	}
	// 11:30 PM on his clock is the next day in UTC; it is still today.
	late := time.Date(2026, 12, 9, 23, 30, 0, 0, loc)
	d := th("a", func(t *Thread) { t.Facts.AgentName = "Claude"; t.Facts.AgentDoneAt = at(23, 0, 0).UTC() })
	if got := sentence(SentenceOf(d, late, Options{})); got != "Done. Claude in Slack finished at 11:00 PM." {
		t.Errorf("sentence %q", got)
	}
}
