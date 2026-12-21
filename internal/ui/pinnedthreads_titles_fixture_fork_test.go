package ui

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// fxTitles gives day's thread i the titles auto and typed, as slk shows
// them (pinnedThreadOf): Facts.Root keeps the root's line.
func fxTitles(day []pinned.Thread, i int, auto, typed string) {
	t := &day[i]
	t.Facts.Root = t.Facts.Title
	t.AutoTitle, t.TypedTitle = auto, typed
	t.Facts.Title = pinned.TitleOf(t.Pin, t.Facts.Root)
}

// titlesDay is the day with titles: the first row's typed with markup,
// an emoji and right-to-left text (the tab's title names it), the
// third's from the model with a task id, the fifth untitled (its title
// lands in titles-landed.html), the sixth typed by the reader, and the
// eighth's, open, from the model without a task id.
func titlesDay(landed bool) gui.PinnedSidebar {
	day := fixDay()
	for i := range day {
		fxTitles(day, i, "", "")
	}
	fxTitles(day, 0, "", `<b>"Tiers"</b> & 🚲 תעריפי השכרה`)
	fxTitles(day, 2, "[RENT-31] Weekend refund deposit wording", "")
	if landed {
		fxTitles(day, 4, "Helmet stock sync between kiosks", "")
	}
	fxTitles(day, 5, "", "Saturday van rota")
	fxTitles(day, 7, "Rental tier copy for the kiosk", "")
	v := fixSidebar(day, gui.PinnedKey(day[7].Key), nil, pinned.DefaultOptions())
	pinnedTitleItems(&v, true)
	return v
}

// titlesGrouped is the group day (fixGroups) with the same titles: the
// untitled row is a member of "Kiosk launch" and the open thread, so it
// shows while its group is folded; its title lands in
// titles-grouped-landed.html.
func titlesGrouped(landed bool) gui.PinnedSidebar {
	day, groups := fixGroups()
	for i := range day {
		fxTitles(day, i, "", "")
	}
	fxTitles(day, 0, "", `<b>"Tiers"</b> & 🚲 תעריפי השכרה`)
	fxTitles(day, 2, "[RENT-31] Weekend refund deposit wording", "")
	if landed {
		fxTitles(day, 4, "Helmet stock sync between kiosks", "")
	}
	fxTitles(day, 5, "", "Saturday van rota")
	fxTitles(day, 7, "Rental tier copy for the kiosk", "")
	v := fixGroupSidebar(day, groups, 4)
	pinnedTitleItems(&v, true)
	return v
}

// TestPinnedTitleFixtures holds tools/pagetest/fixture/pintitles to what
// slk renders for the titled day; write them again with
//
//	tools/go.sh test ./internal/ui -run TestPinnedTitleFixtures -args -write-fixtures
func TestPinnedTitleFixtures(t *testing.T) {
	a, _, _ := pageApp(t, nil)
	dir := filepath.Join("..", "..", "tools", "pagetest", "fixture", "pintitles")
	if *writeFixtures {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	for name, v := range map[string]gui.PinnedSidebar{
		"titles.html":                titlesDay(false),
		"titles-landed.html":         titlesDay(true),
		"titles-grouped.html":        titlesGrouped(false),
		"titles-grouped-landed.html": titlesGrouped(true),
	} {
		a.threadPage.store.SetPinned(v)
		html, _ := pinnedHTML(a)
		if html == "" {
			t.Fatalf("%s rendered nothing", name)
		}
		path := filepath.Join(dir, name)
		if *writeFixtures {
			if err := os.WriteFile(path, []byte(html), 0o644); err != nil {
				t.Fatal(err)
			}
			continue
		}
		if got, err := os.ReadFile(path); err != nil || string(got) != html {
			t.Errorf("%s is not what slk renders (err %v); write it again with -write-fixtures", name, err)
		}
	}
}
