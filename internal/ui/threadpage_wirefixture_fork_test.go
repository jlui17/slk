package ui

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// wireStep is one step of the wire fixture's scene, as the real server
// sent it: the request the page posted (none for a step slk or Slack
// made), the last commit event the stream sent after it, and the answer
// to the page's fetch of every commit since the version before it. The
// server's token and address read TOKEN and HOST, slk's process id in
// every place counter and event PROCESS (clean), and the build an event
// names BUILD (wireBuild).
type wireStep struct {
	Step    string `json:"step"`
	Request string `json:"request,omitempty"`
	Event   string `json:"event"`
	Commits string `json:"commits"`
}

// wireFixture is the fixture: the scene's steps, and the rule slk and
// the page share for a send or a reply that may move slk's place.
type wireFixture struct {
	Steps []wireStep      `json:"steps"`
	Slash []wireSlashCase `json:"slash"`
}

// wireSlashCase is a text in a page box, and whether slk runs it as a
// slash command (pageSlashCommand), which makes its send or reply one
// that may move slk's place (pageActionMoves).
type wireSlashCase struct {
	Text    string `json:"text"`
	Command bool   `json:"command"`
}

// wireSlashCases is the rule's cases: a slash, then one or more of
// A-Z a-z 0-9 _ -, then the end or any space (a tab, a new line, a
// no-break space); nothing before the slash.
var wireSlashCases = []wireSlashCase{
	{"/open #random", true},
	{"/join #random", true},
	{"/msg @Nadia got a minute?", true},
	{"/dm @Nadia", true},
	{"/deploy now", true},
	{"/away", true},
	{"/OPEN #random", true},
	{"/open\t#random", true},
	{"/open\n#random", true},
	{"/open\u00a0#random", true},
	{"/a", true},
	{"/team_2-go", true},
	{" /open #random", false},
	{"/", false},
	{"//", false},
	{"//open", false},
	{"/ open", false},
	{"/usr/bin is where it lives", false},
	{"/open/now", false},
	{"/café", false},
	{"/msg@Nadia", false},
	{"open #random", false},
	{"", false},
}

// wireScene records the steps of a scene against the parity world's real
// server.
type wireScene struct {
	w      *parityWorld
	events chan string
	steps  []wireStep
}

func newWireScene(t *testing.T, w *parityWorld) *wireScene {
	ctx, cancel := context.WithCancel(context.Background())
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, w.url+"events", nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		cancel()
		resp.Body.Close()
	})
	s := &wireScene{w: w, events: make(chan string, 100)}
	go func() {
		sc := bufio.NewScanner(resp.Body)
		sc.Buffer(make([]byte, 1<<20), 1<<20)
		commit := false
		for sc.Scan() {
			line := sc.Text()
			switch {
			case line == "event: commit":
				commit = true
			case commit && strings.HasPrefix(line, "data: "):
				s.events <- "event: commit\n" + line + "\n\n"
				commit = false
			}
		}
	}()
	s.lastEvent(t) // the stream's first event, the version now
	return s
}

// lastEvent is the stream's event for the store's last commit.
func (s *wireScene) lastEvent(t *testing.T) string {
	t.Helper()
	want := fmt.Sprintf(`data: {"version":%d,`, s.w.app.threadPage.store.Version())
	for {
		select {
		case e := <-s.events:
			if strings.Contains(e, want) {
				return s.clean(wireBuild.ReplaceAllString(e, `"build":"BUILD"`))
			}
		case <-time.After(3 * time.Second):
			t.Fatalf("no event %s", want)
		}
	}
}

// wireBuild is the build a commit event names: the hash of the program
// that ran, another for each build of the tests.
var wireBuild = regexp.MustCompile(`"build":"[0-9a-f]{16}"`)

// step runs do, and records the event and the commits it made.
func (s *wireScene) step(t *testing.T, name, request string, do func()) {
	t.Helper()
	v := s.w.app.threadPage.store.Version()
	do()
	event := s.lastEvent(t)
	resp, err := http.Get(fmt.Sprintf("%scommits?since=%d", s.w.url, v))
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	s.steps = append(s.steps, wireStep{Step: name, Request: request, Event: event, Commits: s.clean(string(body))})
}

