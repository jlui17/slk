package ui

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/foldrules"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/messages"
)

// Invented content only: the bike shop's workspace "Tidewater Bikes",
// at tidewater.slack.com, and an app that reviews its pull requests.

// foldRows keeps the rules as the cache's table does, in the order
// written, and counts the writes.
type foldRows struct {
	ids    map[string][]string // by workspace
	rules  map[string]string   // by workspace and id
	writes int
	fail   error
}

func (f *foldRows) FoldRules(ws string) ([]string, error) {
	if f.fail != nil {
		return nil, f.fail
	}
	out := make([]string, len(f.ids[ws]))
	for i, id := range f.ids[ws] {
		out[i] = f.rules[ws+"/"+id]
	}
	return out, nil
}

func (f *foldRows) PutFoldRule(ws, id string, _ int64, rule string, most int) (bool, error) {
	if f.fail != nil {
		return false, f.fail
	}
	if _, kept := f.rules[ws+"/"+id]; !kept {
		if len(f.ids[ws]) >= most {
			return false, nil
		}
		f.ids[ws] = append(f.ids[ws], id)
	}
	f.rules[ws+"/"+id] = rule
	f.writes++
	return true, nil
}

// PlaceFoldRules puts the rules named ids first, in that order, and
// leaves the rest after them as they stood.
func (f *foldRows) PlaceFoldRules(ws string, ids []string) error {
	if f.fail != nil {
		return f.fail
	}
	var placed []string
	for _, id := range ids {
		if slices.Contains(f.ids[ws], id) {
			placed = append(placed, id)
		}
	}
	for _, id := range f.ids[ws] {
		if !slices.Contains(placed, id) {
			placed = append(placed, id)
		}
	}
	f.ids[ws] = placed
	f.writes++
	return nil
}

func (f *foldRows) DeleteFoldRule(ws, id string) error {
	f.ids[ws] = slices.DeleteFunc(f.ids[ws], func(kept string) bool { return kept == id })
	delete(f.rules, ws+"/"+id)
	f.writes++
	return nil
}

func newFoldRows() *foldRows {
	return &foldRows{ids: map[string][]string{}, rules: map[string]string{}}
}

// foldApp is cliApp with a book of rules whose ids count up.
func foldApp(t *testing.T, svc cliService) (*App, *foldRows) {
	t.Helper()
	a := cliApp(t, svc)
	rows := newFoldRows()
	book := foldrules.NewBook(rows)
	n := 0
	book.NewID = func() string { n++; return fmt.Sprintf("%08x", n) }
	a.SetFoldRules(book)
	return a, rows
}

// reviewThread is a thread Slack has and slk has not shown: a person's
// question, then an app's review updates under a name of each message,
// one of which mentions the reader (USELF), and a person's answer.
func reviewThread(svc cliService) (k pinned.Key, update string) {
	k = pinKey(pinnedAgo(300))
	msg := func(min int, id, name, bot, text string) messages.MessageItem {
		ts := k.Thread
		if min > 0 {
			ts = pinnedAgo(300 - min)
		}
		return messages.MessageItem{TS: ts, ThreadTS: k.Thread, UserID: id, UserName: name, BotID: bot, Text: text}
	}
	review := func(min, pr int, text string) messages.MessageItem {
		name := fmt.Sprintf("Claude [reviewing PR %d]", pr)
		return msg(min, "B0REVIEW/"+name, name, "B0REVIEW", fmt.Sprintf("From the reviewer of PR %d, for the author session. %s", pr, text))
	}
	root := msg(0, "UNOOR", "Noor Haddad", "", "the rental totals are off by a day")
	root.ReplyCount = 5
	svc.threads[k] = CachedThread{
		Root: root,
		Replies: []messages.MessageItem{
			review(1, 4127, "Round 1 found two blocking problems."),
			review(2, 4131, "Round 1 is clean."),
			msg(3, "UNOOR", "Noor Haddad", "", "thanks, looking"),
			review(4, 4127, "<@USELF> the reviewer needs a decision from you."),
			review(5, 4127, "Round 2 is done."),
		},
	}
	return k, pinnedAgo(299)
}

// linkToMessage is the link "Copy link" gives for the reply ts of k.
func linkToMessage(k pinned.Key, ts string) string {
	return "https://tidewater.slack.com/archives/" + k.Channel + "/p" + strings.Replace(ts, ".", "", 1) + "?thread_ts=" + k.Thread + "&cid=" + k.Channel
}

