package ui

import (
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/emoji"
	"github.com/gammons/slk/internal/ui/compose"
	"github.com/gammons/slk/internal/ui/draftlist"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
	"github.com/gammons/slk/internal/ui/wintree"
)

// paneLeft is the screen column of panel's first content cell, found
// through the click mapping on screen row y.
func paneLeft(t *testing.T, a *App, panel Panel, y int) int {
	t.Helper()
	for x := 0; x < a.width; x++ {
		if p, px, _, ok := a.panelAt(x, y); ok && p == panel && px == 0 {
			return x
		}
	}
	t.Fatalf("panel %v has no content cell on row %d", panel, y)
	return 0
}

// placeholderAt is the screen column the compose placeholder starts at
// in the frame, and the row it is on.
func placeholderAt(t *testing.T, frame, placeholder string) (x, y int) {
	t.Helper()
	for y, row := range strings.Split(ansi.Strip(frame), "\n") {
		if before, _, ok := strings.Cut(row, placeholder); ok {
			return ansi.StringWidth(before), y
		}
	}
	t.Fatalf("no %q in the frame", placeholder)
	return 0, 0
}

// boxAt measures a compose box in the frame: the screen column of its
// bar on the placeholder's row, one past the last cell of its fill (the
// run of cells on the bar's background), and the placeholder's column.
func boxAt(t *testing.T, frame, placeholder string) (bar, fillEnd, text int) {
	t.Helper()
	text, y := placeholderAt(t, frame, placeholder)
	cells := lineCells(strings.Split(frame, "\n")[y], map[string]string{})
	bar = -1
	for i := text - 1; i >= 0; i-- {
		if cells[i].glyph == "▌" {
			bar = i
			break
		}
	}
	if bar < 0 {
		t.Fatalf("no box bar left of %q", placeholder)
	}
	bg := func(c screenCell) string {
		for _, kv := range strings.Fields(c.attrs) {
			if v, ok := strings.CutPrefix(kv, "48="); ok {
				return v
			}
		}
		return ""
	}
	fillEnd = bar + 1
	for fillEnd < len(cells) && bg(cells[fillEnd]) == bg(cells[bar]) {
		fillEnd++
	}
	return bar, fillEnd, text
}

// Both compose boxes cover the reading column's cells exactly, the bar
// under the messages' selection bar and the text in their text column,
// in a pane wide enough for a margin and in one without; every frame row
// is still the terminal's width.
func TestComposeBoxesCoverTheColumn(t *testing.T) {
	for _, width := range []int{200, 120} {
		a := newHarnessApp(t, withHarnessSize(width, 40))
		check := func(name string, panel Panel, paneWidth int, placeholder string) {
			t.Helper()
			frame := a.View().Content
			for i, row := range strings.Split(frame, "\n") {
				if w := ansi.StringWidth(row); w != width {
					t.Errorf("%d wide: frame row %d is %d cells wide", width, i, w)
				}
			}
			left := paneLeft(t, a, panel, 2)
			margin := messages.ColumnMargin(paneWidth)
			bar, fillEnd, text := boxAt(t, frame, placeholder)
			if bar != left+margin || fillEnd != left+paneWidth-margin || text != left+margin+messages.TextCol {
				t.Errorf("%d wide, %s: bar %d, fill to %d, text %d; want %d, %d, %d (pane at %d, margin %d)",
					width, name, bar, fillEnd, text, left+margin, left+paneWidth-margin, left+margin+messages.TextCol, left, margin)
			}
		}
		check("channel box", PanelMessages, a.computeFrame().MsgWidth-2, "Message #")

		a.threadPanel.SetThread(messages.MessageItem{TS: "1.0", UserID: "U1", UserName: "alice", Text: "parent", Timestamp: "10:00 AM"},
			nil, "C1", "1.0")
		a.threadVisible = true
		a.threadFullscreen = true
		_ = a.View()
		check("thread box", PanelThread, a.computeFrame().ThreadWidth-2, "Message #thread")
	}
}

