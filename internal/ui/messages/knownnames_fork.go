package messages

import (
	"slices"

	"github.com/gammons/slk/internal/usernames"
)

// WithKnownNames is msgs with each author that a row still shows by id
// given the name names holds. A row made while its author's name was
// unknown carries the id as the name (UserName == UserID) and asks for
// the name, and the answer can reach the App before the row reaches its
// pane: the fetch that made the row may still be writing the cache.
// PatchUserName names the rows a pane holds when the name arrives, so
// every way a row made elsewhere enters a pane names it here, from the
// pane's own store. msgs is copied before its first change: a caller
// may hand the same rows to another pane.
func WithKnownNames(names *usernames.Store, msgs []MessageItem) []MessageItem {
	copied := false
	for i := range msgs {
		named := WithKnownName(names, msgs[i])
		if named.UserName == msgs[i].UserName {
			continue
		}
		if !copied {
			msgs, copied = slices.Clone(msgs), true
		}
		msgs[i] = named
	}
	return msgs
}

// WithKnownName is WithKnownNames for one row.
func WithKnownName(names *usernames.Store, msg MessageItem) MessageItem {
	if msg.UserID == "" || msg.UserName != msg.UserID {
		return msg
	}
	if name, ok := names.Get(msg.UserID); ok && name != "" {
		msg.UserName = name
	}
	return msg
}
