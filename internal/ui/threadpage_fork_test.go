package ui

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// threadPageCalls records a fake herdr's thread page pane: every open by
// URL and focus, every reveal by pane id and focus, and every close.
// The opened pane runs the browser on its URL until the test says the
// pane is gone, or runs nothing, or runs something else.
type threadPageCalls struct {
	opens   []paneCall
	reveals []paneCall
	closes  []string
	gone    bool     // the pane was closed
	running []string // set: what the pane runs instead of the browser
}

func installThreadPagePane(t testing.TB, app *App) *threadPageCalls {
	t.Helper()
	t.Setenv(gui.AddrEnv, "")
	calls := &threadPageCalls{}
	app.SetThreadPagePane(ThreadPagePane{
		Open: func(url string, focus bool) (string, error) {
			calls.opens = append(calls.opens, paneCall{url: url, focus: focus})
			return "w1:p9", nil
		},
		Reveal: func(paneID string, focus bool) error {
			calls.reveals = append(calls.reveals, paneCall{split: paneID, focus: focus})
			if calls.gone {
				return errors.New("pane_not_found")
			}
			return nil
		},
		Running: func(paneID string) ([]string, error) {
			switch {
			case calls.gone:
				return nil, errors.New("pane_not_found")
			case calls.running != nil:
				return calls.running, nil
			}
			return []string{"/opt/terminal-browser/main.js open " + calls.opens[len(calls.opens)-1].url}, nil
		},
		Close: func(paneID string) error {
			calls.closes = append(calls.closes, paneID)
			return nil
		},
	})
	t.Cleanup(func() {
		if s := app.threadPage.server; s != nil {
			s.Close()
		}
	})
	// pressKey runs every command at once, the reader listener `w`
	// starts too, which waits for a page to read; signals in hand let it
	// return, once for each press and reader a test makes.
	app.threadPage.joined = make(chan struct{}, 64)
	for len(app.threadPage.joined) < cap(app.threadPage.joined) {
		app.threadPage.joined <- struct{}{}
	}
	return calls
}

func openTestThread(app *App, replies ...string) {
	parent := messages.MessageItem{TS: "1.0", UserName: "Nadia", Text: "the receipt total is wrong"}
	var items []messages.MessageItem
	for i, text := range replies {
		items = append(items, messages.MessageItem{TS: string(rune('2'+i)) + ".0", ThreadTS: "1.0", UserName: "Owen", Text: text})
	}
	app.threadPanel.SetThread(parent, items, "C1", "1.0")
	app.threadVisible = true
	app.focusedPanel = PanelThread
}

// pageThread is every part of the page, as the page fetches them, one
// after the other.
func pageThread(t *testing.T, pageURL string) string {
	t.Helper()
	var page strings.Builder
	for _, part := range []string{"head", "thread", "box", "outcomes"} {
		resp, err := http.Get(pageURL + "part/" + part)
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		page.Write(body)
	}
	return page.String()
}

// storePage is every part the store holds, one after the other, and the
// sum of their versions, which goes up with any change to any part.
func storePage(store *gui.Store) (html string, version uint64) {
	versions := store.Versions()
	for _, name := range slices.Sorted(maps.Keys(versions)) {
		part, v, _ := store.Part(name)
		html += part
		version += v
	}
	return html, version
}

// readThreadPage holds the page's event stream open until the test
// ends, as a browser showing the page does, and lets the App feed it.
func readThreadPage(t testing.TB, app *App, pageURL string) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, pageURL+"events", nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		cancel()
		resp.Body.Close()
	})
	if !app.threadPage.store.Reading() {
		t.Fatal("the store has no reader after the event stream opened")
	}
	app.Update(threadPageNoopMsg{})
}

type threadPageNoopMsg struct{}

var pageURLShape = regexp.MustCompile(`^http://localhost:[0-9]+/[A-Z2-7]{26}/$`)

