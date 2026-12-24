package ui

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// The list of hidden people names each person, and never by a bare id
// while a name is to be had: slk's own name for her when it has one,
// else the name her hide wrote in the rule's note, with her id beside it
// as :suppressed writes a rule for everywhere. A rule for one
// conversation holds the name ahead of its place ("Dana Ito in
// #kiosk-ops"). The page's list and the terminal's say the same. The
// page asking for the list asks Slack, once, for each person slk has no
// name for, and the name's arrival is all it takes for the page to show
// it. A name that holds markup is shown as its characters. A rule with
// no note has nothing but the id until the name arrives.
func TestHiddenListNamesAPersonSlkHasNoNameFor(t *testing.T) {
	app, f, pageURL := headerApp(t)
	var asked []string
	app.callsIn.AskName = func(teamID, userID string) { asked = append(asked, teamID+" "+userID) }
	f.hidden.set = core.NewSuppression([]core.SuppressRule{
		{AuthorID: "U0DANA", ChannelID: "C2", Note: "Dana Ito in #kiosk-ops"},
		{AuthorID: "U0EVE", ChannelID: "D9", Note: "Eve <b>in</b> Ops in this conversation"},
		{AuthorID: "U0FAY", Note: "Fay"},
		{AuthorID: "U0NONE", ChannelID: "C2"},
		{AuthorID: "U9", ChannelID: "C2", Note: "Nadia in #kiosk-ops"},
	})
	app.Update(UserResolvedMsg{TeamID: "T1", UserID: "U9", DisplayName: "Nadia Okafor"}) // slk has her name

	pageRun(t, app, onWorkspace(gui.ActionHiddenList, "h1", "T1", &struct{}{}))
	who := func() []string {
		t.Helper()
		app.Update(threadPageNoopMsg{})
		var out []string
		for _, row := range strings.Split(fetchPart(t, pageURL, "hidden"), "<i ")[1:] {
			_, rest, _ := strings.Cut(row, `data-who="`)
			name, _, _ := strings.Cut(rest, `"`)
			out = append(out, name)
		}
		return out
	}
	want := []string{"Dana Ito (U0DANA)", "Eve &lt;b&gt;in&lt;/b&gt; Ops (U0EVE)", "Fay (U0FAY)", "U0NONE", "Nadia Okafor"}
	if got := who(); strings.Join(got, "|") != strings.Join(want, "|") {
		t.Errorf("the page's list names %q, want %q", got, want)
	}
	if got, want := strings.Join(asked, "; "), "T1 U0DANA; T1 U0EVE; T1 U0FAY; T1 U0NONE"; got != want {
		t.Errorf("the list asked Slack for %q, want %q", got, want)
	}

	app.refreshSuppressList()
	app.suppressList.Open()
	list := app.suppressList.View(160, 40)
	app.suppressList.Close()
	for _, name := range []string{"Dana Ito (U0DANA)", "Eve <b>in</b> Ops (U0EVE)", "Fay (U0FAY)", "U0NONE", "Nadia Okafor"} {
		if !strings.Contains(list, name) {
			t.Errorf(":suppressed does not name %q:\n%s", name, list)
		}
	}

	app.Update(UserResolvedMsg{TeamID: "T1", UserID: "U0DANA", DisplayName: "Dana Ito-Reyes"})
	app.Update(UserResolvedMsg{TeamID: "T1", UserID: "U0NONE", DisplayName: "Noor"})
	want = []string{"Dana Ito-Reyes", "Eve &lt;b&gt;in&lt;/b&gt; Ops (U0EVE)", "Fay (U0FAY)", "Noor", "Nadia Okafor"}
	if got := who(); strings.Join(got, "|") != strings.Join(want, "|") {
		t.Errorf("once two names arrived the page's list names %q, want %q", got, want)
	}
	if len(asked) != 4 {
		t.Errorf("the names' arrival asked Slack again: %q", asked)
	}
}

// A hide from the page says who it hides, and writes that name in its
// rule's note, by the naming of the list: the message's own author name
// when it carries one; else slk's name for her (a message that arrived
// from someone slk had no name for carries her id where her name goes);
// else the name an earlier hide of her wrote, said with her id beside
// it as the list says it; and her id only when there is no name to be
// had.
func TestPageHideNamesTheAuthorAsTheListDoes(t *testing.T) {
	app, f, pageURL := headerApp(t)
	// Eli is hidden in another conversation, by a hide that had his name.
	f.hidden.set = core.NewSuppression([]core.SuppressRule{{AuthorID: "U0ELI", ChannelID: "C1", Note: "Eli Marsh in #general"}})
	app.Update(UserResolvedMsg{TeamID: "T1", UserID: "U0DEE", DisplayName: "Dee"}) // slk has her name
	app.threadPanel.SetThread(messages.MessageItem{TS: "1.0", UserID: "U9", UserName: "Nadia", Text: "the kiosk at Pier 9 restarts at noon", ReplyCount: 4}, []messages.MessageItem{
		{TS: "3.0", ThreadTS: "1.0", UserID: "UBOT", UserName: "Pilot", Text: "looking now"},
		{TS: "6.0", ThreadTS: "1.0", UserID: "U0DEE", UserName: "U0DEE", Text: "Dee was here."},
		{TS: "7.0", ThreadTS: "1.0", UserID: "U0ELI", UserName: "U0ELI", Text: "Eli was here."},
		{TS: "8.0", ThreadTS: "1.0", UserID: "U0FAY", UserName: "U0FAY", Text: "Fay was here."},
	}, "C2", "1.0")

	for _, c := range []struct{ id, ts, said, note string }{
		{"n1", "3.0", "Hiding Pilot in #kiosk-ops.", "Pilot in #kiosk-ops"},
		{"n2", "6.0", "Hiding Dee in #kiosk-ops.", "Dee in #kiosk-ops"},
		{"n3", "7.0", "Hiding Eli Marsh (U0ELI) in #kiosk-ops.", "Eli Marsh in #kiosk-ops"},
		{"n4", "8.0", "Hiding U0FAY in #kiosk-ops.", "U0FAY in #kiosk-ops"},
	} {
		pageRun(t, app, onThread(gui.ActionHideAuthor, c.id, c.ts, &gui.HideAuthor{}))
		if got, want := pageOutcomeOf(t, pageURL, c.id), "done "+c.said; got != want {
			t.Errorf("the hide of the message at %s said %q, want %q", c.ts, got, want)
		}
		rules := f.hidden.set.Rules()
		if got := rules[len(rules)-1].Note; got != c.note {
			t.Errorf("the hide of the message at %s wrote the note %q, want %q", c.ts, got, c.note)
		}
	}
}
