package gui

import (
	"regexp"
	"strconv"
	"testing"

	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// TestPageCardFoldIsTheTerminals holds the page's fold of long cards
// (plans.js) to the terminal's rule: the page folds a card at the same
// length and shows the same number of lines folded.
func TestPageCardFoldIsTheTerminals(t *testing.T) {
	src, err := assets.ReadFile("assets/plans.js")
	if err != nil {
		t.Fatal(err)
	}
	m := regexp.MustCompile(`foldMinBodyLines = (\d+), foldPreviewLines = (\d+);`).FindSubmatch(src)
	if m == nil {
		t.Fatal("plans.js does not say foldMinBodyLines and foldPreviewLines")
	}
	gotMin, _ := strconv.Atoi(string(m[1]))
	gotShow, _ := strconv.Atoi(string(m[2]))
	wantMin, wantShow := blockkit.PageCardFold()
	if gotMin != wantMin || gotShow != wantShow {
		t.Errorf("the page folds at %d lines and shows %d; the terminal folds at %d and shows %d", gotMin, gotShow, wantMin, wantShow)
	}
}