// w with a thread open serves the thread and asks herdr for a focused
// pane running the browser on the page.
func TestThreadPageKey_OpensThePageInAPane(t *testing.T) {
	app := newTestApp(t, withSize(120, 30))
	calls := installThreadPagePane(t, app)
	openTestThread(app, "looking")

	pressKey(t, app, keyPress('W'))

	if len(calls.opens) != 1 {
		t.Fatalf("opens = %+v, want one", calls.opens)
	}
	open := calls.opens[0]
	if !pageURLShape.MatchString(open.url) || !open.focus {
		t.Errorf("open = %+v, want a focused pane on http://localhost:<port>/<token>/", open)
	}
	if got := app.threadPage.paneID; got != "w1:p9" {
		t.Errorf("ThreadPagePaneID = %q, want the opened pane", got)
	}
	readThreadPage(t, app, open.url)
	page := pageThread(t, open.url)
	for _, want := range []string{"the receipt total is wrong", "looking"} {
		if !strings.Contains(page, want) {
			t.Errorf("page lacks %q:\n%s", want, page)
		}
	}
}

// A second w finds the pane already open and brings it forward instead
// of opening another; once that pane is gone, w opens a new one.
func TestThreadPageKey_SecondPressRevealsThePane(t *testing.T) {
	app := newTestApp(t, withSize(120, 30))
	calls := installThreadPagePane(t, app)
	openTestThread(app)

	pressKey(t, app, keyPress('W'))
	pressKey(t, app, keyPress('W'))
	if len(calls.opens) != 1 || len(calls.reveals) != 1 || calls.reveals[0] != (paneCall{split: "w1:p9", focus: true}) {
		t.Fatalf("opens %+v, reveals %+v; want one open, then a focused reveal of w1:p9", calls.opens, calls.reveals)
	}

	calls.gone = true
	pressKey(t, app, keyPress('W'))
	if len(calls.opens) != 2 || calls.opens[1].url != calls.opens[0].url {
		t.Errorf("opens %+v, want a second open of the same page after the pane went", calls.opens)
	}
}

// A w that reaches slk in a herdr tab nobody is looking at (an agent
// sending keys) opens the pane without moving herdr's focus there.
func TestThreadPageKey_HiddenTabKeepsFocus(t *testing.T) {
	app := newTestApp(t, withSize(120, 30))
	calls := installThreadPagePane(t, app)
	app.herdrTabViewKnown, app.herdrTabViewed = true, false
	openTestThread(app)

	pressKey(t, app, keyPress('W'))
	pressKey(t, app, keyPress('W'))
	if len(calls.opens) != 1 || calls.opens[0].focus || len(calls.reveals) != 1 || calls.reveals[0].focus {
		t.Errorf("opens %+v, reveals %+v; want neither to take focus", calls.opens, calls.reveals)
	}
}

// Two presses before herdr answers the first ask for one pane: a second
// pane would be one this slk never closes. Once the first open returns,
// the key works again.
func TestThreadPageKey_DoublePressOpensOnePane(t *testing.T) {
	app := newTestApp(t, withSize(120, 30))
	calls := installThreadPagePane(t, app)
	openTestThread(app)

	_, first := app.Update(keyPress('W'))
	_, second := app.Update(keyPress('W'))
	for _, cmd := range []tea.Cmd{first, second} {
		for _, m := range drainCmds(cmd) {
			app.Update(m)
		}
	}
	if len(calls.opens) != 1 || len(calls.reveals) != 0 {
		t.Fatalf("opens %+v, reveals %+v; want exactly one open", calls.opens, calls.reveals)
	}

	pressKey(t, app, keyPress('W'))
	if len(calls.opens) != 1 || len(calls.reveals) != 1 {
		t.Errorf("after the open returned: opens %+v, reveals %+v; want the pane revealed", calls.opens, calls.reveals)
	}
}

