package ui

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/messages"
)

// Invented content only: the bike shop's workspace "Tidewater Bikes".

// pickerService is fakePinnedService with a record of the cache's reads,
// what Slack answers when it differs from the cache, and the channels
// the user has not joined.
type pickerService struct {
	*fakePinnedService
	cached []pinned.Key
	slack  map[pinned.Key]CachedThread
	away   map[string]bool
}

func newPickerService() *pickerService {
	return &pickerService{fakePinnedService: newFakePinned(), slack: map[pinned.Key]CachedThread{}, away: map[string]bool{}}
}

func (s *pickerService) CachedThread(k pinned.Key) (CachedThread, error) {
	s.mu.Lock()
	s.cached = append(s.cached, k)
	s.mu.Unlock()
	return s.fakePinnedService.CachedThread(k)
}

func (s *pickerService) ReadThread(ctx context.Context, k pinned.Key) (CachedThread, error) {
	th, err := s.fakePinnedService.ReadThread(ctx, k)
	s.mu.Lock()
	defer s.mu.Unlock()
	if from, ok := s.slack[k]; ok {
		return from, nil
	}
	return th, err
}

func (s *pickerService) Member(_, channel string) bool { return !s.away[channel] }

// calls is every read of the cache and of Slack since the last call.
func (s *pickerService) calls() (cached, slack []pinned.Key) {
	s.mu.Lock()
	defer s.mu.Unlock()
	cached, slack = s.cached, s.reads
	s.cached, s.reads = nil, nil
	return cached, slack
}

// pickerApp is pinnedPageApp over svc: the page open on C1/1.0 with
// svc's pins loaded, and the messages pane on C1 showing roots.
func pickerApp(t *testing.T, svc *pickerService, roots ...messages.MessageItem) (*App, string) {
	t.Helper()
	a, _, pageURL := pageApp(t, nil)
	now := pinClock
	a.SetNowFunc(func() time.Time { return now })
	a.channelNames = map[string]string{"C1": "kiosk-app"}
	a.currentUserID = "USELF"
	a.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	a.SetPinnedThreadService(svc)
	loadPins(t, a, svc.fakePinnedService)
	a.activeChannelID = "C1"
	a.messagepane.SetMessages(roots)
	a.Update(threadPageNoopMsg{})
	svc.calls()
	return a, pageURL
}

// previewOf is the thread-preview part.
func previewOf(a *App) string {
	html, _, _ := a.threadPage.store.Part("thread-preview")
	return html
}

// preview hands the page's preview of k to the App and answers it,
// read by read, as slk's runtime would: it fails the test when anything
// but a preview's read comes back.
func preview(t *testing.T, a *App, k pinned.Key) {
	t.Helper()
	msgs := pageActOnly(t, a, previewAction(k))
	for len(msgs) > 0 {
		m := msgs[0]
		msgs = msgs[1:]
		if _, ok := m.(threadPreviewMsg); !ok {
			t.Errorf("the preview of %s answered with %T %+v; want only its reads", k.Thread, m, m)
			continue
		}
		msgs = append(msgs, answers(a, m)...)
	}
}

func previewAction(k pinned.Key) gui.Action {
	return gui.Action{Type: gui.ActionPreviewThread, ID: "v" + k.Thread, Target: gui.Target{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread}, Args: &struct{}{}}
}

// answers is what msg's Cmd answers, the page's listener left out.
func answers(a *App, msg tea.Msg) []tea.Msg {
	_, cmd := a.Update(msg)
	var out []tea.Msg
	for _, m := range drainCmds(cmd) {
		if _, ok := m.(threadPageReaderMsg); !ok {
			out = append(out, m)
		}
	}
	return out
}

// unreadPin is a pinned thread with one reply the user has not read.
func unreadPin(svc *pickerService, rootMin int, text, reply string) pinned.Key {
	k := personPin(svc.fakePinnedService, rootMin, text)
	th := svc.threads[k]
	th.Root.ReplyCount = 1
	th.Replies = []messages.MessageItem{{TS: pinnedAgo(rootMin - 10), ThreadTS: k.Thread, UserID: "UHUMAN", Text: reply}}
	svc.threads[k] = th
	return k
}

