package gui

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// richTextBlocks is a rich_text block of elements as slk receives it:
// Slack's JSON through slack-go and blockkit.Parse.
func richTextBlocks(t *testing.T, elements ...string) []blocks.Block {
	t.Helper()
	var bs slack.Blocks
	if err := json.Unmarshal([]byte(`[{"type":"rich_text","elements":[`+strings.Join(elements, ",")+`]}]`), &bs); err != nil {
		t.Fatal(err)
	}
	return blockkit.Parse(bs)
}

func richTextJSON(t *testing.T, elements ...string) string {
	t.Helper()
	return testRenderer().blocks(richTextBlocks(t, elements...))
}

func listItemJSON(text string) string {
	return `{"type":"rich_text_section","elements":[{"type":"text","text":"` + text + `"}]}`
}

// listJSON is one rich_text_list. attrs is its style, indent and offset:
// `"style":"ordered","indent":0`.
func listJSON(attrs string, items ...string) string {
	for i, text := range items {
		items[i] = listItemJSON(text)
	}
	return `{"type":"rich_text_list",` + attrs + `,"elements":[` + strings.Join(items, ",") + `]}`
}

var listTag = regexp.MustCompile(`<[ou]l[^>]*>`)

// Slack sends a nested list as one rich_text_list per run of items at one
// indent, and draws the run as one list: the page's lists say where each
// starts and which marker its level has, as Slack's app draws them.
func TestRichTextListsNumberAsSlackDoes(t *testing.T) {
	const ordered0, ordered1, ordered2 = `"style":"ordered","indent":0`, `"style":"ordered","indent":1`, `"style":"ordered","indent":2`
	const bullet0, bullet1, bullet2 = `"style":"bullet","indent":0`, `"style":"bullet","indent":1`, `"style":"bullet","indent":2`
	cases := []struct {
		name     string
		elements []string
		want     []string
	}{
		{
			"numbers run on across the bullets under each item: no offset, as a bot's reply arrives",
			[]string{
				listJSON(ordered0, "Which dock loses its kiosk first?"),
				listJSON(bullet1, "Pier 9 has two", "Dockside has one", "Harbor Loop has none to lose"),
				listJSON(ordered0, "Who tells the riders?"),
				listJSON(bullet1, "A sign on the kiosk", "A line in the app"),
				listJSON(ordered0, "When does it come back?"),
			},
			[]string{`<ol class="indent0">`, `<ul class="indent1">`, `<ol class="indent0" start="2">`, `<ul class="indent1">`, `<ol class="indent0" start="3">`},
		},
		{
			"the same with an offset on each later part, as Slack's composer sends it",
			[]string{
				listJSON(ordered0, "Which dock loses its kiosk first?"),
				listJSON(bullet1, "Pier 9 has two"),
				listJSON(ordered0+`,"offset":1`, "Who tells the riders?"),
				listJSON(bullet1, "A sign on the kiosk"),
				listJSON(ordered0+`,"offset":2`, "When does it come back?"),
			},
			[]string{`<ol class="indent0">`, `<ul class="indent1">`, `<ol class="indent0" start="2">`, `<ul class="indent1">`, `<ol class="indent0" start="3">`},
		},
		{
			"a nested ordered list goes on after a deeper list, with an offset",
			[]string{
				listJSON(ordered0, "Kiosks"),
				listJSON(ordered1, "Pier 9", "Dockside"),
				listJSON(bullet2, "its screen is cracked"),
				listJSON(ordered1+`,"offset":2`, "Harbor Loop"),
				listJSON(ordered0+`,"offset":1`, "Bikes"),
			},
			[]string{`<ol class="indent0">`, `<ol class="indent1" type="a">`, `<ul class="indent2">`, `<ol class="indent1" type="a" start="3">`, `<ol class="indent0" start="2">`},
		},
		{
			"and with none",
			[]string{
				listJSON(ordered0, "Kiosks"),
				listJSON(ordered1, "Pier 9", "Dockside"),
				listJSON(bullet2, "its screen is cracked"),
				listJSON(ordered1, "Harbor Loop"),
				listJSON(ordered0, "Bikes"),
				listJSON(ordered1, "Cargo"),
			},
			[]string{`<ol class="indent0">`, `<ol class="indent1" type="a">`, `<ul class="indent2">`, `<ol class="indent1" type="a" start="3">`, `<ol class="indent0" start="2">`, `<ol class="indent1" type="a">`},
		},
		{
			"each level has Slack's marker: 1. a. i. and round again",
			[]string{
				listJSON(ordered0, "zero"),
				listJSON(ordered1, "one"),
				listJSON(ordered2, "two"),
				listJSON(`"style":"ordered","indent":3`, "three"),
				listJSON(`"style":"ordered","indent":4`, "four"),
				listJSON(`"style":"ordered","indent":8`, "eight"),
			},
			[]string{`<ol class="indent0">`, `<ol class="indent1" type="a">`, `<ol class="indent2" type="i">`, `<ol class="indent3">`, `<ol class="indent4" type="a">`, `<ol class="indent6" type="i">`},
		},
		{
			"a list that starts at an offset with no list before it",
			[]string{listJSON(ordered0+`,"offset":4`, "five", "six")},
			[]string{`<ol class="indent0" start="5">`},
		},
		{
			"and a nested one",
			[]string{listJSON(ordered1+`,"offset":2`, "c")},
			[]string{`<ol class="indent1" type="a" start="3">`},
		},
		{
			"a paragraph between two lists starts the numbers again",
			[]string{listJSON(ordered0, "first"), listItemJSON("between"), listJSON(ordered0, "first again")},
			[]string{`<ol class="indent0">`, `<ol class="indent0">`},
		},
		{
			"and so does a bullet list at the same level",
			[]string{listJSON(ordered0, "first"), listJSON(bullet0, "between"), listJSON(ordered0, "first again")},
			[]string{`<ol class="indent0">`, `<ul class="indent0">`, `<ol class="indent0">`},
		},
	}
	for _, tc := range cases {
		got := listTag.FindAllString(richTextJSON(t, tc.elements...), -1)
		if strings.Join(got, "") != strings.Join(tc.want, "") {
			t.Errorf("%s:\n got %s\nwant %s", tc.name, strings.Join(got, " "), strings.Join(tc.want, " "))
		}
	}
}