// An open that fails ends the press too, so the next press tries again.
func TestThreadPageKey_FailedOpenFreesTheKey(t *testing.T) {
	app := newTestApp(t, withSize(120, 30))
	calls := installThreadPagePane(t, app)
	open := app.threadPage.pane.Open
	fail := true
	app.threadPage.pane.Open = func(url string, focus bool) (string, error) {
		if fail {
			calls.opens = append(calls.opens, paneCall{url: url, focus: focus})
			return "", errors.New("herdr is gone")
		}
		return open(url, focus)
	}
	openTestThread(app)

	if got := toastText(pressKey(t, app, keyPress('W'))); got != "Failed to open the thread page" {
		t.Errorf("toast %q, want the failure", got)
	}
	fail = false
	pressKey(t, app, keyPress('W'))
	if len(calls.opens) != 2 || app.threadPage.paneID != "w1:p9" {
		t.Errorf("opens %+v, pane %q; want a second open that took", calls.opens, app.threadPage.paneID)
	}
}

// A browser quit by hand leaves its pane as a bare shell, which herdr
// still finds: w closes that shell and opens the page again. A pane the
// user has since run something else in stays, and w opens a new one.
func TestThreadPageKey_ReopensAQuitBrowser(t *testing.T) {
	app := newTestApp(t, withSize(120, 30))
	calls := installThreadPagePane(t, app)
	openTestThread(app)
	pressKey(t, app, keyPress('W'))

	calls.running = []string{}
	pressKey(t, app, keyPress('W'))
	if len(calls.closes) != 1 || calls.closes[0] != "w1:p9" || len(calls.opens) != 2 || len(calls.reveals) != 0 {
		t.Errorf("browser quit: closes %v, opens %d, reveals %d; want the shell closed and the page opened again", calls.closes, len(calls.opens), len(calls.reveals))
	}

	calls.running = []string{"vim notes.md"}
	pressKey(t, app, keyPress('W'))
	if len(calls.closes) != 1 || len(calls.opens) != 3 {
		t.Errorf("pane reused: closes %v, opens %d; want it left alone and a new pane", calls.closes, len(calls.opens))
	}
}

func TestThreadPageKey_OutsideHerdrToasts(t *testing.T) {
	app := newTestApp(t, withSize(120, 30))
	openTestThread(app)

	msgs := pressKey(t, app, keyPress('W'))
	if got := toastText(msgs); got != "The thread page opens in a herdr pane: run slk inside herdr" || app.threadPage.server != nil {
		t.Errorf("toast %q, server %v; want the toast alone", got, app.threadPage.server)
	}
}

// The page follows the thread panel: a new reply shows, a cursor move
// changes nothing, and closing the thread empties the page.
func TestThreadPage_FollowsTheThreadPanel(t *testing.T) {
	app := newTestApp(t, withSize(120, 30))
	calls := installThreadPagePane(t, app)
	openTestThread(app, "looking")
	pressKey(t, app, keyPress('W'))
	pageURL := calls.opens[0].url
	readThreadPage(t, app, pageURL)

	_, before := storePage(app.threadPage.store)
	app.threadPanel.MoveUp()
	app.Update(threadPageNoopMsg{})
	if _, after := storePage(app.threadPage.store); after != before {
		t.Errorf("a cursor move changed the page: version %d -> %d", before, after)
	}

	openTestThread(app, "looking", "fixed it")
	app.Update(threadPageNoopMsg{})
	if page := pageThread(t, pageURL); !strings.Contains(page, "fixed it") {
		t.Errorf("new reply missing:\n%s", page)
	}

	app.CloseThread()
	app.Update(threadPageNoopMsg{})
	if page := pageThread(t, pageURL); !strings.Contains(page, "No thread is open") {
		t.Errorf("closed thread still shown:\n%s", page)
	}
}

