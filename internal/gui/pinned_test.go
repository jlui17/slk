package gui

import (
	"regexp"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/pinned"
)

// Every string in the sidebar is escaped: the thread's title and place,
// its words and third line, the menus, the notice, the titles and keys.
func TestRenderPinnedEscapesEveryString(t *testing.T) {
	bad := `<script>x</script>"'`
	row := PinnedRow{
		Key: pinned.Key{Team: bad, Channel: bad, Thread: bad}, Glyph: "hash", Where: bad, Title: bad, Rank: bad,
		Word:  pinned.Word{Kind: pinned.Kind(bad), Text: bad, Shape: pinned.ShapeDot, Tone: pinned.Tone(bad)},
		Third: pinned.ThirdLine{Chip: pinned.Word{Text: bad, Chip: true, Shape: pinned.ShapeTriangle}, By: bad, Text: bad},
		Menu:  []PinnedMenuItem{{Action: bad, Label: bad}},
	}
	sessions := PinnedSessions{Line: bad, Word: pinned.Word{Kind: pinned.Kind(bad), Text: bad, Shape: pinned.ShapeRing, Tone: pinned.Tone(bad)}, Rows: []PinnedSessionRow{
		{Key: pinned.Key{Team: bad, Channel: bad, Thread: bad}, Title: bad, Folder: bad, Started: bad, Word: pinned.Word{Kind: pinned.Kind(bad), Text: bad, Shape: pinned.ShapePause}},
	}}
	time := row
	time.Word = pinned.Word{Text: bad}
	got := renderPinned(PinnedSidebar{
		TeamID: bad, Workspace: bad, Offline: bad, Top: []PinnedRow{row, time}, QuietBelow: []PinnedRow{row}, ListWorking: []PinnedRow{row},
		Shelves:  []PinnedShelf{{Group: pinned.Settled, Name: bad, Rows: []PinnedRow{row}, NewReplies: 1}},
		Sessions: sessions, Notice: &PinnedNotice{ID: 1, What: bad, Title: bad, Ring: bad, Undo: true},
		Titles: PinnedTitles{Thread: bad, Slack: bad, Pick: bad}, Open: bad,
		Snooze:   []pinned.SnoozeItem{{Choice: pinned.SnoozeChoice(bad), Label: bad, At: bad}},
		Unpinned: []UnpinnedRow{{Key: pinned.Key{Team: bad, Channel: bad, Thread: bad}, Glyph: "hash", Where: bad, Title: bad}},
	})
	if !strings.Contains(got, `data-unpinned`) {
		t.Fatalf("the sidebar draws no row under \"Not pinned\":\n%s", got)
	}
	for _, b := range []string{"<script>", `"'`, `x</script>`} {
		if strings.Contains(got, b) {
			t.Errorf("the sidebar holds %s unescaped:\n%s", b, got)
		}
	}
}

// The zero sidebar draws nothing: slk shows no pinned threads.
func TestRenderPinnedZeroDrawsNothing(t *testing.T) {
	if got := renderPinned(PinnedSidebar{}); got != "" {
		t.Errorf("the zero sidebar draws %q", got)
	}
}

// Settled shows ten rows, then "Show N more" before each chunk of
// twenty-five; the other shelves show all their rows in one chunk.
func TestRenderPinnedSettledComesInChunks(t *testing.T) {
	rows := make([]PinnedRow, 40)
	for i := range rows {
		rows[i] = PinnedRow{Key: pinned.Key{Channel: "C1", Thread: string(rune('a' + i))}, Glyph: "hash", Rank: "shelf"}
	}
	settled := pinnedShelfHTML(PinnedShelf{Group: pinned.Settled, Name: "Settled", Rows: rows}, "")
	for _, want := range []string{`<div class="pn-chunk" data-chunk="0">`, `<div class="pn-showmore" role="button" data-chunk="1">Show 25 more</div>`, `<div class="pn-showmore" role="button" data-chunk="2">Show 5 more</div>`} {
		if !strings.Contains(settled, want) {
			t.Errorf("Settled has no %s", want)
		}
	}
	if n := strings.Count(settled, `class="pn-chunk"`); n != 3 {
		t.Errorf("Settled has %d chunks; want 3", n)
	}
	if snoozed := pinnedShelfHTML(PinnedShelf{Group: pinned.Snoozed, Name: "Snoozed", Rows: rows}, ""); strings.Contains(snoozed, "pn-showmore") {
		t.Errorf("Snoozed shows its rows in chunks")
	}
	if pinnedShelfHTML(PinnedShelf{Group: pinned.Working, Name: "Working"}, "") != "" {
		t.Errorf("a shelf with no rows is drawn")
	}
}