// uncachedThread is a thread whose root the cache holds with none of its
// replies, which Slack has.
func uncachedThread(svc *pickerService, rootMin int, text string, replies ...string) pinned.Key {
	k := pinKey(pinnedAgo(rootMin))
	root := messages.MessageItem{TS: k.Thread, UserID: "UHUMAN", Text: text, ReplyCount: len(replies)}
	svc.threads[k] = CachedThread{Root: root, LastRead: k.Thread}
	th := CachedThread{Root: root, LastRead: k.Thread}
	for i, r := range replies {
		th.Replies = append(th.Replies, messages.MessageItem{TS: pinnedAgo(rootMin - 1 - i), ThreadTS: k.Thread, UserID: "UNEW", Text: r})
	}
	svc.slack[k] = th
	return k
}

// The most important rule of the picker: a preview reads and marks
// nothing. A preview of a pinned thread with an unread reply, and of a
// thread whose replies slk reads from Slack, answers with nothing but
// its reads (no mark, no thread panel), leaves the pinned thread's read
// mark and its "1 new", slk's thread panel and focus as they were, and
// reads Slack only for the thread the cache had no replies of.
func TestPickerPreview_ReadsAndMarksNothing(t *testing.T) {
	svc := newPickerService()
	unread := unreadPin(svc, 300, "who has the van keys?", "they are in the drawer by the till")
	jams := uncachedThread(svc, 250, "the label printer jams on wide labels", "try the narrow roll", "the narrow roll works")
	a, _ := pickerApp(t, svc)
	readBefore := a.pinnedThreads.entries[unread].readThrough
	if html, _ := pinnedHTML(a); !strings.Contains(html, "1 new") {
		t.Fatalf("the pinned thread does not show its unread reply before the preview:\n%s", html)
	}
	focus := a.focusedPanel

	preview(t, a, unread)
	if html := previewOf(a); !strings.Contains(html, "they are in the drawer by the till") || !strings.Contains(html, `data-key="C1/`+unread.Thread+`"`) {
		t.Errorf("the preview does not show the pinned thread's reply:\n%s", html)
	}
	preview(t, a, jams)
	if html := previewOf(a); !strings.Contains(html, "the narrow roll works") || !strings.Contains(html, `data-state="ready"`) {
		t.Errorf("the preview does not show the replies read from Slack:\n%s", html)
	}

	cached, slack := svc.calls()
	if want := []pinned.Key{unread, jams}; !slices.Equal(cached, want) {
		t.Errorf("the cache was read for %v; want %v", cached, want)
	}
	if want := []pinned.Key{jams}; !slices.Equal(slack, want) {
		t.Errorf("Slack was read for %v; want %v, the one thread the cache had no replies of", slack, want)
	}
	if got := a.pinnedThreads.entries[unread].readThrough; got != readBefore {
		t.Errorf("the preview moved the pinned thread's read mark: %q -> %q", readBefore, got)
	}
	if html, _ := pinnedHTML(a); !strings.Contains(html, "1 new") {
		t.Errorf("the pinned thread lost its unread reply after the preview:\n%s", html)
	}
	if got := a.threadPanel.ChannelID() + "/" + a.threadPanel.ThreadTS(); got != "C1/1.0" {
		t.Errorf("the preview opened %s in slk's thread panel; want C1/1.0, as before", got)
	}
	if a.focusedPanel != focus {
		t.Errorf("the preview moved slk's focus: %v -> %v", focus, a.focusedPanel)
	}
	if w := svc.saved(); len(w) != 0 {
		t.Errorf("the preview wrote the store: %v", w)
	}
}