// The text wraps at the messages' text width in both boxes.
func TestComposeTextWrapsAtTheTextWidth(t *testing.T) {
	a := newHarnessApp(t, withHarnessSize(200, 40))
	paneWidth := a.computeFrame().MsgWidth - 2
	a.compose.SetValue(strings.Repeat("word ", 60))
	_ = a.View()
	text := messages.TextWidth(paneWidth)
	box, _ := columnBox(paneWidth)
	widest := 0
	for _, row := range strings.Split(ansi.Strip(a.compose.View(box, true)), "\n") {
		widest = max(widest, ansi.StringWidth(strings.TrimRight(strings.TrimLeft(row, "▌ "), " ")))
	}
	if widest > text || widest < text-5 {
		t.Errorf("compose text rows reach %d cells, want them wrapped at the text width %d", widest, text)
	}
}

// indentRows puts every row in by the indent and pads it to the width.
func TestIndentRows(t *testing.T) {
	rows := strings.Split(indentRows("ab\ncd", 3, 8), "\n")
	for _, r := range rows {
		if ansi.StringWidth(r) != 8 || !strings.HasPrefix(ansi.Strip(r), "   ") {
			t.Errorf("indented row %q", ansi.Strip(r))
		}
	}
}

// The "can't post here" line and the attachment chips start on the text
// column, as the placeholder does, in a centred pane and in one with no
// margin.
func TestComposeNeighboursSitOnTheTextColumn(t *testing.T) {
	for _, width := range []int{200, 120} {
		a := newHarnessApp(t, withHarnessSize(width, 40))
		paneWidth := a.computeFrame().MsgWidth - 2
		want := paneLeft(t, a, PanelMessages, 2) + messages.ColumnMargin(paneWidth) + messages.TextCol

		a.compose.AddAttachment(core.PendingAttachment{Filename: "report.pdf", Size: 2048})
		if x, _ := placeholderAt(t, a.View().Content, "report.pdf"); x != want+4 { // the chip's padding, the clip and a space
			t.Errorf("%d wide: chip text at column %d, want %d", width, x, want+4)
		}

		a.composeDisabled = true
		if x, _ := placeholderAt(t, a.View().Content, a.composeBlockedText()); x != want {
			t.Errorf("%d wide: can't-post line at column %d, want %d", width, x, want)
		}
	}
}

// textAt is the screen column of the first cell of s in the frame, and
// its row, or -1, -1.
func textAt(frame, s string) (x, y int) {
	for y, row := range strings.Split(ansi.Strip(frame), "\n") {
		if before, _, ok := strings.Cut(row, s); ok {
			return ansi.StringWidth(before), y
		}
	}
	return -1, -1
}

