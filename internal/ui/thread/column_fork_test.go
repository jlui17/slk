package thread

import (
	"fmt"
	"reflect"
	"slices"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/messages/blockkit/blockkittest"
)

// columnThread is a thread over the shapes the column must carry: a
// link, a reaction and a code block in the replies, and a short last
// reply (the selected one).
func columnThread() *Model {
	m := New()
	m.SetThread(
		messages.MessageItem{TS: "1700000000.000000", UserID: "U1", UserName: "alice", Text: "parent", Timestamp: "10:00 AM"},
		[]messages.MessageItem{
			{TS: "1700000001.000000", UserID: "U2", UserName: "bob", Timestamp: "10:01 AM", Text: "see <https://example.com/runbook|the runbook> first",
				Reactions: []messages.ReactionItem{{Emoji: "eyes", Count: 1}}},
			{TS: "1700000002.000000", UserID: "U2", UserName: "bob", Timestamp: "10:02 AM", Text: "```\nSELECT 1;\n```"},
			{TS: "1700000003.000000", UserID: "U1", UserName: "alice", Timestamp: "10:03 AM", Text: "shipping it"},
		},
		"C1", "1700000000.000000")
	return m
}

func rowWithText(t *testing.T, rows []string, s string) (int, int) {
	t.Helper()
	for i, r := range rows {
		if before, _, ok := strings.Cut(ansi.Strip(r), s); ok {
			return i, ansi.StringWidth(before)
		}
	}
	t.Fatalf("no row holds %q", s)
	return 0, 0
}

// tintSpan is the first and one past the last cell of row drawn on the
// background SGR bg ("\x1b[48;2;r;g;bm").
func tintSpan(row, bg string) (from, to int) {
	want := strings.TrimSuffix(strings.TrimPrefix(bg, "\x1b["), "m")
	from, to = -1, -1
	cur, col := "", 0
	for i := 0; i < len(row); {
		if row[i] == 0x1b && i+1 < len(row) && row[i+1] == '[' {
			j := i + 2
			for j < len(row) && (row[j] < 0x40 || row[j] > 0x7e) {
				j++
			}
			ps := strings.Split(row[i+2:j], ";")
			for k := 0; j < len(row) && row[j] == 'm' && k < len(ps); k++ {
				switch {
				case ps[k] == "" || ps[k] == "0" || ps[k] == "49":
					cur = ""
				case (ps[k] == "38" || ps[k] == "48") && k+4 < len(ps) && ps[k+1] == "2":
					if ps[k] == "48" {
						cur = strings.Join(ps[k:k+5], ";")
					}
					k += 4
				}
			}
			i = j + 1
			continue
		}
		r, size := utf8.DecodeRuneInString(row[i:])
		for range ansi.StringWidth(string(r)) {
			if cur == want {
				if from < 0 {
					from = col
				}
				to = col + 1
			}
			col++
		}
		i += size
	}
	return from, to
}

// A thread pane wider than the column draws it centred, the parent
// too; the header row and the scrollbar stay at the pane's edges.
func TestThreadPaneCentersTheColumn(t *testing.T) {
	const width = 200
	m := columnThread()
	margin := messages.ColumnMargin(width)
	rows := strings.Split(m.View(12, width), "\n") // short enough to scroll

	if !strings.HasPrefix(ansi.Strip(rows[0]), "Thread") {
		t.Errorf("header row moved: %q", ansi.Strip(rows[0]))
	}
	y, x := rowWithText(t, rows, "shipping it")
	if want := margin + messages.TextCol; x != want {
		t.Errorf("reply text at column %d, want %d", x, want)
	}
	from, to := tintSpan(rows[y], messages.SelectionTintBgANSI(m.focused))
	if from != margin || to != width-margin {
		t.Errorf("selected reply's tint spans [%d,%d), want the column [%d,%d)", from, to, margin, width-margin)
	}
	for i := m.ChromeHeight(); i < len(rows); i++ {
		if last := []rune(ansi.Strip(rows[i])); last[len(last)-1] != '│' && last[len(last)-1] != '█' {
			t.Errorf("row %d does not end in the scrollbar: %q", i, ansi.Strip(rows[i]))
		}
	}
	if _, x := rowWithText(t, strings.Split(m.View(40, width), "\n"), "parent"); x != margin+messages.TextCol {
		t.Errorf("parent text at column %d, want %d", x, margin+messages.TextCol)
	}
}