// At most one of the preview's reads of Slack is in flight: a move to a
// second thread while Slack reads the first starts no second read, the
// first's late answer leaves the preview on the second thread and starts
// its read, and an answer for a thread the cursor left draws nothing.
func TestPickerPreview_OneSlackReadInFlight(t *testing.T) {
	svc := newPickerService()
	vans := uncachedThread(svc, 300, "who has the van keys?", "the drawer by the till")
	jams := uncachedThread(svc, 250, "the label printer jams", "the narrow roll works")
	a, _ := pickerApp(t, svc)

	// The first thread: its cache read, then its Slack read, held.
	first := pageActOnly(t, a, previewAction(vans))
	held := answers(a, first[0])
	if len(held) != 1 || !held[0].(threadPreviewMsg).slack {
		t.Fatalf("the first thread's cache read answered %+v; want its Slack read", held)
	}
	if !strings.Contains(previewOf(a), `data-state="loading"`) {
		t.Errorf("the preview is not loading while Slack reads:\n%s", previewOf(a))
	}
	// The second thread while the first is read.
	second := pageActOnly(t, a, previewAction(jams))
	if more := answers(a, second[0]); len(more) != 0 {
		t.Fatalf("a second Slack read started while the first was in flight: %+v", more)
	}
	// The first's answer arrives late.
	next := answers(a, held[0])
	html := previewOf(a)
	if !strings.Contains(html, `data-key="C1/`+jams.Thread+`"`) || strings.Contains(html, "the drawer by the till") {
		t.Errorf("the first thread's late answer drew into the second's preview:\n%s", html)
	}
	if len(next) != 1 || next[0].(threadPreviewMsg).key != jams {
		t.Fatalf("the first's answer started %+v; want the second thread's Slack read", next)
	}
	answers(a, next[0])
	if html := previewOf(a); !strings.Contains(html, "the narrow roll works") {
		t.Errorf("the second thread's replies are not shown:\n%s", html)
	}
	if _, slack := svc.calls(); !slices.Equal(slack, []pinned.Key{vans, jams}) {
		t.Errorf("Slack was read for %v; want %v", slack, []pinned.Key{vans, jams})
	}
}

// pinThread posts the picker's pin of k as the page does: pin and open
// (pin-thread), or the pin that moves nothing (pin-thread-in-place).
func pinThread(t *testing.T, a *App, pageURL, id, team string, k pinned.Key, open bool) (state, reason string) {
	t.Helper()
	typ := gui.ActionPinThreadInPlace
	if open {
		typ = gui.ActionPinThread
	}
	return postPinned(t, a, pageURL, id, typ, team, k, "")
}

func panelThread(a *App) string { return a.threadPanel.ChannelID() + "/" + a.threadPanel.ThreadTS() }

// pin-thread is refused, with nothing stored and nothing opened, for a
// thread of another workspace, in a channel the user has not joined, and
// whose root slk neither shows nor holds from a preview. Run with
// refusePin's member or shown check switched off, it fails; the other
// workspace is refused twice, by the action's targets and by pinnedMove,
// and fails with both switched off.
func TestPinThread_Refusals(t *testing.T) {
	shown := pinned.Key{Team: "T1", Channel: "C1", Thread: "1.0"} // the thread panel shows its root
	for _, c := range []struct {
		name string
		team string
		k    pinned.Key
		away bool
		why  string
	}{
		{"another workspace", "T2", shown, false, "slk has switched to another workspace, so nothing was done."},
		{"a channel not joined", "T1", shown, true, "Join #kiosk-app first. slk gets no live news from a channel you have not joined."},
		{"a root slk does not show", "T1", pinKey("1638950000.000100"), false, "slk does not show that message, so nothing was pinned."},
	} {
		t.Run(c.name, func(t *testing.T) {
			svc := newPickerService()
			svc.away["C1"] = c.away
			a, pageURL := pickerApp(t, svc)
			for i, open := range []bool{true, false} {
				state, reason := pinThread(t, a, pageURL, fmt.Sprintf("p%d", i), c.team, c.k, open)
				if state != "refused" || reason != c.why {
					t.Errorf("pin (open %v): %s %q; want refused %q", open, state, reason, c.why)
				}
			}
			if w := svc.saved(); len(w) != 0 {
				t.Errorf("a refused pin wrote the store: %v", w)
			}
			if _, ok := a.pinnedThread(pinned.Key{Team: "T1", Channel: c.k.Channel, Thread: c.k.Thread}); ok {
				t.Error("a refused pin left the thread pinned")
			}
			if got := panelThread(a); got != "C1/1.0" {
				t.Errorf("a refused pin opened %s; want C1/1.0, as before", got)
			}
		})
	}
}

