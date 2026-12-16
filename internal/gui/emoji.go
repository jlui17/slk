package gui

import (
	"encoding/json"
	"fmt"
	"maps"
	"net/http"
	"reflect"
	"sync"

	"github.com/gammons/slk/internal/emoji"
)

// ActionEmojiList asks slk for the emoji the page's picker offers. The
// page sends it each time its picker opens, and slk answers by feeding
// the emoji part, as the terminal's picker reads the user's emoji
// history each time it opens. It has no fields of its own.
const ActionEmojiList = "emoji-list"

// EmojiList is what the page's emoji picker searches.
type EmojiList struct {
	// Customs is the workspace's custom emoji, name to image URL or
	// "alias:<name>". The store keeps it and searches it on the server's
	// goroutines: slk publishes a new map for every change and never
	// changes one it published.
	Customs map[string]string
	// Used is the user's most frecent emoji, most frecent first, under
	// the names the history records.
	Used []string
}

// partEmoji is the picker's list. The page shows nothing of it: a new
// version tells the page's picker to search again, and its images are
// the ones a search showed.
const partEmoji = "emoji"

// emojiResults is how many emoji one search answers with at most. Typing
// reaches every emoji; the cap keeps a workspace with tens of thousands
// of custom emoji from sending them all for an empty search.
const emojiResults = 400

// emojiIndex is an EmojiList ready to search.
type emojiIndex struct {
	list     EmojiList
	frecency emoji.Frecency
	entries  *emojiEntries
	gen      uint64 // up by one with every SetEmoji, so the part always moves
}

// emojiEntries is every emoji of one custom emoji map, built (sorted) on
// the first search, off slk's UI goroutine, and shared by the indexes of
// that map.
type emojiEntries struct {
	customs map[string]string
	once    sync.Once
	all     []emoji.EmojiEntry
}

func (e *emojiEntries) get() []emoji.EmojiEntry {
	e.once.Do(func() { e.all = emoji.BuildEntries(e.customs) })
	return e.all
}

// SetEmoji makes l what the picker searches and moves the emoji part,
// so a page with its picker open searches again.
func (s *Store) SetEmoji(l EmojiList) {
	emptied := s.since()
	s.mu.Lock()
	idx := &emojiIndex{list: l, frecency: emoji.NewFrecency(l.Used), entries: &emojiEntries{customs: l.Customs}}
	if old := s.emoji; old != nil {
		idx.gen = old.gen + 1
		if reflect.ValueOf(old.list.Customs).Pointer() == reflect.ValueOf(l.Customs).Pointer() {
			idx.entries = old.entries
		}
	}
	if s.emptied == emptied && s.readers > 0 {
		s.emoji = idx
	}
	s.mu.Unlock()
	s.keep(emptied, rendered{name: partEmoji, html: fmt.Sprintf(`<i data-gen="%d"></i>`, idx.gen), images: map[string]imageRef{}})
}

// EmojiFound is one emoji a search found, as the picker shows it.
type EmojiFound struct {
	Name string `json:"name"` // as the picker lists it, without colons
	// React is the name a reaction with it goes under: Slack's
	// canonical short name, as the terminal's picker sends it.
	React string `json:"react"`
	// HTML draws it as a reaction on the page draws it: its character,
	// or its image through slk's server.
	HTML string `json:"html"`
}

// emojiFound is a search's answer.
type emojiFound struct {
	// Used is how many of Emoji lead because the user uses them.
	Used  int          `json:"used"`
	Emoji []EmojiFound `json:"emoji"`
}

// search finds the emoji matching q in the terminal's picker's order
// (emoji.Match, as reactionpicker filters): the user's own first, then
// the rest by name. The images it shows go into images.
func (idx *emojiIndex) search(q string, images map[string]imageRef) emojiFound {
	customs := idx.list.Customs
	found := emoji.Match(idx.entries.get(), func(e emoji.EmojiEntry) string { return e.Name }, q,
		emoji.MatchOptions{Substring: true, Limit: emojiResults, Frecency: idx.frecency, Customs: customs})
	r := &renderer{t: Thread{EmojiCustoms: customs}, images: images}
	out := emojiFound{Emoji: make([]EmojiFound, len(found))}
	for i, e := range found {
		if _, used := idx.frecency.Rank(e.Name, customs); used && out.Used == i {
			out.Used++
		}
		out.Emoji[i] = EmojiFound{Name: e.Name, React: emoji.CanonicalSlackName(e.Name, customs), HTML: r.emoji(e.Name)}
	}
	return out
}

// emojiSearch answers the picker's search for ?q= as JSON, from the
// list slk last fed; 404 while there is none, until the page's
// emoji-list action has slk feed one.
func (s *Server) emojiSearch(w http.ResponseWriter, r *http.Request) {
	idx := s.store.emojiIndex()
	if idx == nil {
		http.NotFound(w, r)
		return
	}
	images := map[string]imageRef{}
	found := idx.search(r.URL.Query().Get("q"), images)
	s.store.showEmojiImages(images)
	body, _ := json.Marshal(found)
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(body)
}

// emojiIndex is the list the picker searches, or nil when slk has fed
// none since the last reader left.
func (s *Store) emojiIndex() *emojiIndex {
	s.mu.Lock()
	defer s.mu.Unlock()
	if p, ok := s.parts[partEmoji]; !ok || p.html == "" {
		return nil
	}
	return s.emoji
}

// showEmojiImages lets the page load the images a search showed, through
// img/<id>, while the emoji part stands: this search's and the one
// before's, since two searches typed fast may be answered out of order,
// and the page shows the newest. Every search's would grow with each
// letter typed for as long as the part stands.
func (s *Store) showEmojiImages(images map[string]imageRef) {
	s.mu.Lock()
	defer s.mu.Unlock()
	p, ok := s.parts[partEmoji]
	if !ok || p.html == "" {
		return
	}
	p.images = make(map[string]imageRef, len(s.emojiLast)+len(images))
	maps.Copy(p.images, s.emojiLast)
	maps.Copy(p.images, images)
	s.parts[partEmoji] = p
	s.emojiLast = images
}
