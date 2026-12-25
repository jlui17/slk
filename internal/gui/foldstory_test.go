package gui

import (
	"strconv"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/foldrules"
)

// foldStory is the thread the page's checks and pictures of Folded
// messages draw: a thread where an agent does work, in which an app
// posts a review's updates under a name of each message. With the rule
// of foldStoryRule its replies are a run of five updates, one alone, a
// run of two, one that mentions the reader and stays whole, and under
// the New line a run of two. Every name and word is invented: the
// workspace Harborlight and its channel #dock-scheduler.
func foldStory() (Thread, ThreadState) {
	day := func(hour, minute int) time.Time { return time.Date(2026, 12, 14, hour, minute, 0, 0, time.UTC) }
	root := unixTS(day(14, 30))
	msg := func(hour, minute int, id, name, text string) core.MessageItem {
		at := day(hour, minute)
		return core.MessageItem{TS: unixTS(at), ThreadTS: root, UserID: id, UserName: name, Text: text, Timestamp: at.Format("3:04 PM")}
	}
	app := func(m core.MessageItem, bot string) core.MessageItem {
		m.BotID = bot
		return m
	}
	title := map[int]string{4127: "Slot conflict check on the server", 4131: "Retry queue for berth holds"}
	review := func(hour, minute, pr int, found string) core.MessageItem {
		name := "Claude [reviewing PR " + strconv.Itoa(pr) + "]"
		return app(msg(hour, minute, "B0REVIEW/"+name, name,
			"From the reviewer of PR "+strconv.Itoa(pr)+", "+title[pr]+", for the author session; nothing needed from Sam. "+found+
				"\n_Sent by Claude in <#C0REVIEW|code-review> · <https://harborlight.slack.invalid/archives/C0REVIEW/p1765400000000100?thread_ts=1765400000.000100&amp;cid=C0REVIEW|thread>_"), "B0REVIEW")
	}
	parent := msg(14, 30, "U0NOOR", "Noor Haddad", "Berth planner: move slot conflict checks to the server")
	firstNew := review(16, 14, 4131, "Approved after round 3. The note about the restart is on the settings page. Nothing is left open on this pull request.")
	replies := []core.MessageItem{
		msg(14, 41, "U0NOOR", "Noor Haddad", "I moved the Thursday cutover to after the conflict check lands. Planners at Pier 6 are still double booking by hand until then."),
		app(msg(14, 44, "B0CLAUDE", "Claude", "Both pull requests are up: 4127 has the conflict check and 4131 has the retry queue. I asked for review in <#C0REVIEW|code-review> and will work through what comes back here."), "B0CLAUDE"),
		review(15, 2, 4127, "Round 1 found two blocking problems. The conflict query reads berth holds without the terminal filter, so a hold at Pier 2 blocks a slot at Pier 6. The new index is created but never used, because the query orders by start time first."),
		review(15, 6, 4127, "One more from round 1, not blocking: the error for an overlapping slot says only \"conflict\", and the planner page shows it as is. A sentence with the berth name and the two times would let a planner act on it."),
		review(15, 11, 4131, "Round 1 is clean on correctness. One question for the author: a hold that expires in the same second it is retried is dropped without a log line."),
		review(15, 15, 4131, "The reviewer ran the retry test 40 times and saw it fail twice, both times on the same-second expiry. It is a real race, not a flaky test."),
		review(15, 19, 4127, "Round 2 started on the new commit. The terminal filter is confirmed fixed. The index is being checked against the planner's three slowest queries."),
		msg(15, 24, "U0TOBIAS", "Tobias Wren", "Does the server check cover holds made from the old tablet app, or only the web planner?"),
		review(15, 31, 4127, "Round 2 is done and no blocking problems are left. The index fix is confirmed on the three slowest queries."),
		msg(15, 36, "U0SAM", "Sam Okoro", "Both. The tablet app posts to the same endpoint, so it gets the check without an update."),
		app(msg(15, 40, "B0CLAUDE", "Claude", "Fixed the terminal filter and the unused index on 4127, and the same-second expiry on 4131. Both are back with their reviewers."), "B0CLAUDE"),
		review(15, 52, 4131, "Round 2 started. The same-second expiry now has a test that fails without the fix."),
		review(15, 58, 4131, "Round 2 found one new problem, not blocking: the retry queue's size is read from a setting that needs a restart to change."),
		msg(16, 5, "U0LENA", "Lena Brandt", "Pier 6 asks whether Thursday still holds. I told them yes unless they hear from us by noon tomorrow."),
		review(16, 9, 4127, "<@U0SAM> the reviewer needs a decision from you. The migration locks the holds table for about 40 seconds at its current size. Run it in tonight's quiet window, or split it into two steps that each take no lock?"),
		msg(16, 12, "U0NOOR", "Noor Haddad", "Tonight's quiet window works for me."),
		firstNew,
		review(16, 20, 4127, "Round 3 started on the migration split in two steps. The first step is confirmed to take no lock. The second is being checked now."),
	}
	parent.ReplyCount = len(replies)
	thread := Thread{
		TeamID: "T0HARBOR", ChannelID: "C0DOCK", ThreadTS: root, ChannelType: "channel",
		Parent: parent, Replies: replies,
		UserNames:    map[string]string{"U0SAM": "Sam Okoro", "U0NOOR": "Noor Haddad", "U0TOBIAS": "Tobias Wren", "U0LENA": "Lena Brandt"},
		ChannelNames: map[string]string{"C0DOCK": "dock-scheduler", "C0REVIEW": "code-review"},
		Now:          day(16, 30), SelfID: "U0SAM", SelfName: "Sam Okoro",
	}
	state := ThreadState{TeamID: thread.TeamID, ChannelID: thread.ChannelID, ThreadTS: root, NewTS: firstNew.TS}
	return thread, state
}

// foldStoryRule is the rule the story's thread is folded by.
func foldStoryRule() foldrules.Rule {
	return foldrules.Rule{ID: "3f9a1c2e", Created: 1765400000000, Name: "Review updates", On: true, Where: foldrules.WhereChannel, ChannelID: "C0DOCK",
		SenderStarts: "Claude [reviewing", FromApp: true, Show: foldrules.ShowAfterFirstSentence}
}