// Enter on a thread in the conversation pins it and opens it in slk's
// thread panel, keeping slk's focus; its notice offers Undo, and Undo
// unpins it.
func TestPinThread_EnterPinsAndOpensAndUndoUnpins(t *testing.T) {
	svc := newPickerService()
	k := pinKey(pinnedAgo(120))
	root := messages.MessageItem{TS: k.Thread, UserID: "UHUMAN", Text: "the dock lights stay on all night", ReplyCount: 1}
	svc.threads[k] = CachedThread{Root: root, Replies: []messages.MessageItem{{TS: pinnedAgo(110), ThreadTS: k.Thread, UserID: "UNEW", Text: "the timer is set to PM"}}, LastRead: pinnedAgo(110)}
	a, pageURL := pickerApp(t, svc, root)
	focus := a.focusedPanel
	if state, reason := pinThread(t, a, pageURL, "p1", "T1", k, true); state != "done" {
		t.Fatalf("pin and open: %s %q", state, reason)
	}
	if svc.stored(k).PinnedAt.IsZero() {
		t.Error("the thread is not stored as pinned")
	}
	if got := panelThread(a); got != "C1/"+k.Thread {
		t.Errorf("the thread panel shows %s; want the thread just pinned", got)
	}
	if a.focusedPanel != focus {
		t.Errorf("the open moved slk's focus: %v -> %v", focus, a.focusedPanel)
	}
	n := a.threadPage.pinned.notice
	if n == nil || !n.Undo || n.Ring != "C1/"+k.Thread || n.Title != "the dock lights stay on all night" {
		t.Fatalf("the pin's notice is %+v", n)
	}
	if state, reason := postPinned(t, a, pageURL, "p2", gui.ActionUndoThreadMove, "T1", k, fmt.Sprintf(`,"move":%d`, n.ID)); state != "done" {
		t.Fatalf("undo: %s %q", state, reason)
	}
	if _, ok := a.pinnedThread(k); ok || !svc.stored(k).PinnedAt.IsZero() {
		t.Error("Undo left the thread pinned")
	}
}

// f pins the thread and leaves slk where it was; on a thread pinned
// already it is refused (the page sends unpin-thread for that), and
// Enter on it opens it with nothing stored.
func TestPinThread_FPinsAndStays(t *testing.T) {
	svc := newPickerService()
	k := pinKey(pinnedAgo(120))
	root := messages.MessageItem{TS: k.Thread, UserID: "UHUMAN", Text: "the dock lights stay on all night"}
	svc.threads[k] = CachedThread{Root: root, LastRead: k.Thread}
	a, pageURL := pickerApp(t, svc, root)
	if state, reason := pinThread(t, a, pageURL, "f1", "T1", k, false); state != "done" {
		t.Fatalf("pin: %s %q", state, reason)
	}
	if svc.stored(k).PinnedAt.IsZero() {
		t.Error("the thread is not stored as pinned")
	}
	if got := panelThread(a); got != "C1/1.0" {
		t.Errorf("f opened %s; want C1/1.0, as before", got)
	}
	writes := len(svc.saved())
	if state, reason := pinThread(t, a, pageURL, "f2", "T1", k, false); state != "refused" || reason != "That thread is pinned already, so nothing was done." {
		t.Errorf("f on a pinned thread: %s %q", state, reason)
	}
	if state, reason := pinThread(t, a, pageURL, "f3", "T1", k, true); state != "done" {
		t.Errorf("Enter on a pinned thread: %s %q", state, reason)
	}
	if got := panelThread(a); got != "C1/"+k.Thread {
		t.Errorf("Enter on a pinned thread opened %s", got)
	}
	if w := svc.saved(); len(w) != writes {
		t.Errorf("the thread pinned already was stored again: %v", w[writes:])
	}
}

