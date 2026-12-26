package gui

import (
	"maps"
	"runtime/debug"
	"sync"
	"time"

	"github.com/gammons/slk/internal/debuglog"
)

// Store holds the page as named parts (the thread, its header, the box's
// state, the actions' outcomes), each rendered from what slk last gave it
// and versioned on its own, so the page fetches only the parts that
// changed. It tells listeners when any part changed, and counts the pages
// reading it (open event streams), so a feeder can skip rendering for
// nobody.
type Store struct {
	mu      sync.Mutex
	parts   map[string]part
	changed chan struct{}
	readers int
	emptied uint64          // pages leave dropped, so a Set keeps none rendered meanwhile
	joined  chan<- struct{} // see NotifyReaders
	emoji   *emojiIndex     // what the emoji picker searches (emoji.go)
	// emojiLast is the images the last emoji search showed: the emoji
	// part serves them and the next search's (showEmojiImages).
	emojiLast map[string]imageRef
	finder    finderState // what the page's Jump and search work from (jump.go, search.go)
	// complete is what each box's completion lists search, by box, and
	// completeLast the images the last search showed (complete.go).
	complete     map[string]*completeIndex
	completeLast map[string]imageRef
	completeGen  uint64
	saved        savedFiles // the thread files slk saved for the page (commands.go)
	filterList   List       // the list rendered last, which its filter searches (listfilter.go)
	// jumpPins is the pinned part rendered last, whose rows Jump lists
	// (jumppinned.go).
	jumpPins PinnedSidebar
	// sessionTexts is the HTML of the session part's texts as it was drawn
	// last (sessiontexts.go). Only SetSessionPanel touches it.
	sessionTexts sessionTexts
	// fed is closed while the parts hold what the feeder fed: leave
	// opens a new one as it empties them, and Fed closes it.
	fed chan struct{}
	// version counts the commits (commits.go), place is slk's place
	// counter as of the last, batched says keep waits for Commit, pending
	// is what keep holds for it, and log the last commitsKept commits
	// while a page reads.
	version uint64
	place   uint64
	batched bool
	pending map[string]rendered
	log     []Commit
	// now is the clock terminal commits' ages are reckoned on, nil for
	// time.Now (SetNowFunc).
	now func() time.Time
}

// part is one part of the page as the page fetches it, and the images it
// shows by the id the page asks for them under.
type part struct {
	html    string
	images  map[string]imageRef
	version uint64 // up by one with every change to this part
	set     uint64 // the version of the commit that set it
}

// rendered is a part's new HTML, before the store compares it with the
// HTML it holds.
type rendered struct {
	name   string
	html   string
	images map[string]imageRef
}

// NewStore returns a Store with no parts: nothing shows until the first
// Set.
func NewStore() *Store {
	fed := make(chan struct{})
	close(fed)
	return &Store{parts: map[string]part{}, changed: make(chan struct{}), fed: fed}
}

// render runs a part's renderer and returns what it rendered, or, if it
// panicked, a line saying what could not be drawn. The Set methods are
// the only calls from the terminal interface into the page's rendering,
// on slk's UI goroutine, and the page is an extra view: a panic in
// rendering must not take slk down.
func (s *Store) render(name, what string, draw func() (string, map[string]imageRef)) (r rendered) {
	defer func() {
		if p := recover(); p != nil {
			debuglog.Notify("thread page: render %s: %v\n%s", name, p, debug.Stack())
			r = rendered{name: name, html: `<p class="empty">slk could not draw ` + what + `. The next change to it draws it again.</p>`}
		}
	}()
	html, images := draw()
	return rendered{name: name, html: html, images: images}
}

// since is the count of times the last reader left, for keep.
func (s *Store) since() uint64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.emptied
}

// keep holds each rendered part that differs from the one held for the
// next commit, and commits it at once unless the store is batched
// (Batch). With no page reading, or the last reader gone since emptied
// was read (during the render), it keeps nothing: the reader that joins
// next has the feeder Set again.
func (s *Store) keep(emptied uint64, rs ...rendered) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.emptied != emptied || s.readers == 0 {
		return
	}
	for _, r := range rs {
		if html, ok := s.held(r.name); ok && html == r.html {
			continue
		}
		if s.pending == nil {
			s.pending = map[string]rendered{}
		}
		s.pending[r.name] = r
	}
	if !s.batched {
		s.commit("", time.Time{}, s.place, s.place)
	}
}

// Part is a part's HTML and its version; ok is false for a part never
// set.
func (s *Store) Part(name string) (html string, version uint64, ok bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	p, ok := s.parts[name]
	return p.html, p.version, ok
}

// Versions is every part's version, by name.
func (s *Store) Versions() map[string]uint64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make(map[string]uint64, len(s.parts))
	for name, p := range s.parts {
		out[name] = p.version
	}
	return out
}

// Changed is closed by the next commit.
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
// feed every part. A buffer of one is enough: one signal still waiting
// covers any number of readers.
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

// leave empties every part with the last reader: the feeder skips Set
// while no page reads, so the parts held would go stale, and the next
// page to connect would show them until the feeder caught up.
func (s *Store) leave() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.readers--
	if s.readers == 0 {
		for name, p := range s.parts {
			s.parts[name] = part{version: p.version + 1}
		}
		s.emptied++
		// A page that kept a version from before reads every part again
		// (Commits): the log ends here, and the version moves past it.
		s.version++
		s.log, s.pending = nil, nil
		s.emoji, s.emojiLast = nil, nil // a page that comes back asks for the list again
		s.finder = finderState{}
		s.complete, s.completeLast = nil, nil
		select {
		case <-s.fed:
			s.fed = make(chan struct{})
		default: // emptied before, not fed since
		}
	}
}

// Fed says the feeder fed every part for the page that joined, so the
// page's event stream can tell it the versions (Server.events).
func (s *Store) Fed() {
	s.mu.Lock()
	defer s.mu.Unlock()
	select {
	case <-s.fed:
	default:
		close(s.fed)
	}
}

// fedCh is closed once the parts hold what the feeder fed.
func (s *Store) fedCh() <-chan struct{} {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.fed
}

// image is the image a part shows under id.
func (s *Store) image(id string) (imageRef, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for p := range maps.Values(s.parts) {
		if ref, ok := p.images[id]; ok {
			return ref, true
		}
	}
	return imageRef{}, false
}
