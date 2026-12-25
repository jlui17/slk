package main

import (
	"encoding/json"
	"net"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/foldrules"
	"github.com/gammons/slk/internal/gui"
)

// Invented content only: the bike shop's workspace "Tidewater Bikes",
// and an app that reviews its pull requests.

const reviewRuleSays = "The sender's name starts with “Claude [reviewing” and it is from an app, in #kiosk-app."

// A fold sends the rule its options make, the link, --like and the dry
// run, and prints the rule's line and then the count.
func TestT3SlackFold_SendsTheRuleAndPrintsSlksAnswer(t *testing.T) {
	reply := gui.CLIReply{
		Rules: []gui.CLIFoldRule{{What: gui.CLIFoldAdded, ID: "3f9a1c2e", State: gui.CLIFoldIsOn, Name: "Review updates", Says: reviewRuleSays}},
		Count: &gui.CLIFoldCount{Of: 162, Matches: 23, Mentions: 1},
	}
	app := answers(reply)
	stdout, stderr, exit := runT3Slack(t, app, gui.CLIFold, gui.CLIFoldNameFlag, "Review updates", gui.CLIFoldLikeFlag, vanKeysLink)
	wantOut := "added\t3f9a1c2e\ton\tReview updates\t" + reviewRuleSays + "\n" +
		"matches 23 of 162 messages of that thread; 1 mentions you and stays whole\n"
	if stdout != wantOut || stderr != "" || exit != gui.CLIExitDone {
		t.Errorf("exit %d, stderr %q, stdout\n%s\nwant\n%s", exit, stderr, stdout, wantOut)
	}
	want := gui.CLIRequest{Op: gui.CLIFold, Links: []string{vanKeysLink}, Like: true, Rule: &foldrules.Rule{Name: "Review updates"}}
	if got := app.requests(); len(got) != 1 || !reflect.DeepEqual(got[0], want) {
		t.Errorf("slk was sent %+v; want %+v", got, want)
	}

	app = answers(gui.CLIReply{Rules: []gui.CLIFoldRule{{What: gui.CLIFoldWouldAdd, ID: gui.CLIFoldNoID, State: gui.CLIFoldIsOn, Name: "Notes", Says: "…"}}})
	stdout, _, exit = runT3Slack(t, app, gui.CLIFold,
		"--name=Notes", gui.CLISenderIs, "Deploy notices", gui.CLIFromApp, gui.CLIFromAnotherChan,
		gui.CLITextStarts, "From the reviewer", gui.CLITextContains, "round", gui.CLITextMatches+"=-- (clean|done)$",
		gui.CLIFoldWhereFlag, foldrules.WhereThread, gui.CLIFoldShowFlag, foldrules.ShowAfterFirstSentence, gui.CLIDryRunFlag, vanKeysLink)
	want = gui.CLIRequest{Op: gui.CLIFold, Links: []string{vanKeysLink}, DryRun: true, Rule: &foldrules.Rule{
		Name: "Notes", SenderIs: "Deploy notices", FromApp: true, FromAnotherChannel: true,
		TextStarts: "From the reviewer", TextContains: "round", TextMatches: "-- (clean|done)$",
		Where: foldrules.WhereThread, Show: foldrules.ShowAfterFirstSentence,
	}}
	if got := app.requests(); len(got) != 1 || !reflect.DeepEqual(got[0], want) {
		t.Errorf("slk was sent %+v; want %+v", got, want)
	}
	if wantOut := "would add\t-\ton\tNotes\t…\n"; stdout != wantOut || exit != gui.CLIExitDone {
		t.Errorf("the dry run: exit %d, stdout %q; want %q", exit, stdout, wantOut)
	}
}

// A rule's name is its maker's text: what it prints of it is on one
// line and holds nothing a terminal acts on.
func TestT3SlackFoldRules_PrintsEachRuleAndCleansItsName(t *testing.T) {
	app := answers(gui.CLIReply{Rules: []gui.CLIFoldRule{
		{ID: "3f9a1c2e", State: gui.CLIFoldIsOn, Name: "Review updates", Says: reviewRuleSays},
		{ID: "0b7d44a1", State: gui.CLIFoldIsOff, Name: "Deploy\x1b[2J notices\nadded", Says: "It is from an app, in every channel."},
	}})
	stdout, stderr, exit := runT3Slack(t, app, gui.CLIFoldRules)
	wantOut := "3f9a1c2e\ton\tReview updates\t" + reviewRuleSays + "\n" +
		"0b7d44a1\toff\t" + gui.CLIClean("Deploy\x1b[2J notices\nadded") + "\tIt is from an app, in every channel.\n"
	if stdout != wantOut || stderr != "" || exit != gui.CLIExitDone {
		t.Errorf("exit %d, stderr %q, stdout\n%q\nwant\n%q", exit, stderr, stdout, wantOut)
	}
	if strings.Count(stdout, "\n") != 2 || strings.Contains(stdout, "\x1b") {
		t.Errorf("a rule's name broke its line or kept an escape: %q", stdout)
	}
	if got := app.requests(); len(got) != 1 || !reflect.DeepEqual(got[0], gui.CLIRequest{Op: gui.CLIFoldRules}) {
		t.Errorf("slk was sent %+v", got)
	}
}

