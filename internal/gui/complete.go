package gui

import (
	"encoding/json"
	"fmt"
	"maps"
	"net/http"
	"slices"
)

// ActionCompleteList asks slk for what a box's completion lists search:
// the page sends it each time a list opens in a box (@, # or : typed, or
// a box button), and slk answers by feeding the complete part, as the
// terminal works out its @ list again each time @ opens it. The action's
// thread says which box: a thread's, or with none the channel's. It has
// no fields of its own.
const ActionCompleteList = "complete-list"

// The completion lists.
const (
	CompleteMention = "mention" // @: people and groups
	CompleteChannel = "channel" // #: channels
	CompleteEmoji   = "emoji"   // :: emoji
	CompleteCommand = "command" // / at the start of an empty box: slash commands
)

// What a box's text is drawn from (richview.js), searched as the lists
// are: the page asks about a word of the text, and each row's Name is a
// name slk knows that the word may start.
const (
	CompleteMentionNames = "mention-names" // the names a send turns into a mention after @
	CompleteChannelNames = "channel-names" // the same after #
	CompleteEmojiNames   = "emoji-names"   // the word itself, when it names one of the workspace's own emoji
)

// Candidate is one row a completion list offers, as slk's own list
// ranks it.
type Candidate struct {
	// Name is what the row shows, and Detail the grey words after it.
	Name   string
	Detail string
	// Insert is what picking the row puts in the box in place of what
	// was typed from the trigger on: the form slk's own list inserts.
	Insert string
	// Glyph is the row's mark: "@" for a group or @here, "#" or
	// "private" for a channel, "" for none. Emoji, for an emoji row, is
	// its name, which the page draws as a reaction is drawn.
	Glyph string
	Emoji string
}

// Completer ranks one box's candidates for a list (CompleteMention,
// CompleteChannel or CompleteEmoji) and what was typed after its
// trigger. It runs on the server's goroutines, so it must search what it
// was made with and touch nothing of slk's that slk goes on changing.
type Completer func(list, q string) []Candidate

// partComplete is the completion lists' part. The page shows nothing of
// it: a new version says slk fed what a box's lists search, and its
// images are the ones a search showed.
const partComplete = "complete"

// completeIndex is what a box's lists search, with the emoji map its
// emoji rows are drawn from.
type completeIndex struct {
	find    Completer
	customs map[string]string
}

// SetCompleter makes find what box's lists search ("thread" or
// "channel") and moves the complete part, so a page that waits on it
// searches. customs is the workspace's custom emoji, to draw emoji rows
// with: slk publishes a new map for every change and never changes one
// it published.
func (s *Store) SetCompleter(box string, find Completer, customs map[string]string) {
	emptied := s.since()
	s.mu.Lock()
	if s.emptied == emptied && s.readers > 0 {
		if s.complete == nil {
			s.complete = map[string]*completeIndex{}
		}
		s.complete[box] = &completeIndex{find: find, customs: customs}
	}
	s.completeGen++
	gen := s.completeGen
	s.mu.Unlock()
	s.keep(emptied, rendered{name: partComplete, html: fmt.Sprintf(`<i data-box="%s" data-gen="%d"></i>`, esc(box), gen), images: map[string]imageRef{}})
}

// Completion is one row of a search's answer, as the page draws it. HTML
// draws an emoji row's emoji.
type Completion struct {
	Name   string `json:"name"`
	Detail string `json:"detail"`
	Insert string `json:"insert"`
	Glyph  string `json:"glyph"`
	HTML   string `json:"html,omitempty"`
}

var completeLists = []string{CompleteMention, CompleteChannel, CompleteEmoji, CompleteCommand, CompleteMentionNames, CompleteChannelNames, CompleteEmojiNames}

// completeSearch answers a list's search, ?box=&list=&q=, as JSON, from
// what slk last fed for the box; 404 while there is none, until the
// page's complete-list action has slk feed it.
func (s *Server) completeSearch(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	list := q.Get("list")
	idx := s.store.completeIndex(q.Get("box"))
	if idx == nil || !slices.Contains(completeLists, list) {
		http.NotFound(w, r)
		return
	}
	images := map[string]imageRef{}
	rd := &renderer{t: Thread{EmojiCustoms: idx.customs}, images: images}
	found := idx.find(list, q.Get("q"))
	out := make([]Completion, len(found))
	for i, c := range found {
		out[i] = Completion{Name: c.Name, Detail: c.Detail, Insert: c.Insert, Glyph: c.Glyph}
		if c.Emoji != "" {
			out[i].HTML = rd.emoji(c.Emoji)
		}
	}
	s.store.showCompleteImages(images)
	body, _ := json.Marshal(out)
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(body)
}

// completeIndex is what box's lists search, or nil when slk has fed
// nothing for it since the last reader left.
func (s *Store) completeIndex(box string) *completeIndex {
	s.mu.Lock()
	defer s.mu.Unlock()
	if p, ok := s.parts[partComplete]; !ok || p.html == "" {
		return nil
	}
	return s.complete[box]
}

// showCompleteImages lets the page load the images a search showed,
// through img/<id>, while the complete part stands: this search's and
// the one before's, since two searches typed fast may be answered out of
// order (showEmojiImages does the same for the emoji picker).
func (s *Store) showCompleteImages(images map[string]imageRef) {
	s.mu.Lock()
	defer s.mu.Unlock()
	p, ok := s.parts[partComplete]
	if !ok || p.html == "" {
		return
	}
	p.images = make(map[string]imageRef, len(s.completeLast)+len(images))
	maps.Copy(p.images, s.completeLast)
	maps.Copy(p.images, images)
	s.parts[partComplete] = p
	s.completeLast = images
}