func foldReq(link string, change func(*gui.CLIRequest)) gui.CLIRequest {
	req := gui.CLIRequest{Op: gui.CLIFold, Rule: &foldrules.Rule{Name: "Review updates"}}
	if link != "" {
		req.Links = []string{link}
	}
	if change != nil {
		change(&req)
	}
	return req
}

// A fold like a message of a thread slk has not shown reads the thread,
// takes the conditions from the message (its sender's name up to its
// first number, and that it is from an app), keeps the rule for the
// message's channel, counts what it matches there, and tells the page
// with a toast.
func TestCLIFold_LikeAMessageMakesTheRuleAndCountsIt(t *testing.T) {
	svc := newCLIService()
	k, update := reviewThread(svc)
	a, rows := foldApp(t, svc)

	got := cliAsk(t, a, foldReq(linkToMessage(k, update), func(r *gui.CLIRequest) { r.Like = true }))
	wantLine := gui.CLIFoldRule{What: gui.CLIFoldAdded, ID: "00000001", State: gui.CLIFoldIsOn, Name: "Review updates",
		Says: "The sender's name starts with “Claude [reviewing” and it is from an app, in #kiosk-app."}
	if len(got.Rules) != 1 || got.Rules[0] != wantLine || got.Failed != "" || got.Incomplete != "" {
		t.Fatalf("the fold answered %+v; want the line %+v", got, wantLine)
	}
	if got.Count == nil || *got.Count != (gui.CLIFoldCount{Of: 6, Matches: 4, Mentions: 1}) {
		t.Errorf("the count is %+v; want 4 of 6 with 1 mention", got.Count)
	}
	rules, _ := a.foldRules("T1")
	if len(rules) != 1 || rules[0].Where != foldrules.WhereChannel || rules[0].ChannelID != "C1" || rules[0].ThreadTS != "" ||
		rules[0].SenderStarts != "Claude [reviewing" || !rules[0].FromApp || !rules[0].On || rules[0].Show != foldrules.ShowStart {
		t.Errorf("the rule kept is %+v", rules)
	}
	if rows.writes != 1 {
		t.Errorf("the store took %d writes; want 1", rows.writes)
	}
	toasts := a.threadPage.toasts.kept
	if len(toasts) == 0 || toasts[len(toasts)-1].Text != gui.CLIName+": added the rule Review updates." {
		t.Errorf("the page's toasts are %+v; want one that names %s and the rule", toasts, gui.CLIName)
	}
	if !a.pageFolds().Rules.Reaches(foldrules.Place{ChannelID: "C1", ThreadTS: "1.0"}) {
		t.Error("the rule does not reach the thread the page shows, in its channel")
	}
}

// A dry run says the rule and its count, and writes nothing.
func TestCLIFold_ADryRunSaysTheRuleAndWritesNothing(t *testing.T) {
	svc := newCLIService()
	k, update := reviewThread(svc)
	a, rows := foldApp(t, svc)
	toasts := len(a.threadPage.toasts.kept)

	got := cliAsk(t, a, foldReq(linkToMessage(k, update), func(r *gui.CLIRequest) { r.Like, r.DryRun = true, true }))
	if len(got.Rules) != 1 || got.Rules[0].What != gui.CLIFoldWouldAdd || got.Rules[0].ID != gui.CLIFoldNoID || got.Count == nil || got.Count.Matches != 4 {
		t.Fatalf("the dry run answered %+v; want the rule it would add, with no id, and its count", got)
	}
	if rules, _ := a.foldRules("T1"); rows.writes != 0 || len(rules) != 0 || len(a.threadPage.toasts.kept) != toasts || a.threadPage.folds.gen != 0 {
		t.Errorf("the dry run wrote %d times, left %d rules, or told the page", rows.writes, len(rules))
	}
}

// Conditions given on the line make the rule; with --like they are
// added to the message's, and one on the sender's name replaces it. A
// rule for one thread is for the thread the link's message is in.
func TestCLIFold_ConditionsOfTheLineAndTheThreadOfTheLink(t *testing.T) {
	svc := newCLIService()
	k, update := reviewThread(svc)
	a, _ := foldApp(t, svc)

	got := cliAsk(t, a, foldReq(linkToMessage(k, update), func(r *gui.CLIRequest) {
		r.Like = true
		r.Rule.SenderIs, r.Rule.TextContains, r.Rule.Where, r.Rule.Show = "Claude [reviewing PR 4127]", "round", foldrules.WhereThread, foldrules.ShowAfterFirstSentence
	}))
	if got.Count == nil || *got.Count != (gui.CLIFoldCount{Of: 6, Matches: 2}) {
		t.Fatalf("the fold answered %+v; want 2 of 6", got)
	}
	rules, _ := a.foldRules("T1")
	r := rules[0]
	if r.SenderIs != "Claude [reviewing PR 4127]" || r.SenderStarts != "" || !r.FromApp || r.TextContains != "round" ||
		r.Where != foldrules.WhereThread || r.ChannelID != "C1" || r.ThreadTS != k.Thread || r.Show != foldrules.ShowAfterFirstSentence {
		t.Errorf("the rule kept is %+v", r)
	}
	if want := "in one thread of #kiosk-app."; !strings.HasSuffix(got.Rules[0].Says, want) {
		t.Errorf("the rule says %q; want it to end %q", got.Rules[0].Says, want)
	}
}