// The compose box covers its pane's column and the messages sit in it in
// every layout that draws a pane at another width: upstream's full
// screen (f) on either pane, the fork's thread zoom (t), and upstream's
// compact mode.
func TestComposeBoxAndTextFollowTheColumnInEveryLayout(t *testing.T) {
	parent := messages.MessageItem{TS: "1.0", UserID: "U1", UserName: "alice", Text: "parent-text", Timestamp: "10:00 AM"}
	reply := messages.MessageItem{TS: "2.0", UserID: "U2", UserName: "bob", Text: "reply-text", Timestamp: "10:01 AM", ThreadTS: "1.0"}
	for _, c := range []struct {
		name  string
		panel Panel
		text  string // what starts on the text column
		setup func(a *App)
	}{
		{"full screen, messages", PanelMessages, "channel-text", func(a *App) { a.focusedPanel = PanelMessages; a.fullscreen = true }},
		{"full screen, thread", PanelThread, "reply-text", func(a *App) { a.focusedPanel = PanelThread; a.fullscreen = true }},
		{"thread zoom", PanelThread, "reply-text", func(a *App) { a.focusedPanel = PanelThread; a.threadFullscreen = true }},
		{"compact, messages", PanelMessages, "9:00 AM alice", func(a *App) {
			a.compact = true
			a.messagepane.SetCompact(true)
			a.threadVisible = false
		}},
		{"compact, thread zoom", PanelThread, "bob: reply-text", func(a *App) {
			a.compact = true
			a.threadPanel.SetCompact(true)
			a.focusedPanel = PanelThread
			a.threadFullscreen = true
		}},
	} {
		t.Run(c.name, func(t *testing.T) {
			a := newHarnessApp(t, withHarnessSize(220, 40), withHarnessMessages(
				messages.MessageItem{TS: "0.5", UserID: "U1", UserName: "alice", Text: "channel-text", Timestamp: "9:00 AM"}))
			a.threadPanel.SetThread(parent, []messages.MessageItem{reply}, "C1", "1.0")
			a.threadVisible = true
			c.setup(a)
			frame := a.View().Content
			f := a.computeFrame()
			paneWidth, text, placeholder := f.MsgWidth-2, c.text, "Message #"
			if c.panel == PanelThread {
				paneWidth, placeholder = f.ThreadWidth-2, "Message #thread"
			}
			margin := messages.ColumnMargin(paneWidth)
			if margin == 0 {
				t.Fatalf("precondition: a %d-cell pane has no margin", paneWidth)
			}
			left := paneLeft(t, a, c.panel, 2)
			if x, _ := textAt(frame, text); x != left+margin+messages.TextCol {
				t.Errorf("%q at column %d, want %d (pane at %d, margin %d)", text, x, left+margin+messages.TextCol, left, margin)
			}
			bar, fillEnd, at := boxAt(t, frame, placeholder)
			if bar != left+margin || fillEnd != left+paneWidth-margin || at != left+margin+messages.TextCol {
				t.Errorf("box bar %d, fill to %d, text %d; want %d, %d, %d", bar, fillEnd, at,
					left+margin, left+paneWidth-margin, left+margin+messages.TextCol)
			}
		})
	}
}

// winPane is one split window's messages pane: its first content column
// and its row in the region, and its inner width.
type winPane struct {
	id         wintree.LeafID
	x, y, w, h int
}

func windowPanes(a *App) []winPane {
	frame := a.computeFrame()
	var out []winPane
	var walk func(n wintree.LayoutNode)
	walk = func(n wintree.LayoutNode) {
		if n.Leaf {
			out = append(out, winPane{id: n.ID, x: n.Rect.X + 1, y: n.Rect.Y, w: n.Rect.W - windowGutter(n.Rect, frame) - 2, h: n.Rect.H})
			return
		}
		for _, c := range n.Children {
			walk(c)
		}
	}
	walk(a.wins.Layout(wintree.Rect{W: frame.MsgWidth + frame.MsgBorder, H: frame.ContentHeight}))
	return out
}

// textIn is the column of s in window p of the plain region, -1 when p
// does not draw it.
func textIn(region string, p winPane, s string) int {
	rows := strings.Split(region, "\n")
	for y := p.y; y < min(p.y+p.h, len(rows)); y++ {
		row := []rune(rows[y])
		if p.x+p.w > len(row) {
			continue
		}
		if i := strings.Index(string(row[p.x:p.x+p.w]), s); i >= 0 {
			return p.x + ansi.StringWidth(string(row[p.x : p.x+p.w])[:i])
		}
	}
	return -1
}

