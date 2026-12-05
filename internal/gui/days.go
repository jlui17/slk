package gui

import (
	"strconv"
	"strings"
	"time"
)

// timeOf is the second a message's ts names, in loc.
func timeOf(ts string, loc *time.Location) (time.Time, bool) {
	sec, _, _ := strings.Cut(ts, ".")
	n, err := strconv.ParseInt(sec, 10, 64)
	if err != nil {
		return time.Time{}, false
	}
	return time.Unix(n, 0).In(loc), true
}

// dayOf is the calendar day a message's ts falls on, in loc.
func dayOf(ts string, loc *time.Location) (time.Time, bool) {
	t, ok := timeOf(ts, loc)
	if !ok {
		return time.Time{}, false
	}
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, loc), true
}

// dayLabel names a day the way Slack's day dividers do: "Today",
// "Yesterday", "Thursday, November 19th", with the year added when it is
// not this year.
func dayLabel(day, now time.Time) string {
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, day.Location())
	switch {
	case day.Equal(today):
		return "Today"
	case day.Equal(today.AddDate(0, 0, -1)):
		return "Yesterday"
	}
	label := day.Format("Monday, January 2") + ordinal(day.Day())
	if day.Year() != now.Year() {
		label += day.Format(", 2006")
	}
	return label
}

func ordinal(n int) string {
	switch {
	case n%100 >= 11 && n%100 <= 13:
		return "th"
	case n%10 == 1:
		return "st"
	case n%10 == 2:
		return "nd"
	case n%10 == 3:
		return "rd"
	}
	return "th"
}
