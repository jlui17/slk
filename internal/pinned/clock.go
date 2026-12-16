package pinned

import (
	"fmt"
	"math"
	"time"
)

// AutoSettleAfter is how long a thread stays quiet before slk settles
// it (T3 Code's default).
const AutoSettleAfter = 7 * 24 * time.Hour

// Every time is read in now's location: the page shows his clock.

func clock(t, now time.Time) string { return t.In(now.Location()).Format("3:04 PM") }

// daysBetween counts calendar days from from's date to to's date.
func daysBetween(from, to time.Time, loc *time.Location) int {
	noon := func(t time.Time) time.Time {
		y, m, d := t.In(loc).Date()
		return time.Date(y, m, d, 12, 0, 0, 0, loc)
	}
	return int(math.Round(noon(to).Sub(noon(from)).Hours() / 24))
}

// atWhen is "at 9:58 AM", "yesterday at 4:10 PM" or "3 days ago".
func atWhen(t, now time.Time) string {
	switch d := daysBetween(t, now, now.Location()); {
	case d <= 0:
		return "at " + clock(t, now)
	case d == 1:
		return "yesterday at " + clock(t, now)
	default:
		return fmt.Sprintf("%d days ago", d)
	}
}

// when is "9:58 AM", "yesterday at 4:10 PM" or "3 days ago".
func when(t, now time.Time) string {
	if daysBetween(t, now, now.Location()) <= 0 {
		return clock(t, now)
	}
	return atWhen(t, now)
}

// sinceOrFor is "since 9:58 AM", "since yesterday at 4:10 PM" or, two
// days back or more, "for 3 days".
func sinceOrFor(t, now time.Time) string {
	if d := daysBetween(t, now, now.Location()); d >= 2 {
		return fmt.Sprintf("for %d days", d)
	}
	return "since " + when(t, now)
}

// rowAge is a row's time since at: "now", "2m", "3h", "2d".
func rowAge(at, now time.Time) string {
	switch m := int(now.Sub(at) / time.Minute); {
	case m < 1:
		return "now"
	case m < 60:
		return fmt.Sprintf("%dm", m)
	case m < 24*60:
		return fmt.Sprintf("%dh", m/60)
	default:
		return fmt.Sprintf("%dd", m/(24*60))
	}
}

// ageWords is an age inside a sentence: "a moment", "5 min", "18 h", "3 d".
func ageWords(at, now time.Time) string {
	switch m := int(now.Sub(at) / time.Minute); {
	case m < 1:
		return "a moment"
	case m < 60:
		return fmt.Sprintf("%d min", m)
	case m < 24*60:
		return fmt.Sprintf("%d h", m/60)
	default:
		return fmt.Sprintf("%d d", m/(24*60))
	}
}

// snoozeLabel is when a snoozed thread wakes, as its row says it:
// "1:00 PM" today, "Tomorrow", a weekday within a week, else a date.
func snoozeLabel(t Thread, now time.Time) string {
	if t.UntilWoken {
		return "Until you wake it"
	}
	u := t.SnoozeUntil.In(now.Location())
	switch d := daysBetween(now, u, now.Location()); {
	case d <= 0:
		return clock(u, now)
	case d == 1:
		return "Tomorrow"
	case d <= 7:
		return u.Format("Mon")
	default:
		return u.Format("Jan 2")
	}
}

// snoozeWhen is when a snoozed thread wakes, as the sentence under the
// thread's header says it, inside a sentence: "11:02 AM" today,
// "tomorrow, 9:00 AM", "Monday, 9:00 AM" within a week, else
// "Dec 21, 9:00 AM". The row says it shorter (snoozeLabel).
func snoozeWhen(t Thread, now time.Time) string {
	u := t.SnoozeUntil.In(now.Location())
	at := clock(u, now)
	switch d := daysBetween(now, u, now.Location()); {
	case d <= 0:
		return at
	case d == 1:
		return "tomorrow, " + at
	case d <= 7:
		return u.Format("Monday") + ", " + at
	default:
		return u.Format("Jan 2") + ", " + at
	}
}

