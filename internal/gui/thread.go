// Package gui serves the thread page: one Slack thread as a web page of
// slk's own that follows whatever feeds its Store, and that can reply to
// the thread through the actions its Server takes. It knows nothing of
// the terminal interface, so a program without one can feed the same
// Store.
package gui

import (
	"time"

	"github.com/gammons/slk/internal/core"
	imgpkg "github.com/gammons/slk/internal/image"
)

// Thread is one Slack thread as the page shows it. The zero Thread means
// no thread is open.
type Thread struct {
	TeamID    string
	ChannelID string
	ThreadTS  string
	// ChannelType is the kind of the thread's conversation ("channel",
	// "private", "dm", "group_dm" or "app"), for how the header names
	// it.
	ChannelType string
	Parent      core.MessageItem
	Replies     []core.MessageItem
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
	// SelfID is the reader's user ID: their own messages are marked, for
	// the actions that apply only to them.
	SelfID string
	// SelfName is the reader's name as slk puts it on a message of
	// theirs: the page draws it over one it shows before slk has a
	// message for it (render.go, ownNext).
	SelfName string
	// Images is slk's image_loading policy: an image it holds back is
	// drawn as a line that asks to load it (filesrender.go). Nil loads
	// every image.
	Images *imgpkg.LoadPolicy
	// Statuses is what slk draws after an author's name, by user ID
	// (status.go).
	Statuses map[string]PersonStatus
	// Folds is the reader's rules of Folded messages, by which a
	// matched message's row is marked (foldrules.go). The zero value
	// marks none.
	Folds Folds
}

// The parts SetThread renders: the column's header, and the messages.
const (
	partHead   = "head"
	partThread = "thread"
)

// SetThread renders t into the header and messages parts and keeps each
// that differs from the one held. It reads t only during the call, so the
// caller may go on changing t's maps and messages.
func (s *Store) SetThread(t Thread) {
	emptied := s.since()
	head := s.render(partHead, "the header", func() (string, map[string]imageRef) { return renderHead(t), nil })
	msgs := s.render(partThread, "this thread", func() (string, map[string]imageRef) { return renderThread(t) })
	s.keep(emptied, head, msgs)
}
