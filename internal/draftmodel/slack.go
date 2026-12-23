// Package draftmodel is Slack's side of one account's drafts and
// messages as plain Go maps: what a save, a discard, a send and a list
// that go through cmd/slk's draft engine leave at Slack, and which
// drafts the engine that made the call then knows of.
//
// Two tests keep it true and use it. cmd/slk's walk
// (draftwalk_fork_test.go) runs seeded random calls of two real engines
// against a fake of Slack's drafts API and against a Slack here, and
// compares after every call. internal/ui's walk of sends and drafts
// (sendwalk_fork_test.go) uses a Slack here as the Slack its real App
// talks to, so what that walk holds of the App rests on rules the real
// engine is held to. Only tests import it.
package draftmodel

import (
	"slices"

	"github.com/gammons/slk/internal/core"
)

// Outcome is how Slack answers the one call of an operation that would
// change something there.
type Outcome int

const (
	Took          Outcome = iota // Slack takes it and says so
	Refused                      // Slack does not take it, and the caller gets an error
	TookThenError                // Slack takes it, and the caller gets an error
)

func (o Outcome) String() string {
	return [...]string{"takes it", "refuses it", "takes it and answers with an error"}[o]
}

// Message is one message Slack took.
type Message struct {
	Key  core.DraftKey // the conversation, and the thread for a reply
	Text string
}

// Draft is one draft at Slack. Its ID tells it from a later draft of
// the same conversation, and its Rev counts the saves Slack took of it:
// a device that holds an older Rev does not have its present text.
type Draft struct {
	ID   int
	Text string
	Rev  int
}

// Slack is one account: the draft each conversation has, and the
// messages sent.
type Slack struct {
	Drafts   map[core.DraftKey]Draft
	Messages []Message
	// sent is the drafts a message marked sent, by ID: Slack tells a
	// write to one of them from a write to a draft that was deleted.
	sent   map[int]bool
	lastID int
	// SentBesideDraft is the messages sent from a device that held an
	// older text of its conversation's draft than Slack did, because
	// another device had saved it since: the draft stayed, with all it
	// held, and so holds what the message said beside what it did not.
	SentBesideDraft []Message
}

func New() *Slack { return &Slack{Drafts: map[core.DraftKey]Draft{}, sent: map[int]bool{}} }

// Device is one slk's draft engines: for each conversation, the draft
// at Slack it knows of, because it listed it or saved it. What it knows
// can be stale: another device may have sent or deleted that draft, and
// made a new one.
type Device struct {
	Knows map[core.DraftKey]int
	// Seen is the Rev of each of those drafts when the device listed it
	// or heard Slack's answer to its own save of it.
	Seen map[core.DraftKey]int
	// Unanswered is, per conversation, the text of each save over a
	// draft Slack had whose answer never came, since the last save that
	// was answered: Slack's draft may hold one of them, at a Rev the
	// device has not seen.
	Unanswered map[core.DraftKey][]string
	// Unheard is the conversations where the device does not know
	// whether Slack's draft is one it wrote: the answer never came to a
	// save of a draft it did not know before (a new one, or one it
	// listed only to write over it). It holds the text of each save
	// that went unanswered since, which is how the device tells a draft
	// it wrote from one another device made.
	Unheard map[core.DraftKey][]string
}

func NewDevice() *Device {
	return &Device{Knows: map[core.DraftKey]int{}, Seen: map[core.DraftKey]int{}, Unanswered: map[core.DraftKey][]string{}, Unheard: map[core.DraftKey][]string{}}
}

// hearUnheard runs before a discard or a send: after an unanswered
// save of key's draft, the device lists the drafts first. It then knows
// key's draft when that holds the text of such a save, and no draft
// there otherwise: a draft with other text is another device's, and the
// device neither deletes it nor marks it sent.
func (s *Slack) hearUnheard(d *Device, key core.DraftKey) {
	texts, unheard := d.Unheard[key]
	if !unheard {
		return
	}
	delete(d.Unheard, key)
	s.List(d, key.TeamID)
	if cur, exists := s.Drafts[key]; exists && !slices.Contains(texts, cur.Text) {
		delete(d.Knows, key)
	}
}

// knowsIt reports whether d knows the draft key has now.
func (s *Slack) knowsIt(d *Device, key core.DraftKey) bool {
	id, knows := d.Knows[key]
	cur, exists := s.Drafts[key]
	return knows && exists && id == cur.ID
}

// Saved is what the caller of Save is told.
type Saved int

const (
	SaveWorked    Saved = iota
	SaveFailed          // an error: the caller tries again later
	SaveHandsOff        // core.ErrDraftHandsOff: the conversation has a draft slk will not write over. Nothing here answers it: no draft of this Slack is one slk may not write
	SaveWroteOver       // it worked, over a draft another device made (DraftSaveResult.Replaced)
	SaveSent            // core.ErrDraftSent: the draft the device knew was sent from another device, and nothing is saved
)