// Each window of a split wide enough for a margin centres on its own,
// and its compose box, the focused one or the unfocused one's draft box
// or "can't post here" line, sits in its column, so nothing moves when
// focus moves between the windows.
func TestSplitWindowsCentreOnTheirOwn(t *testing.T) {
	for _, c := range []struct {
		name  string
		width int
		dir   wintree.Dir
	}{{"side by side", 360, wintree.SplitSideBySide}, {"stacked", 220, wintree.SplitStacked}} {
		for _, readOnly := range []bool{false, true} {
			a := newHarnessApp(t, withHarnessSize(c.width, 60))
			_, _ = a.Update(ChannelSelectedMsg{ID: "C1", Name: "general", Type: "channel"})
			_, _ = a.Update(MessagesLoadedMsg{ChannelID: "C1", Messages: lastMessage("general-last")})
			if readOnly {
				a.readOnlyChannels = map[string]bool{"C1": true}
				a.syncComposeDisabled("test")
			}
			w1 := a.focusedWin
			_ = a.splitWindow(c.dir)
			_, _ = a.Update(ChannelSelectedMsg{ID: "C2", Name: "ops", Type: "channel"})
			_, _ = a.Update(MessagesLoadedMsg{ChannelID: "C2", Messages: lastMessage("ops-last")})
			w2 := a.focusedWin

			check := func(focus string) {
				region := plainRegion(a)
				for _, p := range windowPanes(a) {
					margin := messages.ColumnMargin(p.w)
					if margin == 0 {
						t.Fatalf("%s: precondition: window %v is %d cells, no margin", c.name, p.id, p.w)
					}
					want := p.x + margin + messages.TextCol
					last, box := "ops-last", "Message #ops"
					if p.id == w1 {
						last, box = "general-last", "Message #general"
						if readOnly {
							box = readOnlyToast
						}
					}
					if got := textIn(region, p, last); got != want {
						t.Errorf("%s, read-only %v, %s focused: %q at column %d, want %d", c.name, readOnly, focus, last, got, want)
					}
					if got := textIn(region, p, box); got != want {
						t.Errorf("%s, read-only %v, %s focused: %q at column %d, want %d", c.name, readOnly, focus, box, got, want)
					}
				}
			}
			check("ops")
			before := plainRegion(a)
			a.focusWindow(w1)
			check("general")
			if after := plainRegion(a); after != before {
				t.Errorf("%s, read-only %v: the region changed when focus moved:\n%s\n---\n%s", c.name, readOnly, before, after)
			}
			a.focusWindow(w2)
		}
	}
}

// The draft preview spans the pane's column over the compose box, in the
// channel pane and the thread pane, with its rule from the column's left
// edge to its right edge, and its body as far into the column as it is
// into a pane with no margin.
func TestDraftPreviewSpansTheColumn(t *testing.T) {
	for _, panel := range []Panel{PanelMessages, PanelThread} {
		var plainBody int
		for _, width := range []int{120, 220} {
			margin, title, ruleEnd, body := draftPreviewAt(t, width, panel)
			if (margin == 0) != (width == 120) {
				t.Fatalf("panel %v, %d wide: precondition: margin %d", panel, width, margin)
			}
			if title != margin || ruleEnd != margin {
				t.Errorf("panel %v, %d wide: preview title %d cells in, rule ends %d cells short of the pane's edge; want both %d",
					panel, width, title, ruleEnd, margin)
			}
			if width == 120 {
				plainBody = body
			} else if body-margin != plainBody {
				t.Errorf("panel %v, %d wide: preview body %d cells into the column, want %d as with no margin", panel, width, body-margin, plainBody)
			}
		}
	}
}

// draftPreviewAt draws a draft preview in panel at a terminal width
// cells wide: the pane's margin, how far into the pane the preview's
// title starts and its body, and how far short of the pane's right edge
// its rule ends.
func draftPreviewAt(t *testing.T, width int, panel Panel) (margin, title, ruleEnd, body int) {
	t.Helper()
	a := newHarnessApp(t, withHarnessSize(width, 50))
	c := &a.compose
	if panel == PanelThread {
		a.threadPanel.SetThread(messages.MessageItem{TS: "1.0", UserID: "U1", UserName: "alice", Text: "parent", Timestamp: "10:00 AM"},
			nil, "C1", "1.0")
		a.threadVisible = true
		a.threadFullscreen = true
		c = &a.threadCompose
	}
	a.focusedPanel = panel
	a.SetMode(ModeInsert)
	_ = c.Focus()
	c.SetValue("a *bold* draft")
	c.SetPreview(true)
	frame := a.View().Content
	f := a.computeFrame()
	paneWidth := f.MsgWidth - 2
	if panel == PanelThread {
		paneWidth = f.ThreadWidth - 2
	}
	left := paneLeft(t, a, panel, 2)
	x, y := textAt(frame, "── draft preview")
	if y < 0 {
		t.Fatalf("panel %v, %d wide: no draft preview drawn", panel, width)
	}
	row := ansi.Strip(strings.Split(frame, "\n")[y])
	end := ansi.StringWidth(row[:strings.LastIndex(row, "─")]) + 1
	bodyX, _ := textAt(frame, "bold draft")
	return messages.ColumnMargin(paneWidth), x - left, left + paneWidth - end, bodyX - left
}