// With no page reading, the page renders nothing; the page that comes to
// read gets the thread as it is then, and the App hears of it so it can
// wait for the next reader.
func TestThreadPage_RendersOnlyForAReader(t *testing.T) {
	app := newTestApp(t, withSize(120, 30))
	calls := installThreadPagePane(t, app)
	openTestThread(app, "looking")
	listen := app.listenThreadPage()
	pressKey(t, app, keyPress('W'))

	openTestThread(app, "looking", "fixed it")
	app.Update(threadPageNoopMsg{})
	if _, version := storePage(app.threadPage.store); version != 0 {
		t.Errorf("rendered with no reader: version %d", version)
	}

	heard := make(chan tea.Msg, 1)
	go func() { heard <- listen() }()
	readThreadPage(t, app, calls.opens[0].url)
	select {
	case m := <-heard:
		if _, ok := m.(threadPageReaderMsg); !ok {
			t.Errorf("listener said %T", m)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("the reader was never announced")
	}
	if page := pageThread(t, calls.opens[0].url); !strings.Contains(page, "fixed it") {
		t.Errorf("the new reader's page lacks the reply sent before it came:\n%s", page)
	}
}

func bigThread(app *App, n int) {
	parent := messages.MessageItem{TS: "1.0", UserName: "Nadia", Text: "the receipt total is wrong"}
	items := make([]messages.MessageItem, n)
	for i := range items {
		items[i] = messages.MessageItem{
			TS: fmt.Sprintf("%d.0", i+2), ThreadTS: "1.0", UserID: fmt.Sprintf("U%d", i%40), UserName: fmt.Sprintf("Person %d", i%40),
			Text: fmt.Sprintf("Thanks <@U%d>, I looked at *the totals* in `checkout/totals.ts` and _it_ rounds wrong :thumbsup: see <https://example.com/issues/%d|issue %d>.", i%40, i, i),
		}
	}
	app.threadPanel.SetThread(parent, items, "C1", "1.0")
	app.threadVisible = true
	app.focusedPanel = PanelThread
}

// A cursor move or a scroll in the thread panel feeds the page nothing,
// even with a page reading; a change to what the thread shows does.
func TestThreadPage_CursorMovesFeedNothing(t *testing.T) {
	app := newTestApp(t, withSize(160, 50))
	calls := installThreadPagePane(t, app)
	bigThread(app, 300)
	app.View()
	pressKey(t, app, keyPress('W'))
	readThreadPage(t, app, calls.opens[0].url)
	app.View()

	fed := fedParts(app)
	for i, k := range []rune{'k', 'k', 'j', 'G', 'g', 'j'} {
		app.Update(keyPress(k))
		app.View()
		if now := fedParts(app); now != fed {
			t.Fatalf("key %d (%c) fed the page again: %s -> %s", i, k, fed, now)
		}
	}
	app.threadPanel.ScrollDown(5)
	app.Update(threadPageNoopMsg{})
	app.View()
	if fedParts(app) != fed {
		t.Fatalf("a scroll fed the page again")
	}

	changes := []struct {
		name   string
		change func()
		shows  string
	}{
		{"reaction", func() { app.threadPanel.UpdateReaction("5.0", "tada", "U1", false) }, ":tada:"},
		{"edit", func() {
			m := app.threadPanel.Replies()[3]
			m.Text = "edited words"
			app.threadPanel.UpdateMessageInPlace(m)
		}, "edited words"},
		{"new reply", func() {
			app.threadPanel.AddReply(messages.MessageItem{TS: "9999.0", ThreadTS: "1.0", UserName: "Owen", Text: "a new reply"})
		}, "a new reply"},
		{"delete", func() { app.threadPanel.RemoveMessageByTS("9999.0") }, ""},
		{"name", func() { app.threadPanel.PatchUserName("U1", "Renamed Person") }, "Renamed Person"},
	}
	for _, c := range changes {
		_, before := storePage(app.threadPage.store)
		c.change()
		app.Update(threadPageNoopMsg{})
		page, after := storePage(app.threadPage.store)
		if after == before || c.shows != "" && !strings.Contains(page, c.shows) {
			t.Errorf("%s: version %d -> %d, page shows %q: %v", c.name, before, after, c.shows, strings.Contains(page, c.shows))
		}
		if c.name == "delete" && strings.Contains(page, "a new reply") {
			t.Errorf("delete: the reply is still on the page")
		}
	}
}

// fedParts is what every part last fed, as text.
func fedParts(app *App) string {
	return fmt.Sprintf("%+v", app.threadPage.parts)
}

// BenchmarkThreadPageCursorMove is one j or k in a 1000-reply thread,
// with no page, and with a page open and reading.
func BenchmarkThreadPageCursorMove(b *testing.B) {
	for _, open := range []bool{false, true} {
		b.Run(fmt.Sprintf("page_open=%v", open), func(b *testing.B) {
			app := newTestApp(b, withSize(160, 50))
			calls := installThreadPagePane(b, app)
			bigThread(app, 1000)
			app.View()
			if open {
				_, cmd := app.Update(keyPress('W'))
				for _, m := range drainCmds(cmd) {
					app.Update(m)
				}
				readThreadPage(b, app, calls.opens[0].url)
			}
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				k := 'k'
				if i%2 == 1 {
					k = 'j'
				}
				app.Update(keyPress(k))
			}
		})
	}
}