// A message with no blocks is its text: a number typed there is drawn as
// typed, and the page makes no list of it.
func TestMrkdwnKeepsTheNumbersOfTheText(t *testing.T) {
	got := testRenderer().mrkdwn("1. Pier 9\n   • two kiosks\n1. Dockside\n7. Harbor Loop")
	for _, want := range []string{"1. Pier 9", "• two kiosks", "1. Dockside", "7. Harbor Loop"} {
		if !strings.Contains(got, want) {
			t.Errorf("the text's %q is not in %s", want, got)
		}
	}
	if listTag.MatchString(got) {
		t.Errorf("the text became a list: %s", got)
	}
}

// The thread tools/pagetest/numbered-lists.mjs reads, where Chrome says
// which marker it draws beside each item: the numbered questions with
// bullets under each, three levels of numbers, a list that starts at 4,
// and numbers typed into a message with no blocks.
//
//	tools/go.sh test ./internal/gui -run TestNumberedListsFixture -args -write-fixtures
func TestNumberedListsFixture(t *testing.T) {
	const ordered0, ordered1, ordered2, bullet1 = `"style":"ordered","indent":0`, `"style":"ordered","indent":1`, `"style":"ordered","indent":2`, `"style":"bullet","indent":1`
	at := func(h, m int) string {
		return fmt.Sprint(time.Date(2026, 12, 3, h, m, 0, 0, time.UTC).Unix()) + ".000100"
	}
	question := func(text string) string {
		return `{"type":"rich_text_list",` + ordered0 + `,"elements":[{"type":"rich_text_section","elements":[{"type":"text","text":"` + text + `","style":{"bold":true}}]}]}`
	}
	html, _ := renderThread(Thread{
		TeamID: "T1", ChannelID: "C1", ThreadTS: at(9, 41),
		Parent: core.MessageItem{TS: at(9, 41), UserID: "U1", UserName: "Ines Okafor", Blocks: richTextBlocks(t,
			listItemJSON("Two questions before the Pier 9 kiosk moves:"),
			question("Which dock gets the kiosk?"),
			listJSON(bullet1, "Dockside has the foot traffic", "Harbor Loop has the power outlet", "Pier 9 keeps the second one either way"),
			question("Who tells the riders?"),
			listJSON(bullet1, "A sign on the old spot", "A line in the app"),
		)},
		Replies: []core.MessageItem{
			{TS: at(9, 58), UserID: "U2", UserName: "Rowan Ashby", Blocks: richTextBlocks(t,
				listJSON(ordered0, "Kiosks"),
				listJSON(ordered1, "Pier 9", "Dockside"),
				listJSON(ordered2, "its screen", "its card reader"),
				listJSON(ordered1+`,"offset":2`, "Harbor Loop"),
				listJSON(ordered0+`,"offset":1`, "Bikes"),
			)},
			{TS: at(10, 12), UserID: "U3", UserName: "Mei-Lin Castell", Blocks: richTextBlocks(t,
				listItemJSON("Going on from yesterday's three:"),
				listJSON(ordered0+`,"offset":3`, "Order the bolts", "Book the van"),
			)},
			{TS: at(10, 30), UserID: "U4", UserName: "Tomás Varga", Text: "1. Pier 9\n1. Dockside\n7. Harbor Loop"},
		},
		ChannelNames: map[string]string{"C1": "kiosk-app"},
		Now:          time.Date(2026, 12, 3, 15, 0, 0, 0, time.UTC),
	})
	checkFixture(t, "numberedlists", "thread.html", html)
}