// Clicks and drags land on what is drawn at the shifted columns, and
// miss at the columns the same things had before the column moved.
func TestThreadClicksLandInTheColumn(t *testing.T) {
	const width = 200
	m := columnThread()
	margin := messages.ColumnMargin(width)
	rows := strings.Split(m.View(40, width), "\n")

	y, x := rowWithText(t, rows, "the runbook")
	if x < margin+messages.TextCol {
		t.Fatalf("precondition: the link is drawn at column %d, left of the column's text", x)
	}
	if got := m.LinkURLAt(y, x+1); got != "https://example.com/runbook" {
		t.Errorf("link click at %d = %q", x+1, got)
	}
	if got := m.LinkURLAt(y, x+1-margin); got != "" {
		t.Errorf("link click at the old column %d = %q, want a miss", x+1-margin, got)
	}

	y, x = rowWithText(t, rows, " copy ")
	if got, ok := m.CodeBlockAt(y, x+1); !ok || got != "SELECT 1;" {
		t.Errorf("copy label click at %d = %q, %v", x+1, got, ok)
	}
	if _, ok := m.CodeBlockAt(y, x+1-margin); ok {
		t.Errorf("copy label click at the old column %d hit", x+1-margin)
	}

	y, _ = rowWithText(t, rows, "the runbook")
	y++ // the pills' row
	_, x = rowWithText(t, rows[y:y+1], "1")
	if _, e, ok := m.HitTestReaction(y-m.ChromeHeight(), x); !ok || e != "eyes" {
		t.Errorf("reaction click at %d = %q, %v", x, e, ok)
	}
	if _, _, ok := m.HitTestReaction(y-m.ChromeHeight(), x-margin); ok {
		t.Errorf("reaction click at the old column %d hit", x-margin)
	}

	drag := func(y, from, to int) string {
		m.BeginSelectionAt(y, from)
		m.ExtendSelectionAt(y, to)
		got, _ := m.EndSelection()
		m.ClearSelection()
		return got
	}
	rows = strings.Split(m.View(40, width), "\n")
	y, x = rowWithText(t, rows, "shipping it")
	end := x + len("shipping it")
	if got := drag(y, x, end); got != "shipping it" {
		t.Errorf("drag over the text copied %q", got)
	}
	if got := drag(y, x-margin, end-margin); got == "shipping it" {
		t.Error("drag at the old columns copied the text")
	}
	if fromMargin, fromBar := drag(y, 0, end), drag(y, margin+1, end); fromMargin != fromBar {
		t.Errorf("drag from the margin copied %q, want what a drag from the column's edge copies: %q", fromMargin, fromBar)
	}
}

