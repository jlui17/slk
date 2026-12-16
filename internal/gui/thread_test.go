package gui

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
	"github.com/slack-go/slack"
)

func testThread() Thread {
	return Thread{
		ChannelID: "C1",
		ThreadTS:  "1.0",
		Parent:    core.MessageItem{TS: "1.0", UserName: "Nadia", Text: "the total is wrong"},
		Replies: []core.MessageItem{
			{TS: "2.0", UserName: "Owen", Text: "looking"},
			{TS: "3.0", UserName: "Claude", Text: "fixed"},
		},
		UserNames:    map[string]string{"U1": "Nadia"},
		ChannelNames: map[string]string{"C1": "checkout-web"},
	}
}

// threadPart is the messages part's HTML and version.
func threadPart(s *Store) (string, uint64) {
	html, version, _ := s.Part(partThread)
	return html, version
}

func changedNow(ch <-chan struct{}) bool {
	select {
	case <-ch:
		return true
	default:
		return false
	}
}

func TestStoreTellsListenersOnlyWhenTheContentChanges(t *testing.T) {
	cases := []struct {
		name   string
		change func(*Thread)
		notify bool
	}{
		{"same thread again (a cursor move)", func(*Thread) {}, false},
		{"new reply", func(th *Thread) {
			th.Replies = append(th.Replies, core.MessageItem{TS: "4.0", UserName: "Owen", Text: "thanks"})
		}, true},
		{"edit", func(th *Thread) {
			th.Replies[0].Text, th.Replies[0].IsEdited = "looking now", true
		}, true},
		{"delete", func(th *Thread) { th.Replies = th.Replies[:1] }, true},
		{"reaction", func(th *Thread) {
			th.Replies[1].Reactions = []core.ReactionItem{{Emoji: "tada", Count: 1}}
		}, true},
		{"another thread", func(th *Thread) { th.ThreadTS = "9.0" }, true},
		{"thread closed", func(th *Thread) { *th = Thread{} }, true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			s := NewStore()
			s.join()
			s.SetThread(testThread())
			_, before := threadPart(s)
			changed := s.Changed()
			next := testThread()
			c.change(&next)
			s.SetThread(next)
			_, after := threadPart(s)
			if got := changedNow(changed); got != c.notify {
				t.Errorf("listener woken = %v, want %v", got, c.notify)
			}
			want := before
			if c.notify {
				want++
			}
			if after != want {
				t.Errorf("version %d -> %d, want %d", before, after, want)
			}
		})
	}
}

// A new store's page is empty until the first Set, which may say that
// no thread is open.
func TestStoreStartsEmpty(t *testing.T) {
	s := NewStore()
	s.join()
	html, version := threadPart(s)
	if version != 0 || html != "" {
		t.Fatalf("new store: version %d, html %q", version, html)
	}
	changed := s.Changed()
	s.SetThread(Thread{})
	if html, _ := threadPart(s); !changedNow(changed) || !strings.Contains(html, "No thread is open") {
		t.Errorf("setting no thread: woken %v, page %q", changedNow(changed), html)
	}
}

// A panic while rendering shows an error on the page and returns: Set
// runs on slk's UI goroutine, and the page is an extra view.
func TestStoreSurvivesARenderPanic(t *testing.T) {
	s := NewStore()
	s.join()
	th := testThread()
	th.Replies[0].Text = "hi \x007\x00"
	s.SetThread(th)
	if html, _ := threadPart(s); !strings.Contains(html, "hi 7") {
		t.Errorf("NUL text: %s", html)
	}
	th.Replies[0].Blocks = []blocks.Block{blocks.RichTextBlock{Elements: []slack.RichTextElement{(*slack.RichTextSection)(nil)}}}
	s.SetThread(th)
	if html, _ := threadPart(s); !strings.Contains(html, "slk could not draw this thread") {
		t.Errorf("after a render panic: %s", html)
	}
}

// When the last page stops reading, the store lets go of what it showed,
// so the next page to connect shows nothing until the feeder renders the
// thread as it is then, never a thread from before.
func TestStoreDropsThePageWhenTheLastReaderLeaves(t *testing.T) {
	s := NewStore()
	s.join()
	s.SetThread(testThread())
	s.join()
	s.leave()
	if html, _ := threadPart(s); !strings.Contains(html, "the total is wrong") {
		t.Fatalf("a reader still reads, and the page is gone: %q", html)
	}
	_, before := threadPart(s)
	s.leave()
	html, after := threadPart(s)
	if html != "" || after <= before {
		t.Errorf("after the last reader left: version %d -> %d, page %q; want an empty page at a new version", before, after, html)
	}
	if _, ok := s.image("F1-720"); ok {
		t.Error("the dropped page still serves an image")
	}
}

// leavesWhileDrawn is a rich text element whose drawing has the store's
// last reader leave, as a browser closing during Set's render would.
type leavesWhileDrawn struct{ s *Store }

func (e leavesWhileDrawn) RichTextElementType() slack.RichTextElementType {
	e.s.leave()
	return "leaves"
}

// A page the last reader left while Set rendered it is not kept: the
// next reader would see it before the feeder caught up.
func TestStoreKeepsNoPageRenderedAsTheLastReaderLeft(t *testing.T) {
	s := NewStore()
	s.join()
	th := testThread()
	th.Parent.Blocks = []blocks.Block{blocks.RichTextBlock{Elements: []slack.RichTextElement{leavesWhileDrawn{s}}}}
	s.SetThread(th)
	if html, _ := threadPart(s); html != "" {
		t.Errorf("the store kept a page nobody read: %.80q", html)
	}
}

// A Set that comes after the last reader left keeps nothing: the reader
// left between the feeder's look at Reading and the Set.
func TestStoreKeepsNoPageWithNoReader(t *testing.T) {
	s := NewStore()
	s.join()
	s.leave()
	s.SetThread(testThread())
	if html, _ := threadPart(s); html != "" {
		t.Errorf("the store kept a page with no reader: %.80q", html)
	}
}

// Each part keeps its own version: a change to one leaves the others as
// they were, so the page fetches only what changed.
func TestStorePartsChangeApart(t *testing.T) {
	s := NewStore()
	s.join()
	s.SetThread(testThread())
	s.SetBox(Box{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", Channel: "checkout-web"})
	before := s.Versions()
	s.SetBox(Box{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", Channel: "checkout-web", Draft: "half"})
	after := s.Versions()
	if after[partBox] != before[partBox]+1 || after[partThread] != before[partThread] || after[partHead] != before[partHead] {
		t.Errorf("a new draft: versions %v -> %v; want only the box's to move", before, after)
	}
	th := testThread()
	th.Replies[0].Text = "looking now"
	s.SetThread(th)
	if now := s.Versions(); now[partThread] != after[partThread]+1 || now[partHead] != after[partHead] || now[partBox] != after[partBox] {
		t.Errorf("an edit: versions %v -> %v; want only the messages' to move", after, now)
	}
}

// When the last reader leaves, every part empties under a new version,
// so a page that connects next fetches each and shows nothing from
// before.
func TestStoreEmptiesEveryPartWhenTheLastReaderLeaves(t *testing.T) {
	s := NewStore()
	s.join()
	s.SetThread(testThread())
	s.SetBox(Box{ChannelID: "C1", ThreadTS: "1.0"})
	before := s.Versions()
	s.leave()
	for name, v := range s.Versions() {
		if html, _, _ := s.Part(name); html != "" || v != before[name]+1 {
			t.Errorf("%s after the last reader left: version %d -> %d, %q", name, before[name], v, html)
		}
	}
}