// A link with no thread_ts that names a reply is followed to the thread
// the reply is in, as a pin follows one.
func TestCLIFold_ALinkToAReplyIsFollowedToItsThread(t *testing.T) {
	svc := newCLIService()
	k, update := reviewThread(svc)
	replyKey := pinKey(update)
	th := svc.threads[k]
	svc.threads[replyKey] = CachedThread{Root: th.Replies[0]} // as Slack answers for a reply's ts
	a, _ := foldApp(t, svc)

	got := cliAsk(t, a, foldReq(linkTo(replyKey), func(r *gui.CLIRequest) { r.Like, r.Rule.Where = true, foldrules.WhereThread }))
	if got.Count == nil || got.Count.Of != 6 || got.Count.Matches != 4 {
		t.Fatalf("the fold answered %+v; want the count over the reply's thread", got)
	}
	if rules, _ := a.foldRules("T1"); len(rules) != 1 || rules[0].ThreadTS != k.Thread {
		t.Errorf("the rule kept is %+v; want it for the thread %s", rules, k.Thread)
	}
}

// The thread the page shows is counted as slk holds it: no read.
func TestCLIFold_TheThreadShownIsNotReadAgain(t *testing.T) {
	svc := newCLIService()
	a, _ := foldApp(t, svc)
	shown := pinKey(pinnedAgo(40))
	a.threadPanel.SetThread(
		messages.MessageItem{TS: shown.Thread, UserName: "Nadia", Text: "the receipt total is wrong"},
		[]messages.MessageItem{{TS: pinnedAgo(39), ThreadTS: shown.Thread, UserName: "Owen", Text: "looking"}},
		shown.Channel, shown.Thread)

	got := cliAsk(t, a, foldReq(linkTo(shown), func(r *gui.CLIRequest) { r.Rule.SenderIs = "Owen" }))
	if got.Count == nil || *got.Count != (gui.CLIFoldCount{Of: 2, Matches: 1}) || len(got.Rules) != 1 {
		t.Fatalf("the fold answered %+v; want 1 of the 2 messages of the thread shown", got)
	}
	if len(svc.reads) != 0 {
		t.Errorf("slk read %v from Slack for a thread it shows", svc.reads)
	}
}

// A rule for every channel needs no link, and has no count.
func TestCLIFold_ARuleForEveryChannelNeedsNoLink(t *testing.T) {
	a, _ := foldApp(t, newCLIService())
	got := cliAsk(t, a, foldReq("", func(r *gui.CLIRequest) {
		r.Rule.Where, r.Rule.SenderIs, r.Rule.FromApp = foldrules.WhereEverywhere, "Deploy notices", true
	}))
	want := "The sender's name is exactly “Deploy notices” and it is from an app, in every channel."
	if len(got.Rules) != 1 || got.Rules[0].Says != want || got.Count != nil {
		t.Fatalf("the fold answered %+v; want the rule %q and no count", got, want)
	}
}