// A tab loaded before pin-thread-in-place came sends its f as pin-thread
// with "open": false. slk takes that as the pin that stays: it pins the
// thread and moves nothing, and refuses it on a thread pinned already, as
// that page's f was answered. With "open": true, that page's Enter, it
// pins and opens.
func TestPinThread_AnOldPagesFPinsAndStays(t *testing.T) {
	svc := newPickerService()
	k := pinKey(pinnedAgo(120))
	root := messages.MessageItem{TS: k.Thread, UserID: "UHUMAN", Text: "the dock lights stay on all night"}
	svc.threads[k] = CachedThread{Root: root, LastRead: k.Thread}
	a, pageURL := pickerApp(t, svc, root)
	if state, reason := postPinned(t, a, pageURL, "o1", gui.ActionPinThread, "T1", k, `,"open":false`); state != "done" {
		t.Fatalf("pin-thread with open false: %s %q", state, reason)
	}
	if svc.stored(k).PinnedAt.IsZero() {
		t.Error("the thread is not stored as pinned")
	}
	if got := panelThread(a); got != "C1/1.0" {
		t.Errorf("pin-thread with open false opened %s; want C1/1.0, as before", got)
	}
	if state, reason := postPinned(t, a, pageURL, "o2", gui.ActionPinThread, "T1", k, `,"open":false`); state != "refused" || reason != "That thread is pinned already, so nothing was done." {
		t.Errorf("pin-thread with open false on a pinned thread: %s %q", state, reason)
	}
	if state, reason := postPinned(t, a, pageURL, "o3", gui.ActionPinThread, "T1", k, `,"open":true`); state != "done" {
		t.Errorf("pin-thread with open true: %s %q", state, reason)
	}
	if got := panelThread(a); got != "C1/"+k.Thread {
		t.Errorf("pin-thread with open true opened %s", got)
	}
}

// A thread the screen does not show, as an Inbox row's in another
// channel, is pinned from the preview's read of it: its row and notice
// have its title at once.
func TestPinThread_FromThePreviewsRead(t *testing.T) {
	svc := newPickerService()
	k := uncachedThread(svc, 400, "refund flow for weekend rentals", "the deposit step reads wrong")
	k.Channel = "C2"
	svc.threads[k], svc.slack[k] = svc.threads[pinKey(k.Thread)], svc.slack[pinKey(k.Thread)]
	a, pageURL := pickerApp(t, svc)
	a.channelNames["C2"] = "launch-checklist"
	if state, reason := pinThread(t, a, pageURL, "i0", "T1", k, false); state != "refused" {
		t.Fatalf("pin before any preview: %s %q; want refused", state, reason)
	}
	postAction(t, a, pageURL, fmt.Sprintf(`{"type":%q,"id":"v1","team":"T1","channel":%q,"thread":%q,"message":""}`, gui.ActionPreviewThread, k.Channel, k.Thread))
	if state, reason := pinThread(t, a, pageURL, "i1", "T1", k, false); state != "done" {
		t.Fatalf("pin after the preview: %s %q", state, reason)
	}
	if n := a.threadPage.pinned.notice; n == nil || n.Title != "refund flow for weekend rentals" {
		t.Errorf("the notice is %+v; want the thread's title", n)
	}
	if html, _ := pinnedHTML(a); !strings.Contains(html, "refund flow for weekend rentals") {
		t.Errorf("the sidebar's row has no title:\n%s", html)
	}
}

// The preview of a thread in a channel the user has not joined says so
// and offers no pin.
func TestPickerPreview_ChannelNotJoined(t *testing.T) {
	svc := newPickerService()
	k := uncachedThread(svc, 300, "who has the van keys?")
	svc.away["C1"] = true
	a, _ := pickerApp(t, svc)
	preview(t, a, k)
	html := previewOf(a)
	if !strings.Contains(html, "Join #kiosk-app first.") || strings.Contains(html, `pv-go`) {
		t.Errorf("the preview of a thread not joined:\n%s", html)
	}
}