// A click on a Block Kit button presses it in a centred pane, the
// channel pane's and the zoomed thread's (a reply's button and the
// parent's), and a click where the button sat before the column moved
// presses nothing.
func TestBlockKitButtonClickInTheColumn(t *testing.T) {
	for _, where := range []string{"channel", "reply", "parent"} {
		t.Run(where, func(t *testing.T) {
			msg := botCard("B01", "first card")
			a, presses := blockButtonApp(t, msg)
			if where != "channel" {
				a.threadPanel.SetThread(messages.MessageItem{TS: "1.000000", UserID: "U1", UserName: "alice", Text: "parent"},
					[]messages.MessageItem{msg}, "C9", "1.000000")
				if where == "parent" {
					parent := botCard("B01", "first card")
					parent.TS = "1.000000"
					a.threadPanel.SetThread(parent, []messages.MessageItem{{TS: "3.000000", UserID: "U1", UserName: "alice", Text: "reply"}}, "C9", "1.000000")
				}
				a.threadVisible = true
				a.threadFullscreen = true
				a.focusedPanel = PanelThread
			}
			a.width = 220
			_ = a.View()
			f := a.computeFrame()
			paneWidth := f.MsgWidth - 2
			if where != "channel" {
				paneWidth = f.ThreadWidth - 2
			}
			margin := messages.ColumnMargin(paneWidth)
			if margin == 0 {
				t.Fatalf("precondition: a %d-cell pane has no margin", paneWidth)
			}
			x, y := verifyEdge(t, a, 0, 0)
			leftClick(a, x-margin, y)
			if len(*presses) != 0 {
				t.Fatalf("a click at the old column %d pressed %+v", x-margin, *presses)
			}
			leftClick(a, x, y)
			if len(*presses) != 1 || (*presses)[0].action.ActionID != "verify" {
				t.Errorf("click on the button's edge at column %d pressed %+v, want Verify", x, *presses)
			}
		})
	}
}

// The Drafts and Activity views and an app's Home tab are not message
// panes: each, holding a row, draws the same with the message_width cap
// on and off, in a pane wide enough for a margin.
func TestNonMessageViewsIgnoreTheColumn(t *testing.T) {
	t.Cleanup(func() { messages.SetMessageWidth(120) })
	for _, c := range []struct {
		name, row string
		build     func(t *testing.T) *App
	}{
		{"drafts", "a draft about the pool cap", func(t *testing.T) *App {
			a := newHarnessApp(t, withHarnessSize(220, 40))
			a.view = ViewDrafts
			a.draftsView.SetRows([]draftlist.Row{{Destination: "#general", Age: "5m", Preview: "a draft about the pool cap"}})
			return a
		}},
		{"activity", "the pool cap is shipping", func(t *testing.T) *App {
			a := newHarnessApp(t, withHarnessSize(220, 40))
			a.view = ViewActivity
			item := core.ActivityItem{Key: "k1", Type: "at_user", FeedTS: "1700000000.000100", ChannelID: "C1", TS: "1700000000.000100", AuthorID: "U1"}
			a.activityView.SetItems([]core.ActivityItem{item})
			a.activityView.SetBodies(map[string]core.ActivityMessage{
				core.ActivityMsgKey("C1", item.TS): {Text: "the pool cap is shipping", UserID: "U1"},
			})
			return a
		}},
		{"app home", "Needs a review", func(t *testing.T) *App {
			a, _, _ := appHomeApp(t)
			a.width, a.height = 220, 40
			selectColony(a)
			return a
		}},
	} {
		draw := func(cap int) string {
			messages.SetMessageWidth(cap)
			a := c.build(t)
			_ = a.View()
			return a.View().Content
		}
		capped, uncapped := draw(120), draw(0)
		if x, _ := textAt(capped, c.row); x < 0 {
			t.Errorf("%s: precondition: no row %q drawn:\n%s", c.name, c.row, ansi.Strip(capped))
		}
		if capped != uncapped {
			t.Errorf("%s: the view draws differently with the cap on", c.name)
		}
	}
}