// fold-off and fold-on send the rule's id and print its line; what slk
// refuses is exit 1.
func TestT3SlackFoldOffAndOn_SendTheIdAndPrintTheRule(t *testing.T) {
	for op, what := range map[string]string{gui.CLIFoldOff: gui.CLIFoldTurnedOff, gui.CLIFoldOn: gui.CLIFoldTurnedOn} {
		state := map[string]string{gui.CLIFoldOff: gui.CLIFoldIsOff, gui.CLIFoldOn: gui.CLIFoldIsOn}[op]
		app := answers(gui.CLIReply{Rules: []gui.CLIFoldRule{{What: what, ID: "3f9a1c2e", State: state, Name: "Review updates", Says: reviewRuleSays}}})
		stdout, stderr, exit := runT3Slack(t, app, op, "3f9a1c2e")
		wantOut := what + "\t3f9a1c2e\t" + state + "\tReview updates\t" + reviewRuleSays + "\n"
		if stdout != wantOut || stderr != "" || exit != gui.CLIExitDone {
			t.Errorf("%s: exit %d, stderr %q, stdout %q; want %q", op, exit, stderr, stdout, wantOut)
		}
		if got := app.requests(); len(got) != 1 || !reflect.DeepEqual(got[0], gui.CLIRequest{Op: op, RuleID: "3f9a1c2e"}) {
			t.Errorf("%s: slk was sent %+v", op, got)
		}
	}
	stdout, stderr, exit := runT3Slack(t, answers(gui.CLIReply{Failed: "slk keeps no rule with that id."}), gui.CLIFoldOff, "3f9a1c2e")
	if want := gui.CLIName + " " + gui.CLIFoldOff + ": slk keeps no rule with that id.\n"; exit != gui.CLIExitNotDone || stderr != want || stdout != "" {
		t.Errorf("a rule slk does not keep: exit %d, stdout %q, stderr %q", exit, stdout, stderr)
	}
}

// Each command of Folded messages prints its help with -h and --help,
// and the command's own help lists all four.
func TestT3SlackFold_Help(t *testing.T) {
	app := answers(gui.CLIReply{})
	for _, name := range []string{gui.CLIFold, gui.CLIFoldRules, gui.CLIFoldOff, gui.CLIFoldOn} {
		for _, args := range [][]string{{name, "--help"}, {name, "-h"}} {
			stdout, stderr, exit := runT3Slack(t, app, args...)
			if stdout != command(t, name).Help() || stderr != "" || exit != gui.CLIExitDone {
				t.Errorf("%v: exit %d, stderr %q, stdout\n%s", args, exit, stderr, stdout)
			}
		}
		if !strings.Contains(gui.CLIHelp(), "\n  "+name+" ") && !strings.Contains(gui.CLIHelp(), "\n  "+name+"\n") {
			t.Errorf("`%s --help` does not list %s", gui.CLIName, name)
		}
	}
	stdout, _, _ := runT3Slack(t, app, gui.CLIFold, gui.CLIFoldNameFlag, "Review updates", "-h", vanKeysLink)
	if stdout != command(t, gui.CLIFold).Help() {
		t.Errorf("-h in the middle of a fold's line printed\n%s", stdout)
	}
	// Everything an agent needs to write the line is in fold's help:
	// each option, each value of the two that take one of a list, the
	// link's shape, the fields of the output and the exit of a refusal.
	help := command(t, gui.CLIFold).Help()
	for _, want := range []string{
		gui.CLIFoldNameFlag, gui.CLIFoldLikeFlag, gui.CLISenderStarts, gui.CLISenderIs, gui.CLIFromApp, gui.CLIFromAnotherChan,
		gui.CLITextStarts, gui.CLITextContains, gui.CLITextMatches, gui.CLIFoldWhereFlag, gui.CLIFoldShowFlag, gui.CLIDryRunFlag,
		foldrules.WhereThread, foldrules.WhereChannel, foldrules.WhereEverywhere, foldrules.ShowStart, foldrules.ShowAfterFirstSentence,
		"https://<workspace>.slack.com/archives/<channel>/p<digits>", "what happened, id, state, name, rule",
		gui.CLIFoldAdded, gui.CLIFoldWouldAdd, gui.CLIName + " " + gui.CLIFoldRules, gui.CLIName + " " + gui.CLIFoldOff,
	} {
		if !strings.Contains(help, want) {
			t.Errorf("fold's help does not say %q", want)
		}
	}
	if n := len(app.requests()); n != 0 {
		t.Errorf("asking for help sent slk %d requests", n)
	}
}

