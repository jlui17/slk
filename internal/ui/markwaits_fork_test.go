package ui

import (
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// An arrival the terminal's focus saw draws no unread dot, because its
// mark goes out after the wait. When the focus leaves inside the wait
// (a blur, or slk's herdr tab no longer the one viewed) no mark goes
// out, and the dot shows when the wait ends, in the page's list and the
// terminal's; the focus back sends the mark and the dot goes. Only a
// page that someone is looking at, and that shows the conversation when
// the wait ends, sends the mark instead: then no dot shows.
func TestFocusLeavingInsideTheWaitShowsTheDot(t *testing.T) {
	for _, c := range []struct {
		name        string
		leave, back tea.Msg
		// looks is what a page reports seeing before the arrival, if
		// anything; ended is that the look ends after the arrival.
		looks string
		ended bool
		// sends is that the page's look sends the mark; drawn is that
		// the terminal draws its list after the focus left.
		sends, drawn bool
	}{
		{name: "a blur", leave: tea.BlurMsg{}, back: tea.FocusMsg{}, drawn: true},
		{name: "slk's herdr tab is no longer the one viewed", leave: HerdrTabViewMsg{Viewed: false}, back: HerdrTabViewMsg{Viewed: true}},
		{name: "a blur with a page still looked at", leave: tea.BlurMsg{}, back: tea.FocusMsg{}, looks: "C1/", sends: true, drawn: true},
		{name: "a blur with a page that shows another conversation", leave: tea.BlurMsg{}, back: tea.FocusMsg{}, looks: "C2/", drawn: true},
		{name: "a blur with a page whose look ended after the arrival", leave: tea.BlurMsg{}, back: tea.FocusMsg{}, looks: "C1/", ended: true, drawn: true},
	} {
		t.Run(c.name, func(t *testing.T) {
			reads := &listReads{state: map[string]core.ReadState{}}
			app, _ := listApp(t, reads, listItems...)
			app.markFlushDebounce = time.Millisecond
			marks := 0
			setChannelFuncsForTest(app, core.ChannelServiceFuncs{
				MarkRead: func(ch ids.ChannelID, _ ids.MessageTS) core.Msg {
					marks++
					delete(reads.state, string(ch))
					return ChannelMarkedReadMsg{ChannelID: string(ch)}
				},
			})
			// dots is whether the page's list and the terminal's draw the
			// conversation unread.
			dots := func() (page, terminal bool) {
				html, _ := pageListHTML(t, app)
				for _, line := range strings.Split(screenText(app), "\n") {
					if at := strings.Index(line, "kiosk-app"); at >= 0 {
						terminal = terminal || strings.Contains(line[at:min(len(line), at+40)], "●")
					}
				}
				return c1Unread(html), terminal
			}
			if c.looks != "" {
				report(t, app, look("p1", c.looks))
			}

			reads.state["C1"] = core.ReadState{HasUnread: true} // what the socket's handler writes first
			_, tick := app.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "5.0", UserID: "U2"}})
			if page, terminal := dots(); page || terminal {
				t.Fatalf("an arrival the focus saw drew its dot: the page's %v, the terminal's %v", page, terminal)
			}
			if c.ended {
				report(t, app, look("p1"))
			}
			app.Update(c.leave)
			feed(t, app, tick, 0)
			page, terminal := dots()
			if c.sends {
				if marks != 1 || page || terminal {
					t.Errorf("with a page looked at: %d marks, the page's dot %v, the terminal's %v; want 1 mark and no dot", marks, page, terminal)
				}
				return
			}
			if marks != 0 {
				t.Errorf("%d marks went out after the focus left", marks)
			}
			if !page || c.drawn && !terminal {
				t.Errorf("after the wait: the page's dot %v, the terminal's %v; want the dot", page, terminal)
			}

			_, cmd := app.Update(c.back)
			feed(t, app, cmd, 0)
			if page, terminal := dots(); marks != 1 || page || terminal {
				t.Errorf("with the focus back: %d marks, the page's dot %v, the terminal's %v; want 1 mark and no dot", marks, page, terminal)
			}
		})
	}
}

// The terminal's tick that goes to the page's flush leaves the page's own
// tick as it is: one in flight stays the only one, so an arrival after it
// arms no second, and a mark goes out only on a tick armed for it or in
// flight when it arrived, never on a second tick left over.
func TestTheTerminalsTickLeavesThePagesTickAlone(t *testing.T) {
	reads := &listReads{state: map[string]core.ReadState{}}
	app, _ := listApp(t, reads, listItems...)
	app.markFlushDebounce = time.Millisecond
	var marks []string
	setChannelFuncsForTest(app, core.ChannelServiceFuncs{
		MarkRead: func(ch ids.ChannelID, ts ids.MessageTS) core.Msg {
			marks = append(marks, string(ts))
			return ChannelMarkedReadMsg{ChannelID: string(ch)}
		},
	})
	// armed runs cmd to the end but for the flush ticks it arms, which
	// it returns for the test to fire: "terminal" or "page".
	var armed func(cmd tea.Cmd) []string
	armed = func(cmd tea.Cmd) (ticks []string) {
		if cmd == nil {
			return nil
		}
		for _, msg := range drainBatch(cmd) {
			switch msg.(type) {
			case nil:
			case markFlushMsg:
				ticks = append(ticks, "terminal")
			case pageMarkFlushMsg:
				ticks = append(ticks, "page")
			default:
				_, next := app.Update(msg)
				ticks = append(ticks, armed(next)...)
			}
		}
		return ticks
	}
	fire := func(tick string) []string {
		var msg tea.Msg = pageMarkFlushMsg{}
		if tick == "terminal" {
			msg = markFlushMsg{}
		}
		_, cmd := app.Update(msg)
		return armed(cmd)
	}
	arrive := func(ts string) []string {
		_, cmd := app.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: ts, UserID: "U2"}})
		return armed(cmd)
	}
	look := func() []string { return armed(app.reducePageAction(look("p1", "C1/"))) }
	want := func(what string, got []string, want ...string) {
		t.Helper()
		if strings.Join(got, " ") != strings.Join(want, " ") {
			t.Errorf("%s: %v, want %v", what, got, want)
		}
	}

	// The terminal has focus and a page is looked at: an arrival arms the
	// terminal's tick, and the page's next report arms the page's.
	want("no tick before anything arrived", look())
	want("the ticks the first arrival armed", arrive("5.0"), "terminal")
	want("the ticks the page's next report armed", look(), "page")

	// The focus leaves, and the terminal's tick sends the mark on the
	// page's look. The page's tick is still in flight.
	app.Update(tea.BlurMsg{})
	want("the ticks the terminal's tick armed", fire("terminal"))
	want("the marks after the terminal's tick", marks, "5.0")
	second := arrive("6.0")
	want("the ticks the second arrival armed, with the page's tick in flight", second)

	// The page's tick sends the second arrival's mark and is spent: a
	// third arrival arms its own, and waits for it, whatever else was
	// in flight when it came.
	want("the ticks the page's tick armed", fire("page"))
	want("the marks after the page's tick", marks, "5.0", "6.0")
	want("the ticks the third arrival armed", arrive("7.0"), "page")
	for _, tick := range second {
		fire(tick)
	}
	want("the marks before the third arrival's tick", marks, "5.0", "6.0")
	want("the ticks the third arrival's tick armed", fire("page"))
	want("the marks at the end", marks, "5.0", "6.0", "7.0")
}
