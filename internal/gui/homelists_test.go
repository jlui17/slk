package gui

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/ui/messages/blockkit/blockkittest"
)

// homeListsBlocks is one invented rich text: a line, a bullet list with
// a nested list, a line, a numbered list. The Home and the message of
// the fixtures both hold it, so home-lists.mjs can measure one against
// the other.
func homeListsBlocks() []blocks.Block {
	item := func(text string) string {
		return `{"type":"rich_text_section","elements":[{"type":"text","text":"` + text + `"}]}`
	}
	list := func(style string, indent string, items ...string) string {
		return `{"type":"rich_text_list","style":"` + style + `","indent":` + indent + `,"elements":[` + strings.Join(items, ",") + `]}`
	}
	return blockkittest.FromJSON(`[{"type":"rich_text","elements":[` + strings.Join([]string{
		item("Before the Saturday market:"),
		list("bullet", "0", item("Charge the spare batteries at the Pier 9 dock, and bring the long cable for the kiosk that sits farthest from the outlet."), item("Print the rental cards")),
		list("bullet", "1", item("Forty in English"), item("Twenty in Spanish")),
		list("bullet", "0", item("Check the helmets")),
		item("On the day:"),
		list("ordered", "0", item("Open the kiosk at seven"), item("Count the bikes at noon"), item("Lock the dock at six")),
	}, ",") + `]}]`)
}

// TestHomeListsFixtures holds the two parts home-lists.mjs reads to what
// internal/gui renders: a thread whose reply is the rich text, and an
// app's Home that holds the same rich text.
//
//	tools/go.sh test ./internal/gui -run TestHomeListsFixtures -args -write-fixtures
func TestHomeListsFixtures(t *testing.T) {
	dir := filepath.Join("..", "..", "tools", "pagetest", "fixture", "home-lists")
	thread, _ := renderThread(Thread{
		TeamID: "T1", ChannelID: "C1", ThreadTS: "1796290860.000100",
		Parent:  core.MessageItem{TS: "1796290860.000100", UserID: "U1", UserName: "Ines Okafor", Text: "What is left for Saturday?"},
		Replies: []core.MessageItem{{TS: "1796291880.000100", UserID: "U2", UserName: "Market helper", BotID: "B1", Text: "The list for Saturday", Blocks: homeListsBlocks()}},
		Now:     time.Date(2026, 12, 3, 15, 0, 0, 0, time.UTC),
	})
	hb := []HomeBlock{{Block: blocks.HeaderBlock{Text: "Saturday market"}}}
	for _, b := range homeListsBlocks() {
		hb = append(hb, HomeBlock{Block: b})
	}
	home, _ := renderAppHome(AppHome{TeamID: "T1", ChannelID: "D1", ViewID: "VH1", AppName: "Market helper", Messages: true, Blocks: hb})
	for name, html := range map[string]string{"thread.html": thread, "apphome.html": home} {
		path := filepath.Join(dir, name)
		if *writeFixtures {
			if err := os.MkdirAll(dir, 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(path, []byte(html), 0o644); err != nil {
				t.Fatal(err)
			}
			continue
		}
		if got, err := os.ReadFile(path); err != nil || string(got) != html {
			t.Errorf("%s is not what internal/gui renders (err %v); write it again with -write-fixtures", name, err)
		}
	}
}
