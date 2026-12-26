package pinned

import (
	"fmt"
	"strings"
	"time"
)

func newWord(k Kind, text string, s Shape, tone Tone, weight int) Word {
	return Word{Kind: k, Text: text, Shape: s, Tone: tone, Weight: weight}
}

func haltedWord(s Session, now time.Time) Word {
	w := newWord(KindHalted, "Halted "+ageWords(s.Since, now), ShapeTriangle, ToneAmber, 650)
	w.Chip = true
	return w
}

func agentWaitsWord() Word {
	return newWord(KindAgentWaits, "Waits for you", ShapePause, ToneAmber, 600)
}
func mentionedWord() Word { return newWord(KindMentioned, "Mentioned you", ShapeAt, ToneAmber, 600) }
func sessionWaitsWord() Word {
	return newWord(KindSessionWaits, "Waits for you", ShapePause, ToneAmber, 600)
}
func checkingWord() Word          { return newWord(KindChecking, "Checking", ShapeDottedRing, ToneGrey, 500) }
func pendingWord() Word           { return newWord(KindPending, "1 new", ShapeDot, ToneInk, 600) }
func workingWord() Word           { return newWord(KindWorking, "Working", ShapeArc, ToneBlue, 600) }
func wokeWord() Word              { return newWord(KindWoke, "Woke", ShapeAlarm, ToneInk, 600) }
func doneWord() Word              { return newWord(KindDone, "Done", ShapeCheck, ToneInk, 600) }
func newCount(k Kind, n int) Word { return newWord(k, NewCount(n), ShapeDot, ToneInk, 600) }

// NewCount is n unread replies in a thread, as its row says them; herdr's
// row says them the same way.
func NewCount(n int) string { return fmt.Sprintf("%d new", n) }

// WordOf is the one slot on the row's first line: the word of the
// thread and its session as one unit (UnitKind). Its session's Waits
// for you comes first, Working stands while either side works, a halted
// session wears its chip, a turn that ended unseen reads Done, and the
// rest is the Slack thread's own word (slackWord).
func WordOf(t Thread, now time.Time) Word {
	slack := slackWord(t, now)
	switch unitKind(t, now) {
	case KindSessionWaits:
		return sessionWaitsWord()
	case KindHalted:
		return haltedWord(t.Session, now)
	case KindWorking:
		return workingWord()
	case KindDone:
		return doneWord()
	case KindTime:
		return timeWord(t, now)
	}
	return slack
}

// timeWord is the word of a thread nothing happens in: the time since
// its activity.
func timeWord(t Thread, now time.Time) Word {
	return newWord(KindTime, rowAge(ActivityAt(t), now), ShapeNone, ToneGrey, 400)
}

// slackWord is the word of the Slack thread alone, whatever its session
// does: the first match of the snooze time, settled, Checking, Waits for
// you, Mentioned you, 1 new (verdict pending), Working, Woke, Done, N
// new, and the time since its activity.
func slackWord(t Thread, now time.Time) Word {
	f := t.Facts
	switch {
	case snoozed(t, now):
		return newWord(KindSnoozed, snoozeLabel(t, now), ShapeAlarm, ToneBlue, 600)
	case !t.SettledAt.IsZero():
		if f.Unread > 0 {
			return newCount(KindSettled, f.Unread)
		}
		return newWord(KindSettled, rowAge(t.SettledAt, now), ShapeNone, ToneGrey, 400)
	case checking(t):
		return checkingWord()
	}
	switch slackCause(t) {
	case AgentAsks:
		return agentWaitsWord()
	case Mentioned:
		return mentionedWord()
	}
	switch {
	case f.VerdictPending:
		return pendingWord()
	case f.Agent == AgentWorking:
		return workingWord()
	case !wokeAt(t, now).IsZero():
		return wokeWord()
	case !f.AgentDoneAt.IsZero():
		return doneWord()
	case f.Unread > 0:
		return newCount(KindNew, f.Unread)
	}
	return timeWord(t, now)
}

// sentenceWord is a row word as the sentence's first words.
func sentenceWord(w Word) Word {
	w.Text += "."
	return w
}

