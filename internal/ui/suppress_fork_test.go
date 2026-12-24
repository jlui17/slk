package ui

import (
	"errors"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/core"
)

// A rule slk could not remove says why under the list, as a rule it
// could not save does in its toast, and the rule stays.
func TestSuppressedListRemoveFailureSaysWhy(t *testing.T) {
	a, fake := suppressApp(t, core.SuppressRule{AuthorID: "B1"})
	fake.err = errors.New("save to config.toml: another slk is saving its settings")
	cmdSuppressed(a, commandArgs{})
	pressKey(t, a, keyCode(tea.KeyDelete))
	if fake.set.Len() != 1 {
		t.Error("rule should remain")
	}
	const want = "Could not remove the rule: save to config.toml: another slk is saving its settings"
	box := a.suppressList.View(a.width, a.height)
	// The list wraps the line inside its border.
	if said := strings.Join(strings.Fields(strings.ReplaceAll(ansi.Strip(box), "│", " ")), " "); !strings.Contains(said, want) {
		t.Errorf("the list lacks %q:\n%s", want, box)
	}
}