// Quitting slk closes the page's pane by the rule `w` follows: only when
// it still runs the browser slk started, or the shell that browser left.
// A pane the user has since run something else in survives the quit.
func TestThreadPage_QuitClosesOnlyThePagesOwnPane(t *testing.T) {
	cases := []struct {
		name    string
		running []string // nil: the browser on the page
		gone    bool
		closes  int
	}{
		{"browser on the page", nil, false, 1},
		{"browser quit, bare shell", []string{}, false, 1},
		{"another program", []string{"vim notes.md"}, false, 0},
		{"pane gone", nil, true, 0},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			app := newTestApp(t, withSize(120, 30))
			calls := installThreadPagePane(t, app)
			openTestThread(app)
			pressKey(t, app, keyPress('W'))
			calls.running, calls.gone = c.running, c.gone
			app.CloseThreadPagePane()
			if len(calls.closes) != c.closes {
				t.Errorf("closes %v, want %d", calls.closes, c.closes)
			}
		})
	}
}

// A focus change has the thread panel draw every message again, which
// moves ContentVersion and renders the page; the page comes out the same,
// so the store keeps its version and wakes no page.
func TestThreadPage_FocusChangeWakesNoPage(t *testing.T) {
	app := newTestApp(t, withSize(120, 30))
	calls := installThreadPagePane(t, app)
	openTestThread(app, "looking")
	pressKey(t, app, keyPress('W'))
	readThreadPage(t, app, calls.opens[0].url)
	_, before := storePage(app.threadPage.store)
	content := app.threadPanel.ContentVersion()
	changed := app.threadPage.store.Changed()

	app.threadPanel.SetFocused(!app.threadPanel.Focused())
	app.Update(threadPageNoopMsg{})
	if app.threadPanel.ContentVersion() == content {
		t.Fatal("the focus change left ContentVersion; the test no longer renders the page")
	}
	woken := false
	select {
	case <-changed:
		woken = true
	default:
	}
	if _, after := storePage(app.threadPage.store); after != before || woken {
		t.Errorf("store version %d -> %d, page woken %v; want the same page and no wake", before, after, woken)
	}
}

// Nothing of the thread page runs until `w`: Init starts no listener,
// and the first press starts the one that hears a page start reading.
func TestThreadPage_NothingRunsBeforeW(t *testing.T) {
	app := newTestApp(t, withSize(120, 30))
	app.planSpin.startCh() <- struct{}{} // Init's plan spin listener waits for a draw's signal
	drained := make(chan struct{})
	go func() {
		drainBatch(app.Init())
		close(drained)
	}()
	select {
	case <-drained:
	case <-time.After(2 * time.Second):
		t.Fatal("Init's commands wait for a thread page reader before any w")
	}

	installThreadPagePane(t, app)
	openTestThread(app)
	msgs := pressKey(t, app, keyPress('W'))
	if !slices.ContainsFunc(msgs, func(m tea.Msg) bool { _, ok := m.(threadPageReaderMsg); return ok }) {
		t.Errorf("w started no reader listener: %#v", msgs)
	}
}

