package ui

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// pageCommits is the page's fetch of every commit after since, from the
// real server.
type pageCommits struct {
	Snapshot bool         `json:"snapshot"`
	Commits  []gui.Commit `json:"commits"`
}

func fetchCommits(t testing.TB, pageURL string, since uint64) pageCommits {
	resp, err := http.Get(fmt.Sprintf("%scommits?since=%d", pageURL, since))
	if err != nil {
		t.Error(err)
		return pageCommits{}
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	var out pageCommits
	if err := json.Unmarshal(b, &out); err != nil {
		t.Errorf("%v: %.200s", err, b)
	}
	return out
}

// commitEvents reads the page's event stream and sends each commit
// event's version on the channel it returns.
func commitEvents(t *testing.T, pageURL string) <-chan uint64 {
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
	out := make(chan uint64, 100)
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
				var e struct{ Version uint64 }
				_ = json.Unmarshal([]byte(strings.TrimPrefix(line, "data: ")), &e)
				out <- e.Version
				commit = false
			}
		}
	}()
	return out
}

// One App.Update is one commit: an update that changes many parts wakes
// the stream once, and a page fetching while slk runs it sees none of it
// or all of it.
func TestPageUpdateIsOneCommit(t *testing.T) {
	noToastTimers(t)
	w := parityApp(t, &parityOutside{})
	events := commitEvents(t, w.url)
	v := <-events // the stream's first event, the version now
	if v != w.app.threadPage.store.Version() {
		t.Fatalf("first event version %d, store at %d", v, w.app.threadPage.store.Version())
	}
	var (
		mu    sync.Mutex
		seen  [][]string
		stop  = make(chan struct{})
		ended = make(chan struct{})
	)
	go func() { // a page fetching as fast as it can while slk updates
		defer close(ended)
		for {
			select {
			case <-stop:
				return
			default:
			}
			got := fetchCommits(t, w.url, v)
			mu.Lock()
			for _, c := range got.Commits {
				seen = append(seen, slices.Sorted(func(yield func(string) bool) {
					for name := range c.Parts {
						if !yield(name) {
							return
						}
					}
				}))
			}
			mu.Unlock()
		}
	}()
	_, answers := w.postUnanswered(gui.ActionOpenConversation, gui.Target{TeamID: "T1", ChannelID: "C3"}, &gui.OpenConversation{})
	time.Sleep(50 * time.Millisecond)
	close(stop)
	<-ended
	got := fetchCommits(t, w.url, v)
	if len(got.Commits) != 1 {
		t.Fatalf("the switch's own update made %d commits", len(got.Commits))
	}
	c := got.Commits[0]
	if len(c.Parts) < 5 || c.By != "p1" {
		t.Errorf("the switch's commit by %q changed %d parts, want p1 and at least 5", c.By, len(c.Parts))
	}
	select {
	case e := <-events:
		if e != c.Version {
			t.Errorf("event version %d, want %d", e, c.Version)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("no event for the commit")
	}
	select {
	case e := <-events:
		t.Errorf("a second event, version %d, for one update", e)
	case <-time.After(100 * time.Millisecond):
	}
	whole := len(c.Parts)
	mu.Lock()
	for _, parts := range seen {
		if len(parts) != whole {
			t.Errorf("a fetch during the update saw %v, %d of its %d parts", parts, len(parts), whole)
		}
	}
	mu.Unlock()
	w.answer(answers)
	if got := fetchCommits(t, w.url, c.Version); len(got.Commits) == 0 || got.Commits[0].By != "p1" {
		t.Errorf("the messages landing for the switch: %+v, want a commit by p1", got.Commits)
	}
}

// A commit names who made the update: the page's request, also in the
// updates its commands' answers make; the terminal, for its own key or
// click; no one for anything else. slk's place counter moves only in the
// commit that moved the place, whoever made it.
func TestPageCommitNamesItsAuthor(t *testing.T) {
	noToastTimers(t)
	w := parityApp(t, &parityOutside{})
	store := w.app.threadPage.store
	step := func(name string, do func()) gui.Commit {
		t.Helper()
		v := store.Version()
		do()
		got := fetchCommits(t, w.url, v)
		if len(got.Commits) == 0 {
			t.Fatalf("%s: no commit", name)
		}
		return got.Commits[len(got.Commits)-1]
	}
	c := step("a message from Slack", func() {
		w.drain(w.update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "99.0", UserID: "U9", UserName: "Nadia", Text: "anyone?"}}))
	})
	if c.By != "" {
		t.Errorf("a message from Slack: by %q, want none", c.By)
	}
	before := c.Place.N
	c = step("the page opens a thread", func() {
		w.act(gui.ActionOpenThread, onChannelOf("6.0"), &gui.OpenThread{})
	})
	if c.By != "p1" || c.Before.N != before || c.Place.N != before+1 {
		t.Errorf("the page's open: by %q place %d to %d, want p1 and %d to %d", c.By, c.Before.N, c.Place.N, before, before+1)
	}
	before = c.Place.N
	c = step("the terminal closes it", func() {
		w.app.focusedPanel = PanelThread
		w.key(keyPress('q'))
	})
	if c.By != "terminal" || c.Before.N != before || c.Place.N != before+1 {
		t.Errorf("the terminal's q: by %q place %d to %d, want terminal and %d to %d", c.By, c.Before.N, c.Place.N, before, before+1)
	}
	before = c.Place.N
	c = step("a link that switches a step later", func() {
		w.act(gui.ActionOpenLink, onChannelOf("6.0"), &gui.OpenLink{URL: parityLaunchLink})
	})
	if c.By != "p2" || c.Place.N <= before+1 {
		t.Errorf("the link: last commit by %q at place %d, want p2 past %d (its own update sets up the move, the switch makes it)", c.By, c.Place.N, before+1)
	}
	var moved []string
	for _, s := range w.steps {
		if s.moved {
			moved = append(moved, s.msg+" by "+s.by)
		}
	}
	// The link's own update sets up its move (pendingLinkNav, part of
	// slk's place), so the counter moves there under p2; the switch and
	// the end of the link's navigation move it again, under p2.
	want := []string{"ui.threadPageActionMsg by p1", "tea.KeyPressMsg by terminal", "ui.threadPageActionMsg by p2", "caused ui.pageSwitchMsg by p2"}
	if len(moved) < len(want) || !slices.Equal(moved[:len(want)], want) {
		t.Errorf("the place moved in %q, want %q first", moved, want)
	}
	for _, m := range moved[min(len(want), len(moved)):] {
		if !strings.HasSuffix(m, " by p2") {
			t.Errorf("after the link's switch the place moved in %s, want only p2's", m)
		}
	}
}