// A row's own buttons are its menu's Snooze… or Wake, then its Settle or
// Un-settle, named with the item's words; Unpin stays in the menu. Wake
// and Un-settle, which take a state back, are pressed.
func TestPinnedRowActsAreTheMenusCommonMoves(t *testing.T) {
	acts := regexp.MustCompile(`<button type="button" class="pn-act" tabindex="-1" data-act="([^"]+)" aria-label="([^"]+)"( aria-pressed="true")?>`)
	for _, c := range []struct {
		menu []PinnedMenuItem
		want string
	}{
		{[]PinnedMenuItem{{PinnedSnoozeMenu, "Snooze…"}, {ActionSettleThread, "Settle"}, {ActionUnpinThread, "Unpin"}}, "snooze=Snooze settle-thread=Settle"},
		{[]PinnedMenuItem{{ActionWakeThread, "Wake"}, {ActionSettleThread, "Settle"}, {ActionUnpinThread, "Unpin"}}, "wake-thread=Wake pressed settle-thread=Settle"},
		{[]PinnedMenuItem{{PinnedSnoozeMenu, "Snooze…"}, {ActionUnsettleThread, "Un-settle"}, {ActionUnpinThread, "Unpin"}}, "snooze=Snooze unsettle-thread=Un-settle pressed"},
	} {
		row := pinnedRowHTML(PinnedRow{Key: pinned.Key{Channel: "C1", Thread: "1.1"}, Glyph: "hash", Rank: "quiet", Menu: c.menu}, "", false)
		var got []string
		for _, m := range acts.FindAllStringSubmatch(row, -1) {
			got = append(got, m[1]+"="+m[2]+strings.Replace(m[3], ` aria-pressed="true"`, " pressed", 1))
		}
		if strings.Join(got, " ") != c.want {
			t.Errorf("menu %v: the row's buttons are %q; want %q", c.menu, got, c.want)
		}
	}
}

