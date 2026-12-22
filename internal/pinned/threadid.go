package pinned

import "regexp"

// A thread's id (docs/fork.md, "A thread with no Slack thread") is its
// Key, in one of two forms that never meet. A thread made by pinning a
// Slack thread is named by that thread, Channel and Thread (the root's
// timestamp). A thread made with no Slack thread has no Channel, and
// its Thread is an id slk makes: "t-" and twelve lower-case letters and
// digits. That id is no Slack timestamp, holds no slash (the page and
// the claude host join a key's parts with one), and makes a worktree
// name.

var threadID = regexp.MustCompile(`^t-[a-z0-9]{12}$`)

// IsThreadID says s is the id of a thread made with no Slack thread.
func IsThreadID(s string) bool { return threadID.MatchString(s) }

// HasSlack says k names a Slack thread: slk may read it from Slack,
// track it and ask the judge and the titler about it. A thread with
// none has only what slk keeps of it.
func (k Key) HasSlack() bool { return k.Channel != "" }
