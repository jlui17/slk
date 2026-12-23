package ui

import (
	"fmt"
	"slices"
	"sort"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core"
)

// Two slks on one account. A draft is not in the cache: each slk holds
// its boxes in memory and they meet only at Slack, which each slk lists
// when it connects or switches workspace. So what one slk does reaches
// the other through Slack alone, and the order of their calls decides
// what the other sees. This file runs two real Apps on one fake Slack
// (sendwalk_fork_test.go) through every order of two short runs. The
// socket brings each slk the messages the other sent, either as Slack
// takes them or late, when both have made their steps; every order is
// run both ways. It holds, once both are at rest and each has listed
// the drafts again:
//
//   - no word he typed is in two messages;
//   - a word that is in a message is in no box of either slk and in no
//     draft at Slack;
//   - a word he typed and neither sent nor deleted is still in a box or
//     in Slack's draft;
//   - where only one slk typed in the conversation, both slks' boxes
//     hold what Slack's draft holds.

// swStep is one step of one slk's run: moves made together, with no
// move of the other slk between them.
type swStep struct {
	said  string
	moves []swMove
}

var (
	swTypesAndSlackSaves = swStep{"he types a word and Slack saves the draft", []swMove{
		swHe(swInsert), swHe(swType), swHe(swTick, swTwoSeconds), swHe(swTick, swTwoSeconds), swSlackTakes("save"), swSlkHears("save"),
	}}
	swPressesEnter   = swStep{"he presses Enter", []swMove{swHe(swInsert), swHe(swEnter)}}
	swSlackTakesPost = swStep{"Slack takes the message", []swMove{swSlackTakes("post")}}
	swHearsPost      = swStep{"slk hears the message was taken", []swMove{swSlkHears("post")}}
	swAsksList       = swStep{"slk asks for the drafts", []swMove{swHe(swList, swT1)}}
	swSlackLists     = swStep{"Slack answers the list", []swMove{swSlackTakes("load")}}
	swHearsList      = swStep{"slk hears the list", []swMove{swSlkHears("load")}}
	swDeletesText    = swStep{"he deletes the text", []swMove{swHe(swInsert), swHe(swClear)}}
	swDiscards       = swStep{"the draft tick discards the draft at Slack", []swMove{
		swHe(swTick, swTwoSeconds), swHe(swTick, swTwoSeconds), swSlackTakes("discard"), swSlkHears("discard"),
	}}
	swTypes          = swStep{"he types a word", []swMove{swHe(swInsert), swHe(swType)}}
	swSaveNeverLands = swStep{"the draft tick saves it, and the save never reaches Slack", []swMove{swHe(swTick, swTwoSeconds), swHe(swTick, swTwoSeconds), swSlackRefuses("save"), swSlkHears("save")}}
	swSlackSaves     = swStep{"the draft tick saves it and Slack takes the save", []swMove{swHe(swTick, swTwoSeconds), swHe(swTick, swTwoSeconds), swSlackTakes("save")}}
	swHearsSaved     = swStep{"slk hears the save", []swMove{swSlkHears("save")}}
	swLooksAway      = swStep{"he opens the conversation C2, and slk asks for the drafts", []swMove{swHe(swOpenConv, swC2), swHe(swList, swT1)}}
	swListsDrafts    = swStep{"slk lists the drafts", []swMove{swHe(swList, swT1), swSlackTakes("load"), swSlkHears("load")}}
	swTypesInOther   = swStep{"he opens the conversation C2 and types a word", []swMove{swHe(swOpenConv, swC2), swHe(swInsert), swHe(swType)}}
	swSendsIt        = swStep{"he presses Enter and Slack takes the message", []swMove{swHe(swInsert), swHe(swEnter), swSlackTakes("post"), swSlkHears("post")}}
	swQuitsAndStarts = swStep{"he quits slk and starts it again", []swMove{swHe(swRestart)}}
	swListsAndTypes  = swStep{"slk lists the drafts and he types a word", []swMove{swHe(swList, swT1), swSlackTakes("load"), swSlkHears("load"), swHe(swInsert), swHe(swType)}}
)

// swTwoCase is one pair of runs. The first slk's words are t001, t002;
// the second's are t501, t502.
type swTwoCase struct {
	name string
	a, b []swStep
	// deleted is the words he deletes in the runs.
	deleted []string
	// oneTypes says only one slk types in each conversation, so both
	// must end with what Slack holds.
	oneTypes bool
	// order, for a known breach that one order shows, is that order:
	// false is a step of the first slk. breaks is words of the sentence
	// it breaks.
	order  []bool
	breaks string
	// only, when set, says which orders the case is about: the others
	// are another case's.
	only func(order []bool) bool
	// socket, when set, is the one way the socket brings a slk the
	// other's messages that the case is about.
	socket swSocket
}