// The replies line under a pinned thread's root in the conversation says
// it is pinned, with its row's word: "1 new" here.
func TestPickerRepliesLine_SaysPinned(t *testing.T) {
	svc := newPickerService()
	k := unreadPin(svc, 300, "who has the van keys?", "they are in the drawer by the till")
	a, _ := pickerApp(t, svc, messages.MessageItem{TS: k.Thread, UserID: "UHUMAN", Text: "who has the van keys?", ReplyCount: 1})
	notes := map[string]gui.ThreadNote{}
	a.notePinnedReplies(notes, "C1", a.messagepane.Messages())
	n, ok := notes[k.Thread]
	if !ok || !n.Pinned || n.Word.Text != "1 new" {
		t.Errorf("the pinned root's note is %+v; want pinned with the word \"1 new\"", n)
	}
}

// BenchmarkThreadPreviewFeed builds and renders the preview of a thread
// of 1,000 replies, and skips a feed with nothing changed.
func BenchmarkThreadPreviewFeed(b *testing.B) {
	for _, changed := range []bool{true, false} {
		b.Run(fmt.Sprintf("changed=%v", changed), func(b *testing.B) {
			a := newTestApp(b, withSize(120, 30), withActiveTeam("T1"))
			calls := installThreadPagePane(b, a)
			openTestThread(a, "looking")
			_, cmd := a.Update(keyPress('W'))
			drainCmds(cmd)
			readThreadPage(b, a, calls.opens[0].url)
			a.channelNames = map[string]string{"C1": "kiosk-app"}
			svc := newPickerService()
			a.SetPinnedThreadService(svc)
			k := pinKey("1638900000.000100")
			th := CachedThread{Root: messages.MessageItem{TS: k.Thread, UserID: "UHUMAN", Text: "the long thread", ReplyCount: 1000}}
			for i := range 1000 {
				th.Replies = append(th.Replies, messages.MessageItem{TS: fmt.Sprintf("1638900%03d.000100", i+1), ThreadTS: k.Thread, UserID: "UNEW", Text: fmt.Sprintf("reply %d with *bold* and a <https://example.com|link>", i)})
			}
			part := &threadPreviewPart{want: k, got: k, th: th}
			part.feed(a)
			if html := previewOf(a); strings.Count(html, `class="msg`) < 1000 {
				b.Fatalf("the preview does not show the replies")
			}
			b.ResetTimer()
			for range b.N {
				if changed {
					part.gen++
				}
				part.feed(a)
			}
		})
	}
}

// TestPickerJumpFixtures holds tools/pagetest/fixture/picker/jump-*.json
// to what slk's server answers Jump with the day's pinned threads: with
// nothing typed and with "kiosk" typed (pinned=1, outside the picker), and
// in the picker (no pinned rows). Write them again with
//
//	tools/go.sh test ./internal/ui -run TestPickerJumpFixtures -args -write-fixtures
func TestPickerJumpFixtures(t *testing.T) {
	app, pageURL, _ := jumpApp(t)
	update(app, pageAct(t, app, jumpList("j1")))
	app.threadPage.store.SetPinned(pinnedFixtures()["day.html"])
	dir := filepath.Join("..", "..", "tools", "pagetest", "fixture", "picker")
	for name, path := range map[string]string{
		"jump-pinned.json":       "jump?q=&pinned=1",
		"jump-pinned-kiosk.json": "jump?q=kiosk&pinned=1",
		"jump-slack.json":        "jump?q=",
	} {
		resp, err := http.Get(pageURL + path)
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("%s: %d %s", path, resp.StatusCode, body)
		}
		file := filepath.Join(dir, name)
		if *writeFixtures {
			if err := os.WriteFile(file, body, 0o644); err != nil {
				t.Fatal(err)
			}
			continue
		}
		if got, err := os.ReadFile(file); err != nil || string(got) != string(body) {
			t.Errorf("%s is not what slk answers (err %v); write it again with -write-fixtures", name, err)
		}
	}
}
