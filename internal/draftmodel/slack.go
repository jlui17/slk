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

import "github.com/gammons/slk/internal/core"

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
// the same conversation.
type Draft struct {
	ID   int
	Text string
}

// Slack is one account: the draft each conversation has, and the
// messages sent.
type Slack struct {
	Drafts   map[core.DraftKey]Draft
	Messages []Message
	lastID   int
}

func New() *Slack { return &Slack{Drafts: map[core.DraftKey]Draft{}} }

// Device is one slk's draft engines: for each conversation, the draft
// at Slack it knows of, because it listed it or saved it. What it knows
// can be stale: another device may have sent or deleted that draft, and
// made a new one.
type Device struct {
	Knows map[core.DraftKey]int
}

func NewDevice() *Device { return &Device{Knows: map[core.DraftKey]int{}} }

// knowsIt reports whether d knows the draft key has now.
func (s *Slack) knowsIt(d *Device, key core.DraftKey) bool {
	id, knows := d.Knows[key]
	cur, exists := s.Drafts[key]
	return knows && exists && id == cur.ID
}

// Saved is what the caller of Save is told.
type Saved int

const (
	SaveWorked   Saved = iota
	SaveFailed         // an error: the caller tries again later
	SaveHandsOff       // core.ErrDraftHandsOff: the conversation has a draft slk will not write over
)

// Save is DraftService.Save with text that is not empty.
func (s *Slack) Save(d *Device, key core.DraftKey, text string, how Outcome) Saved {
	cur, exists := s.Drafts[key]
	_, knows := d.Knows[key]
	switch {
	case knows && !s.knowsIt(d, key):
		// The draft it knew is gone: the engine forgets it and makes a
		// new one, and when another device made one first it gives up.
		delete(d.Knows, key)
		if exists {
			return SaveHandsOff
		}
	case !knows && exists:
		// Slack says the conversation has a draft: the engine lists the
		// drafts and writes over that one.
		s.List(d, key.TeamID)
	}
	if how == Refused {
		return SaveFailed
	}
	if !exists {
		s.lastID++
		cur.ID = s.lastID
	}
	cur.Text = text
	s.Drafts[key] = cur
	if how == TookThenError {
		// A new draft's id comes with the answer: without it the engine
		// does not know the draft it made.
		return SaveFailed
	}
	d.Knows[key] = cur.ID
	return SaveWorked
}

// Discard is DraftService.Discard. It deletes only the draft the device
// knows of.
func (s *Slack) Discard(d *Device, key core.DraftKey, how Outcome) (ok bool) {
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
func (s *Slack) Send(d *Device, key core.DraftKey, text string, how Outcome) (ok bool) {
	if how == Refused {
		return false
	}
	s.Messages = append(s.Messages, Message{Key: key, Text: text})
	if s.knowsIt(d, key) {
		delete(s.Drafts, key)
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
			d.Knows[key] = draft.ID
			keys = append(keys, key)
		}
	}
	return keys
}