// swSocket is when the socket brings a slk the messages the other slk
// sent.
type swSocket int

const (
	swSocketEither swSocket = iota // the case is run both ways
	swSocketAtOnce                 // as Slack takes each
	swSocketLate                   // when both slks have made their steps
)

// swBefore says the first slk's step a comes before the second's step
// b in an order; both count from 0.
func swBefore(a, b int) func(order []bool) bool {
	return func(order []bool) bool {
		seen := [2]int{}
		for _, second := range order {
			i := 0
			if second {
				i = 1
			}
			if i == 0 && seen[0] == a {
				return true
			}
			if i == 1 && seen[1] == b {
				return false
			}
			seen[i]++
		}
		return false
	}
}

// swTwoCases must hold in every order.
var swTwoCases = []swTwoCase{
	{
		name:     "one slk sends a draft the other listed while it shows another conversation",
		a:        []swStep{swTypesAndSlackSaves, swPressesEnter, swSlackTakesPost, swHearsPost},
		b:        []swStep{swLooksAway, swSlackLists, swHearsList},
		oneTypes: true,
	},
	{
		name:     "one slk deletes a draft the other listed while it shows another conversation",
		a:        []swStep{swTypesAndSlackSaves, swDeletesText, swDiscards},
		b:        []swStep{swLooksAway, swSlackLists, swHearsList},
		deleted:  []string{"t001"},
		oneTypes: true,
	},
	// The other slk shows the conversation: the draft that is gone from
	// Slack leaves its box too (drafts_gone_fork.go).
	{
		name:     "one slk sends a draft the other listed and shows",
		a:        []swStep{swTypesAndSlackSaves, swPressesEnter, swSlackTakesPost, swHearsPost},
		b:        []swStep{swAsksList, swSlackLists, swHearsList},
		oneTypes: true,
	},
	{
		name:     "one slk deletes a draft the other listed and shows",
		a:        []swStep{swTypesAndSlackSaves, swDeletesText, swDiscards},
		b:        []swStep{swAsksList, swSlackLists, swHearsList},
		deleted:  []string{"t001"},
		oneTypes: true,
	},
	{
		name:     "each slk types in its own conversation",
		a:        []swStep{swTypes, swSlackSaves, swHearsSaved},
		b:        []swStep{swTypesInOther, swSlackSaves, swHearsSaved},
		oneTypes: true,
	},
	// The first slk's save never reached Slack, so the draft Slack has
	// when it empties its box is the second slk's, and stays
	// (cmd/slk/drafts_unheard_fork.go).
	{
		name:    "one slk's first save never reaches Slack and it deletes the text, and the other saves a draft there",
		a:       []swStep{swTypes, swSaveNeverLands, swDeletesText, swDiscards},
		b:       []swStep{swTypes, swSlackSaves, swHearsSaved, swQuitsAndStarts},
		deleted: []string{"t001"},
	},
	{
		name: "both slks type in one conversation",
		a:    []swStep{swTypes, swSlackSaves, swHearsSaved},
		b:    []swStep{swTypes, swSlackSaves, swHearsSaved},
	},
	// The second slk typed on in the draft the first then sent. Where
	// its save of the box came after Slack took the message, Slack
	// refuses it, and the sent text leaves the box when the message
	// shows (drafts_sentelsewhere_fork.go). Where the save came first,
	// the first slk sent older text than the draft held: the message
	// goes out and the draft stays, with the words typed on in the
	// second slk (cmd/slk/drafts_changed_fork.go). The second slk lists
	// after the first saved: before that there is no draft to list, and
	// the two type in one conversation, where the last to save wins.
	{
		name: "one slk sends a draft the other listed, shows and types on",
		a:    []swStep{swTypesAndSlackSaves, swPressesEnter, swSlackTakesPost, swHearsPost},
		b:    []swStep{swListsAndTypes, swSlackSaves, swHearsSaved},
		only: swBefore(0, 0),
	},
	// The same from the other side: the first slk typed on, saved and
	// started again, and the second, which listed the draft before,
	// sends its older text and begins a new draft over the one that
	// stayed.
	{
		name:  "one slk sends a draft the other typed on, saved and shows again, and starts a new one",
		a:     []swStep{swTypesAndSlackSaves, swTypesAndSlackSaves, swQuitsAndStarts},
		b:     []swStep{swListsDrafts, swSendsIt, swTypesAndSlackSaves},
		order: []bool{false, true, false, false, true, true},
	},
	// The same, where a list of the drafts told the second slk that the
	// draft was gone before its save.
	{
		name: "one slk sends a draft the other listed, shows and types on, and the other lists the drafts before it saves",
		a:    []swStep{swTypesAndSlackSaves, swSendsIt},
		b:    []swStep{swListsAndTypes, swListsDrafts, swSlackSaves, swHearsSaved},
		only: swBefore(1, 2),
		// With the socket late, the save after the list makes a draft of
		// the sent text: swKnownGoneDraftSavedAgain.
		socket: swSocketAtOnce,
	},
	// The first slk typed on in its draft after the second sent it and
	// began a new one: the second lists, sends and types between the
	// first slk's two saves. The first slk's second save is refused, the
	// sent text leaves its box, and its next save writes what he typed
	// on over the second's new draft
	// (TestSendWalk_ASaveAfterAnotherSlkSentTheDraftWritesOverItsNewOne).
	{
		name:  "one slk sends the other's draft and starts a new one, and the other types on and quits",
		a:     []swStep{swTypesAndSlackSaves, swTypesAndSlackSaves, swQuitsAndStarts},
		b:     []swStep{swListsDrafts, swSendsIt, swTypesAndSlackSaves},
		order: []bool{false, true, true, true, false, false},
	},
	// The first slk started again and its box holds the draft as Slack
	// has it; the second sends that draft and begins a new one. The
	// list shows the first slk a draft of the conversation, but not the
	// one it knew.
	{
		name: "one slk sends the draft the other shows untouched and starts a new one",
		a:    []swStep{swTypesAndSlackSaves, swQuitsAndStarts},
		b:    []swStep{swListsDrafts, swSendsIt, swTypesAndSlackSaves},
		only: swBefore(0, 0),
	},
}

