package ui

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"testing"

	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
)

// refusedBySlack is the error slk's client answers when Slack refuses a
// call with code: slack-go's error under the client's own words for what
// it was doing, as internal/slack builds it (fmt.Errorf("sending reply:
// %w", err)). cmd/slk's TestAFailedSendCarriesItsError holds that shape
// against the client itself.
func refusedBySlack(doing, code string) error {
	return fmt.Errorf(doing+": %w", slack.SlackErrorResponse{Err: code})
}

// slackSaid is Slack's code under any words the client put before it,
// the cause when Slack did not answer, and an error that wraps nothing
// as it is.
func TestSlackSaid(t *testing.T) {
	timedOut := fmt.Errorf("sending reply: %w", &url.Error{Op: "Post", URL: "https://slack.com/api/chat.postMessage", Err: context.DeadlineExceeded})
	for _, c := range []struct {
		err  error
		want string
	}{
		{slack.SlackErrorResponse{Err: "invalid_name"}, "invalid_name"},
		{refusedBySlack("sending reply", "channel_not_found"), "channel_not_found"},
		{fmt.Errorf("saving: %w", refusedBySlack("editing message", "msg_too_long")), "msg_too_long"},
		{timedOut, "context deadline exceeded"},
		{errors.New("that workspace is no longer connected"), "that workspace is no longer connected"},
		{errors.Join(errors.New("ending snooze: snooze_not_active"), errors.New("ending dnd: unknown_error")), "ending snooze: snooze_not_active\nending dnd: unknown_error"},
	} {
		if got := slackSaid(c.err); got != c.want {
			t.Errorf("%q: %q, want %q", c.err, got, c.want)
		}
	}
}

// A write Slack refuses is said on the page with Slack's own code, not
// with the client's words before it, whichever write it was.
func TestPageSaysSlacksOwnWordsOfAFailedWrite(t *testing.T) {
	for _, c := range []struct {
		name   string
		awaits string
		settle func(p *threadPage)
		want   string
	}{
		{"reply", "local:9", func(p *threadPage) {
			err := refusedBySlack("sending reply", "channel_not_found")
			p.settleReply(ThreadReplySendFailedMsg{ChannelID: "C1", ThreadTS: "1.0", LocalTS: "local:9", Reason: err.Error(), Err: err})
		}, "Slack did not take the reply (channel_not_found)."},
		{"message", "local:9", func(p *threadPage) {
			err := refusedBySlack("sending message", "channel_not_found")
			p.settleSend(MessageSendFailedMsg{ChannelID: "C1", LocalTS: "local:9", Reason: err.Error(), Err: err})
		}, "Slack did not take the message (channel_not_found)."},
		{"a reply with only its text", "local:9", func(p *threadPage) {
			p.settleReply(ThreadReplySendFailedMsg{ChannelID: "C1", ThreadTS: "1.0", LocalTS: "local:9", Reason: "no active workspace"})
		}, "Slack did not take the reply (no active workspace)."},
		{"a read-only conversation", "local:9", func(p *threadPage) {
			err := refusedBySlack("sending message", "restricted_action_read_only")
			p.settleSend(MessageSendFailedMsg{ChannelID: "C1", LocalTS: "local:9", Reason: err.Error(), Err: err})
		}, "This conversation is read-only."},
		{"edit", "k", func(p *threadPage) {
			p.settleEdit(pageEditedMsg{key: "k", answer: MessageEditedMsg{ChannelID: "C1", TS: "1.0", Err: refusedBySlack("editing message", "update_failed")}})
		}, "Slack did not take the edit (update_failed)."},
		{"an edit Slack has a code slk says in words for", "k", func(p *threadPage) {
			p.settleEdit(pageEditedMsg{key: "k", answer: MessageEditedMsg{ChannelID: "C1", TS: "1.0", Err: refusedBySlack("editing message", "edit_window_closed")}})
		}, "Slack no longer lets you edit this message."},
		{"delete", messageAwaits(gui.ActionDelete, "C1", "1.0", "k"), func(p *threadPage) {
			p.settleDelete(MessageDeletedMsg{ChannelID: "C1", TS: "1.0", Err: refusedBySlack("deleting message", "cant_delete_message")})
		}, "Slack did not delete the message (cant_delete_message)."},
		{"reaction", reactionKey("C1", "1.0", "tada", false), func(p *threadPage) {
			p.settleReact(ReactionSentMsg{ChannelID: "C1", MessageTS: "1.0", Emoji: "tada", Err: refusedBySlack("adding reaction", "invalid_name")})
		}, "Slack did not take the reaction (invalid_name)."},
		{"reaction off", reactionKey("C1", "1.0", "tada", true), func(p *threadPage) {
			p.settleReact(ReactionSentMsg{ChannelID: "C1", MessageTS: "1.0", Emoji: "tada", Remove: true, Err: refusedBySlack("removing reaction", "no_reaction")})
		}, "Slack did not take the reaction off (no_reaction)."},
		{"files", pageUploadAwaits, func(p *threadPage) {
			p.settleUpload(UploadResultMsg{Err: refusedBySlack("completing upload", "channel_not_found")})
		}, "Slack did not take the files (channel_not_found). They are still in the box."},
		{"press", "k", func(p *threadPage) {
			p.settlePress(pagePressedMsg{key: "k", answer: actionPressedMsg{label: "Approve", err: refusedBySlack("pressing", "expired_trigger")}})
		}, "Slack did not take the press of Approve (expired_trigger)."},
		{"star", starKey("T1", "C1", 3), func(p *threadPage) {
			p.settleStar(ChannelStarSetMsg{TeamID: "T1", ChannelID: "C1", Seq: 3, Err: refusedBySlack("starring", "channel_not_found")})
		}, "Slack did not change the star (channel_not_found)."},
		{"mark unread", markUnreadKey("C1", "", "1.0"), func(p *threadPage) {
			p.settleMarkUnread(MessageMarkedUnreadMsg{ChannelID: "C1", BoundaryTS: "1.0", Err: refusedBySlack("marking unread", "channel_not_found")})
		}, "Slack did not mark it unread (channel_not_found)."},
		{"join", joinKey("C9"), func(p *threadPage) {
			p.settleJump(ChannelJoinFailedMsg{ID: "C9", Err: refusedBySlack("joining channel", "is_archived")})
		}, "Slack did not let you join it (is_archived)."},
		{"activity mark", activityReadAwaits("T1", "a1"), func(p *threadPage) {
			p.settleActivityRead(ActivityReadSetMsg{TeamID: "T1", Key: "a1", Err: refusedBySlack("marking activity", "not_found")})
		}, "Slack did not mark it: not_found"},
		{"draft delete", draftDeleteAwaits("T1", "Dr1"), func(p *threadPage) {
			m := draftDeletedMsg{teamID: "T1", err: refusedBySlack("deleting draft", "draft_not_found")}
			m.draft.ID = "Dr1"
			p.settleDraftsDelete(m)
		}, "Slack did not delete the draft: draft_not_found"},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, _, _ := pageApp(t, nil)
			p := &app.threadPage
			p.outcomes = append(p.outcomes, pageOutcome{Outcome: gui.Outcome{ID: "k", State: gui.Pending}, awaits: c.awaits})
			c.settle(p)
			if o := p.outcomes[len(p.outcomes)-1]; o.State != gui.Failed || o.Reason != c.want {
				t.Errorf("outcome %s %q, want failed %q", o.State, o.Reason, c.want)
			}
		})
	}
}