// clean is text from the server with what changes from run to run
// named: its token TOKEN, its address HOST, and slk's process id, which
// every place counter and event carries, PROCESS.
func (s *wireScene) clean(text string) string {
	u, _ := url.Parse(s.w.url)
	token := strings.Trim(u.Path, "/")
	return strings.NewReplacer(token, "TOKEN", u.Host, "HOST", gui.PlaceCounterAt(0).Process, "PROCESS").Replace(text)
}

// post posts an action as the page does and returns its body and what
// its command answers, unrun.
func (s *wireScene) post(t *testing.T, typ string, target gui.Target, args any) (string, []tea.Msg) {
	t.Helper()
	w := s.w
	w.seq++
	id := fmt.Sprintf("p%d", w.seq)
	b := actionBody(t, typ, id, w.app.threadPage.placeCounter(), target, args)
	u, _ := url.Parse(w.url)
	req, _ := http.NewRequest(http.MethodPost, w.url+"action", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://"+u.Host)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusAccepted {
		t.Fatalf("the page's %s was not taken: %d", typ, resp.StatusCode)
	}
	got := <-w.app.threadPage.server.Actions()
	w.noteType(id, typ)
	return s.clean(string(b)), w.run(w.update(threadPageActionMsg{act: got}))
}

// The wire fixture is the scene of wire-ask.md as slk's real server sends
// it: the page asks for a conversation, a key in the terminal switches
// the conversation, Slack changes it, slk refuses a request, and a
// request's switch lands a step later; and the cases of the rule for a
// send or a reply that may move slk's place (wireSlashCases, held by
// TestPageSlashCommandRule). The page's test stub sends the same for the
// same scene, and the page's rule gives the same answers. Write it with
//
//	tools/go.sh test ./internal/ui -run TestPageWireFixture -args -write-fixtures
//
// It fails when the one in the tree is no longer what the server sends.
func TestPageWireFixture(t *testing.T) {
	noToastTimers(t)
	w := parityApp(t, &parityOutside{})
	wait := terminalClock(w)
	s := newWireScene(t, w)

	var answers []tea.Msg
	var request string
	s.step(t, "the page asks for a conversation", "", func() {
		request, answers = s.post(t, gui.ActionOpenConversation, gui.Target{TeamID: "T1", ChannelID: "C3"}, &gui.OpenConversation{})
		w.answer(answers)
	})
	s.steps[len(s.steps)-1].Request = request
	s.step(t, "a key in the terminal switches the conversation, 1.2 s before slk lands it", "", func() {
		w.app.focusedPanel = PanelSidebar
		w.app.sidebar.SelectByID("C2")
		cmd := w.update(tea.KeyPressMsg{Code: tea.KeyEnter})
		wait(1200 * time.Millisecond)
		w.drain(cmd)
	})
	s.step(t, "slk's own change: a message from Slack", "", func() {
		w.drain(w.update(NewMessageMsg{ChannelID: "C2", Message: messages.MessageItem{TS: "1700000500.000100", UserID: "U9", UserName: "Nadia", Text: "the launch moved to Thursday"}}))
	})
	s.step(t, "slk refuses a request: the message is gone", "", func() {
		request, answers = s.post(t, gui.ActionOpenThread, gui.Target{TeamID: "T1", ChannelID: "C2", MessageTS: "404.0"}, &gui.OpenThread{})
		w.answer(answers)
	})
	s.steps[len(s.steps)-1].Request = request
	s.step(t, "a request whose switch lands later: its own update", "", func() {
		request, answers = s.post(t, gui.ActionOpenLink, gui.Target{TeamID: "T1", ChannelID: "C2", MessageTS: "1700000500.000100"}, &gui.OpenLink{URL: "https://acme.slack.com/archives/C1/p1700000000000600"})
	})
	s.steps[len(s.steps)-1].Request = request
	s.step(t, "a request whose switch lands later: the switch lands", "", func() {
		w.answer(answers)
	})
	if w.app.activeChannelID != "C1" {
		t.Errorf("the link left slk in %s, want C1", w.app.activeChannelID)
	}

	want, err := json.MarshalIndent(wireFixture{Steps: s.steps, Slash: wireSlashCases}, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	want = append(want, '\n')
	path := filepath.Join("..", "..", "tools", "pagetest", "fixture", "wire", "scene.json")
	if *writeFixtures {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, want, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	got, err := os.ReadFile(path)
	if err != nil || string(got) != string(want) {
		t.Errorf("%s is not what the server sends (err %v); write it again with -write-fixtures", path, err)
	}
}
