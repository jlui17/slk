package ui

import (
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ui/messages"
)

// What the orders of two slks (sendwalk_twoslks_fork_test.go) do not
// show of drafts_sentelsewhere_fork.go: they look once both slks are at
// rest, and their words are each typed once.

// goneTwoSlks is two slks of one account on one Slack, each showing
// T1/C1. The first types t001, t002; the second t501, t502.
func goneTwoSlks(t *testing.T) (first, second *swWorld, slack *swSlack) {
	t.Helper()
	slack = newSendSlack()
	first = newSendWorldWith(t, slack, sendWalkKnownAll(), swPageOff)
	second = newSendWorldWith(t, slack, sendWalkKnownAll(), swPageOff)
	first.name, second.name, second.words = "the first slk", "the second slk", 500
	t.Cleanup(first.close)
	t.Cleanup(second.close)
	return first, second, slack
}

// goneDo makes the steps of one slk. A step's move that has no place
// (i for a box he types in already) is passed over, as the orders of
// two slks do.
func goneDo(w *swWorld, steps ...swStep) {
	for _, step := range steps {
		for _, mv := range step.moves {
			w.do(mv)
		}
	}
}

// goneHears is the socket bringing w the message Slack took last.
func goneHears(w *swWorld, slack *swSlack) {
	p := slack.posts[len(slack.posts)-1]
	w.update(NewMessageMsg{TeamID: p.team, ChannelID: p.channel, Message: p.item()})
}

var goneKey = core.DraftKey{TeamID: "T1", ChannelID: "C1"}

// The second slk listed the first's draft and he typed on in its box.
// The first slk sends the draft, and the socket brings the second the
// message. The second slk's save of its box is refused, the draft was
// sent: the sent text leaves the box in that update, and no draft is
// made with it. The next save makes a draft of what he typed on.
func TestDraftSentElsewhere_ItsTextLeavesTheBoxAndIsInNoNewDraft(t *testing.T) {
	first, second, slack := goneTwoSlks(t)
	goneDo(first, swTypesAndSlackSaves) // t001
	goneDo(second, swListsAndTypes)     // t001, and t501 typed on
	goneDo(first, swSendsIt)
	goneHears(second, slack)
	if got := landedBox(second); got != " t001 t501" {
		t.Fatalf("before its save is refused the second slk's box holds %q, want %q: nothing has told it the draft is gone", got, " t001 t501")
	}
	goneDo(second, swSlackSaves, swHearsSaved)
	if got := landedBox(second); got != " t501" {
		t.Errorf("Slack refused the save of a draft that was sent, and slk shows the message it went out as: the box holds %q, want %q (draftSentElsewhere in internal/ui/drafts_sentelsewhere_fork.go)", got, " t501")
	}
	if d, has := slack.account.Drafts[goneKey]; has {
		t.Errorf("Slack has the draft %q of T1/C1: the refused save made a draft all the same", d.Text)
	}
	goneDo(second, swSlackSaves, swHearsSaved)
	if got := slack.account.Drafts[goneKey].Text; got != " t501" {
		t.Errorf("after the next save Slack's draft of T1/C1 holds %q, want %q", got, " t501")
	}
}

// The first slk wrote its own text over the second's draft and sent
// that: the draft is sent, and the second slk's text was in no message.
// It stays in the box, and the next save makes a draft of all of it.
func TestDraftSentElsewhere_TextThatWentOutInNoMessageStays(t *testing.T) {
	first, second, slack := goneTwoSlks(t)
	goneDo(second, swTypesAndSlackSaves)               // t501
	goneDo(first, swTypes, swSlackSaves, swHearsSaved) // t001, over the second's draft
	goneDo(first, swSendsIt)
	goneHears(second, slack)
	goneDo(second, swTypes, swSlackSaves, swHearsSaved) // t502 typed on: refused, the draft was sent
	if got := landedBox(second); got != " t501 t502" {
		t.Fatalf("the draft went out as %q, and the box holds %q, want all he typed here %q: only text a message of his holds leaves the box", slack.posts[0].text, got, " t501 t502")
	}
	goneDo(second, swSlackSaves, swHearsSaved)
	if got := slack.account.Drafts[goneKey].Text; got != " t501 t502" {
		t.Errorf("after the next save Slack's draft of T1/C1 holds %q, want %q", got, " t501 t502")
	}
}

