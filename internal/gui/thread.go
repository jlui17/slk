// Package gui serves the thread page: one Slack thread as a web page of
// slk's own, read-only, that follows whatever feeds its Store. It knows
// nothing of the terminal interface, so a program without one can feed
// the same Store.
package gui

import (
	"runtime/debug"
	"sync"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/debuglog"
)

// Thread is one Slack thread as the page shows it. The zero Thread means
// no thread is open.
type Thread struct {
	ChannelID string
	ThreadTS  string
	Parent    core.MessageItem
	Replies   []core.MessageItem
	// UserNames, ChannelNames and UserGroups (ID to handle) resolve
	// mentions by ID; EmojiCustoms is the workspace's custom emoji, name
	// to image URL or "alias:<name>".
	UserNames    map[string]string
	ChannelNames map[string]string
	UserGroups   map[string]string
	EmojiCustoms map[string]string
	// Now is the clock "Today" and "Yesterday" are relative to; its
	// location is the time zone message days are counted in, the one
	// slk formats message times in.
	Now time.Time
	// Clock24 has the time column show a 24-hour clock, as slk's
	// configured timestamp_format does.
	Clock24 bool
}

// Store holds the rendered page of the latest Thread it was given and
// tells listeners when that page changed. It also counts the pages
// reading it (open event streams), so a feeder can skip rendering for
// nobody.
type Store struct {
	mu      sync.Mutex
	page    page
	changed chan struct{}
	readers int
	emptied uint64          // pages leave dropped, so Set keeps none rendered meanwhile
	joined  chan<- struct{} // see NotifyReaders
}

type page struct {
	html    string
	images  map[string]imageRef
	version uint64
}

// NewStore returns a Store with an empty page: nothing shows until the
// first Set.
func NewStore() *Store {
	return &Store{changed: make(chan struct{})}
}

// Set renders t and, when the page comes out different from the one
// held, keeps it and wakes every Changed listener. It reads t only during
// the call, so the caller may go on changing t's maps and messages. With
// no page reading, or the last reader gone during the render, it keeps
// nothing: the reader that joins next has the feeder Set again.
func (s *Store) Set(t Thread) {
	s.mu.Lock()
	emptied := s.emptied
	s.mu.Unlock()
	html, images := renderSafely(t)
	s.mu.Lock()
	defer s.mu.Unlock()
	if html == s.page.html || s.emptied != emptied || s.readers == 0 {
		return
	}
	s.page = page{html: html, images: images, version: s.page.version + 1}
	close(s.changed)
	s.changed = make(chan struct{})
}

// renderSafely is renderThread that cannot take slk down: Set is the one
// place the terminal interface calls into the page's rendering, on its
// own goroutine, and the page is an extra view. A panic in rendering
// shows an error on the page instead.
func renderSafely(t Thread) (html string, images map[string]imageRef) {
	defer func() {
		if r := recover(); r != nil {
			debuglog.Notify("thread page: render %s/%s: %v\n%s", t.ChannelID, t.ThreadTS, r, debug.Stack())
			html, images = `<header class="top" id="head" data-title="slk"><div><span class="chan">slk</span></div></header><p id="empty" class="empty">slk could not draw this thread. The next change to it draws it again.</p>`, nil
		}
	}()
	return renderThread(t)
}

// Page is the rendered thread and its version, which goes up by one with
// every change.
func (s *Store) Page() (html string, version uint64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.page.html, s.page.version
}

// Changed is closed by the next Set that changes the page.
func (s *Store) Changed() <-chan struct{} {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.changed
}

// Reading reports whether a page is reading the store: until one is, a
// feeder need not call Set.
func (s *Store) Reading() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.readers > 0
}

// NotifyReaders has the store send on ch, without waiting, each time a
// page starts reading, so a feeder that skipped Set while nobody read can
// feed the current thread. A buffer of one is enough: one signal still
// waiting covers any number of readers.
func (s *Store) NotifyReaders(ch chan<- struct{}) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.joined = ch
}

func (s *Store) join() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.readers++
	select {
	case s.joined <- struct{}{}:
	default: // no one to tell, or a signal already waiting
	}
}

// leave drops the page with the last reader: the feeder skips Set while
// no page reads, so the page held would go stale, and the next page to
// connect would show it until the feeder caught up.
func (s *Store) leave() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.readers--
	if s.readers == 0 {
		s.page = page{version: s.page.version + 1}
		s.emptied++
	}
}

// image is the image the current page shows under id.
func (s *Store) image(id string) (imageRef, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	ref, ok := s.page.images[id]
	return ref, ok
}
