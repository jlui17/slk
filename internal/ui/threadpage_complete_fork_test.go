package ui

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/bubbles/channelpicker"
	"github.com/gammons/slk/internal/emoji"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/compose"
	"github.com/gammons/slk/internal/ui/mentionpicker"
)

// completeApp is pageApp with people, groups, channels and custom emoji
// for the boxes' lists to offer.
func completeApp(t *testing.T) (*App, string) {
	t.Helper()
	app, _, pageURL := pageApp(t, nil)
	users := []mentionpicker.User{
		{ID: "U1", DisplayName: "Owen Pike", Username: "owen"},
		{ID: "U2", DisplayName: "Olga Varga", Username: "olga.v"},
		{ID: "U3", DisplayName: "Oscar Lind", Username: "oscar", IsExternal: true},
		{ID: "U4", DisplayName: "Nadia Brook", Username: "nadia"},
		{ID: "U5", DisplayName: "Omar Daly", Username: "omar"},
		{ID: "U6", DisplayName: "Ola Berg", Username: "ola"},
		{ID: "U7", DisplayName: "Otto Kern", Username: "otto"},
		{ID: "U8", DisplayName: "Orla Finn", Username: "orla"},
		{ID: "U9", DisplayName: "Old Account", Username: "old", Deactivated: true},
	}
	channels := []channelpicker.Channel{
		{ID: "C1", Name: "kiosk-app", Type: "channel"}, {ID: "C2", Name: "kiosk-ops", Type: "private"},
		{ID: "C3", Name: "field-ops", Type: "channel"}, {ID: "C4", Name: "kiosk-alerts", Type: "channel"},
	}
	for _, c := range []*compose.Model{&app.compose, &app.threadCompose} {
		c.SetUsers(users)
		c.SetChannels(channels)
	}
	// The channel's box shows another conversation than the thread's,
	// with other members: each box's @ list is its own.
	app.compose.SetActiveChannel("C2")
	app.threadCompose.SetActiveChannel("C1")
	app.SetChannelMembership("C1", []string{"U1", "U2", "U3", "U4", "U6", "U7"})
	app.SetChannelMembership("C2", []string{"U5", "U8"})
	app.SetUserGroups(map[string]string{"S1": "ops-team", "S2": "design"})
	app.SetCustomEmoji(map[string]string{"tadaa": "https://emoji.example/tadaa.png", "taco-party": "alias:taco"})
	f := emoji.NewFrecency([]string{"taxi"}) // the user's own lead
	app.compose.SetEmojiFrecency(f)
	app.threadCompose.SetEmojiFrecency(f)
	return app, pageURL
}

// askComplete is the page's complete-list for a box: a thread's with
// thread, the channel's without.
func askComplete(t *testing.T, app *App, thread string) {
	t.Helper()
	update(app, pageActOnly(t, app, gui.Action{Type: gui.ActionCompleteList, ID: "c-" + thread, Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: thread}, Args: &struct{}{}}))
}

// pageComplete is the page's search of a box's list.
func pageComplete(t *testing.T, pageURL, box, list, q string) (int, []gui.Completion) {
	t.Helper()
	resp, err := http.Get(pageURL + "complete?box=" + box + "&list=" + list + "&q=" + url.QueryEscape(q))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	var rows []gui.Completion
	if resp.StatusCode == http.StatusOK {
		if err := json.Unmarshal(body, &rows); err != nil {
			t.Fatal(err)
		}
	}
	return resp.StatusCode, rows
}

// pickInTerminal types typed into a box of slk's own, moves down down
// rows in the list it opened and picks with Tab: what the terminal's box
// then holds.
func pickInTerminal(t *testing.T, c *compose.Model, typed string, down int) string {
	t.Helper()
	c.SetValue("")
	typeInto(t, c, typed)
	if !c.PickerActive() {
		t.Fatalf("typing %q opened no list in slk's box", typed)
	}
	for range down {
		*c, _ = c.Update(tea.KeyPressMsg{Code: tea.KeyDown})
	}
	*c, _ = c.Update(tea.KeyPressMsg{Code: tea.KeyTab})
	return c.Value()
}