// A command of Folded messages that is not complete, or that names a
// rule slk would not take, says what it lacks in one line, then its
// help, on stderr, exits 2 and sends slk nothing.
func TestT3SlackFold_ALineThatIsNotCompleteSaysWhatItLacksThenItsHelp(t *testing.T) {
	app := answers(gui.CLIReply{})
	fold, rules, off, on := command(t, gui.CLIFold), command(t, gui.CLIFoldRules), command(t, gui.CLIFoldOff), command(t, gui.CLIFoldOn)
	of := func(c gui.CLICommand, lacks string) string {
		return gui.CLIName + " " + c.Name + ": " + lacks + "\n\n" + c.Help()
	}
	name := []string{gui.CLIFold, gui.CLIFoldNameFlag, "Review updates"}
	with := func(more ...string) []string { return append(append([]string{}, name...), more...) }
	notALink := "https://tidewater.slack.com/archives/C0KIOSK01"
	for _, c := range []struct {
		args []string
		want string
	}{
		{[]string{gui.CLIFold}, of(fold, gui.CLINoFoldName)},
		{[]string{gui.CLIFold, gui.CLIFoldLikeFlag, vanKeysLink}, of(fold, gui.CLINoFoldName)},
		{[]string{gui.CLIFold, vanKeysLink, gui.CLIFoldNameFlag}, of(fold, gui.CLIFoldNameFlag+" needs a name.")},
		{with(gui.CLIFromApp), of(fold, gui.CLINoFoldLink)},
		{with(gui.CLIFoldLikeFlag), of(fold, gui.CLINoFoldLike)},
		{with(gui.CLIFoldLikeFlag, gui.CLIFoldWhereFlag, foldrules.WhereEverywhere), of(fold, gui.CLINoFoldLike)},
		{with(gui.CLIFoldLikeFlag, vanKeysLink, printerLink), of(fold, gui.CLIOneFoldLink)},
		{with(gui.CLIFoldLikeFlag, notALink), of(fold, gui.CLINotALink(notALink))},
		{with(vanKeysLink), of(fold, "The rule needs a condition: with none it would say nothing about which messages to fold.")},
		{with(gui.CLITextMatches, "round (", vanKeysLink), of(fold, gui.CLITextMatches+": That is not a regular expression slk can read: missing closing ).")},
		{with(gui.CLISenderIs, "Claude", gui.CLISenderStarts, "Cl", vanKeysLink), of(fold, gui.CLISenderIs+": The sender's name either starts with some words or is exactly a name, not both.")},
		{with(gui.CLIFromApp, gui.CLIFoldWhereFlag, "workspace", vanKeysLink), of(fold, gui.CLIFoldWhereFlag+": Where the rule applies is one of: thread, channel, everywhere.")},
		{with(gui.CLIFromApp, gui.CLIFoldShowFlag, "end", vanKeysLink), of(fold, gui.CLIFoldShowFlag+": What the line shows is one of: start, after-first-sentence.")},
		{with(gui.CLIFromApp, gui.CLITextStarts, vanKeysLink), of(fold, gui.CLINoFoldLink)},
		{with(gui.CLIFromApp, vanKeysLink, gui.CLITextContains), of(fold, gui.CLITextContains+" needs the words.")},
		{with(gui.CLIFromApp+"=yes", vanKeysLink), of(fold, gui.CLIUnknownOption(gui.CLIFromApp+"=yes"))},
		{with("--remove", vanKeysLink), of(fold, gui.CLIUnknownOption("--remove"))},
		{[]string{gui.CLIFold, gui.CLIFoldNameFlag, strings.Repeat("n", 61), gui.CLIFromApp, vanKeysLink}, of(fold, gui.CLIFoldNameFlag+": The name is 61 characters; the most is 60.")},
		{[]string{gui.CLIFoldRules, "3f9a1c2e"}, of(rules, gui.CLINoArgument("3f9a1c2e"))},
		{[]string{gui.CLIFoldRules, gui.CLIDryRunFlag}, of(rules, gui.CLIUnknownOption(gui.CLIDryRunFlag))},
		{[]string{gui.CLIFoldOff}, of(off, gui.CLINoFoldRuleID)},
		{[]string{gui.CLIFoldOn}, of(on, gui.CLINoFoldRuleID)},
		{[]string{gui.CLIFoldOff, "3f9a1c2e", "0b7d44a1"}, of(off, gui.CLIOneRuleID)},
		{[]string{gui.CLIFoldOn, "Review updates"}, of(on, gui.CLINotARuleID("Review updates"))},
		{[]string{gui.CLIFoldOff, gui.CLIDryRunFlag, "3f9a1c2e"}, of(off, gui.CLIUnknownOption(gui.CLIDryRunFlag))},
		{[]string{"fold-remove", "3f9a1c2e"}, gui.CLIName + ": " + gui.CLIUnknownCommand("fold-remove") + "\n\n" + gui.CLIHelp()},
	} {
		stdout, stderr, exit := runT3Slack(t, app, c.args...)
		if stdout != "" || stderr != c.want || exit != gui.CLIExitIncomplete {
			t.Errorf("%q: exit %d, stdout %q, stderr\n%s\nwant\n%s", c.args, exit, stdout, strings.SplitN(stderr, "\n", 2)[0], strings.SplitN(c.want, "\n", 2)[0])
		}
	}
	if n := len(app.requests()); n != 0 {
		t.Errorf("commands that were not complete sent slk %d requests", n)
	}
}