func (v Saved) String() string {
	return [...]string{"worked", "failed", "hands off", "worked, over another device's draft", "the draft was sent"}[v]
}

// Save is DraftService.Save with text that is not empty.
func (s *Slack) Save(d *Device, key core.DraftKey, text string, how Outcome) Saved {
	if id, knows := d.Knows[key]; knows && s.sent[id] {
		// Slack refuses the write to a draft that was sent, whatever how
		// says of a call that would change something: the engine forgets
		// the draft, and makes none.
		delete(d.Knows, key)
		return SaveSent
	}
	cur, exists := s.Drafts[key]
	wroteOver := false
	if _, open := d.Unheard[key]; how == Took {
		delete(d.Unheard, key)
	} else if open || !s.knowsIt(d, key) {
		d.Unheard[key] = append(d.Unheard[key], text)
	}
	switch {
	case exists && !s.knowsIt(d, key):
		// Slack has a draft of the conversation that the engine does not
		// know: it never knew one, or the one it knew is gone and another
		// device made this one since. Slack refuses a second draft, so
		// the engine lists the drafts and writes over that one.
		s.List(d, key.TeamID)
		wroteOver = true
	case !exists:
		// The draft it knew, if any, is gone: the engine forgets it and
		// makes a new one.
		delete(d.Knows, key)
	}
	switch {
	case how == Took:
		delete(d.Unanswered, key)
	case exists && !slices.Contains(d.Unanswered[key], text):
		d.Unanswered[key] = append(d.Unanswered[key], text)
	}
	if how == Refused {
		return SaveFailed
	}
	if !exists {
		s.lastID++
		cur.ID = s.lastID
	}
	cur.Text = text
	cur.Rev++
	s.Drafts[key] = cur
	if how == TookThenError {
		return SaveFailed // of a new draft: the engine does not know the draft it made
	}
	d.Knows[key], d.Seen[key] = cur.ID, cur.Rev
	if wroteOver {
		return SaveWroteOver
	}
	return SaveWorked
}

// Discard is DraftService.Discard. It deletes only the draft the device
// knows of, which after an unanswered save it lists the drafts to learn.
func (s *Slack) Discard(d *Device, key core.DraftKey, how Outcome) (ok bool) {
	s.hearUnheard(d, key)
	if _, knows := d.Knows[key]; !knows {
		return true
	}
	if !s.knowsIt(d, key) {
		delete(d.Knows, key) // gone already: the engine forgets it
		return true
	}
	if how == Refused {
		return false
	}
	delete(s.Drafts, key)
	if how == TookThenError {
		return false // the engine still believes the draft is there
	}
	delete(d.Knows, key)
	return true
}

// Send is a message sent through sendWithDraft. The draft the device
// knows of is marked sent with the message; one it does not know stays.
// After an unanswered save it lists the drafts first, to know.
//
// A draft the device knows at an older Rev than Slack's changed under
// it. Slack refuses to mark it sent, and the message goes out without
// it. When another device made the change the draft stays, with what
// that device typed (SentBesideDraft). When the change was a save of
// the device's own whose answer never came, the device lists the drafts
// and deletes the draft: it holds text of the box the message came
// from. With the message's answer lost the device does neither. The
// device forgets a draft that changed under it whatever becomes of the
// message: it is another device's from then on.
func (s *Slack) Send(d *Device, key core.DraftKey, text string, how Outcome) (ok bool) {
	s.hearUnheard(d, key)
	cur, knows := s.Drafts[key], s.knowsIt(d, key)
	changed := knows && d.Seen[key] != cur.Rev
	if changed {
		delete(d.Knows, key)
	}
	if how == Refused {
		return false
	}
	s.Messages = append(s.Messages, Message{Key: key, Text: text})
	switch {
	case !knows:
	case !changed:
		s.sent[cur.ID] = true
		delete(s.Drafts, key)
	case how == TookThenError:
	default:
		texts := d.Unanswered[key]
		delete(d.Unanswered, key)
		if len(texts) > 0 {
			s.List(d, key.TeamID)
		}
		if slices.Contains(texts, cur.Text) {
			delete(s.Drafts, key)
		} else {
			s.SentBesideDraft = append(s.SentBesideDraft, Message{Key: key, Text: text})
		}
	}
	if how == TookThenError {
		return false // the engine still believes what it believed
	}
	delete(d.Knows, key)
	return true
}

// List is DraftService.Load that Slack answered: the device knows
// exactly the drafts of team that Slack has.
func (s *Slack) List(d *Device, team string) (keys []core.DraftKey) {
	for key := range d.Knows {
		if key.TeamID == team {
			delete(d.Knows, key)
		}
	}
	for key, draft := range s.Drafts {
		if key.TeamID == team {
			d.Knows[key], d.Seen[key] = draft.ID, draft.Rev
			keys = append(keys, key)
		}
	}
	return keys
}