// The page's lists offer what slk's own lists offer for the same box and
// the same letters, in the same order, and picking row k puts in the box
// what picking row k in slk's own list puts there: for @ (people, groups,
// @here; in the channel first, the deactivated never), # and :, in the
// thread's box and the channel's.
func TestPageComplete_MatchesSlksOwnLists(t *testing.T) {
	app, pageURL := completeApp(t)
	for _, box := range []struct {
		name, thread string
		c            *compose.Model
	}{{"thread", "1.0", &app.threadCompose}, {"channel", "", &app.compose}} {
		askComplete(t, app, box.thread)
		for _, c := range []struct{ list, before, trigger, q string }{
			{gui.CompleteMention, "ask ", "@", ""},
			{gui.CompleteMention, "ask ", "@", "o"},
			{gui.CompleteMention, "", "@", "o"},
			{gui.CompleteMention, "ask ", "@", "de"},
			{gui.CompleteMention, "ask ", "@", "her"},
			{gui.CompleteChannel, "see ", "#", "kiosk"},
			{gui.CompleteChannel, "see ", "#", ""},
			{gui.CompleteEmoji, "done ", ":", "ta"},
			{gui.CompleteEmoji, "", ":", "thu"},
		} {
			code, rows := pageComplete(t, pageURL, box.name, c.list, c.q)
			if code != http.StatusOK || len(rows) == 0 {
				t.Fatalf("%s box, %s%s: %d, %d rows", box.name, c.trigger, c.q, code, len(rows))
			}
			for k, r := range rows {
				typed := c.before + c.trigger + c.q
				want := pickInTerminal(t, box.c, typed, k)
				if got := c.before + r.Insert; got != want {
					t.Errorf("%s box, %q, row %d (%s): the page makes %q, slk's own list %q", box.name, typed, k, r.Name, got, want)
				}
			}
			// One row past the page's last: slk's list ends there too.
			if got, want := pickInTerminal(t, box.c, c.before+c.trigger+c.q, len(rows)), c.before+rows[len(rows)-1].Insert; got != want {
				t.Errorf("%s box, %s%s: slk's list has more rows than the page's %d", box.name, c.trigger, c.q, len(rows))
			}
		}
	}
	_, rows := pageComplete(t, pageURL, "thread", gui.CompleteMention, "o")
	var said []string
	for _, r := range rows {
		said = append(said, r.Glyph+"|"+r.Name+"|"+r.Detail)
	}
	if _, rows := pageComplete(t, pageURL, "thread", gui.CompleteEmoji, "ta"); rows[0].Name != ":taxi:" {
		t.Errorf(":ta leads with %s, want the user's own :taxi:", rows[0].Name)
	}
	want := "|Ola Berg|ola,|Olga Varga|olga.v,|Oscar Lind|oscar · from another organization,|Otto Kern|otto,|Owen Pike|owen,@|ops-team|Group,|Omar Daly|omar · not in this channel"
	if got := strings.Join(said, ","); got != want {
		t.Errorf("@o rows:\n got %s\nwant %s", got, want)
	}
}

// Asking for the lists acts on nothing: it takes no outcome, and slk's
// mode, focus and the terminal's text stay as they were.
func TestPageComplete_LeavesTheTerminalAlone(t *testing.T) {
	app, pageURL := completeApp(t)
	app.threadCompose.SetValue("half typed @")
	askComplete(t, app, "") // the feed after it draws the text set above
	mode, focus, v := app.mode, app.focusedPanel, app.threadCompose.Value()
	before := pageThread(t, pageURL)
	askComplete(t, app, "1.0")
	askComplete(t, app, "")
	if app.mode != mode || app.focusedPanel != focus || app.threadCompose.Value() != v || app.compose.Value() != "" {
		t.Errorf("asking moved slk: mode %v focus %v text %q", app.mode, app.focusedPanel, app.threadCompose.Value())
	}
	if got := pageOutcomeOf(t, pageURL, "c-1.0"); got != "" {
		t.Errorf("asking took an outcome: %s", got)
	}
	if after := pageThread(t, pageURL); after != before {
		t.Errorf("asking changed the page:\n%s\n%s", before, after)
	}
}
