package gui

import (
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
)

// The two tables tools/pagetest/tables.mjs measures, each between a
// paragraph and a bullet list with a paragraph and a code block under it:
// a Slack message's table block in a thread, and a Markdown table of a
// Claude Code session's reply. Each has a bold header row, a code chip
// alone in a cell of its first column and one inside a sentence, a link,
// and one cell too long for a narrow column (it wraps). Every other row
// stays one line when the long cell takes room from its column: its
// first cell is one word, or shorter than the column's longest word. The
// reply has two more tables: one of nine columns, wider than the panel
// even with every cell wrapped, and one with a word longer than a cell
// may be wide.
//
//	tools/go.sh test ./internal/gui -run TestTablesFixture -args -write-fixtures
func TestTablesFixture(t *testing.T) {
	// The thread the quiet thread-state fixtures open, so the Claude Code
	// panel shows beside it.
	const channel, ts = "C12", "1796835120.000100"
	const bullets = `"style":"bullet","indent":0`
	var bs []blocks.Block
	bs = append(bs, richTextBlocks(t, listItemJSON("The kiosks after the move, one row each:"))...)
	bs = append(bs, blocks.TableBlock{Rows: [][]string{
		{"Kiosk", "State", "Notes"},
		{"Pier 9", "moved", "bolted down on Tuesday"},
		{"`reset`", "pending", "waits for the van"},
		{"Harbor Loop", "open", "see the <https://example.com/site-plan|site plan> before the long weekend, when it reopens at nine"},
		{"Dockside", "closed", "until `spring.open` runs"},
	}})
	bs = append(bs, richTextBlocks(t, listJSON(bullets, "Order the bolts", "Book the van"), listItemJSON("The sign goes up on Friday."),
		`{"type":"rich_text_preformatted","elements":[{"type":"text","text":"kiosk reset --dock pier-9"}]}`)...)
	html, _ := renderThread(Thread{
		TeamID: "T1", ChannelID: channel, ThreadTS: ts,
		Parent:       core.MessageItem{TS: ts, UserID: "U1", UserName: "Mei-Lin Castell", Blocks: bs},
		ChannelNames: map[string]string{channel: "field-ops"},
		Now:          time.Date(2026, 12, 9, 20, 0, 0, 0, time.UTC),
	})
	checkFixture(t, "tables", "thread.html", html)

	checkFixture(t, "tables", "reply.html", sessionItemHTML(SessionItem{Kind: SessionItemText, Text: `The kiosks after the move, one row each:

| Kiosk | State | Notes |
|---|---|---|
| Pier 9 | moved | bolted down on Tuesday |
| ` + "`reset`" + ` | pending | waits for the van |
| Harbor Loop | open | see the [site plan](https://example.com/site-plan) before the long weekend, when it reopens at nine |
| Dockside | closed | until ` + "`spring.open`" + ` runs |

- Order the bolts
- Book the van

The sign goes up on Friday.

` + "```\nkiosk reset --dock pier-9\n```" + `

Every kiosk this week:

| Kiosk | Started | Region | Rentals | Returns | Duration | Receipts | Operator | Notes |
|---|---|---|---|---|---|---|---|---|
| Dockside | yesterday | northeast | 1,204 | 1,187 | 42 min | printed | Mei-Lin Castell | the nightly batch over every dock |
| Lakeside | Tuesday | southwest | 986 | 990 | 38 min | emailed | Rowan Ashby | two bikes came back unlocked |

The job's name is one word:

| Key | Value |
|---|---|
| job | ` + "`kiosk_receipts_nightly_batch_report_for_the_dockside_and_harbor_loop_kiosks`" + ` |`}))
}