// A selected parent is tinted as a reply is: across the column, or,
// with a code block wider than the column, to three cells past the
// block, on every row.
func TestSelectedParentTintFollowsTheColumn(t *testing.T) {
	const width = 200
	margin := messages.ColumnMargin(width)
	sql := "SELECT j.id, j.payload FROM jobs j JOIN job_locks l ON l.job_id = j.id WHERE j.state = 'queued' AND l.owner IS NULL LIMIT 50 FOR UPDATE;"
	for _, c := range []struct {
		name, text string
		wide       bool
	}{
		{"prose", "retry queue is backing up again", false},
		{"wide code", "the query:\n```\n" + sql + "\n```", true},
	} {
		m := New()
		m.SetThread(messages.MessageItem{TS: "1700000000.000000", UserID: "U1", UserName: "alice", Text: c.text, Timestamp: "10:00 AM"},
			[]messages.MessageItem{{TS: "1700000001.000000", UserID: "U2", UserName: "bob", Timestamp: "10:01 AM", Text: "reply"}},
			"C1", "1700000000.000000")
		m.GoToTop()
		rows := strings.Split(m.View(40, width), "\n")
		tint := messages.SelectionTintBgANSI(m.focused)
		end := width - margin
		if c.wide {
			_, x := rowWithText(t, rows, "SELECT")
			end = x + len(sql) + 1 + 3 // the code, the block's padding, three cells
		}
		selected := 0
		for y, row := range rows {
			from, to := tintSpan(row, tint)
			if from < 0 {
				continue
			}
			selected++
			if from != margin || to != end {
				t.Errorf("%s: row %d tint spans [%d,%d), want [%d,%d)", c.name, y, from, to, margin, end)
			}
		}
		if selected < 2 {
			t.Errorf("%s: %d tinted rows, want the parent's", c.name, selected)
		}
	}
}

// A drag over the parent in a centred thread copies the parent's text,
// and misses it at the columns it had before the column moved.
func TestParentDragInTheColumn(t *testing.T) {
	const width = 200
	m := columnThread()
	margin := messages.ColumnMargin(width)
	drag := func(y, from, to int) string {
		m.BeginSelectionAt(y, from)
		m.ExtendSelectionAt(y, to)
		got, _ := m.EndSelection()
		m.ClearSelection()
		return got
	}
	rows := strings.Split(m.View(40, width), "\n")
	y, x := rowWithText(t, rows, "parent")
	if got := drag(y, x, x+len("parent")); got != "parent" {
		t.Errorf("drag over the parent copied %q", got)
	}
	if got := drag(y, x-margin, x-margin+len("parent")); got == "parent" {
		t.Error("drag at the old columns copied the parent")
	}
}

// The replies line and "No replies yet" start on the text column of a
// centred thread.
func TestThreadRowsSitOnTheTextColumn(t *testing.T) {
	const width = 200
	rows := strings.Split(columnThread().View(40, width), "\n")
	if _, x := rowWithText(t, rows, "replies"); x != messages.TextInset(width)+2 {
		t.Errorf("replies line text at column %d, want %d", x, messages.TextInset(width)+2) // after "3 "
	}
	for _, w := range []int{width, 100} {
		m := New()
		m.SetThread(messages.MessageItem{TS: "1700000000.000000", UserID: "U1", UserName: "alice", Text: "parent", Timestamp: "10:00 AM"},
			nil, "C1", "1700000000.000000")
		if _, x := rowWithText(t, strings.Split(m.View(20, w), "\n"), "No replies yet"); x != messages.TextInset(w) {
			t.Errorf("%d wide: No replies yet at column %d, want %d", w, x, messages.TextInset(w))
		}
	}
}

// A parent that mentions the user carries a reply's mention highlight
// across the column: the bar at the column's left edge, the tint to its
// right edge, the margins on the pane background.
func TestParentMentionTintCoversTheColumn(t *testing.T) {
	for _, width := range []int{200, 80} {
		m := New()
		m.SetCurrentUser("UME")
		m.SetThread(
			messages.MessageItem{TS: "1700000000.000000", UserID: "U2", UserName: "bob", Text: "<@UME> can you check?", Timestamp: "10:00 AM"},
			[]messages.MessageItem{{TS: "1700000001.000000", UserID: "UME", UserName: "me", Timestamp: "10:01 AM", Text: "on it"}},
			"C1", "1700000000.000000")
		margin := messages.ColumnMargin(width)
		rows := strings.Split(m.View(40, width), "\n")
		y, _ := rowWithText(t, rows, "can you check")
		if from, to := tintSpan(rows[y], messages.MentionTintBgANSI()); from != margin || to != width-margin {
			t.Errorf("%d wide: parent mention tint spans [%d,%d), want [%d,%d)", width, from, to, margin, width-margin)
		}
		if _, bar := rowWithText(t, rows[y:y+1], "▌"); bar != margin {
			t.Errorf("%d wide: parent mention bar at column %d, want %d", width, bar, margin)
		}
	}
}