// swTwoKnownCases is the breaches of sendWalkKnown that take two slks to
// show: some order of each case breaks a sentence today.
var swTwoKnownCases = map[string][]swTwoCase{
	swKnownGoneDraftSavedAgain: {
		// A list told the second slk the draft was gone, and the socket
		// had not brought it the message yet: its save made a new draft
		// of all its box held, and the first slk listed that draft.
		{
			name:   "one slk sends a draft the other typed on, and the other saves its box before the message shows there",
			a:      []swStep{swTypesAndSlackSaves, swSendsIt},
			b:      []swStep{swListsAndTypes, swListsDrafts, swSlackSaves, swHearsSaved},
			order:  []bool{false, true, false, true, true, true},
			socket: swSocketLate,
			breaks: "t001 is in a message and still in the first slk's box",
		},
	},
}

// swOrders is every order of n steps of the first slk and m of the
// second that keeps each slk's own order: false is a step of the
// first.
func swOrders(n, m int) [][]bool {
	if n == 0 && m == 0 {
		return [][]bool{nil}
	}
	var out [][]bool
	if n > 0 {
		for _, rest := range swOrders(n-1, m) {
			out = append(out, append([]bool{false}, rest...))
		}
	}
	if m > 0 {
		for _, rest := range swOrders(n, m-1) {
			out = append(out, append([]bool{true}, rest...))
		}
	}
	return out
}

// swTwoRun runs one order of a case and returns what it did and the
// sentence that broke, "" when none did. late says the socket brings
// each slk the other's messages only once both have made their steps.
func swTwoRun(t testing.TB, c swTwoCase, order []bool, late bool) (said []string, failed string) {
	slack := newSendSlack()
	a := newSendWorldWith(t, slack, sendWalkKnownAll(), swPageOff)
	b := newSendWorldWith(t, slack, sendWalkKnownAll(), swPageOff)
	a.name, b.name, b.words = "the first slk", "the second slk", 500
	defer a.close()
	defer b.close()
	worlds := []*swWorld{a, b}
	steps := [][]swStep{c.a, c.b}
	next := []int{0, 0}
	// The socket brings a slk each message the other slk sent; told is
	// how many of Slack's messages it has brought so far.
	told := 0
	socket := func() {
		for ; told < len(slack.posts); told++ {
			p := slack.posts[told]
			for _, w := range worlds {
				if p.by != w {
					w.update(NewMessageMsg{TeamID: p.team, ChannelID: p.channel, Message: p.item()})
					said = append(said, fmt.Sprintf("%s: the socket brings it the message %q the other slk sent", w.name, p.text))
				}
			}
		}
	}
	for _, second := range order {
		i := 0
		if second {
			i = 1
		}
		step := steps[i][next[i]]
		next[i]++
		for _, mv := range step.moves {
			worlds[i].do(mv)
		}
		said = append(said, fmt.Sprintf("%s: %s", worlds[i].name, step.said))
		if !late {
			socket()
		}
	}
	socket()
	// Both come to rest, each lists the drafts again as a slk that
	// connects does, and both come to rest again.
	for range 2 {
		for _, w := range worlds {
			w.rest()
		}
		for _, w := range worlds {
			for _, team := range swTeams {
				w.update(DraftsStaleMsg{TeamID: team})
			}
			w.letAllIn()
		}
	}
	for _, w := range worlds {
		w.rest()
	}
	said = append(said, "both come to rest, each lists the drafts again, and both come to rest")
	return said, swTwoCheck(c, worlds, slack)
}