// A line that is not complete, or that names a rule slk does not take,
// is answered with what it lacks, under the option at fault, and
// nothing is read or written.
func TestCLIFold_ALineSlkDoesNotTakeSaysWhatItLacks(t *testing.T) {
	svc := newCLIService()
	k, update := reviewThread(svc)
	link := linkToMessage(k, update)
	for name, tc := range map[string]struct {
		req  gui.CLIRequest
		want string
	}{
		"no rule":          {gui.CLIRequest{Op: gui.CLIFold}, gui.CLINoFoldRule},
		"no name":          {foldReq(link, func(r *gui.CLIRequest) { r.Rule.Name, r.Like = "", true }), gui.CLINoFoldName},
		"no link":          {foldReq("", func(r *gui.CLIRequest) { r.Rule.FromApp = true }), gui.CLINoFoldLink},
		"like and no link": {foldReq("", func(r *gui.CLIRequest) { r.Like, r.Rule.Where = true, foldrules.WhereEverywhere }), gui.CLINoFoldLike},
		"two links":        {foldReq(link, func(r *gui.CLIRequest) { r.Links = append(r.Links, link) }), gui.CLIOneFoldLink},
		"no Slack link":    {foldReq("https://tidewater.invalid/x", func(r *gui.CLIRequest) { r.Like = true }), gui.CLINotALink("https://tidewater.invalid/x")},
		"no condition":     {foldReq(link, nil), "The rule needs a condition: with none it would say nothing about which messages to fold."},
		"a bad pattern":    {foldReq(link, func(r *gui.CLIRequest) { r.Rule.TextMatches = "round (" }), gui.CLITextMatches + ": That is not a regular expression slk can read: missing closing )."},
		"both names":       {foldReq(link, func(r *gui.CLIRequest) { r.Rule.SenderIs, r.Rule.SenderStarts = "Claude", "Cl" }), gui.CLISenderIs + ": The sender's name either starts with some words or is exactly a name, not both."},
		"an unknown where": {foldReq(link, func(r *gui.CLIRequest) { r.Rule.Where, r.Rule.FromApp = "workspace", true }), gui.CLIFoldWhereFlag + ": Where the rule applies is one of: thread, channel, everywhere."},
		"an unknown show":  {foldReq(link, func(r *gui.CLIRequest) { r.Rule.Show, r.Rule.FromApp = "end", true }), gui.CLIFoldShowFlag + ": What the line shows is one of: start, after-first-sentence."},
		"a name too long":  {foldReq(link, func(r *gui.CLIRequest) { r.Rule.Name, r.Like = strings.Repeat("n", 61), true }), gui.CLIFoldNameFlag + ": The name is 61 characters; the most is 60."},
	} {
		a, rows := foldApp(t, svc)
		got := cliAsk(t, a, tc.req)
		if got.Incomplete != tc.want || len(got.Rules) != 0 {
			t.Errorf("%s: answered %+v; want it incomplete: %q", name, got, tc.want)
		}
		if _, _, lacks := CLIFoldRequest(tc.req); lacks != tc.want {
			t.Errorf("%s: the command's own check says %q; want %q, as slk says", name, lacks, tc.want)
		}
		if rows.writes != 0 || len(svc.reads) != 0 {
			t.Errorf("%s: slk wrote %d times and read %v", name, rows.writes, svc.reads)
		}
	}
}

// What a request says of a rule's id, its time and whether it is on is
// not the shell's to say: a fold makes a new rule that is on.
func TestCLIFold_MakesANewRuleWhateverTheRequestSaysOfItsId(t *testing.T) {
	a, _ := foldApp(t, newCLIService())
	cliAsk(t, a, foldReq("", func(r *gui.CLIRequest) { r.Rule.Where, r.Rule.FromApp = foldrules.WhereEverywhere, true }))
	got := cliAsk(t, a, foldReq("", func(r *gui.CLIRequest) {
		r.Rule.Where, r.Rule.FromApp, r.Rule.ID, r.Rule.Created, r.Rule.On = foldrules.WhereEverywhere, true, "00000001", 5, false
	}))
	if len(got.Rules) != 1 || got.Rules[0].ID != "00000002" || got.Rules[0].State != gui.CLIFoldIsOn {
		t.Fatalf("the second fold answered %+v; want a second rule, on", got)
	}
	if rules, _ := a.foldRules("T1"); len(rules) != 2 {
		t.Errorf("slk keeps %d rules; want 2", len(rules))
	}
}

// A link slk cannot make a rule from is said, and nothing is kept: a
// workspace slk does not show, a message Slack does not have, a read
// that fails.
func TestCLIFold_ALinkSlkCannotUseIsSaid(t *testing.T) {
	svc := newCLIService()
	k, update := reviewThread(svc)
	a, rows := foldApp(t, svc)
	like := func(r *gui.CLIRequest) { r.Like = true }

	other := strings.Replace(linkToMessage(k, update), "tidewater", "harborlight", 1)
	if got := cliAsk(t, a, foldReq(other, like)); got.Failed != cliFoldNoWorkspace {
		t.Errorf("a link to a workspace slk is not signed in to answered %+v", got)
	}
	a.workspaceDomains["T2"] = "harborlight"
	if got := cliAsk(t, a, foldReq(other, like)); got.Failed != cliFoldOtherWorkspace {
		t.Errorf("a link to a workspace slk does not show answered %+v", got)
	}
	if got := cliAsk(t, a, foldReq(linkTo(pinKey(pinnedAgo(7))), like)); got.Failed != cliFoldNoMessage {
		t.Errorf("a link Slack has no message at answered %+v", got)
	}
	if got := cliAsk(t, a, foldReq(linkToMessage(k, pinnedAgo(7)), like)); got.Failed != cliFoldNoMessage {
		t.Errorf("a link to a reply the thread does not hold answered %+v", got)
	}
	if rows.writes != 0 {
		t.Errorf("slk wrote %d rules for links it cannot use", rows.writes)
	}
	a.SetFoldRules(nil)
	if got := cliAsk(t, a, foldReq(linkToMessage(k, update), like)); got.Failed != foldRulesNotKept {
		t.Errorf("an slk that keeps no rules answered %+v", got)
	}
}

