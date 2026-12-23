package main

import (
	"context"
	"testing"
	"time"

	"github.com/gammons/slk/internal/draftmodel"
	slackclient "github.com/gammons/slk/internal/slack"
)

// unheardDraft is an engine whose first save of C1 reached Slack and
// was answered with an error: Slack holds the draft "typed", and the
// engine knows no draft of C1.
func unheardDraft(t *testing.T) (*walkSlack, *draftEngine, draftDest) {
	t.Helper()
	slack := &walkSlack{how: draftmodel.TookThenError, armed: true}
	engine := newDraftEngine(slack, draftWalkTeam)
	dest := draftDest{"C1", ""}
	if _, err := engine.Save(context.Background(), dest, "typed", time.Unix(1, 0), nil); err == nil {
		t.Fatal("the save was answered without an error: the test's Slack is off")
	}
	if slack.byDest(dest) == nil {
		t.Fatal("Slack holds no draft of C1: the test's Slack is off")
	}
	if _, knows := engine.entry(dest); knows {
		t.Fatal("the engine knows a draft of C1 whose id it never heard")
	}
	return slack, engine, dest
}

func TestDraftEngine_DiscardAfterAnUnansweredCreateDeletesTheDraftSlackMade(t *testing.T) {
	slack, engine, dest := unheardDraft(t)
	if err := engine.Discard(context.Background(), dest); err != nil {
		t.Fatalf("Discard: %v", err)
	}
	if d := slack.byDest(dest); d != nil {
		t.Errorf("after the discard Slack still holds the draft %q of C1: the next list of the drafts puts it back in the box", d.text)
	}
}

func TestSendWithDraft_AfterAnUnansweredCreateMarksTheDraftSent(t *testing.T) {
	slack, engine, dest := unheardDraft(t)
	if _, _, _, err := sendWithDraft(context.Background(), slack, engine, dest.channelID, dest.threadTS, "typed", false); err != nil {
		t.Fatalf("sendWithDraft: %v", err)
	}
	if len(slack.messages) != 1 {
		t.Fatalf("Slack took %d messages, want 1", len(slack.messages))
	}
	if d := slack.byDest(dest); d != nil {
		t.Errorf("after the send Slack still holds the draft %q of C1: the next list of the drafts puts the sent text back in the box", d.text)
	}
}

// A create Slack refused outright leaves nothing to learn: one list,
// and the next discard makes no call.
func TestDraftEngine_ListsOnceAfterAnUnansweredCreate(t *testing.T) {
	slack := &walkSlack{how: draftmodel.Refused, armed: true}
	lists := &countingLists{walkSlack: slack}
	engine := newDraftEngine(lists, draftWalkTeam)
	dest := draftDest{"C1", ""}
	if _, err := engine.Save(context.Background(), dest, "typed", time.Unix(1, 0), nil); err == nil {
		t.Fatal("the save was answered without an error: the test's Slack is off")
	}
	for range 2 {
		if err := engine.Discard(context.Background(), dest); err != nil {
			t.Fatalf("Discard: %v", err)
		}
	}
	if lists.n != 1 {
		t.Errorf("the engine listed the drafts %d times over two discards, want once", lists.n)
	}
}

type countingLists struct {
	*walkSlack
	n int
}

func (c *countingLists) ListDrafts(ctx context.Context) ([]slackclient.Draft, error) {
	c.n++
	return c.walkSlack.ListDrafts(ctx)
}

// anotherDevicesDraft is an engine whose first save of C1 never reached
// Slack, and a Slack that holds a draft of C1 he typed on another
// device.
func anotherDevicesDraft(t *testing.T) (*walkSlack, *draftEngine, draftDest) {
	t.Helper()
	slack := &walkSlack{how: draftmodel.Refused, armed: true}
	engine := newDraftEngine(slack, draftWalkTeam)
	dest := draftDest{"C1", ""}
	if _, err := engine.Save(context.Background(), dest, "typed in slk", time.Unix(1, 0), nil); err == nil {
		t.Fatal("the save was answered without an error: the test's Slack is off")
	}
	slack.drafts = append(slack.drafts, &walkDraft{id: "DrPhone", dest: dest, text: "typed on the phone", rev: 1})
	return slack, engine, dest
}

