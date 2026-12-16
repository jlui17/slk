package ui

import (
	"html"
	"net/http"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/usernames"
)

// liveApp is columnsApp with typing indicators on, a clock of its own,
// and names for a person (U7, Ada) and an app (UBOT, Atlas).
func liveApp(t *testing.T) (app *App, pageURL string, now *time.Time) {
	t.Helper()
	app, _, pageURL = columnsApp(t)
	app.SetTypingEnabled(true)
	app.SetUserNames(usernames.FromMap(map[string]string{"U7": "Ada", "UBOT": "Atlas", "U9": "Nadia"}))
	clock := time.Date(2026, 12, 3, 9, 0, 0, 0, time.UTC)
	app.typing.now = func() time.Time { return clock }
	return app, pageURL, &clock
}

// liveLines is the live part's two lines, by the place each is for.
func liveLines(t *testing.T, pageURL string) map[string]string {
	t.Helper()
	out := map[string]string{}
	for _, m := range regexp.MustCompile(`<p data-place="([^"]*)">([^<]*)</p>`).FindAllStringSubmatch(fetchPart(t, pageURL, "live"), -1) {
		out[html.UnescapeString(m[1])] = html.UnescapeString(m[2])
	}
	return out
}

// partVersion is the version the server gives part name.
func partVersion(t *testing.T, pageURL, name string) string {
	t.Helper()
	resp, err := http.Get(pageURL + "part/" + name)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	return resp.Header.Get("X-Part-Version")
}

// Someone typing in the conversation, and an app working on the open
// thread, show on the page in the words of the terminal's own lines,
// each for its own column; a line goes when slk's sweep drops it, and
// neither moves the conversation or the thread, which stay as rendered.
func TestPageLive_SaysWhatTheTerminalSays(t *testing.T) {
	app, pageURL, now := liveApp(t)
	if got := liveLines(t, pageURL); got["T1 C1/"] != "" || got["T1 C1/1.0"] != "" {
		t.Fatalf("lines before anything happened: %q", got)
	}
	before := map[string]string{}
	for _, p := range []string{"thread", "head", "channel", "channel-head"} {
		before[p] = partVersion(t, pageURL, p)
	}
	terminal := terminalOf(app)

	app.Update(UserTypingMsg{ChannelID: "C1", UserID: "U7", WorkspaceID: "T1"})
	app.Update(BotStatusMsg{WorkspaceID: "T1", ChannelID: "C1", ThreadTS: "1.0", BotUserID: "UBOT", Status: "is reading\n the receipts"})
	got := liveLines(t, pageURL)
	chanWant := strings.TrimSpace(ansi.Strip(app.renderTypingLine()))
	threadWant := strings.TrimSpace(ansi.Strip(app.renderThreadBotStatusLine(200)))
	if chanWant != "Ada is typing... · Atlas is working..." || threadWant != "Atlas is reading the receipts" {
		t.Fatalf("the terminal draws %q and %q: the test's setup is off", chanWant, threadWant)
	}
	if got["T1 C1/"] != chanWant || got["T1 C1/1.0"] != threadWant {
		t.Errorf("the page says %q, the terminal %q and %q", got, chanWant, threadWant)
	}
	for p, v := range before {
		if after := partVersion(t, pageURL, p); after != v {
			t.Errorf("part %s rendered again (version %s, was %s) for a live line", p, after, v)
		}
	}
	if after := terminalOf(app); after != terminal {
		t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", terminal, after)
	}

	// The person stops typing: slk's sweep drops them five seconds on,
	// and the page's line with them; the app keeps working.
	*now = now.Add(6 * time.Second)
	app.Update(TypingExpiredMsg{})
	got = liveLines(t, pageURL)
	if got["T1 C1/"] != "Atlas is working..." || got["T1 C1/1.0"] != "Atlas is reading the receipts" {
		t.Errorf("after the sweep the page says %q", got)
	}

	// The app clears its status: both lines go.
	app.Update(BotStatusMsg{WorkspaceID: "T1", ChannelID: "C1", ThreadTS: "1.0", BotUserID: "UBOT"})
	got = liveLines(t, pageURL)
	if got["T1 C1/"] != "" || got["T1 C1/1.0"] != "" {
		t.Errorf("after the app cleared its status the page says %q", got)
	}
}

// With typing indicators off in slk, the page shows none either.
func TestPageLive_OffWhenTheTerminalsAreOff(t *testing.T) {
	app, pageURL, _ := liveApp(t)
	app.typing.Add("C1", "U7") // as a typer recorded before the switch went off
	app.SetTypingEnabled(false)
	app.Update(TypingExpiredMsg{})
	if got := liveLines(t, pageURL); got["T1 C1/"] != "" || got["T1 C1/1.0"] != "" {
		t.Errorf("with indicators off the page says %q", got)
	}
}

// Typing in another conversation, or an app working on another thread,
// shows nothing on the page, as nothing shows in the terminal.
func TestPageLive_OnlyForWhatSlkShows(t *testing.T) {
	app, pageURL, _ := liveApp(t)
	app.Update(UserTypingMsg{ChannelID: "C2", UserID: "U7", WorkspaceID: "T1"})
	app.Update(BotStatusMsg{WorkspaceID: "T1", ChannelID: "C1", ThreadTS: "7.0", BotUserID: "UBOT", Status: "is thinking"})
	got := liveLines(t, pageURL)
	if got["T1 C1/1.0"] != "" {
		t.Errorf("the open thread's line says %q for another thread's app", got["T1 C1/1.0"])
	}
	if got["T1 C1/"] != "Atlas is working..." { // as the terminal's row: an app working anywhere in the conversation
		t.Errorf("the conversation's line says %q", got["T1 C1/"])
	}
}