// A store that does not take the rule is said, with no path or error
// of the machine's.
func TestCLIFold_AStoreThatFailsIsSaid(t *testing.T) {
	a, rows := foldApp(t, newCLIService())
	rows.fail = errors.New("open /home/someone/.cache/slk/cache.db: database is locked")
	everywhere := func(r *gui.CLIRequest) { r.Rule.Where, r.Rule.FromApp = foldrules.WhereEverywhere, true }
	if got := cliAsk(t, a, foldReq("", everywhere)); got.Failed != cliFoldNotSaved || len(got.Rules) != 0 {
		t.Errorf("a fold the store refused answered %+v", got)
	}
	if got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIFoldRules}); got.Failed != cliFoldNotRead {
		t.Errorf("a listing the store refused answered %+v", got)
	}
}

// The listing is every rule of the workspace slk shows, the oldest
// first, and fold-off and fold-on turn one, telling the page only when
// it changed.
// The command line lists the rules in the reader's order, and a rule it
// makes is last in it.
func TestCLIFoldRules_ListsTheRulesInHisOrderAndANewOneLast(t *testing.T) {
	a, _ := foldApp(t, newCLIService())
	make := func(name string) {
		t.Helper()
		cliAsk(t, a, foldReq("", func(r *gui.CLIRequest) {
			r.Rule.Name, r.Rule.Where, r.Rule.SenderIs = name, foldrules.WhereEverywhere, name
		}))
	}
	listed := func() string {
		t.Helper()
		var names []string
		for _, r := range cliAsk(t, a, gui.CLIRequest{Op: gui.CLIFoldRules}).Rules {
			names = append(names, r.Name)
		}
		return strings.Join(names, ", ")
	}
	make("Deploy notices")
	make("Calendar")
	make("Review updates")
	if _, err := a.moveFoldRule("T1", "00000003", "00000001"); err != nil {
		t.Fatal(err)
	}
	if got := listed(); got != "Review updates, Deploy notices, Calendar" {
		t.Fatalf("the listing is %q, want the order he gave", got)
	}
	make("Till checks")
	if got := listed(); got != "Review updates, Deploy notices, Calendar, Till checks" {
		t.Errorf("the listing is %q, want the rule made from the shell last", got)
	}
}

