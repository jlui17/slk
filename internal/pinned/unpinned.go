package pinned

import "time"

// Unpinned is a thread the sidebar lists without a pin (docs/fork.md,
// "Open threads show in the sidebar"): one he opened in the thread view
// and did not pin, stored in unpinned_threads. It has a pin's key and
// nothing else a pin has: no settle, snooze, group, place, verdict or
// session.
type Unpinned struct {
	Key
	ListedAt time.Time // when it came into the list, which orders it: the newest first
	OpenedAt time.Time // when he last opened it in the thread view
}

// UnpinnedKept is how many unpinned threads the sidebar keeps: opening
// one more takes the one opened longest ago out.
//
// A thread listed without a pin has no Claude Code session: a session
// needs a pin (docs/fork.md, "A session needs a pin"), so a start or a
// continue on one pins it first, and an unpin ends its session whether
// or not the thread stays listed.
const UnpinnedKept = 5

// UnpinnedSentence is the line under the header of a thread the sidebar
// lists without a pin: SentenceOf's for a thread that is not pinned,
// with where it is and the key that closes it (q, columns.js).
func UnpinnedSentence() Sentence {
	return Sentence{
		Word: newWord(KindNotPinned, "Not pinned.", ShapePin, ToneInk, 600),
		Text: "It stays in your sidebar until you close it.",
		Key:  "q",
	}
}

// UnpinnedClose is what the Close button of an unpinned thread's row
// says it does. It takes the row out and nothing else.
const UnpinnedClose = "Close thread"

// PinnedForSession is the first line of the notice of a pin that a start
// or a continue of a Claude Code session made, on a thread that was
// listed without one.
const PinnedForSession = "Pinned for its Claude Code session"