// The draft preview wraps where the sent message will, in a centred
// pane too: a code line too wide for the column's box, but not for the
// pane, stays on one row, drawn cell for cell as the sent message's code
// row draws in the pane, as far from it as in a pane with no margin. The
// channel pane and the zoomed thread.
func TestDraftPreviewWrapsWhereTheSentMessageWill(t *testing.T) {
	for _, panel := range []Panel{PanelMessages, PanelThread} {
		plainGap, ok := previewAgainstSent(t, 120, panel, strings.Repeat("x", 40))
		if !ok {
			continue
		}
		if gap, ok := previewAgainstSent(t, 220, panel, strings.Repeat("x", 130)); ok && gap != plainGap {
			t.Errorf("panel %v: preview code %d cells from the sent message's, want %d as with no margin", panel, gap, plainGap)
		}
	}
}

// previewAgainstSent previews a message holding code in a code block in
// panel at a terminal width cells wide, then sends it, and checks the
// preview's code row against the sent message's, cell for cell: the
// block and the padding cell each side. It returns how many cells right
// of the sent message's code the preview's sits.
func previewAgainstSent(t *testing.T, width int, panel Panel, code string) (gap int, ok bool) {
	t.Helper()
	text := "```\n" + code + "\n```"
	a := newHarnessApp(t, withHarnessSize(width, 60))
	c := &a.compose
	if panel == PanelThread {
		a.threadPanel.SetThread(messages.MessageItem{TS: "1.0", UserID: "U1", UserName: "alice", Text: "parent", Timestamp: "10:00 AM"},
			nil, "C1", "1.0")
		a.threadVisible = true
		a.threadFullscreen = true
		c = &a.threadCompose
	}
	a.focusedPanel = panel
	a.SetMode(ModeInsert)
	_ = c.Focus()
	c.SetValue(text)
	c.SetPreview(true)
	frame := a.View().Content
	_, titleY := textAt(frame, "── draft preview")
	px, py := textAt(frame, code)
	if titleY < 0 || py < titleY {
		t.Errorf("panel %v, %d wide: the preview wrapped the code line:\n%s", panel, width, ansi.Strip(frame))
		return 0, false
	}
	preview := screenCells(frame)[py]

	sent := messages.MessageItem{TS: "9.0", UserID: a.currentUserID, UserName: "me", Text: text, Timestamp: "11:00 AM"}
	if panel == PanelThread {
		sent.ThreadTS = "1.0"
		a.threadPanel.AddReply(sent)
	} else {
		a.messagepane.AppendMessage(sent)
	}
	c.SetPreview(false)
	c.SetValue("")
	frame = a.View().Content
	mx, my := textAt(frame, code)
	if my < 0 {
		t.Fatalf("panel %v, %d wide: the sent message wrapped the code line", panel, width)
	}
	message := screenCells(frame)[my]
	for i := -1; i <= len(code); i++ {
		if p, m := preview[px+i], message[mx+i]; p != m {
			t.Errorf("panel %v, %d wide: block cell %d is %v in the preview, %v in the sent message", panel, width, i, p, m)
			break
		}
	}
	return px - mx, true
}