func TestCLIFoldRules_ListsTheRulesAndTurnsOne(t *testing.T) {
	a, rows := foldApp(t, newCLIService())
	if got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIFoldRules}); len(got.Rules) != 0 || got.Failed != "" {
		t.Fatalf("with no rule the listing answered %+v", got)
	}
	cliAsk(t, a, foldReq("", func(r *gui.CLIRequest) { r.Rule.Where, r.Rule.FromApp = foldrules.WhereEverywhere, true }))
	cliAsk(t, a, foldReq("", func(r *gui.CLIRequest) {
		r.Rule.Name, r.Rule.Where, r.Rule.SenderIs = "Deploy notices", foldrules.WhereEverywhere, "Deploy notices"
	}))
	listed := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIFoldRules})
	want := []gui.CLIFoldRule{
		{ID: "00000001", State: gui.CLIFoldIsOn, Name: "Review updates", Says: "It is from an app, in every channel."},
		{ID: "00000002", State: gui.CLIFoldIsOn, Name: "Deploy notices", Says: "The sender's name is exactly “Deploy notices”, in every channel."},
	}
	if !slices.Equal(listed.Rules, want) {
		t.Fatalf("the listing is %+v; want %+v", listed.Rules, want)
	}

	writes, toasts, gen := rows.writes, len(a.threadPage.toasts.kept), a.threadPage.folds.gen
	off := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIFoldOff, RuleID: "00000002"})
	if len(off.Rules) != 1 || off.Rules[0].What != gui.CLIFoldTurnedOff || off.Rules[0].State != gui.CLIFoldIsOff {
		t.Fatalf("fold-off answered %+v", off)
	}
	if last := a.threadPage.toasts.kept; len(last) != toasts+1 || last[len(last)-1].Text != gui.CLIName+": turned off the rule Deploy notices." {
		t.Errorf("after fold-off the toasts are %+v", last)
	}
	if a.threadPage.folds.gen == gen {
		t.Error("after fold-off the parts that fold are not fed again")
	}
	if a.pageFolds().Rules.Reaches(foldrules.Place{ChannelID: "C1"}) != true {
		t.Error("the rule still on reaches nothing")
	}
	again := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIFoldOff, RuleID: "00000002"})
	if len(again.Rules) != 1 || again.Rules[0].What != gui.CLIFoldAlreadyOff || rows.writes != writes+1 || len(a.threadPage.toasts.kept) != toasts+1 {
		t.Errorf("a second fold-off answered %+v, with %d writes and %d toasts more", again, rows.writes-writes, len(a.threadPage.toasts.kept)-toasts)
	}
	on := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIFoldOn, RuleID: "00000002"})
	if len(on.Rules) != 1 || on.Rules[0].What != gui.CLIFoldTurnedOn || on.Rules[0].State != gui.CLIFoldIsOn {
		t.Errorf("fold-on answered %+v", on)
	}

	if got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIFoldOff, RuleID: "0000dead"}); got.Failed == "" || len(got.Rules) != 0 {
		t.Errorf("fold-off of a rule slk does not keep answered %+v", got)
	}
	if got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIFoldOff, RuleID: "../x"}); got.Incomplete != gui.CLINotARuleID("../x") {
		t.Errorf("fold-off of what is no id answered %+v", got)
	}
	if got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIFoldOn}); got.Incomplete != gui.CLINoFoldRuleID {
		t.Errorf("fold-on with no id answered %+v", got)
	}
}

// A rule from a shell folds the thread the page shows at once: its
// rows are drawn again with the rule's marks, and a rule turned off
// takes them away: its row then only names the rule that would fold it.
func TestCLIFold_TheThreadThePageShowsIsDrawnAgain(t *testing.T) {
	svc := newCLIService()
	a, _, pageURL := pageApp(t, nil)
	a.workspaceDomains["T1"] = "tidewater"
	a.SetPinnedThreadService(svc)
	rows := newFoldRows()
	book := foldrules.NewBook(rows)
	book.NewID = func() string { return "3f9a1c2e" }
	a.SetFoldRules(book)
	if before := pageParts(t, pageURL, "thread"); strings.Contains(before, "data-fold") {
		t.Fatal("with no rule a row is marked")
	}

	cliAsk(t, a, foldReq("", func(r *gui.CLIRequest) { r.Rule.Where, r.Rule.SenderIs = foldrules.WhereEverywhere, "Owen" }))
	a.Update(threadPageNoopMsg{})
	after := pageParts(t, pageURL, "thread")
	if !strings.Contains(after, `data-fold-rule="3f9a1c2e" data-fold-name="Review updates" data-fold-line="looking"`) {
		t.Errorf("the thread's rows are not marked with the rule:\n%s", after)
	}
	cliAsk(t, a, gui.CLIRequest{Op: gui.CLIFoldOff, RuleID: "3f9a1c2e"})
	a.Update(threadPageNoopMsg{})
	off := pageParts(t, pageURL, "thread")
	if strings.Contains(off, "data-fold-rule") || strings.Contains(off, "data-fold-line") {
		t.Error("with the rule off a row is still folded")
	}
	if !strings.Contains(off, `data-fold-would="3f9a1c2e"`) {
		t.Errorf("with the rule off the row it would fold does not name it:\n%s", off)
	}
}

// partCached is a cache that holds less of a thread than Slack has: its
// first message alone (as after the channel's history was read and the
// thread never opened), or all but its newest reply.
type partCached struct {
	cliService
	keep int // the replies the cache holds
}

func (s partCached) CachedThread(k pinned.Key) (CachedThread, error) {
	th, err := s.cliService.CachedThread(k)
	if len(th.Replies) > s.keep {
		th.Replies = th.Replies[:s.keep]
	}
	return th, err
}