// swBoxesOf is every box of w's two composers that holds text, by its
// conversation.
func swBoxesOf(w *swWorld) map[core.DraftKey][]string {
	out := map[core.DraftKey][]string{}
	for _, slots := range [][]composeSlot{swSlotsOf(w, false), swSlotsOf(w, true)} {
		for _, s := range slots {
			if words, _ := swWords(s.text); len(words) > 0 {
				out[s.key] = words
			}
		}
	}
	return out
}

type composeSlot struct {
	key  core.DraftKey
	text string
}

func swSlotsOf(w *swWorld, thread bool) []composeSlot {
	c := &w.app.compose
	if thread {
		c = &w.app.threadCompose
	}
	var out []composeSlot
	for _, s := range c.Slots() {
		out = append(out, composeSlot{core.DraftKey{TeamID: s.TeamID, ChannelID: s.ChannelID, ThreadTS: s.ThreadTS}, s.Text})
	}
	return out
}

func swTwoCheck(c swTwoCase, worlds []*swWorld, slack *swSlack) string {
	inMessages := map[string]int{}
	for _, p := range slack.posts {
		words, _ := swWords(p.text)
		for _, word := range words {
			inMessages[word]++
		}
	}
	// A message sent from a slk that held older text of its
	// conversation's draft than Slack did leaves that draft as it was
	// (cmd/slk/drafts_changed_fork.go): the draft, and each box that
	// shows it, keeps the words the message said beside the ones it did
	// not. Those words are in their place there, and nowhere else.
	beside := map[string]core.DraftKey{}
	for _, m := range slack.account.SentBesideDraft {
		words, _ := swWords(m.Text)
		for _, word := range words {
			beside[word] = m.Key
		}
	}
	// Where every word is now.
	where := map[string][]string{}
	place := func(word string, k core.DraftKey, what string) {
		if key, stays := beside[word]; !stays || key != k {
			where[word] = append(where[word], what)
		}
	}
	for k, d := range slack.drafts {
		words, _ := swWords(d.text)
		for _, word := range words {
			place(word, k, "Slack's draft of "+swKeyName(k))
		}
	}
	for _, w := range worlds {
		for k, words := range swBoxesOf(w) {
			for _, word := range words {
				place(word, k, fmt.Sprintf("%s's box of %s", w.name, swKeyName(k)))
			}
		}
	}
	var typed []string
	for _, w := range worlds {
		first := 1
		if w.name == "the second slk" {
			first = 501
		}
		for n := first; n <= w.words; n++ {
			typed = append(typed, fmt.Sprintf("t%03d", n))
		}
	}
	for _, word := range typed {
		places := where[word]
		sort.Strings(places)
		switch {
		case inMessages[word] > 1:
			return fmt.Sprintf("%s is in %d messages: it was sent more than once", word, inMessages[word])
		case inMessages[word] == 1 && len(places) > 0:
			return fmt.Sprintf("%s is in a message and still in %s: sent text came back", word, strings.Join(places, " and in "))
		case inMessages[word] == 0 && slices.Contains(c.deleted, word) && len(places) > 0:
			return fmt.Sprintf("he deleted %s and it is in %s: deleted text came back", word, strings.Join(places, " and in "))
		case inMessages[word] == 0 && !slices.Contains(c.deleted, word) && len(places) == 0:
			return fmt.Sprintf("%s, which he neither sent nor deleted, is in no box and in no draft: it is lost", word)
		}
	}
	if !c.oneTypes {
		return ""
	}
	for _, w := range worlds {
		boxes := swBoxesOf(w)
		keys := map[core.DraftKey]bool{}
		for k := range boxes {
			keys[k] = true
		}
		for k := range slack.drafts {
			keys[k] = true
		}
		for k := range keys {
			atSlack, _ := swWords(slack.drafts[k].text)
			if !swSame(boxes[k], atSlack) {
				return fmt.Sprintf("%s's box of %s holds %v and Slack's draft of it holds %v", w.name, swKeyName(k), swSorted(boxes[k]), swSorted(atSlack))
			}
		}
	}
	return ""
}

