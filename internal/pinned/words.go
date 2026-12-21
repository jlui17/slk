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

// WordOf is the one slot on the row's first line: the first match of
// the snooze time, settled, Checking, Waits for you (Slack), Mentioned
// you, the Halted chip, Waits for you (session), 1 new (verdict
// pending), Working, Woke, Done, N new, and the time since its
// activity.
func WordOf(t Thread, now time.Time) Word {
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
	case t.Session.State == StateHalted:
		return haltedWord(t.Session, now)
	case t.Session.State == StateAsks:
		return sessionWaitsWord()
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
	return newWord(KindTime, rowAge(ActivityAt(t), now), ShapeNone, ToneGrey, 400)
}

// sentenceWord is a row word as the sentence's first words.
func sentenceWord(w Word) Word {
	w.Text += "."
	return w
}

func agentName(f Facts) string {
	if f.AgentName == "" {
		return "The agent"
	}
	return f.AgentName
}

// SentenceOf is the line under the open thread's header: the row's
// word as a sentence, in the same order of precedence, then its cause.
func SentenceOf(t Thread, now time.Time, o Options) Sentence {
	f := t.Facts
	switch {
	case t.PinnedAt.IsZero():
		return Sentence{
			Word: newWord(KindNotPinned, "Not pinned.", ShapePin, ToneInk, 600),
			Text: "It is not in your sidebar.",
		}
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
		return Sentence{Word: sentenceWord(agentWaitsWord()), Text: agentName(f) + " asked you a question " + atWhen(f.AgentAskAt, now) + "."}
	case Mentioned:
		return Sentence{Word: sentenceWord(mentionedWord()), Text: f.Mention.Name + " mentioned you " + atWhen(f.Mention.At, now) + "."}
	}
	switch {
	case t.Session.State == StateHalted:
		return Sentence{Word: sentenceWord(haltedWord(t.Session, now)), Text: "Your Claude Code session is not following this thread."}
	case t.Session.State == StateAsks:
		return Sentence{Word: sentenceWord(sessionWaitsWord()), Text: "Your Claude Code session asked you a question " + atWhen(t.Session.Since, now) + "."}
	case f.VerdictPending:
		return Sentence{Word: sentenceWord(pendingWord()), Text: agentName(f) + " posted " + atWhen(f.PendingAt, now) + ". slk is reading whether it asks you something."}
	case f.Agent == AgentWorking:
		return Sentence{Word: sentenceWord(workingWord()), Text: agentName(f) + " has been working " + sinceOrFor(f.AgentSince, now) + "."}
	case !wokeAt(t, now).IsZero():
		return Sentence{Word: sentenceWord(wokeWord()), Text: "Its snooze ended at " + clock(wokeAt(t, now), now) + "."}
	case !f.AgentDoneAt.IsZero():
		return Sentence{Word: sentenceWord(doneWord()), Text: agentName(f) + " finished " + atWhen(f.AgentDoneAt, now) + "."}
	case f.Unread == 1:
		return Sentence{Word: sentenceWord(newCount(KindNew, 1)), Text: "One reply since you last looked, under the New line."}
	case f.Unread > 1:
		return Sentence{Word: sentenceWord(newCount(KindNew, f.Unread)), Text: fmt.Sprintf("%d replies since you last looked, under the New line.", f.Unread)}
	}
	since := f.NewestAt
	if since.IsZero() {
		since = ActivityAt(t)
	}
	return Sentence{Text: "Nothing new " + sinceOrFor(since, now) + "."}
}

func haltText(s Session, lead string) string {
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
		return ThirdLine{Text: f.AgentAsk, Lines: 2}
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
	case MoveUnpin:
		// Unpinning stops the thread's session.
		switch t.Session.State {
		case StateFollowing, StateWorking, StateAsks:
			return "Unpinned. Its Claude Code session stopped.", title
		}
		return "Unpinned", title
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
			return SessionLine{Lead: "Your session asks you something in its pane.", Button: "Show"}
		}
		return SessionLine{Lead: "Your session asks:", Text: s.Question, Button: "Answer"}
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
