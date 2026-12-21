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
		Snooze: []pinned.SnoozeItem{{Choice: pinned.SnoozeChoice(bad), Label: bad, At: bad}},
	})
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
// Un-settle, named with the item's words; Unpin stays in the menu.
func TestPinnedRowActsAreTheMenusCommonMoves(t *testing.T) {
	acts := regexp.MustCompile(`<button type="button" class="pn-act" tabindex="-1" data-act="([^"]+)" aria-label="([^"]+)">`)
	for _, c := range []struct {
		menu []PinnedMenuItem
		want string
	}{
		{[]PinnedMenuItem{{PinnedSnoozeMenu, "Snooze…"}, {ActionSettleThread, "Settle"}, {ActionUnpinThread, "Unpin"}}, "snooze=Snooze settle-thread=Settle"},
		{[]PinnedMenuItem{{ActionWakeThread, "Wake"}, {ActionUnsettleThread, "Un-settle"}, {ActionUnpinThread, "Unpin"}}, "wake-thread=Wake unsettle-thread=Un-settle"},
	} {
		row := pinnedRowHTML(PinnedRow{Key: pinned.Key{Channel: "C1", Thread: "1.1"}, Glyph: "hash", Rank: "quiet", Menu: c.menu}, "", false)
		var got []string
		for _, m := range acts.FindAllStringSubmatch(row, -1) {
			got = append(got, m[1]+"="+m[2])
		}
		if strings.Join(got, " ") != c.want {
			t.Errorf("menu %v: the row's buttons are %q; want %q", c.menu, got, c.want)
		}
	}
}