// Upstream's compact mode keeps the thread's column: a reply's joined
// header and text start on the text column of a centred pane.
func TestThreadCompactCentersTheColumn(t *testing.T) {
	const width = 200
	m := columnThread()
	m.SetCompact(true)
	rows := strings.Split(m.View(40, width), "\n")
	y, _ := rowWithText(t, rows, "shipping it")
	if !strings.Contains(ansi.Strip(rows[y]), "alice: shipping it") {
		t.Fatalf("precondition: compact joins the header to the text: %q", ansi.Strip(rows[y]))
	}
	_, x := rowWithText(t, rows[y:y+1], "alice")
	if want := messages.ColumnMargin(width) + messages.TextCol; x != want {
		t.Errorf("compact reply %q starts at column %d, want %d", ansi.Strip(rows[y]), x, want)
	}
}

// A resize across the width where the column starts, either way, leaves
// exactly what a full rebuild draws at the new width, the selected
// parent included, also after an event that arrived at the old width.
func TestThreadResizeAcrossTheColumnMatchesFullRebuild(t *testing.T) {
	const centred, plain = 200, 80
	if messages.ColumnMargin(centred) == 0 || messages.ColumnMargin(plain) != 0 {
		t.Fatalf("precondition: margins %d at %d and %d at %d", messages.ColumnMargin(centred), centred, messages.ColumnMargin(plain), plain)
	}
	parent, replies := orThread(t)
	events := map[string]func(m *Model){
		"nothing":           func(*Model) {},
		"a reaction":        func(m *Model) { m.UpdateReaction(replies[4].TS, "tada", "U9", false) },
		"a new name":        func(m *Model) { m.PatchUserName("U2", "bobby") },
		"the parent chosen": func(m *Model) { m.SelectByTS(parent.TS) },
		"a reply selected":  func(m *Model) { m.SelectByTS(replies[1].TS) },
		"a reply that lands": func(m *Model) {
			m.AddReply(messages.MessageItem{TS: "1700000099.000100", UserID: "U3", UserName: "carol", Text: "late", Timestamp: "11:00 AM", ThreadTS: parent.TS})
		},
	}
	for _, dir := range []struct{ from, to int }{{plain, centred}, {centred, plain}} {
		for name, event := range events {
			t.Run(fmt.Sprintf("%d to %d, %s", dir.from, dir.to, name), func(t *testing.T) {
				m := New()
				m.SetThread(parent, slices.Clone(replies), "C1", parent.TS)
				m.SetFocused(true)
				_ = m.View(orH, dir.from)
				event(m)
				_ = m.View(orH, dir.from)
				got := m.View(orH, dir.to)
				gotEntries := builtEntries(m)
				gotSelected := allReplySelectedRows(m)
				m.InvalidateCache()
				if want := m.View(orH, dir.to); got != want {
					t.Errorf("frame differs from a full rebuild\n got: %q\nwant: %q", got, want)
				}
				if !reflect.DeepEqual(gotEntries, builtEntries(m)) {
					t.Error("entries differ from a full rebuild")
				}
				if !reflect.DeepEqual(gotSelected, allReplySelectedRows(m)) {
					t.Error("selected rows differ from a full rebuild")
				}
			})
		}
	}
}