// swTwoFirstFailure is the first order of c's two runs that breaks a
// sentence, as a person reads it, "" when every order holds; orders is
// how many there are.
func swTwoFirstFailure(t testing.TB, c swTwoCase) (told string, orders int) {
	all := swOrders(len(c.a), len(c.b))
	if c.order != nil {
		all = [][]bool{c.order}
	}
	if c.only != nil {
		all = slices.DeleteFunc(all, func(order []bool) bool { return !c.only(order) })
	}
	for _, order := range all {
		for _, late := range []bool{false, true} {
			if (late && c.socket == swSocketAtOnce) || (!late && c.socket == swSocketLate) {
				continue
			}
			if said, failed := swTwoRun(t, c, order, late); failed != "" && strings.Contains(failed, c.breaks) {
				return fmt.Sprintf("two slks, %q, in this order of their steps (one of %d):\n  %s\nThen: %s", c.name, len(all), strings.Join(said, "\n  "), failed), len(all)
			}
		}
	}
	return "", len(all)
}

// TestSendWalk_TwoSlksInEveryOrder runs every order of each case's two
// runs.
func TestSendWalk_TwoSlksInEveryOrder(t *testing.T) {
	for _, c := range swTwoCases {
		t.Run(c.name, func(t *testing.T) {
			told, orders := swTwoFirstFailure(t, c)
			if told != "" {
				t.Fatal(told)
			}
			t.Logf("%d orders", orders)
		})
	}
}

// TestSendWalk_ASaveAfterAnotherSlkSentTheDraftWritesOverItsNewOne: the
// second slk sent the first slk's draft and began a new one in the same
// conversation. The first slk's next save found its draft gone and
// Slack holding another, and gave up: slk kept its hands off the
// conversation, and what he typed there was gone when he quit. The
// engine now lists the drafts and writes over the new one
// (draftEngine.create in cmd/slk/drafts.go), as it does for a draft
// another device made first: the text of the slk he typed in last wins
// at Slack, that slk says it replaced a draft, and the other slk keeps
// its own text in its box.
//
// The save that finds the draft sent makes no draft
// (cmd/slk/drafts_sent_fork.go): the sent text leaves the first slk's
// box once the socket brings it the message, and its next save is the
// one that writes over the second slk's draft, with what he typed on.
func TestSendWalk_ASaveAfterAnotherSlkSentTheDraftWritesOverItsNewOne(t *testing.T) {
	slack := newSendSlack()
	first := newSendWorldWith(t, slack, sendWalkKnownAll(), swPageOff)
	second := newSendWorldWith(t, slack, sendWalkKnownAll(), swPageOff)
	first.name, second.name, second.words = "the first slk", "the second slk", 500
	defer first.close()
	defer second.close()
	do := func(w *swWorld, steps ...swStep) {
		for _, step := range steps {
			for _, mv := range step.moves {
				w.do(mv)
			}
		}
	}
	key := core.DraftKey{TeamID: "T1", ChannelID: "C1"}
	do(first, swTypesAndSlackSaves)                            // t001
	do(second, swListsDrafts, swSendsIt, swTypesAndSlackSaves) // sends t001, drafts t501
	do(first, swTypesAndSlackSaves)                            // t002 after t001: Slack refuses the save, the draft was sent
	first.update(NewMessageMsg{TeamID: "T1", ChannelID: "C1", Message: slack.posts[0].item()})
	do(first, swSlackSaves, swHearsSaved)

	if words, _ := swWords(slack.account.Drafts[key].Text); !swSame(words, []string{"t002"}) {
		t.Errorf("Slack's draft of T1/C1 holds %v, want the first slk's text [t002]: he typed there last, and t001 is in a message", words)
	}
	if got, want := first.app.statusbar.Toast(), "Replaced a newer draft from another device"; got != want {
		t.Errorf("the first slk's toast is %q, want %q", got, want)
	}
	if first.app.drafts.handsOff[key] {
		t.Error("the first slk keeps its hands off T1/C1: it saves there no more")
	}
	if words := swBoxesOf(second)[key]; !swSame(words, []string{"t501"}) {
		t.Errorf("the second slk's box of T1/C1 holds %v, want its own [t501]", words)
	}
	do(first, swQuitsAndStarts)
	first.rest()
	if words := swBoxesOf(first)[key]; !slices.Contains(words, "t002") {
		t.Errorf("after he quits and starts the first slk, its box of T1/C1 holds %v: t002, which he neither sent nor deleted, is lost", words)
	}
}
