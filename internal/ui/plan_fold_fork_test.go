package ui

import (
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/messages/blockkit/blockkittest"
)

func planMessageItem(ts string) messages.MessageItem {
	return messages.MessageItem{TS: ts, UserID: "B1", UserName: "bot", Timestamp: "4:10 PM", Text: "Redoing the review",
		Blocks: blockkittest.FromJSON(`[{"type":"plan","title":"Redoing the review (1 of 2 done)","tasks":[
			{"type":"task_card","task_id":"t1","title":"Loaded the skill again","status":"complete"},
			{"type":"task_card","task_id":"t2","title":"Fresh blind verdict","status":"in_progress"}]}]`)}
}

func TestZTogglesAPlanInTheMessagesPane(t *testing.T) {
	app := NewApp()
	app.width, app.height = 200, 40
	app.activeChannelID = "C1"
	app.messagepane.SetMessages([]messages.MessageItem{planMessageItem("1.0")})
	app.focusedPanel = PanelMessages
	if s := screen(app); !strings.Contains(s, "Redoing the review (1 of 2 done) ▸") || strings.Contains(s, "Loaded the skill") {
		t.Fatalf("plan must start collapsed:\n%s", s)
	}
	app.messagepane.InvalidateCache() // as an event between two draws does
	pressZ(app)
	if s := screen(app); !strings.Contains(s, "▾") || !strings.Contains(s, "◐ Fresh blind verdict") {
		t.Errorf("z must expand the selected message's plan:\n%s", s)
	}
	pressZ(app)
	if s := screen(app); strings.Contains(s, "Loaded the skill") {
		t.Errorf("z must collapse it again:\n%s", s)
	}
}

func TestZTogglesAPlanInTheThreadPane(t *testing.T) {
	app := NewApp()
	app.width, app.height = 200, 40
	app.activeChannelID = "C1"
	app.messagepane.SetMessages([]messages.MessageItem{planMessageItem("1.0")})
	app.threadPanel.SetThread(messages.MessageItem{TS: "1.0", UserName: "alice", Text: "parent"}, []messages.MessageItem{planMessageItem("1.001")}, "C1", "1.0")
	app.threadVisible = true
	screen(app)
	app.threadPanel.View(40, 60)
	app.threadPanel.InvalidateCache()
	app.focusedPanel = PanelThread
	pressZ(app)
	if got := ansi.Strip(app.threadPanel.View(40, 60)); !strings.Contains(got, "◐ Fresh blind verdict") {
		t.Errorf("z must expand the selected reply's plan:\n%s", got)
	}
	if s := screen(app); strings.Count(s, "Fresh blind verdict") != 1 {
		t.Errorf("the messages pane keeps its own fold:\n%s", s)
	}
}

func TestClickOnAPlanHeaderTogglesIt(t *testing.T) {
	app := NewApp()
	app.width, app.height = 200, 40
	app.activeChannelID = "C1"
	app.messagepane.SetMessages([]messages.MessageItem{planMessageItem("1.0")})
	x, y := -1, -1
	for row, l := range strings.Split(screen(app), "\n") {
		if before, _, found := strings.Cut(l, "Redoing the review (1 of 2 done)"); found {
			x, y = ansi.StringWidth(before), row
		}
	}
	if y < 0 {
		t.Fatal("no plan header on screen")
	}
	app.Update(tea.MouseClickMsg{X: x, Y: y, Button: tea.MouseLeft})
	if s := screen(app); !strings.Contains(s, "Loaded the skill again") {
		t.Errorf("a click on the plan's header must expand it:\n%s", s)
	}
	if app.drag.IsActive() {
		t.Error("the click must not start a drag selection")
	}
}
