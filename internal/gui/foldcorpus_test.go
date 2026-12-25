package gui

import (
	"strconv"
	"time"

	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
)

// foldCorpus is a thread and a channel that between them hold every
// shape of row the renderer draws: text and rich text, mentions of the
// reader and of others, a context block, a legacy attachment, a file,
// reactions, a run one sender continues, the reader's own message, one
// still being sent, one only he sees, an edit, a /me line, and an app
// that names itself on each message and ends it with the line an app
// adds when it posts from another channel. The tests of Folded messages
// draw it with and without rules.
func foldCorpus() (Thread, Channel) {
	now := time.Date(2026, 12, 14, 16, 30, 0, 0, time.UTC)
	msg := func(minute int, id, name, text string) core.MessageItem {
		at := time.Date(2026, 12, 14, 15, minute, 0, 0, time.UTC)
		return core.MessageItem{TS: unixTS(at), UserID: id, UserName: name, Text: text, Timestamp: at.Format("3:04 PM"),
			ThreadTS: unixTS(time.Date(2026, 12, 14, 15, 0, 0, 0, time.UTC))}
	}
	review := func(minute, pr int, found string) core.MessageItem {
		m := msg(minute, "B0REVIEW/Claude [reviewing PR "+strconv.Itoa(pr)+"]", "Claude [reviewing PR "+strconv.Itoa(pr)+"]",
			"From the reviewer of PR "+strconv.Itoa(pr)+", for the author session; nothing needed from Sam. "+found+
				"\n_Sent by Claude in <#C0REVIEW|code-review> · <https://tidewater.slack.invalid/archives/C0REVIEW/p1765400000000100?thread_ts=1765400000.000100&amp;cid=C0REVIEW|thread>_")
		m.BotID = "B0REVIEW"
		return m
	}
	rich := msg(12, "U0NOOR", "Noor Haddad", "Fix this in totals.ts, <@U0SAM> spec")
	rich.Blocks = []blocks.Block{blocks.RichTextBlock{Elements: []slack.RichTextElement{
		&slack.RichTextSection{Elements: []slack.RichTextSectionElement{
			&slack.RichTextSectionTextElement{Text: "Fix "},
			&slack.RichTextSectionTextElement{Text: "this", Style: &slack.RichTextSectionTextStyle{Bold: true}},
			&slack.RichTextSectionTextElement{Text: " in totals.ts, "},
			&slack.RichTextSectionUserElement{UserID: "U0SAM"},
			&slack.RichTextSectionTextElement{Text: " "},
			&slack.RichTextSectionLinkElement{URL: "https://tidewater.invalid/spec", Text: "spec"},
		}},
		&slack.RichTextList{Style: slack.RTEListBullet, Elements: []slack.RichTextElement{
			&slack.RichTextSection{Elements: []slack.RichTextSectionElement{&slack.RichTextSectionTextElement{Text: "one"}}},
			&slack.RichTextSection{Elements: []slack.RichTextSectionElement{&slack.RichTextSectionTextElement{Text: "two"}}},
		}},
		&slack.RichTextPreformatted{Elements: []slack.RichTextSectionElement{&slack.RichTextSectionTextElement{Text: "if a < b {\n  go()\n}"}}},
	}}}
	context := review(20, 4131, "Round 1 is clean on correctness.")
	context.Text = "From the reviewer of PR 4131. Round 1 is clean on correctness."
	context.Blocks = []blocks.Block{
		blocks.SectionBlock{Text: "From the reviewer of PR 4131. *Round 1* is clean on correctness."},
		blocks.ContextBlock{Elements: []blocks.ContextElement{{Text: "Sent by Claude in <#C0REVIEW|code-review> · <https://tidewater.slack.invalid/archives/C0REVIEW/p1765400000000200|thread>"}}},
	}
	mention := review(24, 4127, "<@U0SAM> the reviewer needs a decision from you.")
	group := review(25, 4127, "<!subteam^S0DOCK|@dock-leads> the migration locks the holds table.")
	here := review(26, 4131, "<!here> round 2 starts now.")
	attached := msg(30, "B0DEPLOY/Deploy notices", "Deploy notices", "Deployed kiosk-app to staging.")
	attached.BotID = "B0DEPLOY"
	attached.LegacyAttachments = []blocks.LegacyAttachment{{Color: "good", Title: "kiosk-app 4.1", Text: "Built by <@U0NOOR> in 3m 12s", Footer: "deploys"}}
	attached.Reactions = []core.ReactionItem{{Emoji: "thumbsup", Count: 2, HasReacted: true}, {Emoji: "eyes", Count: 1}}
	file := msg(31, "U0NOOR", "Noor Haddad", "The plate reads, as a file.")
	file.Attachments = []core.Attachment{{Kind: "file", Name: "plates.csv", URL: "https://tidewater.slack.invalid/files/plates.csv", Size: 2048}}
	edited := msg(32, "U0NOOR", "Noor Haddad", "Tonight's quiet window works for me.")
	edited.IsEdited = true
	me := msg(33, "U0NOOR", "Noor Haddad", "waves")
	me.Subtype = "me_message"
	own := msg(34, "U0SAM", "Sam Okoro", "Both. The tablet app posts to the same endpoint.")
	ownNext := msg(35, "U0SAM", "Sam Okoro", "So it gets the check without an update.")
	pending := msg(36, "U0SAM", "Sam Okoro", "Sending this now.")
	pending.TS = "local:1"
	ephemeral := msg(37, "USLACKBOT", "Slackbot", "Only you can see this message.")
	ephemeral.Ephemeral = true
	parent := msg(0, "U0NOOR", "Noor Haddad", "Berth planner: move slot conflict checks to the server")
	parent.ReplyCount = 20

	replies := []core.MessageItem{
		msg(1, "U0NOOR", "Noor Haddad", "I moved the Thursday cutover to after the conflict check lands."),
		msg(2, "U0NOOR", "Noor Haddad", "Planners at Pier 6 are still double booking *by hand* until then: <https://tidewater.invalid/pier6|the list>."),
		msg(4, "B0CLAUDE", "Claude", "Both pull requests are up: 4127 has the conflict check and 4131 has the retry queue."),
		review(8, 4127, "Round 1 found two blocking problems."),
		review(9, 4127, "One more from round 1, not blocking."),
		review(10, 4131, "Round 1 is clean on correctness. One question for the author."),
		rich,
		review(14, 4131, "The reviewer ran the retry test 40 times."),
		msg(15, "B0REVIEW/Claude [reviewing PR 4131]", "Claude [reviewing PR 4131]", "A person's message under an app's name."),
		context, mention, group, here, attached, file, edited, me, own, ownNext, pending, ephemeral,
	}
	replies[2].BotID = "B0CLAUDE"
	thread := Thread{
		TeamID: "T0HARBOR", ChannelID: "C0DOCK", ThreadTS: parent.TS, ChannelType: "channel",
		Parent: parent, Replies: replies,
		UserNames:    map[string]string{"U0SAM": "Sam Okoro", "U0NOOR": "Noor Haddad"},
		ChannelNames: map[string]string{"C0DOCK": "dock-scheduler", "C0REVIEW": "code-review"},
		UserGroups:   map[string]string{"S0DOCK": "dock-leads"},
		Now:          now, SelfID: "U0SAM", SelfName: "Sam Okoro",
	}
	// The channel holds the thread's parent, a message in no thread, a
	// broadcast reply and the new line.
	top := msg(40, "U0NOOR", "Noor Haddad", "Gate camera: plate reads at night")
	top.ThreadTS = ""
	broadcast := review(41, 4127, "Round 3 started on the migration split in two steps.")
	broadcast.Subtype = "thread_broadcast"
	loose := review(42, 4131, "Approved after round 3.")
	loose.ThreadTS = ""
	looseNext := review(43, 4131, "The note about the restart is on the settings page.")
	looseNext.ThreadTS = ""
	channel := Channel{
		TeamID: "T0HARBOR", ChannelID: "C0DOCK", Name: "dock-scheduler", Type: "channel",
		Messages:  []core.MessageItem{parent, top, broadcast, loose, looseNext, own, ownNext},
		NewTS:     loose.TS,
		Threads:   map[string]ThreadNote{parent.TS: {LastReplyTS: ownNext.TS, Unread: true}},
		UserNames: thread.UserNames, ChannelNames: thread.ChannelNames, UserGroups: thread.UserGroups,
		Now: now, SelfID: "U0SAM", SelfName: "Sam Okoro",
	}
	return thread, channel
}

// foldCorpusStart is when the corpus's thread starts; its messages are
// sent in the hour after, each at a minute of its own.
var foldCorpusStart = time.Date(2026, 12, 14, 15, 0, 0, 0, time.UTC)

func durationMinutes(m int) time.Duration { return time.Duration(m) * time.Minute }

func unixTS(t time.Time) string { return strconv.FormatInt(t.Unix(), 10) + ".000100" }