// He said "on it" in the conversation before he drafted it again. The
// draft is sent from the other slk and typed on here; the message of
// before is not the one the draft went out as, the new one is.
func TestDraftSentElsewhere_AnOlderMessageOfHisWithTheSameWordsIsNotIt(t *testing.T) {
	first, second, slack := goneTwoSlks(t)
	earlier := shownHis("5000.000001", "on it")
	shownLoads(second, earlier)
	landedDo(t, second, swHe(swInsert))
	second.app.compose.SetValue("on it")
	goneDo(second, swSlackSaves, swHearsSaved)
	goneDo(first, swListsDrafts, swSendsIt)
	second.app.compose.SetValue("on it\nmore")
	goneDo(second, swSlackSaves, swHearsSaved)
	if got := landedBox(second); got != "on it\nmore" {
		t.Fatalf("slk shows only his message of before the draft, and the box holds %q, want %q: the message a draft went out as is newer than the draft", got, "on it\nmore")
	}
	shownLoads(second, earlier, slack.posts[0].item())
	if got := landedBox(second); got != "more" {
		t.Fatalf("slk shows the message the draft went out as, and the box holds %q, want %q", got, "more")
	}
}

// A list told the second slk the draft was gone, and it saved its box
// as a new draft before the message showed. He then deletes what he
// typed on, and the message shows: the box is empty, and the draft slk
// made of the sent text goes from Slack with it.
func TestDraftSentElsewhere_ADraftSlkMadeOfTheSentTextGoesWithIt(t *testing.T) {
	first, second, slack := goneTwoSlks(t)
	goneDo(first, swTypesAndSlackSaves)
	goneDo(second, swListsAndTypes)
	goneDo(first, swSendsIt)
	goneDo(second, swListsDrafts, swSlackSaves, swHearsSaved)
	second.app.compose.SetValue(" t001")
	goneDo(second, swSlackSaves, swHearsSaved)
	if got := slack.account.Drafts[goneKey].Text; got != " t001" {
		t.Fatalf("Slack's draft of T1/C1 holds %q, want the second slk's box %q: slk has not seen the message", got, " t001")
	}
	goneHears(second, slack)
	if got := landedBox(second); got != "" {
		t.Fatalf("the message shows and the box holds %q, want it empty", got)
	}
	if n := landedShown(second, slack.posts[0].ts); n != 1 {
		t.Fatalf("the message the draft went out as shows %d times, want once", n)
	}
	if second.app.selfSend.InFlight("C1") {
		t.Fatal("slk counts a send on its way from C1 after the message came: it would drop the next message of his there as an echo")
	}
	goneDo(second, swDiscards)
	if d, has := slack.account.Drafts[goneKey]; has {
		t.Errorf("Slack still has the draft %q of T1/C1, which slk made of text that is in a message: the next list puts it back in the box (failedSend.savedAgain)", d.Text)
	}
}

