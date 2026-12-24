package gui

import (
	"regexp"
	"strconv"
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
	rowPattern  = regexp.MustCompile(`<div class="day" id="d-[^"]*">([^<]*)</div>|<article class="(msg(?: cont)?)" id="m-([^"]*)" data-timeline-row-kind="message">(.*?)</article>`)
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

// The header names the thread's channel and whose thread it is at the
// left, and how many replies it has at the right.
func TestHeaderNamesTheThread(t *testing.T) {
	page := renderHead(testThread())
	want := `<span class="where">#checkout-web</span><span class="chan">Thread from Nadia</span><span class="count">2 replies</span></div>`
	if !strings.Contains(page, want) {
		t.Errorf("page lacks the header %s\n%s", want, page)
	}
}

// A reaction the reader made says "you"; others do not.
func TestReadersOwnReactionSaysYou(t *testing.T) {
	th := testThread()
	th.Parent.Reactions = []core.ReactionItem{{Emoji: "eyes", Count: 2}, {Emoji: "white_check_mark", Count: 3, HasReacted: true}}
	page, _ := renderThread(th)
	if want := `<button type="button" class="react mine" data-emoji="white_check_mark" title=":white_check_mark:" aria-pressed="true"><span class="emoji">✅</span>3<span class="you">you</span></button>`; !strings.Contains(page, want) {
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

// testBox is the box for testThread.
func testBox() Box {
	return Box{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", Channel: "checkout-web"}
}

// The box part names what a reply goes to and carries what the box
// needs, escaped like any message text.
func TestBoxCarriesWhatTheBoxNeeds(t *testing.T) {
	b := testBox()
	b.Draft = `half "typed" <b>`
	b.Blocked = "This conversation is read-only."
	b.Hold = `slk has this box open in an "editor".`
	b.Acks = []DraftAck{{Page: "p<1>", Taken: 3, Applied: 2}, {Page: "p2", Taken: 1, Applied: 1}}
	html := renderBox(b)
	for _, want := range []string{`data-team="T1"`, `data-thread="C1/1.0"`, `data-draft="half &#34;typed&#34; &lt;b&gt;"`, `data-blocked="This conversation is read-only."`, `data-hold="slk has this box open in an &#34;editor&#34;."`, `data-acks="p&lt;1&gt;:3:2 p2:1:1"`} {
		if !strings.Contains(html, want) {
			t.Errorf("box lacks %s:\n%s", want, html[:min(len(html), 600)])
		}
	}
}

// The page's script reads where its actions stand from the outcomes
// part.
func TestOutcomesRenderForThePage(t *testing.T) {
	os := []Outcome{{ID: "p1", State: Pending}, {ID: `p"2`, State: Refused, Reason: "This thread is no longer open in slk, so <nothing> was sent."}, {ID: "p3", State: Failed, Reason: "Slack did not take it."}}
	html := renderOutcomes(os)
	for _, want := range []string{
		`<i data-id="p1" data-state="pending"></i>`,
		`<i data-id="p&#34;2" data-state="refused">This thread is no longer open in slk, so &lt;nothing&gt; was sent.</i>`,
		`<i data-id="p3" data-state="failed">Slack did not take it.</i>`,
	} {
		if !strings.Contains(html, want) {
			t.Errorf("outcomes lack %s:\n%s", want, html)
		}
	}
}

// A message slk still sends (its placeholder) is marked with the still
// dotted ring and the word "Sending"; a sent one is not.
func TestPendingReplySaysSending(t *testing.T) {
	th := testThread()
	th.Replies = append(th.Replies, core.MessageItem{TS: "local:1", UserName: "Owen", Text: "on it", Timestamp: "10:15 AM"})
	html, _ := renderThread(th)
	pending := html[strings.Index(html, `id="m-local:1"`):]
	const mark = `<span class="time sending"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.6" stroke-dasharray="1.4 2.7"/></svg>Sending</span>`
	if !strings.HasPrefix(pending, `id="m-local:1" data-timeline-row-kind="message">`+mark) || !strings.Contains(html, `<article class="msg pending" id="m-local:1" data-timeline-row-kind="message">`) {
		t.Errorf("placeholder not marked as sending:\n%s", pending)
	}
	if n := strings.Count(html, "Sending"); n != 1 {
		t.Errorf("%d messages say Sending, want only the placeholder", n)
	}
}

// A placeholder has a name or none as the message that takes its place
// will: taken as sent now, it continues a run of the reader's that is
// recent, in a thread and in a conversation, and starts a group after an
// older message or another person's. So the message that replaces it
// stands where it stood.
func TestPlaceholderContinuesAsItsMessageWill(t *testing.T) {
	now := time.Date(2026, 12, 3, 10, 0, 0, 0, time.UTC)
	ts := func(ago time.Duration) string { return strconv.FormatInt(now.Add(-ago).Unix(), 10) + ".000100" }
	own := func(ts string) core.MessageItem {
		return core.MessageItem{TS: ts, UserID: "U2", UserName: "Owen", Text: "x"}
	}
	for _, c := range []struct {
		name string
		prev core.MessageItem
		cont bool
	}{
		{"his own, a minute ago", own(ts(time.Minute)), true},
		{"his own placeholder", own("local:1"), true},
		{"his own, six minutes ago", own(ts(6 * time.Minute)), false},
		{"another person's, a minute ago", core.MessageItem{TS: ts(time.Minute), UserID: "U3", UserName: "Mei", Text: "x"}, false},
	} {
		th := Thread{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", Now: now, SelfID: "U2", SelfName: "Owen",
			Parent: core.MessageItem{TS: "1.0", UserID: "U1", UserName: "Nadia", Text: "p"}, Replies: []core.MessageItem{c.prev, own("local:2")}}
		html, _ := renderThread(th)
		if got := strings.Contains(html, `<article class="msg cont own pending" id="m-local:2"`); got != c.cont {
			t.Errorf("thread, after %s: the placeholder continues %v, want %v:\n%s", c.name, got, c.cont, html)
		}
		html, _ = renderChannel(Channel{TeamID: "T1", ChannelID: "C1", Now: now, SelfID: "U2", SelfName: "Owen", Messages: []core.MessageItem{c.prev, own("local:2")}})
		if got := strings.Contains(html, `<article class="msg cont own pending" id="c-local:2"`); got != c.cont {
			t.Errorf("conversation, after %s: the placeholder continues %v, want %v:\n%s", c.name, got, c.cont, html)
		}
	}
	// The parent and the first reply never form a run.
	th := Thread{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", Now: now, SelfID: "U2", SelfName: "Owen", Parent: own(ts(time.Minute)), Replies: []core.MessageItem{own("local:2")}}
	if html, _ := renderThread(th); !strings.Contains(html, `<article class="msg own pending" id="m-local:2"`) {
		t.Errorf("a first reply still being sent continues the parent:\n%s", html)
	}
}

// The messages' root says what the page needs to show a message of the
// reader's before slk has one (box.js): his name, and until when one he
// sends continues the newest message.
func TestRootSaysHowTheReadersNextMessageStands(t *testing.T) {
	loc := time.FixedZone("x", -8*3600)
	now := time.Date(2026, 12, 3, 23, 58, 0, 0, loc)
	at := func(ago time.Duration) int64 { return now.Add(-ago).Unix() }
	msg := func(sec int64, uid, name string) core.MessageItem {
		return core.MessageItem{TS: strconv.FormatInt(sec, 10) + ".000100", UserID: uid, UserName: name, Text: "x"}
	}
	midnight := time.Date(2026, 12, 4, 0, 0, 0, 0, loc).Unix()
	for _, c := range []struct {
		name string
		last core.MessageItem
		want string
	}{
		{"his own, ten minutes ago: five minutes from it", msg(at(10*time.Minute), "U2", "Owen"), ` data-you="Owen" data-run-until="` + strconv.FormatInt(at(10*time.Minute)+300, 10) + `"`},
		{"his own, a minute ago: no later than the day's end", msg(at(time.Minute), "U2", "Owen"), ` data-you="Owen" data-run-until="` + strconv.FormatInt(midnight, 10) + `"`},
		{"his own, still being sent: from now", core.MessageItem{TS: "local:1", UserID: "U2", UserName: "Owen", Text: "x"}, ` data-you="Owen" data-run-until="` + strconv.FormatInt(midnight, 10) + `"`},
		{"another person's", msg(at(time.Minute), "U3", "Mei"), ` data-you="Owen"`},
		{"his own under another name (a bot's post)", msg(at(time.Minute), "U2", "Deploys"), ` data-you="Owen"`},
	} {
		th := Thread{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", Now: now, SelfID: "U2", SelfName: "Owen",
			Parent: msg(at(time.Hour), "U1", "Nadia"), Replies: []core.MessageItem{c.last}}
		if html, _ := renderThread(th); !strings.Contains(html, `<div class="msgs" data-team="T1" data-thread="C1/1.0"`+c.want+`>`) {
			t.Errorf("thread, %s: root lacks %s:\n%s", c.name, c.want, html[:min(len(html), 300)])
		}
		if html, _ := renderChannel(Channel{TeamID: "T1", ChannelID: "C1", Now: now, SelfID: "U2", SelfName: "Owen", Messages: []core.MessageItem{c.last}}); !strings.Contains(html, `<div class="msgs" data-team="T1" data-thread="C1/"`+c.want+`>`) {
			t.Errorf("conversation, %s: root lacks %s:\n%s", c.name, c.want, html[:min(len(html), 300)])
		}
	}
	// A thread with no reply: one he sends is the first, which never
	// continues the parent.
	th := Thread{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", Now: now, SelfID: "U2", SelfName: "Owen", Parent: msg(at(time.Minute), "U2", "Owen")}
	if html, _ := renderThread(th); !strings.Contains(html, `<div class="msgs" data-team="T1" data-thread="C1/1.0" data-you="Owen">`) {
		t.Errorf("a thread with no reply gives a run to continue:\n%s", html[:min(len(html), 300)])
	}
}

// The box part carries the broadcast checkbox in Slack's words: "Also
// send to #channel", and in a direct message "Also send as direct
// message".
func TestBoxSaysWhereAlsoSendGoes(t *testing.T) {
	b := testBox()
	html := renderBox(b)
	if want := `data-also="Also send to #checkout-web"`; !strings.Contains(html, want) {
		t.Errorf("box lacks %s:\n%s", want, html)
	}
	b.DirectMessage = true
	html = renderBox(b)
	if want := `data-also="Also send as direct message"`; !strings.Contains(html, want) {
		t.Errorf("box lacks %s:\n%s", want, html)
	}
}

// The box part carries the key line's words for Alt+Enter too, which
// say in short what the checkbox says.
func TestBoxSaysAltEnterInTheCheckboxsWords(t *testing.T) {
	b := testBox()
	if html, want := renderBox(b), `data-also-key="Send to channel too"`; !strings.Contains(html, want) {
		t.Errorf("box lacks %s:\n%s", want, html)
	}
	b.DirectMessage = true
	if html, want := renderBox(b), `data-also-key="Send as direct message too"`; !strings.Contains(html, want) {
		t.Errorf("box lacks %s:\n%s", want, html)
	}
}

// The header counts one reply as "1 reply".
func TestHeaderCountsReplies(t *testing.T) {
	for n, want := range map[int]string{0: "0 replies", 1: "1 reply", 2: "2 replies"} {
		th := testThread()
		th.Replies = th.Replies[:n]
		if html := renderHead(th); !strings.Contains(html, `<span class="count">`+want+`</span>`) {
			t.Errorf("%d replies: header lacks %q:\n%s", n, want, html[:min(len(html), 600)])
		}
	}
}

// The reader's own messages are marked, for the actions that apply only
// to them, and the messages' root names the team and thread an action
// on them targets.
func TestOwnMessagesAreMarked(t *testing.T) {
	th := testThread()
	th.TeamID, th.SelfID = "T1", "U2"
	th.Replies[0].UserID = "U2"
	th.Replies[1].UserID = "U3"
	page, _ := renderThread(th)
	for _, want := range []string{`<div class="msgs" data-team="T1" data-thread="C1/1.0" data-you="">`, `<article class="msg own" id="m-2.0" data-timeline-row-kind="message">`, `<article class="msg" id="m-3.0" data-timeline-row-kind="message">`, `<article class="msg" id="m-1.0" data-timeline-row-kind="message">`} {
		if !strings.Contains(page, want) {
			t.Errorf("page lacks %s:\n%s", want, page)
		}
	}
	th.SelfID = ""
	th.Replies[0].UserID = ""
	if page, _ := renderThread(th); strings.Contains(page, " own") {
		t.Errorf("with no reader known, a message is marked as theirs:\n%s", page)
	}
}
