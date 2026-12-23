package main

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"testing"
	"time"

	slackclient "github.com/gammons/slk/internal/slack"
	"github.com/gammons/slk/internal/slack/mrkdwn"
	"github.com/slack-go/slack"
)

// draftHolding is the draft id of C1 as a list shows it, holding text.
func draftHolding(id, text string) slackclient.Draft {
	d := attached(id, "C1", "", "3.0")
	d.Blocks = slack.Blocks{BlockSet: []slack.Block{mrkdwn.Convert(text)}}
	return d
}

var draftChanged = slack.SlackErrorResponse{Err: "draft_has_conflict"}

// Slack's answer to a post whose draft changed since slk last heard of
// it is taken from its public chat.postMessage docs (draft_has_conflict)
// and was never captured: these tests assume it posts nothing.

// Another device typed on the draft and saved it, and he pressed Enter
// here on the older text: the message goes out, and the draft stays,
// with the words typed on the other device.
func TestSendWithDraft_ADraftChangedElsewhereIsPostedPlainlyAndKept(t *testing.T) {
	api := &fakeDraftAPI{}
	e := newDraftEngine(api, "T1")
	ctx := context.Background()
	_, _ = e.Save(ctx, c1, "hello", time.Time{}, nil)
	s := &fakeSender{refusal: draftChanged}
	if _, _, _, err := sendWithDraft(ctx, s, e, "C1", "", "hello", false); err != nil {
		t.Fatal(err)
	}
	if fmt.Sprint(s.calls) != "[draft C1 Dr1 plain C1]" {
		t.Errorf("sends = %v, want the post with the draft, refused, and the post without it", s.calls)
	}
	if got := api.Calls(); slices.Contains(got, "delete Dr1") {
		t.Errorf("calls = %v: the draft was deleted, with what the other device typed on it", got)
	}
	if ent, knows := e.entry(c1); knows {
		t.Errorf("the engine still knows the draft %+v: its next save would write over the other device's text without saying so", ent)
	}
}

// The change may be slk's own: a save of the draft whose answer never
// came. Slack's draft then holds what that save wrote, the message says
// it or what he made of it since, and the draft goes with the message.
func TestSendWithDraft_ADraftChangedByAnUnansweredSaveOfSlksOwnIsDeleted(t *testing.T) {
	api := &fakeDraftAPI{}
	e := newDraftEngine(api, "T1")
	ctx := context.Background()
	_, _ = e.Save(ctx, c1, "hel", time.Time{}, nil)
	api.update = func(string, slackclient.DraftWrite) (slackclient.Draft, error) {
		return slackclient.Draft{}, errors.New("the answer never came")
	}
	_, _ = e.Save(ctx, c1, "hello", time.Time{}, nil)
	api.list = func() ([]slackclient.Draft, error) { return []slackclient.Draft{draftHolding("Dr1", "hello")}, nil }
	s := &fakeSender{refusal: draftChanged}
	if _, _, _, err := sendWithDraft(ctx, s, e, "C1", "", "hello there", false); err != nil {
		t.Fatal(err)
	}
	if got := api.Calls(); got[len(got)-1] != "delete Dr1" {
		t.Errorf("calls = %v, want a final delete Dr1: the draft holds text slk wrote, and the next list would put it back in the box", got)
	}
}

// After such a save another device can still have changed the draft:
// it stays when it holds text no save of slk's wrote.
func TestSendWithDraft_ADraftChangedElsewhereAfterAnUnansweredSaveIsKept(t *testing.T) {
	api := &fakeDraftAPI{}
	e := newDraftEngine(api, "T1")
	ctx := context.Background()
	_, _ = e.Save(ctx, c1, "hel", time.Time{}, nil)
	api.update = func(string, slackclient.DraftWrite) (slackclient.Draft, error) {
		return slackclient.Draft{}, errors.New("the answer never came")
	}
	_, _ = e.Save(ctx, c1, "hello", time.Time{}, nil)
	api.list = func() ([]slackclient.Draft, error) {
		return []slackclient.Draft{draftHolding("Dr1", "hello and more from the phone")}, nil
	}
	s := &fakeSender{refusal: draftChanged}
	if _, _, _, err := sendWithDraft(ctx, s, e, "C1", "", "hello", false); err != nil {
		t.Fatal(err)
	}
	if got := api.Calls(); slices.Contains(got, "delete Dr1") {
		t.Errorf("calls = %v: the draft was deleted, with what the other device typed on it", got)
	}
}

// postUnanswered is a fakeSender whose post without the draft's fields
// comes back with an error: Slack refused it, or took it and the answer
// was lost.
type postUnanswered struct{ *fakeSender }

func (s postUnanswered) SendMessage(ctx context.Context, ch, text string) (string, string, *slack.RichTextBlock, error) {
	_, _, _, _ = s.fakeSender.SendMessage(ctx, ch, text)
	return "", "", nil, errors.New("the answer never came")
}

// The draft changed on another device, Slack refused its fields, and
// the post without them came back with an error. The text is back in
// his box; if Slack took the message, its echo empties the box and the
// tick discards the conversation's draft. The engine has forgotten the
// draft by then, so the discard deletes nothing: the draft holds the
// words typed on the other device.
func TestSendWithDraft_ADraftChangedElsewhereIsForgottenAlsoWhenThePostFails(t *testing.T) {
	api := &fakeDraftAPI{}
	e := newDraftEngine(api, "T1")
	ctx := context.Background()
	_, _ = e.Save(ctx, c1, "hello", time.Time{}, nil)
	s := postUnanswered{&fakeSender{refusal: draftChanged}}
	if _, _, _, err := sendWithDraft(ctx, s, e, "C1", "", "hello", false); err == nil {
		t.Fatal("the send answered no error, want the post's")
	}
	if fmt.Sprint(s.calls) != "[draft C1 Dr1 plain C1]" {
		t.Errorf("sends = %v, want the post with the draft, refused, and the post without it", s.calls)
	}
	if ent, knows := e.entry(c1); knows {
		t.Errorf("the engine still knows the draft %+v after Slack refused its fields for a change: a discard of the conversation deletes it (forgetChanged in cmd/slk/drafts_changed_fork.go)", ent)
	}
	if err := e.Discard(ctx, c1); err != nil {
		t.Fatal(err)
	}
	if got := api.Calls(); slices.Contains(got, "delete Dr1") {
		t.Errorf("calls = %v: the discard deleted the draft, with what the other device typed on it", got)
	}
}

// A draft that is gone or sent is still known when the post without its
// fields fails, as upstream has it: the next save meets the refusal and
// recovers.
func TestSendWithDraft_ADraftGoneIsStillKnownWhenThePostFails(t *testing.T) {
	api := &fakeDraftAPI{}
	e := newDraftEngine(api, "T1")
	ctx := context.Background()
	_, _ = e.Save(ctx, c1, "hello", time.Time{}, nil)
	s := postUnanswered{&fakeSender{refusal: slack.SlackErrorResponse{Err: "draft_already_sent"}}}
	_, _, _, _ = sendWithDraft(ctx, s, e, "C1", "", "hello", false)
	if _, knows := e.entry(c1); !knows {
		t.Errorf("the engine forgot a draft Slack said was sent, where the post without it failed: only a draft that changed is forgotten then")
	}
}