// SnoozeUntil turns a snooze choice into the time it wakes: in one or
// three hours, this evening at 6:00 PM (tomorrow's if 6:00 PM has
// passed), tomorrow at 9:00 AM, next Monday at 9:00 AM, or until he
// wakes it. An unknown choice is no snooze.
func SnoozeUntil(c SnoozeChoice, now time.Time) (until time.Time, untilWoken bool) {
	loc := now.Location()
	y, m, d := now.Date()
	switch c {
	case Snooze1h:
		return now.Add(time.Hour), false
	case Snooze3h:
		return now.Add(3 * time.Hour), false
	case SnoozeEvening:
		e := time.Date(y, m, d, 18, 0, 0, 0, loc)
		if !now.Before(e) {
			e = time.Date(y, m, d+1, 18, 0, 0, 0, loc)
		}
		return e, false
	case SnoozeTomorrow:
		return time.Date(y, m, d+1, 9, 0, 0, 0, loc), false
	case SnoozeNextWeek:
		days := (8 - int(now.Weekday())) % 7
		if days == 0 {
			days = 7
		}
		return time.Date(y, m, d+days, 9, 0, 0, 0, loc), false
	case SnoozeWoken:
		return time.Time{}, true
	}
	return time.Time{}, false
}

// SnoozeItem is one row of the snooze menu: its words and, at the
// right, when it wakes.
type SnoozeItem struct {
	Choice SnoozeChoice
	Label  string
	At     string
}

// SnoozeMenu is the snooze menu at now. "This evening" is left out
// once 6:00 PM has passed.
func SnoozeMenu(now time.Time) []SnoozeItem {
	at := func(c SnoozeChoice, layout string) string {
		u, _ := SnoozeUntil(c, now)
		return u.In(now.Location()).Format(layout)
	}
	items := []SnoozeItem{
		{Snooze1h, "In 1 hour", at(Snooze1h, "3:04 PM")},
		{Snooze3h, "In 3 hours", at(Snooze3h, "3:04 PM")},
	}
	y, m, d := now.Date()
	if now.Before(time.Date(y, m, d, 18, 0, 0, 0, now.Location())) {
		items = append(items, SnoozeItem{SnoozeEvening, "This evening", at(SnoozeEvening, "3:04 PM")})
	}
	return append(items,
		SnoozeItem{SnoozeTomorrow, "Tomorrow", at(SnoozeTomorrow, "3:04 PM")},
		SnoozeItem{SnoozeNextWeek, "Next week", at(SnoozeNextWeek, "Mon 3:04 PM")},
		SnoozeItem{SnoozeWoken, "Until I wake it", ""},
	)
}

// autoSettles says the thread is one slk may settle once it has been
// quiet long enough: in the list, with no news, no running session,
// and read again since slk started.
func autoSettles(t Thread, now time.Time) bool {
	return GroupOf(t, now) == List && !HasNews(t, now) && !liveSession(t) && !checking(t)
}

// AutoSettleDue says slk settles the thread now: seven days with no
// activity, and it is not open, has no news, does not need him, is not
// working and has no running session.
func AutoSettleDue(t Thread, open bool, now time.Time) bool {
	return !open && autoSettles(t, now) && !now.Before(ActivityAt(t).Add(AutoSettleAfter))
}

// NextDue is the soonest time a snooze runs out or a thread other than
// open settles by itself; zero when nothing is due. It may be before
// now: a snooze that ran out is due until slk records it (sets WokeAt
// and clears SnoozeUntil).
func NextDue(ts []Thread, open Key, now time.Time) time.Time {
	var due time.Time
	consider := func(at time.Time) {
		if due.IsZero() || at.Before(due) {
			due = at
		}
	}
	for _, t := range ts {
		if !t.UntilWoken && !t.SnoozeUntil.IsZero() {
			consider(t.SnoozeUntil)
		}
		if t.Key != open && autoSettles(t, now) {
			consider(ActivityAt(t).Add(AutoSettleAfter))
		}
	}
	return due
}