// The same through the page for the writes whose sentence is made as
// Slack answers: a form's submit, a forward, a copied link and an opened
// conversation. The terminal's toast for a forward stays the key's.
func TestPageSaysSlacksOwnWordsOfAFailedWrite_ThroughThePage(t *testing.T) {
	t.Run("form", func(t *testing.T) {
		a, _, pageURL := openPageAnnotateForm(t)
		p := &a.threadPage
		p.outcomes = append(p.outcomes, pageOutcome{Outcome: gui.Outcome{ID: "k", State: gui.Pending}, awaits: "k"})
		p.settleForm(pageFormSubmittedMsg{key: "k", viewID: "V00000VIEW1", err: refusedBySlack("submitting view", "not_found")})
		p.outcomesGen++
		a.Update(threadPageNoopMsg{})
		if o := pageOutcomeOf(t, pageURL, "k"); o != "failed Slack did not take the form (not_found)." {
			t.Errorf("outcome %q", o)
		}
	})
	t.Run("forward", func(t *testing.T) {
		app, _, pageURL := moreApp(t)
		app.SetMessageService(core.NewMessageService(core.MessageServiceFuncs{
			Forward: func(context.Context, string, ids.ChannelID, ids.MessageTS, ids.ThreadTS, ids.ChannelID) (core.ForwardResult, error) {
				return core.ForwardResult{}, refusedBySlack("forwarding message", "restricted_action")
			},
		}))
		runBack(app, pageAct(t, app, moreOn(gui.ActionForward, "f1", "", "6.0", &gui.ForwardTo{To: "C2"})))
		if o := pageOutcomeOf(t, pageURL, "f1"); o != "failed Slack did not forward it (restricted_action)." {
			t.Errorf("outcome %q", o)
		}
		if toast := app.statusbar.Toast(); toast != "Failed to forward message: forwarding message: restricted_action" {
			t.Errorf("the terminal toasts %q, want the key's toast", toast)
		}
	})
	t.Run("copy link", func(t *testing.T) {
		app, _, pageURL := moreApp(t)
		app.SetMessageService(core.NewMessageService(core.MessageServiceFuncs{
			Permalink: func(context.Context, ids.ChannelID, ids.MessageTS, ids.ThreadTS) (string, error) {
				return "", refusedBySlack("getting permalink", "channel_not_found")
			},
		}))
		runBack(app, pageAct(t, app, moreOn(gui.ActionCopy, "c1", "", "6.0", &gui.Copy{What: gui.CopyLink})))
		if o := pageOutcomeOf(t, pageURL, "c1"); o != "failed Slack gave no link for this message (channel_not_found)." {
			t.Errorf("outcome %q", o)
		}
	})
	t.Run("open a conversation", func(t *testing.T) {
		app, f, pageURL := peoplePage(t)
		f.openErr = refusedBySlack("opening conversation", "cannot_dm_bot")
		runOn(app, pageAct(t, app, openDMAct("o1", []string{"U2"}, []string{"Owen"})))
		if o := pageOutcomeOf(t, pageURL, "o1"); o != "failed Slack did not open the conversation (cannot_dm_bot)." {
			t.Errorf("outcome %q", o)
		}
	})
	t.Run("a session's link", func(t *testing.T) {
		app, fakes, k, pageURL, _ := followApp(t, true, true)
		fakes.link = func(string, string) (string, error) {
			return "", refusedBySlack("getting permalink", "channel_not_found")
		}
		if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "failed Slack gave no link for this thread (channel_not_found), so nothing was started." {
			t.Errorf("outcome %q", got)
		}
	})
}