// columnPlanItem is a bot's message under an author line too long for
// the text column, with a running plan titled title, a pressable button
// under it and one reaction ("42", a count nothing else draws).
func columnPlanItem(ts, title string) messages.MessageItem {
	return messages.MessageItem{
		TS: ts, UserID: "UBOT", BotID: "B01", UserName: strings.Repeat("Deploy Notifier ", 9), Timestamp: "4:10 PM", Text: "fallback",
		Reactions: []messages.ReactionItem{{Emoji: "thumbsup", Count: 42}},
		Blocks: blockkittest.FromJSON(`[{"type":"plan","title":"` + title + `","tasks":[{"type":"task_card","task_id":"t1","title":"Reproduce","status":"in_progress"}]},` +
			`{"type":"actions","block_id":"acts","elements":[{"type":"button","action_id":"verify","text":{"type":"plain_text","text":"Verify"}}]}]`),
	}
}

// In a centred thread pane a plan's header toggles the plan on the row
// it is drawn on, under an author line that wraps, in the parent and in
// a reply, and a reply's reaction pill and both Block Kit buttons take a
// click at the columns they are drawn at, not where they sat before the
// column moved; in compact mode too.
func TestThreadPlanHeaderReactionAndButtonClicksInTheColumn(t *testing.T) {
	const width = 200
	margin := messages.ColumnMargin(width)
	for _, compact := range []bool{false, true} {
		m := New()
		m.SetCompact(compact)
		parent := columnPlanItem("1736093400.000100", "Parent plan")
		reply := columnPlanItem("1736093500.000100", "Reply plan")
		reply.ThreadTS = parent.TS
		reply.Reactions[0].Count = 43
		m.SetThread(parent, []messages.MessageItem{reply}, "C1", parent.TS)
		rows := strings.Split(m.View(80, width), "\n")
		chrome := m.ChromeHeight()

		py, px := rowWithText(t, rows, "43")
		if i, e, ok := m.HitTestReaction(py-chrome, px); !ok || e != "thumbsup" || i != 0 {
			t.Errorf("compact %v: reply reaction click at (%d,%d) = %d %q %v", compact, py, px, i, e, ok)
		}
		if _, _, ok := m.HitTestReaction(py-chrome, px-margin); ok {
			t.Errorf("compact %v: reply reaction click at the old column %d hit", compact, px-margin)
		}
		for n, want := range []string{parent.TS, reply.TS} {
			by, bx := nthRowWithText(t, rows, "Verify", n)
			if msg, _, ok := m.HitTestButton(by-chrome, bx); !ok || msg.TS != want {
				t.Errorf("compact %v: button %d click at (%d,%d) = %q, %v; want %s", compact, n, by, bx, msg.TS, ok, want)
			}
			if _, _, ok := m.HitTestButton(by-chrome, bx-margin); ok {
				t.Errorf("compact %v: button %d click at the old column %d hit", compact, n, bx-margin)
			}
		}
		for _, header := range []string{"◐ Parent plan", "◐ Reply plan"} {
			y, x := rowWithText(t, strings.Split(m.View(80, width), "\n"), header)
			if x < margin+messages.TextCol {
				t.Errorf("compact %v: %q at column %d, left of the column's text", compact, header, x)
			}
			if m.ToggleAttachmentFoldAt(y - 1) {
				t.Errorf("compact %v: a click on the row above %q toggled it", compact, header)
			} else if !m.ToggleAttachmentFoldAt(y) {
				t.Errorf("compact %v: a click on %q (row %d) did not toggle", compact, header, y)
			}
			m.ToggleAttachmentFoldAt(y) // fold it again, so the next header sits where it was drawn
		}
	}
}

// nthRowWithText is rowWithText for the n-th row (from 0) holding s.
func nthRowWithText(t *testing.T, rows []string, s string, n int) (int, int) {
	t.Helper()
	for i, r := range rows {
		if before, _, ok := strings.Cut(ansi.Strip(r), s); ok {
			if n == 0 {
				return i, ansi.StringWidth(before)
			}
			n--
		}
	}
	t.Fatalf("no row %d holds %q", n, s)
	return 0, 0
}