// While a row shows its buttons the page hides its slot, so what the
// slot said has another place: a word that asks for the reader keeps its
// icon (class keep) with the words as the tooltip, and a snoozed row's
// Wake says when it wakes. A word that asks nothing has neither.
func TestPinnedRowSlotHasAPlaceBesideTheButtons(t *testing.T) {
	menu := []PinnedMenuItem{{ActionWakeThread, "Wake"}, {ActionSettleThread, "Settle"}}
	row := func(w pinned.Word) string {
		return pinnedRowHTML(PinnedRow{Key: pinned.Key{Channel: "C1", Thread: "1.1"}, Glyph: "hash", Rank: "quiet", Word: w, Menu: menu}, "", false)
	}
	for _, c := range []struct {
		name string
		word pinned.Word
		want []string
		not  []string
	}{
		{"waits", pinned.Word{Kind: pinned.KindAgentWaits, Text: "Waits for you", Shape: pinned.ShapePause, Tone: pinned.ToneAmber, Weight: 600},
			[]string{`<span class="st keep" title="Waits for you" data-tone="amber"`}, []string{"data-tip"}},
		{"halted", pinned.Word{Kind: pinned.KindHalted, Text: `Halted 18 h "now"`, Shape: pinned.ShapeTriangle, Tone: pinned.ToneAmber, Weight: 650, Chip: true},
			[]string{`<span class="st keep" title="Halted 18 h &#34;now&#34;"><span class="pn-chip">`}, []string{"data-tip"}},
		{"snoozed today", pinned.Word{Kind: pinned.KindSnoozed, Text: "1:02 PM", Shape: pinned.ShapeAlarm, Tone: pinned.ToneBlue, Weight: 600},
			[]string{`data-act="wake-thread" aria-label="Wake" aria-pressed="true" data-tip="snoozed until 1:02 PM">`, `<span class="st" data-tone="blue"`}, []string{"keep"}},
		{"snoozed until woken", pinned.Word{Kind: pinned.KindSnoozed, Text: "Until you wake it", Shape: pinned.ShapeAlarm, Tone: pinned.ToneBlue, Weight: 600},
			[]string{`data-tip="snoozed until you wake it">`}, []string{"keep"}},
		{"snoozed to tomorrow", pinned.Word{Kind: pinned.KindSnoozed, Text: "Tomorrow", Shape: pinned.ShapeAlarm, Tone: pinned.ToneBlue, Weight: 600},
			[]string{`data-tip="snoozed until tomorrow">`}, []string{"keep"}},
		{"a time", pinned.Word{Kind: pinned.KindTime, Text: "2d", Tone: pinned.ToneGrey, Weight: 400},
			[]string{`<span class="st time">2d</span>`}, []string{"keep", "data-tip"}},
	} {
		html := row(c.word)
		for _, w := range c.want {
			if !strings.Contains(html, w) {
				t.Errorf("%s: no %s in\n%s", c.name, w, html)
			}
		}
		for _, n := range c.not {
			if strings.Contains(html, n) {
				t.Errorf("%s: %q in\n%s", c.name, n, html)
			}
		}
	}
}

// Each item of a thread's menu and of a group's menu has an icon of its
// own: no two items of a menu share one, none is New thread's (the nav
// row's pen on a sheet), and Ungroup's is not "Add to group"'s box drawn
// another way.
func TestPinnedMenuItemsHaveIconsOfTheirOwn(t *testing.T) {
	item := regexp.MustCompile(`<span class="pn-ri" role="menuitem" data-action="([^"]+)">(<svg.*?</svg>)`)
	row := pinnedRowHTML(PinnedRow{Key: pinned.Key{Channel: "C1", Thread: "1.1"}, Glyph: "hash", Rank: "quiet", Menu: []PinnedMenuItem{
		{PinnedSnoozeMenu, "Snooze…"}, {ActionSettleThread, "Settle"}, {PinnedGroupMenu, "Add to group…"}, {PinnedOrderMenu, PinnedOrderMenuLabel},
		{ActionRenameThread, "Rename…"}, {ActionAutoRenameThread, "Auto rename"}, {ActionUnpinThread, "Unpin"}}}, "", false)
	member := PinnedRow{Key: pinned.Key{Channel: "C1", Thread: "2.1"}, Glyph: "hash", Rank: "quiet"}
	group := strings.Split(pinnedGroupHTML(pinned.ThreadGroup{ID: 1, Name: "Kiosk launch"}, []PinnedRow{member}, "", 1), `<div class="pn-grows">`)[0]
	for name, c := range map[string]struct {
		html string
		n    int
	}{"a thread's menu": {row, 7}, "a group's menu": {group, 3}} {
		items := item.FindAllStringSubmatch(c.html, -1)
		if len(items) < c.n {
			t.Fatalf("%s: %d items with an icon, want %d or more in\n%s", name, len(items), c.n, c.html)
		}
		by := map[string]string{}
		for _, m := range items {
			if m[2] == pinnedIcon("pen", "") {
				t.Errorf("%s: %s wears New thread's icon", name, m[1])
			}
			if other, ok := by[m[2]]; ok {
				t.Errorf("%s: %s and %s wear one icon", name, other, m[1])
			}
			by[m[2]] = m[1]
		}
	}
	if box := `<rect x="2.5" y="3" width="11" height="10" rx="2"`; !strings.Contains(pinnedShapes["group"], box) || strings.Contains(pinnedShapes["ungroup"], box) {
		t.Errorf("Ungroup's icon is the group's box again: %s", pinnedShapes["ungroup"])
	}
}
