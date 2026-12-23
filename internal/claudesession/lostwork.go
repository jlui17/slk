package claudesession

import "time"

// What a lost session ran in the background (docs/fork.md, "What a lost
// session ran in the background").
//
// The process slk lost took its background work with it as far as the
// session can tell: a new process (claude --resume) has none of the old
// one's tasks, and no output of them reaches it. The transcript says in
// its tool results that they run, so a session resumed with no word of
// it waits for output that never comes. slk therefore keeps what it saw
// running on the line where it lost the session, for the reader, and
// says the same to the session in a note after the message that resumes
// it.
//
// A background command is not always dead: Claude Code starts each in a
// session of its own and ends it when claude itself is told to end
// (SIGTERM, which the claude host sends), so one outlives a claude that
// was killed hard. The note says to check before starting one again.

// What the line of the loss adds when slk missed lines of the session
// and saw no work: it cannot say what ran. Between turns that is also
// why slk leaves the session for the reader.
const (
	workNotKnown       = " slk does not know what it ran in the background: it missed lines of the session."
	workNotKnownSoIdle = workNotKnown + " So it waits for your message."
)

// workLost moves the work the session ran in the background onto the
// line where slk lost it, at the transcript's end. A session lost
// between turns has no such line (nothing of its transcript is
// missing): it gets one when it ran work, or when slk missed lines and
// cannot say. With no work and none missed the transcript stays as it
// is. A session lost between turns with work slk saw is LostWork from
// here.
func (t *Transcript) workLost(at time.Time) {
	running, unknown := t.Work.Running(), t.Work.Unknown
	t.workTrack = workTrack{}
	if len(running) == 0 && !unknown {
		return
	}
	if !t.endsLost() {
		t.add(Item{Kind: ItemLost, Text: lostBetweenTurns, At: at})
	}
	last := &t.Items[len(t.Items)-1]
	last.Work, last.WorkUnknown = running, unknown
	switch {
	case len(running) > 0:
	case t.Lost == LostIdle:
		last.Text += workNotKnownSoIdle
	default:
		last.Text += workNotKnown
	}
	t.lostWithWork()
	t.Gen++
}

// lostWithWork makes a session lost between turns one lost with work
// running (LostWork), when the line of its loss holds work slk saw.
func (t *Transcript) lostWithWork() {
	if work, _ := t.lostWork(); t.Lost == LostIdle && len(work) > 0 {
		t.Lost = LostWork
	}
}

// lostWork is the work the line where slk lost the session holds, when
// nothing but slk's own lines came after it.
func (t *Transcript) lostWork() (work []Work, unknown bool) {
	for i := len(t.Items) - 1; i >= 0; i-- {
		switch it := t.Items[i]; it.Kind {
		case ItemInfo:
		case ItemLost:
			return it.Work, it.WorkUnknown
		default:
			return nil, false
		}
	}
	return nil, false
}

// maxNoteWhat bounds one task's name in the note.
const maxNoteWhat = 200

// RestartNote is what slk adds to the message that resumes a lost
// session, "" for a session that is not lost: that another process runs
// it now, that the work the old one ran in the background cannot be
// reached, and what slk saw running.
func (t *Transcript) RestartNote() string {
	if t.Lost == NotLost {
		return ""
	}
	work, unknown := t.lostWork()
	const again = "Start again what you still need. A background command can outlive the process that started it, so before you start one again, check that it is not still running (a port it holds, a lock, its process)."
	note := "Note from slk, the app that runs this session, not from the user: the process that ran this session ended, and a new process continues it. " +
		"Nothing the old process ran in the background (a background command, a subagent, a monitor) can be reached from here, and no output of it will arrive, so do not wait for any. "
	switch {
	case len(work) == 0 && unknown:
		return note + "slk does not know what ran in the background: it missed lines of the session. " + again
	case len(work) == 0:
		return note + "slk saw nothing running in the background."
	}
	note += "slk saw these running in the background"
	if unknown {
		note += ", and missed lines of the session, so there may be more"
	}
	note += ":\n"
	for _, w := range work {
		note += "- " + string(w.Kind) + ": " + cut(w.What, maxNoteWhat) + "\n"
	}
	return note + again
}

// withNote is message as the session gets it with slk's note after it.
func withNote(message, note string) string {
	if note == "" {
		return message
	}
	return message + "\n\n" + note
}