// wideComposeApp is a 220-cell App with panel's compose box in a centred
// pane (the thread zoomed), and the box's screen columns: the pane's
// first content column, its margin and its width.
func wideComposeApp(t *testing.T, panel Panel) (a *App, c *compose.Model, left, margin, paneWidth int) {
	t.Helper()
	a = newHarnessApp(t, withHarnessSize(220, 40), withHarnessMessages(
		messages.MessageItem{TS: "0.5", UserID: "U1", UserName: "alice", Text: "hello", Timestamp: "9:00 AM"}))
	c = &a.compose
	if panel == PanelThread {
		a.threadPanel.SetThread(messages.MessageItem{TS: "1.0", UserID: "U1", UserName: "alice", Text: "parent", Timestamp: "10:00 AM"},
			nil, "C1", "1.0")
		a.threadVisible = true
		a.threadFullscreen = true
		c = &a.threadCompose
	}
	a.focusedPanel = panel
	_ = a.View()
	f := a.computeFrame()
	paneWidth = f.MsgWidth - 2
	if panel == PanelThread {
		paneWidth = f.ThreadWidth - 2
	}
	margin = messages.ColumnMargin(paneWidth)
	if margin < 4 {
		t.Fatalf("precondition: a %d-cell pane has margin %d", paneWidth, margin)
	}
	return a, c, paneLeft(t, a, panel, 2), margin, paneWidth
}

// In a centred pane, a click or a wheel notch in the margin beside the
// composer's emoji popup, or a click beside the compose box, does
// nothing; inside the box's cells they act as before. Both panes.
func TestClicksBesideTheComposeBoxDoNothing(t *testing.T) {
	for _, panel := range []Panel{PanelMessages, PanelThread} {
		beside := func(left, margin, paneWidth int) []int {
			return []int{left + margin/2, left + paneWidth - margin/2}
		}
		openPopup := func() (*App, *compose.Model, int, int, int, int) {
			a, c, left, margin, paneWidth := wideComposeApp(t, panel)
			a.SetMode(ModeInsert)
			c.SetEmojiEntries([]emoji.EmojiEntry{{Name: "rock", Display: "🪨"}, {Name: "rocket", Display: "🚀"}, {Name: "rose", Display: "🌹"}})
			_ = c.Focus()
			for _, r := range ":ro" {
				a.Update(tea.KeyPressMsg{Code: r, Text: string(r)})
			}
			if !c.IsEmojiActive() {
				t.Fatalf("panel %v: precondition: emoji popup did not open", panel)
			}
			frame := a.View().Content
			_, y := textAt(frame, "rocket")
			if y < 0 {
				t.Fatalf("panel %v: precondition: no popup row on screen", panel)
			}
			return a, c, left, margin, paneWidth, y - 1 // the :rock: row, above :rocket:
		}

		// Clicks on the popup's first row.
		a, c, left, margin, paneWidth, y := openPopup()
		for _, x := range beside(left, margin, paneWidth) {
			a.Update(tea.MouseClickMsg{X: x, Y: y, Button: tea.MouseLeft})
			if got := c.Value(); got != ":ro" || !c.IsEmojiActive() {
				t.Errorf("panel %v: a click at column %d beside the popup left %q, popup open %v", panel, x, got, c.IsEmojiActive())
			}
		}
		a.Update(tea.MouseClickMsg{X: left + margin + 4, Y: y, Button: tea.MouseLeft})
		if got := c.Value(); !strings.Contains(got, ":rock: ") {
			t.Errorf("panel %v: a click in the popup left %q, want :rock: inserted", panel, got)
		}

		// A wheel notch beside the popup leaves its highlight; inside, it
		// moves it.
		for i, x := range append(beside(left, margin, paneWidth), left+margin+4) {
			a, c, _, _, _, y := openPopup()
			a.Update(tea.MouseWheelMsg{X: x, Y: y, Button: tea.MouseWheelDown})
			a.Update(tea.KeyPressMsg{Code: tea.KeyEnter})
			want := ":rock: "
			if i == 2 {
				want = ":rocket: "
			}
			if got := c.Value(); !strings.Contains(got, want) {
				t.Errorf("panel %v: after a wheel notch at column %d the value is %q, want %q", panel, x, got, want)
			}
		}

		// Clicks on the compose box's text row, in normal mode.
		a, _, left, margin, paneWidth = wideComposeApp(t, panel)
		placeholder := "Message #"
		if panel == PanelThread {
			placeholder = "Message #thread"
		}
		_, y = textAt(a.View().Content, placeholder)
		for _, x := range beside(left, margin, paneWidth) {
			a.Update(tea.MouseClickMsg{X: x, Y: y, Button: tea.MouseLeft})
			if a.mode == ModeInsert {
				t.Errorf("panel %v: a click at column %d beside the box entered insert mode", panel, x)
				a.SetMode(ModeNormal)
			}
		}
		a.Update(tea.MouseClickMsg{X: left + margin + 4, Y: y, Button: tea.MouseLeft})
		if a.mode != ModeInsert {
			t.Errorf("panel %v: a click in the box did not enter insert mode", panel)
		}
	}
}