// A reload: the browser's only event stream closes, so the store drops
// its page, and a new one opens. The Update the new reader's signal
// causes feeds it the thread again, though the thread did not change,
// and says so, so the new page is told the versions then, not after the
// server's wait for a feed.
func TestThreadPage_ReloadShowsTheThreadAgain(t *testing.T) {
	app := newTestApp(t, withSize(120, 30))
	calls := installThreadPagePane(t, app)
	openTestThread(app, "looking")
	pressKey(t, app, keyPress('W'))
	url := calls.opens[0].url

	ctx, closeFirst := context.WithCancel(context.Background())
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, url+"events", nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	app.Update(threadPageReaderMsg{})
	if p := pageThread(t, url); !strings.Contains(p, "looking") {
		t.Fatalf("the first reader's page lacks the thread: %q", p)
	}
	closeFirst()
	resp.Body.Close()
	for deadline := time.Now().Add(3 * time.Second); app.threadPage.store.Reading(); time.Sleep(5 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("the store still has a reader after the event stream closed")
		}
	}

	ctx, closeSecond := context.WithCancel(context.Background())
	defer closeSecond()
	first := make(chan string, 1)
	go func() {
		req, _ := http.NewRequestWithContext(ctx, http.MethodGet, url+"events", nil)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			first <- err.Error()
			return
		}
		lines := bufio.NewReader(resp.Body)
		line, err := lines.ReadString('\n')
		for err == nil && !strings.HasPrefix(line, "data: ") { // past the stream's retry field
			line, err = lines.ReadString('\n')
		}
		first <- line
		<-ctx.Done() // the page stays open until the test ends
		resp.Body.Close()
	}()
	for deadline := time.Now().Add(3 * time.Second); !app.threadPage.store.Reading(); time.Sleep(5 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("the second event stream did not join")
		}
	}
	app.Update(threadPageReaderMsg{}) // the new reader's signal, and no other Update
	select {
	case line := <-first:
		if !strings.Contains(line, `"thread":`) {
			t.Errorf("the reloaded page's first event %q names no thread part", line)
		}
	case <-time.After(500 * time.Millisecond): // the server waits a second for a feed nobody announced
		t.Error("the reloaded page was not told the versions when slk fed it")
	}
	if p := pageThread(t, url); !strings.Contains(p, "looking") {
		t.Errorf("after a reload the page holds no thread: %q", p)
	}
}

// A herdr that does not answer holds slk's quit about a second at most:
// the quit leaves the page's pane open rather than wait on it.
func TestThreadPage_QuitWaitsOnHerdrAboutASecond(t *testing.T) {
	app := newTestApp(t, withSize(120, 30))
	installThreadPagePane(t, app)
	openTestThread(app)
	pressKey(t, app, keyPress('W'))
	stuck := make(chan struct{})
	defer close(stuck)
	app.threadPage.pane.Running = func(string) ([]string, error) {
		<-stuck
		return nil, errors.New("no answer")
	}
	done := make(chan struct{})
	start := time.Now()
	go func() {
		app.CloseThreadPagePane()
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("the quit still waits on herdr after 3s")
	}
	if took := time.Since(start); took > 1500*time.Millisecond {
		t.Errorf("the quit waited %v on herdr, want about a second", took)
	}
}

// Each part renders on its own: a send slk refuses changes where the
// page's sends stand and leaves the thread's messages and header
// unrendered, and a new reply leaves the sends alone.
func TestThreadPage_PartsRenderApart(t *testing.T) {
	app, _, _ := pageApp(t, nil)
	store := app.threadPage.store
	before := store.Versions()
	act := reply("on it")
	act.TeamID = "T2"
	update(app, pageAct(t, app, act))
	after := store.Versions()
	if after["outcomes"] != before["outcomes"]+1 || after["thread"] != before["thread"] || after["head"] != before["head"] {
		t.Errorf("a refused send: versions %v -> %v; want the outcomes' to move and the thread's and header's to stay", before, after)
	}
	app.threadPanel.AddReply(messages.MessageItem{TS: "9.0", ThreadTS: "1.0", UserName: "Owen", Text: "a new reply"})
	app.Update(threadPageNoopMsg{})
	if now := store.Versions(); now["thread"] != after["thread"]+1 || now["outcomes"] != after["outcomes"] {
		t.Errorf("a new reply: versions %v -> %v; want the thread's to move and the outcomes' to stay", after, now)
	}
}
