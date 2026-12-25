package ui

import (
	"fmt"
	"html"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/foldrules"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// The messages the dialog counts over are read once while the column
// stands, and again when anything a count reads of them moves: a message
// that came, one that was edited, the reader's usergroups.
func TestFoldShown_IsReadOnceUntilTheColumnMoves(t *testing.T) {
	a, _, _ := foldPageApp(t)
	target := gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0"}
	count := func() (first *foldrules.Placed, c foldrules.Count) {
		t.Helper()
		shown, ok := a.foldShown(target)
		if !ok {
			t.Fatal("slk shows the thread and has nothing to count over")
		}
		c = foldrules.CountOf(foldrules.Rule{Name: "Rounds", Where: foldrules.WhereEverywhere, TextContains: "round"}, shown.Placed)
		return &shown.Placed[0], c
	}
	before, c := count()
	if c.Of != 5 || c.Matches != 3 {
		t.Fatalf("the count is %+v, want 3 of 5", c)
	}
	if again, _ := count(); again != before {
		t.Error("the messages were read again though nothing moved")
	}
	a.threadPanel.AddReply(messages.MessageItem{TS: "6.0", ThreadTS: "1.0", UserName: "Owen", Text: "<!subteam^S1> round 2?"})
	if _, c := count(); c.Of != 6 || c.Matches != 4 || c.Mentions != 1 {
		t.Errorf("after a reply the count is %+v, want 4 of 6 and 1 mention", c)
	}
	a.SetSelfUserGroups(map[string]bool{"S1": true})
	if _, c := count(); c.Mentions != 2 {
		t.Errorf("once the reader is in the usergroup the count is %+v, want 2 mentions", c)
	}
	a.threadPanel.UpdateMessageInPlace(messages.MessageItem{TS: "6.0", ThreadTS: "1.0", UserName: "Owen", Text: "never mind"})
	if _, c := count(); c.Of != 6 || c.Matches != 3 {
		t.Errorf("after an edit the count is %+v, want 3 of 6", c)
	}
}

// A rule whose pattern the workspace has no room left for is refused by
// the dialog's count and by a dry run in the words the save refuses it
// with, so nobody learns of it at Save; a rule that is kept already is
// counted.
func TestFoldRules_ARefusalOfTheSaveIsSaidBeforeIt(t *testing.T) {
	a, rows, pageURL := foldPageApp(t)
	const pattern = `(?:[a-z]?){148}[0-9]$`
	rule := foldrules.Rule{Name: "Orders", On: true, Where: foldrules.WhereEverywhere, TextMatches: pattern}
	var refused error
	var kept foldrules.Rule
	for refused == nil {
		var change foldrules.Change
		if change, refused = a.saveFoldRule("T1", rule); refused == nil {
			kept = *change.Is
		}
	}
	writes := rows.writes
	ask := func(id, rule string) string {
		t.Helper()
		postAction(t, a, pageURL, `{"type":"fold-rule-preview","id":"`+id+`","team":"T1","channel":"C1","thread":"1.0","message":"","seq":9,"rule":`+rule+`}`)
		return fetchPart(t, pageURL, "fold-rule-preview")
	}
	part := ask("new", fmt.Sprintf(`{"name":"","on":true,"where":"everywhere","text_matches":%q}`, pattern))
	if !strings.Contains(part, `data-field="text_matches"`) || !strings.Contains(part, html.EscapeString(refused.Error())) {
		t.Errorf("the dialog's count does not say %q:\n%s", refused, part)
	}
	part = ask("kept", fmt.Sprintf(`{"id":%q,"created":%d,"name":"Orders","on":true,"where":"everywhere","text_matches":%q}`, kept.ID, kept.Created, pattern))
	if !strings.Contains(part, "Matches ") {
		t.Errorf("a rule that is kept is not counted:\n%s", part)
	}
	for _, dry := range []bool{true, false} {
		got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIFold, Rule: &rule, DryRun: dry})
		if got.Failed != refused.Error() || len(got.Rules) != 0 {
			t.Errorf("dry run %v: the fold answered %+v, want it refused: %q", dry, got, refused)
		}
	}
	if rows.writes != writes {
		t.Errorf("%d rules were written", rows.writes-writes)
	}
}
