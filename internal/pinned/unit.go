package pinned

import "time"

// A thread and its Claude Code session are one unit with one status
// (docs/fork.md, "A thread and its session show one status"): he looks
// at the two as one piece of work, so the row's word, its group and the
// sentence under the header say one thing for both.
//
// Not counted yet: work a session leaves running after its turn ended
// (a background command, an agent). slk knows of it
// (claudesession.WorkState, on the session's panel) and Session does
// not carry it; when it does, it joins rule 2.

// UnitKind is the kind of the one word a thread and its session show.
// slack is the kind of the word the Slack thread has alone (slackWord)
// and session its session; by the first rule that matches:
//
//  0. He parked it: its snooze or its settle stands. An ask from either
//     side brings it back by a write (Returns), so the row is parked
//     only while nothing new asked him.
//  1. Either side needs him. A session that asks him is Waits for you:
//     it is stuck until he answers. Else Slack's own Waits for you or
//     Mentioned you stands, while the session works too.
//  2. Either side works (Slack's agent, or the session on a turn):
//     Working.
//  3. A turn of the session ended and he has not opened the thread
//     since (Session.DoneAt): Done, as when Slack's agent finished,
//     over unread replies and the time, under Woke.
//  4. The Slack thread's own word. A session that follows, reads,
//     catches up or stopped changes the unit's time (ActivityAt) and
//     nothing else.
//
// The words say which side needs him: the session's Waits for you has
// "Session:" and its question on the row's third line, Slack's has the
// agent's question or the mention's writer.
//
// A thread with no Slack thread (Key.HasSlack) has no word of Slack's
// to fall back to: its status is its session's alone, over his parking
// and the Woke that follows a snooze, and idle it reads the time since
// its activity, as a quiet Slack thread does.
//
// A halted session, which no host reports today, keeps the place it
// had before this rule: its chip, under Slack's needing him and
// Checking.
func UnitKind(hasSlack bool, slack Kind, session Session) Kind {
	if !hasSlack && slack != KindSnoozed && slack != KindSettled && slack != KindWoke {
		slack = KindTime
	}
	switch {
	case slack == KindSnoozed || slack == KindSettled:
		return slack
	case session.State == StateAsks:
		return KindSessionWaits
	case slack == KindAgentWaits || slack == KindMentioned:
		return slack
	case session.State == StateHalted && slack != KindChecking:
		return KindHalted
	case slack == KindWorking || session.State == StateWorking:
		return KindWorking
	case !session.DoneAt.IsZero() && (slack == KindNew || slack == KindTime):
		return KindDone
	}
	return slack
}

// unitKind is t's UnitKind at now. One state the kinds cannot say: a
// thread slk is still checking that carries a mention sits among the
// rows that need him (CauseOf) under the word Checking, so Working does
// not stand over that Checking: the row's word says why it is where it
// is (kindsbygroup_test.go).
func unitKind(t Thread, now time.Time) Kind {
	slack := slackWord(t, now).Kind
	if slack == KindChecking && slackCause(t) != NoCause && t.Session.State == StateWorking {
		return slack
	}
	return UnitKind(t.Key.HasSlack(), slack, t.Session)
}

// ActivityAt is the one time of newest activity of the thread and its
// session: the later of the thread's own (slackActivityAt: a message,
// pinning, waking, coming back from Settled, a verdict landing) and its
// session's. Every reader of a thread's activity takes it: the idle age
// on the row, the sentence with nothing pending, the order of rows that
// sort by activity (the list, Working, a tie among rows that need him)
// and the seven quiet days before slk settles a thread.
func ActivityAt(t Thread) time.Time {
	at := slackActivityAt(t)
	if s := sessionActivityAt(t.Session); s.After(at) {
		at = s
	}
	return at
}

// sessionActivityAt is the session's newest activity: while it works or
// asks, when that began (a turn's start, a question, his answer; not
// each step of the turn, which would shuffle the rows of working
// threads); else the end of its last finished turn, zero when this slk
// saw none end.
func sessionActivityAt(s Session) time.Time {
	switch s.State {
	case StateWorking, StateAsks:
		return s.Since
	}
	return s.TurnEndAt
}