// He quits the second slk before its tick saved the box. The save at
// quit is refused, the draft was sent, and is made again at once with
// all the box holds (cmd/slk's saveAtQuit). slk is told, asks Slack for
// his messages since the draft, and the draft is saved again without
// the text that went out.
func TestDraftSentElsewhere_QuitSavesTheBoxWithoutTheSentText(t *testing.T) {
	first, second, slack := goneTwoSlks(t)
	goneDo(first, swTypesAndSlackSaves)
	goneDo(second, swListsAndTypes)
	goneDo(first, swSendsIt)

	changes := second.app.UnsyncedDrafts()
	if len(changes) != 1 || changes[0].Key != goneKey {
		t.Fatalf("at quit the drafts to save are %+v, want the one of T1/C1", changes)
	}
	save := &swCall{kind: "save", key: goneKey, team: "T1", text: changes[0].Text}
	if err, _ := slack.take(second, save, swOK).(error); !errors.Is(err, core.ErrDraftSent) {
		t.Fatalf("the save at quit answered %v, want core.ErrDraftSent: the first slk sent the draft", err)
	}
	slack.take(second, save, swOK)
	second.app.DraftsSentBeforeQuit([]core.DraftKey{goneKey})
	changed := second.app.DraftsLessSentText(time.Second, func(key core.DraftKey, since string) ([]messages.MessageItem, error) {
		return slack.hisSince(key, since, ""), nil
	})
	if len(changed) != 1 || changed[0].Key != goneKey || changed[0].Text != " t501" {
		t.Fatalf("Slack has the message the draft went out as, and the drafts to save again are %+v, want the one of T1/C1 as %q: saved as it is, the next slk offers the sent text again (DraftsSentBeforeQuit in internal/ui/sends_quit_fork.go)", changed, " t501")
	}
}

// goneQuits is what cmd/slk's shutdown does with w's App against the
// fake Slack (as swWorld.restart does, without the restart).
func goneQuits(w *swWorld, slack *swSlack) {
	var sent []core.DraftKey
	flush := func(changes []core.DraftChange) {
		for _, ch := range changes {
			c := &swCall{kind: "save", key: ch.Key, team: ch.Key.TeamID, text: ch.Text}
			if ch.Text == "" {
				c.kind = "discard"
			}
			if err, _ := slack.take(w, c, swOK).(error); errors.Is(err, core.ErrDraftSent) {
				sent = append(sent, ch.Key)
				slack.take(w, c, swOK)
			}
		}
	}
	flush(w.app.UnsyncedDrafts())
	w.app.DraftsSentBeforeQuit(sent)
	flush(w.app.DraftsLessSentText(time.Second, func(key core.DraftKey, since string) ([]messages.MessageItem, error) {
		return slack.hisSince(key, since, ""), nil
	}))
}

// The second slk's save was refused, the draft was sent, and its socket
// is late: the sent text still stands in the box. He deletes what he
// typed on and quits before the next tick. The save at quit makes a
// draft of the box, which is the sent text; Slack then says it has the
// message, and the box is empty. That draft goes too: left at Slack,
// the next slk offers the sent text again.
func TestDraftSentElsewhere_QuitAfterARefusedSaveLeavesNoDraftOfTheSentText(t *testing.T) {
	for _, box := range []string{" t001", " t001\n", " t001 "} {
		t.Run(fmt.Sprintf("%q", box), func(t *testing.T) {
			first, second, slack := goneTwoSlks(t)
			goneDo(first, swTypesAndSlackSaves)
			goneDo(second, swListsAndTypes)
			goneDo(first, swSendsIt)
			goneDo(second, swSlackSaves, swHearsSaved) // refused: the draft was sent
			if d, has := slack.account.Drafts[goneKey]; has {
				t.Fatalf("Slack has a draft %q after the refused save", d.Text)
			}
			if got := landedBox(second); got != " t001 t501" {
				t.Fatalf("after the refused save the box holds %q", got)
			}
			second.app.compose.SetValue(box)
			second.update(struct{}{})
			goneQuits(second, slack)
			if d, has := slack.account.Drafts[goneKey]; has {
				t.Errorf("after quit Slack holds the draft %q of T1/C1 and the message %q: the next slk offers the sent text again (failedSend.savedAgain in DraftsLessSentText, internal/ui/sends_quit_fork.go)", d.Text, slack.posts[0].text)
			}
		})
	}
}

// The same with what he typed on still in the box: the draft the save
// at quit made is saved again without the sent text.
func TestDraftSentElsewhere_QuitAfterARefusedSaveKeepsWhatHeTypedOn(t *testing.T) {
	first, second, slack := goneTwoSlks(t)
	goneDo(first, swTypesAndSlackSaves)
	goneDo(second, swListsAndTypes)
	goneDo(first, swSendsIt)
	goneDo(second, swSlackSaves, swHearsSaved)
	goneQuits(second, slack)
	if got := slack.account.Drafts[goneKey].Text; got != " t501" {
		t.Errorf("after quit Slack's draft holds %q, want %q", got, " t501")
	}
}

