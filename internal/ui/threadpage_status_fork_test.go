package ui

import (
	"strings"
	"testing"
	"time"
)

// statusMarkOf is the status mark the page draws for words and glyph.
func statusMarkOf(glyph, words string) string {
	return `<span class="pstatus" role="img" title="` + words + `" aria-label="` + words + `">` + glyph + `</span>`
}

// A person's status emoji and huddle show after their name on the page
// where slk's panes draw them: after an author's name in the thread and
// in the conversation, with the status's words as the mark's label. A
// change and a clear follow, and an author with no status has no mark.
func TestPageStatus_AfterAuthorsNames(t *testing.T) {
	app, _, pageURL := columnsApp(t)
	// Nadia (U9) wrote the thread's first message, in both columns.
	app.Update(UserStatusChangeMsg{TeamID: "T1", UserID: "U9", Emoji: ":palm_tree:", Text: "On leave until Monday"})
	mark := statusMarkOf("🌴", "On leave until Monday")
	for _, part := range []string{"thread", "channel"} {
		html := fetchPart(t, pageURL, part)
		if !strings.Contains(html, `<span class="name">Nadia</span>`+mark) {
			t.Errorf("%s part has no status after Nadia's name:\n%s", part, html)
		}
		if strings.Count(html, `class="pstatus"`) != 1 {
			t.Errorf("%s part marks %d names, want Nadia's alone", part, strings.Count(html, `class="pstatus"`))
		}
	}

	// In a huddle, the headphones take the emoji's place, as in slk.
	app.Update(UserStatusChangeMsg{TeamID: "T1", UserID: "U9", Emoji: ":palm_tree:", Text: "On leave until Monday", Huddle: "in_a_huddle"})
	if html := fetchPart(t, pageURL, "thread"); !strings.Contains(html, statusMarkOf("🎧", "In a huddle")) {
		t.Errorf("thread part shows no huddle:\n%s", html)
	}

	app.Update(UserStatusChangeMsg{TeamID: "T1", UserID: "U9"})
	for _, part := range []string{"thread", "channel"} {
		if html := fetchPart(t, pageURL, part); strings.Contains(html, `class="pstatus"`) {
			t.Errorf("%s part keeps a mark after the status was cleared:\n%s", part, html)
		}
	}
}

// A status that lapses goes from the page when slk's expiry tick drops
// it from its panes.
func TestPageStatus_LapsesWithSlksTick(t *testing.T) {
	app, _, pageURL := columnsApp(t)
	app.Update(UserStatusChangeMsg{TeamID: "T1", UserID: "U9", Emoji: ":calendar:", Text: "In a meeting", Expires: time.Now().Add(time.Second)})
	if !strings.Contains(fetchPart(t, pageURL, "thread"), `class="pstatus"`) {
		t.Fatal("no mark while the status is live")
	}
	time.Sleep(1100 * time.Millisecond)
	app.Update(peerStatusTickMsg{})
	if html := fetchPart(t, pageURL, "thread"); strings.Contains(html, `class="pstatus"`) {
		t.Errorf("the mark stayed after slk's tick dropped the status:\n%s", html)
	}
}

// A direct message's row in the list carries its peer's status after the
// name, as slk's sidebar row does; a channel's row carries none.
func TestPageStatus_OnDirectMessageRows(t *testing.T) {
	app, _ := listApp(t, &listReads{}, listItems...)
	app.Update(UserStatusChangeMsg{TeamID: "T1", UserID: "U1", Emoji: ":house:", Text: "Working from home"})
	html, _ := pageListHTML(t, app)
	if !strings.Contains(html, `<span class="nm">Ines Okafor</span>`+statusMarkOf("🏠", "Working from home")) {
		t.Errorf("the direct message's row has no status:\n%s", html)
	}
	if strings.Count(html, `class="pstatus"`) != 1 {
		t.Errorf("the list marks %d rows, want one", strings.Count(html, `class="pstatus"`))
	}
	for _, item := range app.sidebar.Items() {
		if g := item.Status.Glyph(time.Now()); item.ID == "D1" && g != "🏠" {
			t.Errorf("slk's sidebar draws %q: the page and slk differ", g)
		}
	}
}
