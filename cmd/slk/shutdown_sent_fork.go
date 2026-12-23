package main

import (
	"context"
	"time"

	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ui"
	"github.com/gammons/slk/internal/ui/messages"
)

// sentTextTaker is the part of *ui.App that takes the text of failed
// sends Slack turns out to have out of the drafts saved at quit
// (internal/ui/sends_quit_fork.go). A draft the save at quit found
// sent from another device is told to it first, and its text is looked
// for as a failed send's is.
type sentTextTaker interface {
	DraftsSentBeforeQuit(keys []core.DraftKey)
	DraftsLessSentText(within time.Duration, read ui.HisMessagesSince) []core.DraftChange
}

// quitReadBudget is how long quit waits, in all, for Slack to say which
// failed sends it has. The drafts are saved before, so the wait risks
// none of his text.
const quitReadBudget = 2 * time.Second

// quitReadLimit is how many of a conversation's newest messages one
// read asks for. A conversation that got more than that since the send
// may not show his message, and its text then stays in the draft.
const quitReadLimit = 200

// takeSentTextOutOfDrafts runs at quit after the drafts are saved: the
// drafts that held the text of a send Slack has are saved again without
// it, or discarded.
func takeSentTextOutOfDrafts(app pendingSaver, router *workspaceRouter) {
	taker, ok := app.(sentTextTaker)
	if !ok {
		return
	}
	taker.DraftsSentBeforeQuit(draftsSentAtQuit(router))
	changed := taker.DraftsLessSentText(quitReadBudget, func(key core.DraftKey, since string) ([]messages.MessageItem, error) {
		w := router.ByID(key.TeamID)
		if w == nil || w.Client == nil {
			return nil, errWorkspaceGone
		}
		return hisMessagesSince(w.Client, key, since)
	})
	if len(changed) == 0 {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	flushDrafts(ctx, router, changed)
	cancel()
}

// sinceReader is the calls of *slackclient.Client the quit read makes.
type sinceReader interface {
	UserID() string
	GetHistory(ctx context.Context, channelID string, limit int, oldest string) ([]slack.Message, error)
	GetRepliesBetween(ctx context.Context, channelID, threadTS, oldest, latest string) ([]slack.Message, error)
}

// hisMessagesSince reads the messages of key's conversation, or of its
// thread, that are newer than since, and returns the user's own, with
// the parts that say how a message reads.
func hisMessagesSince(client sinceReader, key core.DraftKey, since string) ([]messages.MessageItem, error) {
	var got []slack.Message
	var err error
	if key.ThreadTS != "" {
		got, err = client.GetRepliesBetween(context.Background(), key.ChannelID, key.ThreadTS, since, "")
	} else {
		got, err = client.GetHistory(context.Background(), key.ChannelID, quitReadLimit, since)
	}
	if err != nil {
		return nil, err
	}
	var his []messages.MessageItem
	for _, m := range got {
		if m.User != client.UserID() {
			continue
		}
		his = append(his, messages.MessageItem{
			TS: m.Timestamp, UserID: m.User, Text: m.Text, ThreadTS: m.ThreadTimestamp, Subtype: m.SubType,
			Blocks: extractBlocks(m.Blocks),
		})
	}
	return his, nil
}