// agentInSlack is how a sentence names Slack's agent, apart from his
// Claude Code session ("your Claude Code session"), so the sentence and
// the session's chip read as two sides and not two statuses: "Claude in
// Slack".
func agentInSlack(f Facts) string {
	if f.AgentName == "" {
		return "The agent in Slack"
	}
	return f.AgentName + " in Slack"
}

// agentBy is Slack's agent as the writer on a row's third line, as
// "Session:" and a mention's "Mei-Lin:" are.
func agentBy(f Facts) string {
	if f.AgentName == "" {
		return "Agent:"
	}
	return f.AgentName + ":"
}

// SentenceOf is the line under the open thread's header: the row's
// word as a sentence, in the same order of precedence, then its cause.
// The cause names its side the same way everywhere: "Claude in Slack"
// for Slack's agent, "your Claude Code session" for the session, both
// while both work. With nothing pending it says the unit's newest
// activity (ActivityAt): the session's last turn when that is the
// later, else the Slack thread's newest message.
func SentenceOf(t Thread, now time.Time, o Options) Sentence {
	if t.PinnedAt.IsZero() {
		return Sentence{
			Word: newWord(KindNotPinned, "Not pinned.", ShapePin, ToneInk, 600),
			Text: "It is not in your sidebar.",
		}
	}
	slack := slackWord(t, now).Kind
	switch unitKind(t, now) {
	case KindSessionWaits:
		return Sentence{Word: sentenceWord(sessionWaitsWord()), Text: "Your Claude Code session asked you a question " + atWhen(t.Session.Since, now) + "."}
	case KindHalted:
		return Sentence{Word: sentenceWord(haltedWord(t.Session, now)), Text: "Your Claude Code session is not following this thread."}
	case KindWorking:
		switch {
		case slack != KindWorking:
			return Sentence{Word: sentenceWord(workingWord()), Text: "Your Claude Code session has been working " + sinceOrFor(t.Session.Since, now) + "."}
		case t.Session.State == StateWorking:
			since := t.Facts.AgentSince
			if t.Session.Since.Before(since) {
				since = t.Session.Since
			}
			return Sentence{Word: sentenceWord(workingWord()), Text: agentInSlack(t.Facts) + " and your Claude Code session have been working " + sinceOrFor(since, now) + "."}
		}
	case KindDone:
		if slack != KindDone {
			return Sentence{Word: sentenceWord(doneWord()), Text: "Your Claude Code session finished a turn " + atWhen(t.Session.DoneAt, now) + "."}
		}
	case KindTime:
		if end := t.Session.TurnEndAt; end.After(quietSince(t)) {
			return Sentence{Text: "Your Claude Code session finished a turn " + atWhen(end, now) + "."}
		}
	}
	return slackSentence(t, now, o)
}