// The create never reached Slack, and the draft the list shows is one
// he typed on another device: emptying the box in slk leaves it.
func TestDraftEngine_DiscardAfterACreateThatNeverReachedSlackLeavesAnotherDevicesDraft(t *testing.T) {
	for _, listedFirst := range []bool{false, true} {
		slack, engine, dest := anotherDevicesDraft(t)
		if listedFirst {
			// slk lists the drafts in between, as it does when Slack
			// says they changed: the engine then knows the draft's id.
			if _, err := engine.Load(context.Background()); err != nil {
				t.Fatalf("Load: %v", err)
			}
		}
		if err := engine.Discard(context.Background(), dest); err != nil {
			t.Fatalf("Discard: %v", err)
		}
		if slack.byDest(dest) == nil {
			t.Errorf("slk deleted DrPhone, a draft another device made (listed in between: %v); slk's own create never reached Slack", listedFirst)
		}
	}
}

func TestSendWithDraft_AfterACreateThatNeverReachedSlackLeavesAnotherDevicesDraft(t *testing.T) {
	slack, engine, dest := anotherDevicesDraft(t)
	if _, _, _, err := sendWithDraft(context.Background(), slack, engine, dest.channelID, dest.threadTS, "typed in slk", false); err != nil {
		t.Fatalf("sendWithDraft: %v", err)
	}
	if len(slack.messages) != 1 {
		t.Fatalf("Slack took %d messages, want 1", len(slack.messages))
	}
	if slack.byDest(dest) == nil {
		t.Errorf("the send marked DrPhone sent, a draft another device made that holds other text")
	}
}

// A later save that wrote over the draft Slack holds makes it slk's:
// the answer to that save was lost too, and the discard deletes it.
func TestDraftEngine_DiscardAfterUnansweredSavesDeletesTheDraftThatHoldsALaterText(t *testing.T) {
	slack, engine, dest := unheardDraft(t)
	slack.how, slack.armed = draftmodel.TookThenError, true
	if _, err := engine.Save(context.Background(), dest, "typed on", time.Unix(2, 0), nil); err == nil {
		t.Fatal("the second save was answered without an error: the test's Slack is off")
	}
	if d := slack.byDest(dest); d == nil || d.text != "typed on" {
		t.Fatalf("Slack's draft of C1 is %+v, want it to hold the second save's text: the test's Slack is off", d)
	}
	if err := engine.Discard(context.Background(), dest); err != nil {
		t.Fatalf("Discard: %v", err)
	}
	if d := slack.byDest(dest); d != nil {
		t.Errorf("after the discard Slack still holds the draft %q of C1, which slk wrote", d.text)
	}
}

// Another device's draft is there when slk first saves: Slack refuses a
// second draft, the engine lists the drafts to write over that one, and
// the write never reaches Slack. The engine knows the draft's id from
// that list, and emptying the box in slk still leaves it.
func TestDraftEngine_DiscardAfterAWriteOverThatNeverReachedSlackLeavesAnotherDevicesDraft(t *testing.T) {
	dest := draftDest{"C1", ""}
	slack := &walkSlack{how: draftmodel.Refused, armed: true}
	slack.drafts = append(slack.drafts, &walkDraft{id: "DrPhone", dest: dest, text: "typed on the phone", rev: 1})
	engine := newDraftEngine(slack, draftWalkTeam)
	if _, err := engine.Save(context.Background(), dest, "typed in slk", time.Unix(1, 0), nil); err == nil {
		t.Fatal("the save was answered without an error: the test's Slack is off")
	}
	if err := engine.Discard(context.Background(), dest); err != nil {
		t.Fatalf("Discard: %v", err)
	}
	if d := slack.byDest(dest); d == nil || d.text != "typed on the phone" {
		t.Errorf("after the discard Slack's draft of C1 is %+v, want the other device's left as it was", d)
	}
}

// A draft the engine knew before a save went unanswered is the same
// draft whatever the answer: a send from there marks it sent.
func TestSendWithDraft_AfterAnUnansweredUpdateOfAKnownDraftMarksItSent(t *testing.T) {
	dest := draftDest{"C1", ""}
	slack := &walkSlack{}
	engine := newDraftEngine(slack, draftWalkTeam)
	if _, err := engine.Save(context.Background(), dest, "typed", time.Unix(1, 0), nil); err != nil {
		t.Fatalf("Save: %v", err)
	}
	slack.how, slack.armed = draftmodel.Refused, true
	if _, err := engine.Save(context.Background(), dest, "typed on", time.Unix(2, 0), nil); err == nil {
		t.Fatal("the second save was answered without an error: the test's Slack is off")
	}
	if _, _, _, err := sendWithDraft(context.Background(), slack, engine, dest.channelID, dest.threadTS, "typed on", false); err != nil {
		t.Fatalf("sendWithDraft: %v", err)
	}
	if d := slack.byDest(dest); d != nil {
		t.Errorf("after the send Slack still holds the draft %q of C1: the next list of the drafts puts sent text back in the box", d.text)
	}
}
