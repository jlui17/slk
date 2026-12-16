package pinned

import (
	"fmt"
	"sort"
	"time"
)

// mostUrgent is the threads that need him, most urgent first: by cause,
// then newest activity. causeOf says what each needs him for.
func mostUrgent(ts []Thread, now time.Time, causeOf func(Thread) Cause) []row {
	var rs []row
	for _, t := range ts {
		if GroupOf(t, now) != Needs {
			continue
		}
		if c := causeOf(t); c != NoCause {
			rs = append(rs, row{t: t, cause: c, activity: ActivityAt(t)})
		}
	}
	sort.Slice(rs, func(i, j int) bool {
		if rs[i].cause != rs[j].cause {
			return rs[i].cause < rs[j].cause
		}
		return newestFirst(rs[i], rs[j])
	})
	return rs
}

// TabTitle is the browser tab's title. A halted session puts its thread
// in the title, with how many more threads need him; otherwise the
// count of threads that need him leads view, the name of what the page
// shows (the open thread's title, "Slack" or "New thread").
func TabTitle(ts []Thread, view string, now time.Time) string {
	needs := mostUrgent(ts, now, CauseOf)
	if len(needs) == 0 {
		return view
	}
	if top := needs[0]; top.cause == SessionHalted {
		title := "▲ Session halted: " + top.t.Facts.Title
		if len(needs) > 1 {
			title += fmt.Sprintf(" (+%d)", len(needs)-1)
		}
		return title
	}
	return fmt.Sprintf("(%d) %s", len(needs), view)
}

// HerdrEntry is what slk reports on herdr's one agent entry for its
// pane while a pinned thread needs him: blocked, with the most urgent
// thread's word and title. ok is false when none does; slk then
// reports its tracked agent thread as before. Without HaltRingsHerdr a
// halted session alone does not count, and its thread counts for what
// Slack needs him for.
func HerdrEntry(ts []Thread, now time.Time, o Options) (state AgentState, text string, ok bool) {
	causeOf := CauseOf
	if !o.HaltRingsHerdr {
		causeOf = func(t Thread) Cause {
			if t.Session.State == StateHalted {
				return slackCause(t)
			}
			return CauseOf(t)
		}
	}
	needs := mostUrgent(ts, now, causeOf)
	if len(needs) == 0 {
		return AgentNone, "", false
	}
	top := needs[0]
	switch top.cause {
	case SessionHalted:
		text = "Session halted " + ageWords(top.t.Session.Since, now)
	case Mentioned:
		text = "Mentioned you"
	default:
		text = "Waits for you"
	}
	return AgentBlocked, text + ": " + top.t.Facts.Title, true
}