// slackSentence is the sentence of the Slack thread alone, pinned,
// whatever its session does (slackWord's order).
func slackSentence(t Thread, now time.Time, o Options) Sentence {
	f := t.Facts
	switch {
	case snoozed(t, now):
		w := "Snoozed until you wake it."
		if !t.UntilWoken {
			w = "Snoozed until " + snoozeWhen(t, now) + "."
		}
		return Sentence{
			Word:   newWord(KindSnoozed, w, ShapeAlarm, ToneBlue, 600),
			Text:   "It stays out of your list until then. A question for you or a mention wakes it sooner; other replies do not.",
			Button: "Wake",
		}
	case !t.SettledAt.IsZero():
		back := "Any new reply brings it back."
		if o.SettledReturnsOnlyForHim {
			back = "A question for you or a mention brings it back; other replies do not."
		}
		return Sentence{
			Word:   newWord(KindSettled, "Settled "+atWhen(t.SettledAt, now)+".", ShapeCheckCircle, ToneInk, 600),
			Text:   "It stays pinned, out of the way. " + back,
			Button: "Un-settle",
		}
	case checking(t):
		return Sentence{Word: sentenceWord(checkingWord()), Text: "slk restarted and is reading this thread again."}
	}
	switch slackCause(t) {
	case AgentAsks:
		return Sentence{Word: sentenceWord(agentWaitsWord()), Text: agentInSlack(f) + " asked you a question " + atWhen(f.AgentAskAt, now) + "."}
	case Mentioned:
		return Sentence{Word: sentenceWord(mentionedWord()), Text: f.Mention.Name + " mentioned you " + atWhen(f.Mention.At, now) + "."}
	}
	switch {
	case f.VerdictPending:
		return Sentence{Word: sentenceWord(pendingWord()), Text: agentInSlack(f) + " posted " + atWhen(f.PendingAt, now) + ". slk is reading whether it asks you something."}
	case f.Agent == AgentWorking:
		return Sentence{Word: sentenceWord(workingWord()), Text: agentInSlack(f) + " has been working " + sinceOrFor(f.AgentSince, now) + "."}
	case !wokeAt(t, now).IsZero():
		return Sentence{Word: sentenceWord(wokeWord()), Text: "Its snooze ended at " + clock(wokeAt(t, now), now) + "."}
	case !f.AgentDoneAt.IsZero():
		return Sentence{Word: sentenceWord(doneWord()), Text: agentInSlack(f) + " finished " + atWhen(f.AgentDoneAt, now) + "."}
	case f.Unread == 1:
		return Sentence{Word: sentenceWord(newCount(KindNew, 1)), Text: "One reply since you last looked, under the New line."}
	case f.Unread > 1:
		return Sentence{Word: sentenceWord(newCount(KindNew, f.Unread)), Text: fmt.Sprintf("%d replies since you last looked, under the New line.", f.Unread)}
	}
	return Sentence{Text: "Nothing new " + sinceOrFor(quietSince(t), now) + "."}
}

// quietSince is since when the Slack thread has had nothing new: its
// newest message, or its own activity with none.
func quietSince(t Thread) time.Time {
	if !t.Facts.NewestAt.IsZero() {
		return t.Facts.NewestAt
	}
	return slackActivityAt(t)
}

func haltText(s Session, lead string) string {
	if s.HaltSentence != "" {
		return s.HaltSentence
	}
	if s.HaltCause == "" {
		return lead + "."
	}
	return lead + " when " + s.HaltCause + "."
}

func firstName(name string) string {
	first, _, _ := strings.Cut(name, " ")
	return first
}

// ThirdLineOf is the third line of a row that needs him: what it needs.
// A halted row's line ends with "Continue", and when Slack also needs
// him on that thread the halted chip leads it, since line one then
// carries Slack's word. Rows that do not need him have none.
func ThirdLineOf(t Thread, now time.Time) ThirdLine {
	if GroupOf(t, now) != Needs {
		return ThirdLine{}
	}
	f := t.Facts
	switch CauseOf(t) {
	case SessionHalted:
		l := ThirdLine{Text: haltText(t.Session, "Its session stopped by itself"), Continue: true, Lines: 3}
		if t.Session.HaltSentence != "" {
			l.Lines = 2 // a sentence made to fit two lines, as every other row
		}
		if slackCause(t) != NoCause {
			l.Chip = haltedWord(t.Session, now)
		}
		return l
	case SessionAsks:
		if t.Session.Question == "" {
			return ThirdLine{By: "Session:", Text: sessionAsksInPane, Lines: 2}
		}
		return ThirdLine{By: "Session:", Text: t.Session.Question, Lines: 2}
	case AgentAsks:
		return ThirdLine{By: agentBy(f), Text: f.AgentAsk, Lines: 2}
	case Mentioned:
		return ThirdLine{By: firstName(f.Mention.Name) + ":", Text: f.Mention.Text, Lines: 2}
	}
	return ThirdLine{}
}

func placeWords(g Group) string {
	switch g {
	case Needs:
		return "at the top of your list"
	case Working:
		return "under Working"
	case Snoozed:
		return "under Snoozed"
	case Settled:
		return "under Settled"
	}
	return "in your list"
}

