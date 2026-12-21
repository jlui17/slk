package gui

import (
	"fmt"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
)

var mountain = time.FixedZone("MST", -7*3600)

func tsAt(t time.Time) string { return fmt.Sprintf("%d.000100", t.Unix()) }

func at(month time.Month, day, hour, min int) time.Time {
	return time.Date(2026, month, day, hour, min, 0, 0, mountain)
}

var dayDivider = regexp.MustCompile(`<div class="day" id="d-([0-9.]+)">([^<]*)</div>`)

// The parent gets a divider naming its day, and so does a reply on
// another day than the message before it; replies on the same day get
// none. A time is only a clock time; its day is in its title. Days count
// in the clock's time zone, the one slk formats times in: 00:22 UTC on
// December 4th is still December 3rd in Mountain time.
func TestDayDividersBetweenDays(t *testing.T) {
	reply := func(when time.Time, text string) core.MessageItem {
		return core.MessageItem{TS: tsAt(when), UserName: "Owen", Text: text, Timestamp: when.Format("3:04 PM")}
	}
	th := Thread{
		ChannelID: "C1",
		ThreadTS:  tsAt(at(time.November, 19, 23, 26)),
		Parent:    core.MessageItem{TS: tsAt(at(time.November, 19, 23, 26)), UserName: "Wren", Text: "the late one", Timestamp: "11:26 PM"},
		Replies: []core.MessageItem{
			reply(at(time.November, 19, 23, 40), "same day as the parent"),
			reply(time.Date(2026, time.December, 4, 0, 22, 0, 0, time.UTC), "yesterday in Mountain time"),
			reply(at(time.December, 4, 10, 0), "this morning"),
			reply(at(time.December, 4, 17, 22), "just now"),
		},
		Now: at(time.December, 4, 17, 30),
	}
	page, _ := renderThread(th)

	if want := `<time class="time" title="Thursday, November 19th at 11:26 PM">11:26<span class="ampm">PM</span></time>`; !strings.Contains(page, want) {
		t.Errorf("parent lacks its day %s\n%s", want, page)
	}
	var got []string
	for _, m := range dayDivider.FindAllStringSubmatch(page, -1) {
		got = append(got, m[1]+" "+m[2])
	}
	want := []string{
		th.Parent.TS + " Thursday, November 19th",
		th.Replies[1].TS + " Yesterday",
		th.Replies[2].TS + " Today",
	}
	if strings.Join(got, "|") != strings.Join(want, "|") {
		t.Errorf("dividers %q, want %q", got, want)
	}
	// Each divider sits directly above the reply it names.
	for _, ts := range []string{th.Parent.TS, th.Replies[1].TS, th.Replies[2].TS} {
		if !strings.Contains(page, `</div><article class="msg" id="m-`+ts+`" data-timeline-row-kind="message">`) {
			t.Errorf("divider for %s is not directly above its reply", ts)
		}
	}
}

func TestDayLabel(t *testing.T) {
	now := at(time.December, 4, 0, 5)
	cases := []struct {
		day  time.Time
		want string
	}{
		{at(time.December, 4, 0, 0), "Today"},
		{at(time.December, 3, 0, 0), "Yesterday"},
		{at(time.December, 2, 0, 0), "Wednesday, December 2nd"},
		{at(time.November, 1, 0, 0), "Sunday, November 1st"},
		{at(time.November, 3, 0, 0), "Tuesday, November 3rd"},
		{at(time.November, 11, 0, 0), "Wednesday, November 11th"},
		{at(time.November, 12, 0, 0), "Thursday, November 12th"},
		{at(time.November, 13, 0, 0), "Friday, November 13th"},
		{at(time.November, 21, 0, 0), "Saturday, November 21st"},
		{at(time.November, 22, 0, 0), "Sunday, November 22nd"},
		{at(time.November, 23, 0, 0), "Monday, November 23rd"},
		{time.Date(2025, time.December, 31, 0, 0, 0, 0, mountain), "Wednesday, December 31st, 2025"},
	}
	for _, c := range cases {
		if got := dayLabel(c.day, now); got != c.want {
			t.Errorf("dayLabel(%s) = %q, want %q", c.day.Format(time.DateOnly), got, c.want)
		}
	}
}