// A middle click beside the compose box of a centred pane does not
// focus the box to paste into it; inside the box it does. Both panes.
func TestMiddleClickBesideTheComposeBoxDoesNothing(t *testing.T) {
	for _, panel := range []Panel{PanelMessages, PanelThread} {
		placeholder := "Message #"
		if panel == PanelThread {
			placeholder = "Message #thread"
		}
		for _, inside := range []bool{false, true} {
			a, _, left, margin, _ := wideComposeApp(t, panel)
			_, y := textAt(a.View().Content, placeholder)
			x := left + margin/2
			if inside {
				x = left + margin + 4
			}
			a.Update(tea.MouseClickMsg{X: x, Y: y, Button: tea.MouseMiddle})
			if got := a.mode == ModeInsert; got != inside {
				t.Errorf("panel %v: a middle click at column %d left insert mode %v, want %v", panel, x, got, inside)
			}
		}
	}
}

// In a centred pane a tick of the plan spinner turns the plan's mark in
// the kept output to exactly what a full redraw of the pane draws at the
// same frame: the channel pane, the zoomed thread (parent and reply),
// and an unfocused split window.
func TestPlanSpinTickInTheColumnMatchesARedraw(t *testing.T) {
	check := func(t *testing.T, a *App, paneWidth int, redraw func()) {
		t.Helper()
		if messages.ColumnMargin(paneWidth) == 0 {
			t.Fatalf("precondition: a %d-cell pane has no margin", paneWidth)
		}
		screen(a)
		if !startedByDraw(t, a) {
			t.Fatal("the plan did not start the chain")
		}
		for f := 1; f <= 3; f++ {
			if spinTick(a) == nil {
				t.Fatalf("tick %d: no next tick", f)
			}
			ticked := a.View().Content
			if got, want := markBeside(t, ansi.Strip(ticked), runningPlanTitle), blockkit.PlanSpinFrames[f]; got != want {
				t.Errorf("tick %d: mark %q, want %q", f, got, want)
			}
			redraw()
			if drawn := a.View().Content; drawn != ticked {
				t.Errorf("tick %d: the ticked frame differs from a redraw:\n%s\n---\n%s", f, ansi.Strip(ticked), ansi.Strip(drawn))
			}
		}
	}
	t.Run("message pane", func(t *testing.T) {
		a := planSpinApp(t, append(chatItems(3), runningPlanItem("1800000000.000100"))...)
		check(t, a, a.computeFrame().MsgWidth-2, a.messagepane.InvalidateCache)
	})
	t.Run("thread zoomed", func(t *testing.T) {
		a := planSpinApp(t, chatItems(3)...)
		parent := runningPlanItem("1700000000.000050")
		a.threadPanel.SetThread(parent, []messages.MessageItem{runningPlanItem("1700000000.000200")}, "C1", parent.TS)
		a.threadVisible = true
		a.threadFullscreen = true
		a.focusedPanel = PanelThread
		check(t, a, a.computeFrame().ThreadWidth-2, a.threadPanel.InvalidateCache)
	})
	t.Run("unfocused window", func(t *testing.T) {
		a := planSpinApp(t, chatItems(3)...)
		a.width = 360
		_ = a.splitWindow(wintree.SplitSideBySide)
		var other *messages.Model
		var w int
		for _, p := range windowPanes(a) {
			if m := a.winModels[p.id]; m != a.messagepane {
				other, w = m, p.w
			}
		}
		other.SetMessages(append(chatItems(2), runningPlanItem("1800000000.000100")))
		check(t, a, w, other.InvalidateCache)
	})
}