// A thread the cache holds part of is read from Slack before it is
// counted: the count is over the whole thread, and a link to a reply
// the cache does not hold finds its message.
func TestCLIFold_AThreadTheCacheHoldsPartOfIsReadFromSlack(t *testing.T) {
	for name, keep := range map[string]int{"the first message alone": 0, "all but the newest reply": 4} {
		svc := newCLIService()
		k, _ := reviewThread(svc)
		newest := svc.threads[k].Replies[4].TS
		a, _ := foldApp(t, svc)
		a.SetPinnedThreadService(partCached{svc, keep})

		got := cliAsk(t, a, foldReq(linkToMessage(k, newest), func(r *gui.CLIRequest) { r.Like, r.DryRun = true, true }))
		if got.Failed != "" || got.Count == nil || *got.Count != (gui.CLIFoldCount{Of: 6, Matches: 4, Mentions: 1}) {
			t.Errorf("%s: a fold like the newest reply answered %+v (count %+v); want 4 of the thread's 6 messages", name, got, got.Count)
		}
		got = cliAsk(t, a, foldReq(linkTo(k), func(r *gui.CLIRequest) { r.Rule.SenderStarts, r.DryRun = "Claude [reviewing", true }))
		if got.Count == nil || got.Count.Of != 6 || got.Count.Matches != 4 {
			t.Errorf("%s: a fold with the thread's own link counted %+v; want 4 of 6", name, got.Count)
		}
		if len(svc.reads) == 0 {
			t.Errorf("%s: slk read nothing from Slack", name)
		}
	}
	// A thread the cache holds whole is not read again.
	svc := newCLIService()
	k, update := reviewThread(svc)
	a, _ := foldApp(t, svc)
	cliAsk(t, a, foldReq(linkToMessage(k, update), func(r *gui.CLIRequest) { r.Like, r.DryRun = true, true }))
	if len(svc.reads) != 0 {
		t.Errorf("a thread the cache holds whole was read from Slack: %v", svc.reads)
	}
}

// The workspace a rule is for is the one slk shows when the request
// comes. When he moves to another workspace while slk reads the link's
// thread, no rule is made, in either workspace, and the answer says so.
func TestCLIFold_AWorkspaceSwitchedDuringTheReadMakesNoRule(t *testing.T) {
	for _, dry := range []bool{false, true} {
		svc := newCLIService()
		k, update := reviewThread(svc)
		a, rows := foldApp(t, svc)
		toasts := len(a.threadPage.toasts.kept)

		reply := make(chan gui.CLIReply, 1)
		cmd := a.cliTakeFold(CLIRequestMsg{Request: foldReq(linkToMessage(k, update), func(r *gui.CLIRequest) { r.Like, r.DryRun = true, dry }), Reply: reply})
		if cmd == nil {
			t.Fatalf("no read was started: %+v", <-reply)
		}
		a.activeTeamID = "T2" // he switches workspace while the read is out
		if next := a.reduceCLIFoldRead(cmd().(cliFoldReadMsg)); next != nil {
			t.Fatal("slk went on reading for a workspace it no longer shows")
		}
		got := <-reply
		if got.Failed != cliFoldSwitched || len(got.Rules) != 0 || got.Count != nil {
			t.Errorf("dry run %v: the fold answered %+v; want it refused: %q", dry, got, cliFoldSwitched)
		}
		if rows.writes != 0 || len(a.threadPage.toasts.kept) != toasts {
			t.Errorf("dry run %v: slk wrote %d rules and said %d toasts", dry, rows.writes, len(a.threadPage.toasts.kept)-toasts)
		}
	}
}

// A rule is kept for the workspace its maker names, not for whichever
// one slk shows when the write runs.
func TestSaveFoldRule_KeepsTheRuleForTheWorkspaceNamed(t *testing.T) {
	a, _ := foldApp(t, newCLIService())
	rule := foldrules.Rule{Name: "Deploy notices", On: true, Where: foldrules.WhereEverywhere, FromApp: true}
	a.activeTeamID = "T2"
	if _, err := a.saveFoldRule("T1", rule); err != nil {
		t.Fatal(err)
	}
	if here, _ := a.foldRules("T2"); len(here) != 0 {
		t.Errorf("the workspace slk shows got the rule: %+v", here)
	}
	if there, _ := a.foldRules("T1"); len(there) != 1 {
		t.Errorf("the workspace named keeps %+v; want the rule", there)
	}
}