// The save was refused, the draft was sent. The next save of the box,
// which he cut back to the sent text, reaches Slack with its answer
// lost. Then the message shows and the box is empty: slk does not know
// whether Slack holds a draft of the conversation, and discards it.
func TestDraftSentElsewhere_ASaveWithItsAnswerLostIsDiscardedWhenTheMessageShows(t *testing.T) {
	first, second, slack := goneTwoSlks(t)
	goneDo(first, swTypesAndSlackSaves)
	goneDo(second, swListsAndTypes)
	goneDo(first, swSendsIt)
	goneDo(second, swSlackSaves, swHearsSaved) // refused: the draft was sent
	second.app.compose.SetValue(" t001")
	for _, mv := range []swMove{swHe(swTick, swTwoSeconds), swHe(swTick, swTwoSeconds), swSlackTakesAndErrors("save"), swSlkHears("save")} {
		if _, ok := second.do(mv); !ok {
			t.Fatalf("no place for %+v", mv)
		}
	}
	if d := slack.account.Drafts[goneKey]; d.Text != " t001" {
		t.Fatalf("after the save whose answer was lost Slack's draft holds %q, want %q", d.Text, " t001")
	}
	goneHears(second, slack)
	if got := landedBox(second); got != "" {
		t.Fatalf("the message shows and the box holds %q, want it empty", got)
	}
	for range 3 {
		second.clock = second.clock.Add(2 * time.Minute)
		second.update(draftTickMsg{})
		second.letAllIn()
	}
	if d, has := slack.account.Drafts[goneKey]; has {
		t.Errorf("the box is empty, the message %q shows, and Slack still holds the draft %q (draftAtSlackUnknown in takeOutPutBack, internal/ui/sends_landed_fork.go)", slack.posts[0].text, d.Text)
	}
}

// A list of the drafts lands in the second slk while its save of the
// box is on its way, and no longer shows the draft the first slk sent.
// The list starts the watch for the sent text all the same: the rows
// are the list's from then on, and the save's answer finds no draft to
// tell the text by. Once the message shows, the sent text leaves the
// box.
func TestDraftSentElsewhere_AListThatLandsWhileASaveIsOnItsWayStartsTheWatch(t *testing.T) {
	listLands := func(t *testing.T, second *swWorld) {
		for _, mv := range []swMove{swHe(swList, swT1), swSlackTakes("load"), swSlkHears("load")} {
			if _, ok := second.do(mv); !ok {
				t.Fatalf("no place for %+v", mv)
			}
		}
	}
	t.Run("the tick's save", func(t *testing.T) {
		first, second, slack := goneTwoSlks(t)
		goneDo(first, swTypesAndSlackSaves)
		goneDo(second, swListsAndTypes)
		goneDo(first, swSendsIt)
		for _, mv := range []swMove{swHe(swTick, swTwoSeconds), swHe(swTick, swTwoSeconds)} {
			second.do(mv)
		}
		if _, busy := second.app.drafts.inflight[goneKey]; !busy {
			t.Fatalf("no save of T1/C1 is on its way")
		}
		listLands(t, second)
		for _, mv := range []swMove{swSlackTakes("save"), swSlkHears("save")} {
			if _, ok := second.do(mv); !ok {
				t.Fatalf("no place for %+v", mv)
			}
		}
		goneHears(second, slack)
		goneDo(second, swSlackSaves, swHearsSaved)
		goneDo(second, swListsDrafts)
		if got := landedBox(second); got != " t501" {
			t.Errorf("the message %q shows and the box holds %q, want %q (goneDraftsListed in internal/ui/drafts_sentelsewhere_fork.go)", slack.posts[0].text, got, " t501")
		}
		if got := slack.account.Drafts[goneKey].Text; got != " t501" {
			t.Errorf("Slack's draft of T1/C1 holds %q, want %q", got, " t501")
		}
	})
	// The answer cmd/slk's engine gives when its update of the sent
	// draft was already on its way as the list landed.
	t.Run("a save refused because the draft was sent", func(t *testing.T) {
		first, second, slack := goneTwoSlks(t)
		goneDo(first, swTypesAndSlackSaves)
		goneDo(second, swListsAndTypes)
		goneDo(first, swSendsIt)
		a := second.app
		box := landedBox(second)
		a.drafts.inflight[goneKey] = box // the tick's save is on its way
		gen := a.drafts.genPtr(goneKey).Load()
		listLands(t, second)
		second.update(draftSavedMsg{key: goneKey, text: box, gen: gen, err: core.ErrDraftSent})
		goneHears(second, slack)
		if got := landedBox(second); got != " t501" {
			t.Errorf("the save was refused (the draft was sent), the message %q shows, and the box holds %q, want %q (goneDraftsListed in internal/ui/drafts_sentelsewhere_fork.go)", slack.posts[0].text, got, " t501")
		}
	})
}

