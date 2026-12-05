package gui

import (
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
)

// pageRow is one row of the page as a test reads it: a day divider or a
// message, with what the message shows beside its body.
type pageRow struct {
	day          string // the divider's label; "" for a message
	ts           string
	cont         bool // continues a run: no name
	name         string
	clock, ampm  string
	reactionYous int
}

var (
	rowPattern  = regexp.MustCompile(`<div class="day" id="d-[^"]*">([^<]*)</div>|<article class="(msg(?: cont)?)" id="m-([^"]*)">(.*?)</article>`)
	timePattern = regexp.MustCompile(`<time class="time" title="[^"]*">([^<]*)(?:<span class="ampm">([^<]*)</span>)?</time>`)
	namePattern = regexp.MustCompile(`<span class="name">([^<]*)</span>`)
)

// pageRows reads the rows of a rendered thread in order.
func pageRows(page string) []pageRow {
	var rows []pageRow
	for _, m := range rowPattern.FindAllStringSubmatch(page, -1) {
		if m[2] == "" {
			rows = append(rows, pageRow{day: m[1]})
			continue
		}
		row := pageRow{ts: m[3], cont: m[2] == "msg cont"}
		if t := timePattern.FindStringSubmatch(m[4]); t != nil {
			row.clock, row.ampm = t[1], t[2]
		}
		if n := namePattern.FindStringSubmatch(m[4]); n != nil {
			row.name = n[1]
		}
		row.reactionYous = strings.Count(m[4], `<span class="you">you</span>`)
		rows = append(rows, row)
	}
	return rows
}

func said(who string, when time.Time, text string) core.MessageItem {
	return core.MessageItem{TS: tsAt(when), UserID: "U-" + who, UserName: who, Text: text, Timestamp: when.Format("3:04 PM")}
}

// The thread's first message sits under a divider naming its day, like
// the first message of every other day, and its time is a clock time.
func TestFirstMessageSitsUnderADayDivider(t *testing.T) {
	th := Thread{
		ChannelID: "C1", ThreadTS: tsAt(at(time.November, 19, 9, 5)),
		Parent:  said("Nadia", at(time.November, 19, 9, 5), "the receipt total is wrong"),
		Replies: []core.MessageItem{said("Owen", at(time.November, 19, 9, 40), "looking")},
		Now:     at(time.December, 4, 17, 30),
	}
	page, _ := renderThread(th)
	rows := pageRows(page)
	if len(rows) < 2 || rows[0].day != "Thursday, November 19th" || rows[1].ts != th.Parent.TS {
		t.Fatalf("rows %+v; want the divider \"Thursday, November 19th\" and then the parent\n%s", rows, page)
	}
	if rows[1].clock != "9:05" || rows[1].ampm != "AM" {
		t.Errorf("parent's time %q %q, want the clock \"9:05\" and \"AM\"", rows[1].clock, rows[1].ampm)
	}
}

// Messages by one author close together form a run: each after the
// first drops the name and the AM or PM. A run breaks at another
// author, at a gap of five minutes or more, and at a day divider; the
// parent and the first reply never form one, as in slk's thread pane.
func TestRunsDropTheNameAndTheAMPM(t *testing.T) {
	th := Thread{
		ChannelID: "C1", ThreadTS: tsAt(at(time.December, 2, 9, 0)),
		Parent: said("Owen", at(time.December, 2, 9, 0), "ok"),
		Replies: []core.MessageItem{
			said("Owen", at(time.December, 2, 9, 1), "merging the fix now"),
			said("Owen", at(time.December, 2, 9, 3), "deploy is out"),
			said("Owen", at(time.December, 2, 9, 7), "and verified"),
			said("Nadia", at(time.December, 2, 9, 8), "thanks"),
			said("Owen", at(time.December, 2, 9, 30), "one more"),
			said("Owen", at(time.December, 2, 9, 35), "five minutes later"),
			said("Nadia", at(time.December, 2, 23, 58), "late"),
			said("Nadia", at(time.December, 3, 0, 1), "after midnight"),
		},
		Now: at(time.December, 4, 17, 30),
	}
	page, _ := renderThread(th)
	var got []string
	for _, r := range pageRows(page) {
		switch {
		case r.day != "":
			got = append(got, "day "+r.day)
		case r.cont:
			got = append(got, "  "+r.clock+" "+r.ampm+r.name)
		default:
			got = append(got, r.name+" "+r.clock+" "+r.ampm)
		}
	}
	want := []string{
		"day Wednesday, December 2nd",
		"Owen 9:00 AM",
		"Owen 9:01 AM",
		"  9:03 ",
		"  9:07 ",
		"Nadia 9:08 AM",
		"Owen 9:30 AM",
		"Owen 9:35 AM",
		"Nadia 11:58 PM",
		"day Yesterday",
		"Nadia 12:01 AM",
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Errorf("rows\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

// The header says whose thread this is at the left and how many replies
// it has at the right.
func TestHeaderNamesTheThread(t *testing.T) {
	page, _ := renderThread(testThread())
	want := `<div><span class="where">Thread in</span> <span class="chan">#checkout-web</span></div><div class="count">2 replies</div></header>`
	if !strings.Contains(page, want) {
		t.Errorf("page lacks the header %s\n%s", want, page)
	}
}

// A reaction the reader made says "you"; others do not.
func TestReadersOwnReactionSaysYou(t *testing.T) {
	th := testThread()
	th.Parent.Reactions = []core.ReactionItem{{Emoji: "eyes", Count: 2}, {Emoji: "white_check_mark", Count: 3, HasReacted: true}}
	page, _ := renderThread(th)
	if want := `<span class="react mine" title=":white_check_mark:"><span class="emoji">✅</span>3<span class="you">you</span></span>`; !strings.Contains(page, want) {
		t.Errorf("page lacks the reader's reaction %s\n%s", want, page)
	}
	if rows := pageRows(page); len(rows) < 2 || rows[1].reactionYous != 1 {
		t.Errorf("rows %+v: want one \"you\", on the reader's own reaction", rows)
	}
}

// The time column follows slk's configured clock, as the terminal's
// margin does: a 24-hour format shows "14:07" with no AM or PM, in a
// run's first message and the ones after, even when the display time
// carries seconds and the clock comes from the ts.
func TestTimeColumnFollowsA24HourClock(t *testing.T) {
	for _, layout := range []string{"15:04", "15:04:05"} {
		reply := func(min int) core.MessageItem {
			m := said("Owen", at(time.December, 2, 14, min), "ok")
			m.Timestamp = at(time.December, 2, 14, min).Format(layout)
			return m
		}
		th := Thread{
			ChannelID: "C1", ThreadTS: tsAt(at(time.December, 2, 14, 0)),
			Parent:  said("Nadia", at(time.December, 2, 14, 0), "ok"),
			Replies: []core.MessageItem{reply(7), reply(8)},
			Now:     at(time.December, 4, 17, 30),
			Clock24: true,
		}
		page, _ := renderThread(th)
		rows := pageRows(page)
		if len(rows) != 4 || rows[2].clock != "14:07" || rows[2].ampm != "" || !rows[3].cont || rows[3].clock != "14:08" || rows[3].ampm != "" {
			t.Errorf("%s: rows %+v; want \"14:07\" and a continued \"14:08\", neither with AM or PM", layout, rows)
		}
	}
}