// Notice is the notice that confirms a move, in two lines: what
// happened, ending where the thread is now, over the thread's title. t
// is the thread as the move left it, except for MoveUnpin, where t is
// as it was, so its session says whether one still runs; g is the group
// the move left it in.
func Notice(m Move, t Thread, g Group, now time.Time) (what, title string) {
	title = t.Facts.Title
	switch m {
	case MovePin:
		return "Pinned " + placeWords(g), title
	case MoveUnpin, MoveUnpinInPlace:
		// Unpinning stops the thread's session, where the thread goes
		// and where it stays listed without a pin (he is in it): its
		// row under "Not pinned" says where it is.
		switch t.Session.State {
		case StateFollowing, StateWorking, StateAsks:
			return "Unpinned. Its Claude Code session stopped.", title
		}
		return "Unpinned", title
	case MoveClose:
		return "Closed", title
	case MoveSettle:
		return "Settled", title
	case MoveSnooze:
		if t.UntilWoken {
			return "Snoozed until you wake it", title
		}
		return "Snoozed until " + snoozeLabel(t, now), title
	case MoveUnsettle, MoveWake:
		return "Back " + placeWords(g), title
	}
	return "", ""
}

// SessionWord is the session's state word on the thread header's chip,
// the panel's header and the sessions list; zero with no session.
func SessionWord(s Session, now time.Time) Word {
	if s.Connecting && s.State != NoSession {
		// Grey, with Checking's dotted ring: slk does not know yet.
		return newWord(KindConnecting, "Connecting", ShapeDottedRing, ToneGrey, 500)
	}
	switch s.State {
	case StateHalted:
		return haltedWord(s, now)
	case StateAsks:
		return sessionWaitsWord()
	case StateCatchingUp:
		return newWord(KindCatchingUp, "Catching up", ShapeArc, ToneBlue, 600)
	case StateReading:
		return newWord(KindReading, "Reading", ShapeArc, ToneBlue, 600)
	case StateWorking:
		return newWord(KindSessionWorking, "Working", ShapeArc, ToneBlue, 600)
	case StateFollowing:
		return newWord(KindFollowing, "Following", ShapeRing, ToneGrey, 500)
	case StateStopped:
		return newWord(KindStopped, "Stopped", ShapeSquare, ToneGrey, 500)
	}
	return Word{}
}

// StartingWord is the word of a session whose start is on its way: the
// page shows it from the reader's Enter until slk draws the session
// (docs/fork.md, "A session starts on his first message"), in the place
// and the look of Working, which takes its place.
func StartingWord() Word {
	return newWord(KindSessionWorking, "Starting", ShapeArc, ToneBlue, 600)
}

// ContinuingWord is the word of a stopped session whose continue is on
// its way: the page shows it from the reader's c, or his message, until
// slk draws the session running again, as it shows StartingWord for a
// start.
func ContinuingWord() Word {
	return newWord(KindSessionWorking, "Continuing", ShapeArc, ToneBlue, 600)
}

// FailedWord is the word of a session that stopped by failing, in its
// panel's header: Stopped, as SessionWord says it, with the amber
// triangle of what needs the reader, as its card's line has and as
// Halted has.
func FailedWord() Word {
	return newWord(KindStopped, "Stopped", ShapeTriangle, ToneAmber, 600)
}

// sessionAsksInPane is the third line's text of a session that asks
// something slk cannot read: stage 2 sees from herdr only that Claude
// Code waits on him in its pane, not what it asks.
const sessionAsksInPane = "asks you something in its pane."

// SessionLineOf is the line above the thread's message box while the
// session panel is hidden: only when the session asks or is halted. A
// question slk cannot read (stage 2) is in the session's pane, and the
// line's button shows that pane.
func SessionLineOf(t Thread, now time.Time) SessionLine {
	s := t.Session
	switch s.State {
	case StateAsks:
		if s.Question == "" {
			return SessionLine{Lead: "Your Claude Code session asks you something in its pane.", Button: "Show"}
		}
		return SessionLine{Lead: "Your Claude Code session asks:", Text: s.Question, Button: "Answer"}
	case StateHalted:
		return SessionLine{Lead: "Your session halted " + ageWords(s.Since, now) + " ago.", Text: haltText(s, "It stopped by itself"), Button: "Continue"}
	}
	return SessionLine{}
}

// ShowsSessionMark says the row carries the small Claude Code mark: a
// session follows the thread and needs nothing. When it asks or is
// halted the row says so in words instead.
func ShowsSessionMark(t Thread) bool {
	return liveSession(t) && t.Session.State != StateAsks && t.Session.State != StateHalted
}