// The second slk typed on the draft and saved it; he presses Enter in
// the first, on the older text. Slack refuses the draft's fields, takes
// the message without them, and the answer to that post is lost: the
// text is back in the first slk's box. Then the echo comes, the box is
// empty, and the first slk's tick discards. The draft stays at Slack,
// with the words typed on the second slk: the first slk forgot it when
// its fields were refused.
func TestDraftChangedElsewhere_StaysWhenThePostsAnswerIsLost(t *testing.T) {
	first, second, slack := goneTwoSlks(t)
	goneDo(first, swTypesAndSlackSaves)
	goneDo(second, swListsAndTypes)
	goneDo(second, swSlackSaves, swHearsSaved)
	for _, mv := range []swMove{swHe(swEnter), swSlackTakesAndErrors("post"), swSlkHears("post")} {
		if _, ok := first.do(mv); !ok {
			t.Fatalf("no place for %+v", mv)
		}
	}
	if n := len(slack.posts); n != 1 {
		t.Fatalf("Slack holds %d messages", n)
	}
	if got, d := landedBox(first), slack.account.Drafts[goneKey].Text; got != " t001" || d != " t001 t501" {
		t.Fatalf("after the lost answer the first slk's box holds %q and Slack's draft %q", got, d)
	}
	goneHears(first, slack)
	for range 3 {
		first.clock = first.clock.Add(2 * time.Minute)
		first.update(draftTickMsg{})
		first.letAllIn()
	}
	if got := landedBox(first); got != "" {
		t.Errorf("after the echo the first slk's box holds %q, want it empty", got)
	}
	if d, has := slack.account.Drafts[goneKey]; !has || d.Text != " t001 t501" {
		t.Errorf("the message %q went out, and Slack's draft is %q (there: %v), want %q: it holds the words typed on the second slk (draftmodel.Slack.Send, as cmd/slk's forgetChanged)", slack.posts[0].text, d.Text, has, " t001 t501")
	}
}

// The same with the post's answer heard.
func TestDraftChangedElsewhere_StaysWhenThePostIsAnswered(t *testing.T) {
	first, second, slack := goneTwoSlks(t)
	goneDo(first, swTypesAndSlackSaves)
	goneDo(second, swListsAndTypes)
	goneDo(second, swSlackSaves, swHearsSaved)
	goneDo(first, swSendsIt)
	goneHears(first, slack)
	for range 3 {
		first.clock = first.clock.Add(2 * time.Minute)
		first.update(draftTickMsg{})
		first.letAllIn()
	}
	if d, has := slack.account.Drafts[goneKey]; !has || d.Text != " t001 t501" {
		t.Errorf("the message %q went out, and Slack's draft is %q (there: %v), want %q", slack.posts[0].text, d.Text, has, " t001 t501")
	}
}