// A message that mentions a group the reader is in stays whole like one
// that mentions him by name: the App hands the reader's groups to the
// count a fold answers with, and to the rows the page draws.
func TestCLIFold_AGroupOfTheReaderIsAMention(t *testing.T) {
	svc := newCLIService()
	k, update := reviewThread(svc)
	th := svc.threads[k]
	th.Replies[1].Text = "From the reviewer of PR 4131, for the author session. <!subteam^S0DOCK|@dock-leads> the migration locks the holds table."
	a, _ := foldApp(t, svc)
	a.SetSelfUserGroups(map[string]bool{"S0DOCK": true})

	got := cliAsk(t, a, foldReq(linkToMessage(k, update), func(r *gui.CLIRequest) { r.Like = true }))
	if got.Count == nil || *got.Count != (gui.CLIFoldCount{Of: 6, Matches: 4, Mentions: 2}) {
		t.Errorf("the count is %+v; want 4 of 6 with 2 mentions, the group's among them", got.Count)
	}
}

func TestPageFolds_AGroupOfTheReaderKeepsTheRowWhole(t *testing.T) {
	a, _, pageURL := pageApp(t, nil)
	a.currentUserID = "USELF"
	a.SetSelfUserGroups(map[string]bool{"S0DOCK": true})
	parent := messages.MessageItem{TS: "1.0", UserName: "Nadia", Text: "the receipt total is wrong"}
	a.threadPanel.SetThread(parent, []messages.MessageItem{
		{TS: "2.0", ThreadTS: "1.0", UserName: "Owen", Text: "<!subteam^S0DOCK|@dock-leads> the migration locks the holds table"},
		{TS: "3.0", ThreadTS: "1.0", UserName: "Owen", Text: "<!subteam^S0TILL|@till-leads> the drawer count is short"},
	}, "C1", "1.0")
	a.SetFoldRules(foldrules.NewBook(newFoldRows()))
	if _, err := a.saveFoldRule("T1", foldrules.Rule{Name: "Owen's notes", On: true, Where: foldrules.WhereEverywhere, SenderIs: "Owen"}); err != nil {
		t.Fatal(err)
	}
	a.Update(threadPageNoopMsg{})
	page := pageParts(t, pageURL, "thread")
	mine, other := messageTag(t, page, "m-2.0"), messageTag(t, page, "m-3.0")
	if !strings.Contains(mine, `data-fold-kept="mention"`) || strings.Contains(mine, "data-fold-line") {
		t.Errorf("the row that mentions the reader's group is not kept whole:\n%s", mine)
	}
	if strings.Contains(other, "data-fold-kept") || !strings.Contains(other, "data-fold-line") {
		t.Errorf("the row that mentions another group is not folded:\n%s", other)
	}
}

// messageTag is the opening tag of the message row id of page.
func messageTag(t *testing.T, page, id string) string {
	t.Helper()
	at := strings.Index(page, `id="`+id+`"`)
	if at < 0 {
		t.Fatalf("the page has no row %s:\n%s", id, page)
	}
	from := strings.LastIndex(page[:at], "<article")
	return page[from : at+strings.Index(page[at:], ">")+1]
}

// --like works on any sender name Slack shows: a name with a character
// a rule's words may not hold (an emoji's variation selector here) is
// cut before it, and the rule still matches the message. Only a name
// none of which can be kept, from no app, leaves the rule with no
// condition, and the answer names --like.
func TestCLIFold_LikeTakesAnySendersName(t *testing.T) {
	svc := newCLIService()
	k, _ := reviewThread(svc)
	th := svc.threads[k]
	for i := range th.Replies {
		if th.Replies[i].BotID != "" {
			th.Replies[i].UserName = "Deploy Bot \u2699\ufe0f"
		}
	}
	a, _ := foldApp(t, svc)
	got := cliAsk(t, a, foldReq(linkToMessage(k, th.Replies[0].TS), func(r *gui.CLIRequest) { r.Like = true }))
	if len(got.Rules) != 1 || got.Incomplete != "" || got.Failed != "" || !strings.Contains(got.Rules[0].Says, "starts with “Deploy Bot \u2699”") {
		t.Fatalf("a fold like an app named with an emoji answered %+v; want a rule on what the name starts with", got)
	}
	if got.Count == nil || got.Count.Matches != 4 {
		t.Errorf("the count is %+v; want the app's 4 messages matched", got.Count)
	}

	th.Replies[2].UserName = "\ufe0f"
	got = cliAsk(t, a, foldReq(linkToMessage(k, th.Replies[2].TS), func(r *gui.CLIRequest) { r.Like = true }))
	if got.Incomplete != gui.CLIFoldLikeGaveNone || len(got.Rules) != 0 {
		t.Errorf("a fold like a person with no name to keep answered %+v; want %q", got, gui.CLIFoldLikeGaveNone)
	}
}