// What slk finds not complete after it took the request (a rule the
// link's message makes that slk does not take) is exit 2 with the help.
func TestT3SlackFold_SlksNotCompleteIsExit2WithTheHelp(t *testing.T) {
	why := gui.CLISenderStarts + ": The words are 240 characters; the most is 200."
	stdout, stderr, exit := runT3Slack(t, answers(gui.CLIReply{Incomplete: why}), gui.CLIFold, gui.CLIFoldNameFlag, "Review updates", gui.CLIFoldLikeFlag, vanKeysLink)
	want := gui.CLIName + " " + gui.CLIFold + ": " + why + "\n\n" + command(t, gui.CLIFold).Help()
	if exit != gui.CLIExitIncomplete || stderr != want || stdout != "" {
		t.Errorf("exit %d, stdout %q, stderr\n%s", exit, stdout, stderr)
	}
}

// When slk takes a fold and does not answer in time, the command names
// the listing that shows whether the rule was made.
func TestT3SlackFold_NoAnswerNamesTheListing(t *testing.T) {
	within := t3slackAnswerWithin
	t3slackAnswerWithin = 50 * time.Millisecond
	t.Cleanup(func() { t3slackAnswerWithin = within })
	app := &fakeT3Slack{answer: func(gui.CLIRequest) (gui.CLIReply, bool) { return gui.CLIReply{}, false }}
	stdout, stderr, exit := runT3Slack(t, app, gui.CLIFold, gui.CLIFoldNameFlag, "Review updates", gui.CLIFoldLikeFlag, vanKeysLink)
	if exit != gui.CLIExitNoAnswer || stdout != "" || !strings.Contains(stderr, "`"+gui.CLIName+" "+gui.CLIFoldRules+"`") {
		t.Errorf("exit %d, stdout %q, stderr %q; want exit %d and the listing named", exit, stdout, stderr, gui.CLIExitNoAnswer)
	}
}

// A rule with a field slk does not know, or with more than a rule's
// fields can hold, never reaches slk: the socket answers it as not
// complete.
func TestT3SlackSocket_ARuleWithAFieldSlkDoesNotKnowNeverReachesSlk(t *testing.T) {
	path := shortSocketPath(t)
	app := answers(gui.CLIReply{})
	ln, err := startT3SlackSocket(path, app.send)
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	for _, line := range []string{
		`{"op":"fold","rule":{"name":"Review updates","from_app":true,"where":"everywhere","remove":true}}` + "\n",
		`{"op":"fold","rule":{"name":"Review updates","from_app":"yes","where":"everywhere"}}` + "\n",
		`{"op":"fold","rule":["Review updates"]}` + "\n",
		`{"op":"fold-off","rule_id":["3f9a1c2e"]}` + "\n",
	} {
		conn, err := net.Dial("unix", path)
		if err != nil {
			t.Fatal(err)
		}
		conn.SetDeadline(time.Now().Add(5 * time.Second))
		go conn.Write([]byte(line))
		var reply gui.CLIReply
		if err := json.NewDecoder(conn).Decode(&reply); err != nil {
			t.Fatalf("%.60q: reading slk's answer: %v", line, err)
		}
		conn.Close()
		if reply.Incomplete == "" {
			t.Errorf("%.60q: slk answered %+v; want it not complete", line, reply)
		}
	}
	if got := app.requests(); len(got) != 0 {
		t.Errorf("%d of them reached slk: %+v", len(got), got)
	}
}
