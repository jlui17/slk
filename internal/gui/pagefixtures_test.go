package gui

import (
	"os"
	"path/filepath"
	"testing"
)

// checkFixture writes html to tools/pagetest/fixture/<dir>/<name> with
// -write-fixtures, and otherwise fails when the file there is not html.
func checkFixture(t *testing.T, dir, name, html string) {
	t.Helper()
	path := filepath.Join("..", "..", "tools", "pagetest", "fixture", dir, name)
	if *writeFixtures {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(html), 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	if got, err := os.ReadFile(path); err != nil || string(got) != html {
		t.Errorf("%s/%s is not what internal/gui renders (err %v); write it again with -write-fixtures", dir, name, err)
	}
}

// The marks part the page's checks draw: the jump list before it is
// listed, and listed with two marks.
//
//	tools/go.sh test ./internal/gui -run TestMarksFixtures -args -write-fixtures
func TestMarksFixtures(t *testing.T) {
	checkFixture(t, "marks", "start.html", renderMarks(Marks{TeamID: "T1", JumpList: true}))
	checkFixture(t, "marks", "listed.html", renderMarks(Marks{TeamID: "T1", JumpList: true, Listed: true, Rows: []MarkRow{
		{Letter: "a", Where: "#kiosk-app", Author: "Owen Pike", Excerpt: "Notes are in", Place: Target{TeamID: "T1", ChannelID: "C1", MessageTS: "5.0"}},
		{Letter: "B", Where: "#kiosk-app", Author: "Ines Okafor", Excerpt: "The Dockside kiosks dropped rentals again overnight.", Place: Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1796290860.000100", MessageTS: "1796290860.000100"}},
	}}))
}

// The profile card the page's checks draw. PROFILE-ID stands for the
// profile action's id, which the page's check puts in its place.
//
//	tools/go.sh test ./internal/gui -run TestProfileFixture -args -write-fixtures
func TestProfileFixture(t *testing.T) {
	checkFixture(t, "people", "profile.html", renderCard(Card{
		ID: "PROFILE-ID", TeamID: "T1", UserID: "U-INES", Name: "Ines Okafor", Heading: "Ines Okafor",
		Presence: "active", Line2: "@ines · she/her", Title: "Kiosk operations", Status: "🚲 Riding the Harbor Loop",
		LocalTime: "9:41 AM", Email: "ines@tidewater.invalid", SlackURL: "https://tidewater.slack.invalid/team/U-INES",
	}))
}
