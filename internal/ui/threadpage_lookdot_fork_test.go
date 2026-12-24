package ui

import (
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// An arrival in the conversation slk shows that nobody can see is not
// marked read, and its unread dot shows at once, in the page's list and
// in the terminal's: the terminal's focus counts only when a mark can go
// out on it (in tmux a focus report has come, and slk's herdr tab is the
// one viewed), and a page's look only while it lasts. The next look that
// counts sends the mark, and the dot goes.
func TestAnArrivalNobodySeesShowsItsDot(t *testing.T) {
	for _, c := range []struct {
		name string
		// before sets the scene; it returns what brings someone back.
		before func(t *testing.T, app *App, now *time.Time) (back func())
		// drawn is whether the terminal draws its list in the scene.
		drawn bool
	}{
		{"the look was not renewed for 36 s, in tmux before any focus report", func(t *testing.T, app *App, now *time.Time) func() {
			app.inTmux = true
			report(t, app, look("p1", "C1/"))
			*now = now.Add(36 * time.Second)
			return func() { report(t, app, look("p1", "C1/")) }
		}, true},
		{"no look at all, in tmux before any focus report", func(t *testing.T, app *App, now *time.Time) func() {
			app.inTmux = true
			return func() { report(t, app, look("p1", "C1/")) }
		}, true},
		{"slk's herdr tab is not the one viewed", func(t *testing.T, app *App, now *time.Time) func() {
			report(t, app, look("p1", "C1/"))
			app.Update(HerdrTabViewMsg{Viewed: false})
			return func() {
				_, cmd := app.Update(HerdrTabViewMsg{Viewed: true})
				feed(t, app, cmd, 0)
			}
		}, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			reads := &listReads{state: map[string]core.ReadState{}}
			app, _ := listApp(t, reads, listItems...)
			app.markFlushDebounce = time.Millisecond
			clock := time.Unix(1_700_000_000, 0)
			app.threadPage.looks.now = func() time.Time { return clock }
			marks := 0
			setChannelFuncsForTest(app, core.ChannelServiceFuncs{
				MarkRead: func(ch ids.ChannelID, _ ids.MessageTS) core.Msg {
					marks++
					delete(reads.state, string(ch))
					return ChannelMarkedReadMsg{ChannelID: string(ch)}
				},
			})
			back := c.before(t, app, &clock)
			if html, _ := pageListHTML(t, app); c1Unread(html) || terminalDot(app, "kiosk-app") {
				t.Fatal("the conversation is unread before anything arrived")
			}

			reads.state["C1"] = core.ReadState{HasUnread: true} // what the socket's handler writes first
			_, cmd := app.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "5.0", UserID: "U2"}})
			feed(t, app, cmd, 0)
			if marks != 0 {
				t.Errorf("%d marks went out with nobody looking", marks)
			}
			if html, _ := pageListHTML(t, app); !c1Unread(html) {
				t.Error("the page's list does not show the conversation unread")
			}
			if c.drawn && !terminalDot(app, "kiosk-app") {
				t.Error("the terminal's list does not show the conversation unread")
			}

			back()
			if html, _ := pageListHTML(t, app); marks != 1 || c1Unread(html) || terminalDot(app, "kiosk-app") {
				t.Errorf("once someone looks again: %d marks, the page's dot %v, the terminal's %v; want 1 mark and no dot", marks, c1Unread(html), terminalDot(app, "kiosk-app"))
			}
		})
	}
}

// terminalDot is whether the terminal's list draws its unread dot on the
// row of the conversation named name.
func terminalDot(app *App, name string) bool {
	for _, line := range strings.Split(screenText(app), "\n") {
		if at := strings.Index(line, name); at >= 0 && strings.Contains(line[at:at+min(len(line)-at, 40)], "●") {
			return true
		}
	}
	return false
}
