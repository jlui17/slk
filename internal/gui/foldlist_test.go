package gui

import (
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/foldrules"
)

// The four rules of the lists' story, by the letter a fixture's name
// has for each (foldListRulesOf).
const (
	listReview  = "3f9a1c2e" // R
	listDeploy  = "7b20d4a1" // D
	listChecks  = "c41e88d0" // C
	listStandup = "9d02b7f3" // S
)

func listDay(hour, minute int) time.Time {
	return time.Date(2026, 12, 14, hour, minute, 0, 0, time.UTC)
}

// appPost is a message an app posts in the thread root.
func appPost(root string, at time.Time, bot, name, text string) core.MessageItem {
	return core.MessageItem{TS: unixTS(at), ThreadTS: root, UserID: bot + "/" + name, UserName: name, Text: text, Timestamp: at.Format("3:04 PM"), BotID: bot}
}

// foldListStory is the thread the checks and pictures of the two lists
// of rules draw: the story's thread (foldStory) with three more apps
// posting in it, so that four rules have something to fold there. Every
// name and word is invented.
func foldListStory() Thread {
	thread, _ := foldStory()
	root := thread.ThreadTS
	thread.Replies = append(thread.Replies,
		appPost(root, listDay(14, 50), "B0DEPLOY", "Deploy notices", "Deployed planner-api 2026.12.14-1 to staging. All 41 checks passed."),
		appPost(root, listDay(15, 21), "B0CHECKS", "Check results", "Unit tests passed on 4127. 812 of 812 ran."),
		appPost(root, listDay(15, 22), "B0CHECKS", "Check results", "Integration tests passed on 4127. 96 of 96 ran."),
		appPost(root, listDay(15, 27), "B0DEPLOY", "Deploy notices", "Deployed planner-api 2026.12.14-2 to staging. All 41 checks passed."),
		appPost(root, listDay(15, 38), "B0STANDUP", "Standup bot", "Standup is in 20 minutes in the planning room. Put your notes on the board first."),
		appPost(root, listDay(15, 45), "B0CHECKS", "Check results", "Unit tests passed on 4131. 240 of 240 ran."),
		appPost(root, listDay(16, 2), "B0STANDUP", "Standup bot", "Standup notes are on the board. 6 people wrote one."),
	)
	slices.SortStableFunc(thread.Replies, func(a, b core.MessageItem) int { return strings.Compare(a.TS, b.TS) })
	thread.Parent.ReplyCount = len(thread.Replies)
	return thread
}

// foldListRules is the story's four rules: one for the channel, one for
// every channel, one for the story's thread alone, and one that is off.
func foldListRules() []foldrules.Rule {
	thread, _ := foldStory()
	bot := func(id string, n int64, name, sender string, on bool) foldrules.Rule {
		return foldrules.Rule{ID: id, Created: 1765400000000 + n, Name: name, On: on, Where: foldrules.WhereEverywhere, SenderIs: sender, FromApp: true, Show: foldrules.ShowStart}
	}
	checks := bot(listChecks, 2, "Check results", "Check results", true)
	checks.Where, checks.ChannelID, checks.ThreadTS = foldrules.WhereThread, thread.ChannelID, thread.ThreadTS
	return []foldrules.Rule{foldStoryRule(), bot(listDeploy, 1, "Deploy notices", "Deploy notices", true), checks, bot(listStandup, 3, "Standup reminders", "Standup bot", false)}
}

// foldListRulesOf is the story's rules as key names them, the ones that
// are on before its "_" and the ones that are off after it: "DC_RS" is
// the deploys' and the checks' on, the review's and the standup's off.
// A rule key does not name is not there. (No name tells two states apart
// by its letters' case: a file system may not.)
func foldListRulesOf(key string) []foldrules.Rule {
	on, off, _ := strings.Cut(key, "_")
	var out []foldrules.Rule
	for i, r := range foldListRules() {
		letter := "RDCS"[i : i+1]
		if r.On = strings.Contains(on, letter); r.On || strings.Contains(off, letter) {
			out = append(out, r)
		}
	}
	return out
}

// listRow is a rule's row of the rules part, as slk words it with the
// story's thread open: names holds each channel's name and titles each
// thread's title, by its ts.
func listRow(r foldrules.Rule, open Thread, names, titles map[string]string) FoldRuleRow {
	conversation := ""
	if r.Where != foldrules.WhereEverywhere {
		conversation = "#" + names[r.ChannelID]
	}
	title := titles[r.ThreadTS]
	here := r.Where == foldrules.WhereThread && r.ChannelID == open.ChannelID && r.ThreadTS == open.ThreadTS
	return FoldRuleRow{Rule: r, Says: foldrules.Sentence(r, conversation), Conversation: conversation, Thread: title, Reach: foldrules.Reach(r, conversation, title, here)}
}

// botThread is a thread in the channel id where each of senders, an
// app, posts per messages, in turn, under a person's parent.
func botThread(id, name, title string, replies int, senders []string, per int) Thread {
	root := unixTS(listDay(9, 0))
	parent := core.MessageItem{TS: root, ThreadTS: root, UserID: "U0NOOR", UserName: "Noor Haddad", Text: title, Timestamp: "9:00 AM"}
	var posts []core.MessageItem
	for round := range per {
		for i, sender := range senders {
			n := round*len(senders) + i
			posts = append(posts, appPost(root, listDay(9, 1).Add(time.Duration(n)*time.Minute), "B0"+strconv.Itoa(i), sender, sender+" report "+strconv.Itoa(round+1)+". Nothing needs a person."))
		}
	}
	parent.ReplyCount = replies
	return Thread{
		TeamID: "T0HARBOR", ChannelID: id, ThreadTS: root, ChannelType: "channel", Parent: parent, Replies: posts,
		UserNames: map[string]string{"U0SAM": "Sam Okoro", "U0NOOR": "Noor Haddad"}, ChannelNames: map[string]string{id: name},
		Now: listDay(16, 30), SelfID: "U0SAM", SelfName: "Sam Okoro",
	}
}

// allRules is the 31 rules all rules is drawn with: the story's four
// and 27 more, across 8 channels and 4 single threads, 3 of them off.
// names and titles are what slk knows their channels and threads by; a
// thread with no title is one slk has not pinned.
func allRules() (rules []foldrules.Rule, names, titles map[string]string) {
	names = map[string]string{"C0DOCK": "dock-scheduler", "C0DEPLOYS": "deploys", "C0CRANE": "crane-ops", "C0CUSTOMS": "customs", "C0YARD": "yard-ops", "C0GATE": "gate-log", "C0TIDES": "tides", "C0REEFER": "reefer-ops"}
	story, _ := foldStory()
	titles = map[string]string{story.ThreadTS: "Berth planner: move slot conflict checks to the server", "1765300000.000100": "Planner database: nightly backups", "1765200000.000100": "Crane 4: hoist brake"}
	rules = foldListRules()
	n := int64(len(rules))
	add := func(name, channel, thread, sender, starts string, on bool) {
		n++
		r := foldrules.Rule{ID: strconv.FormatInt(0x5a000000+n*0x01010101, 16), Created: 1765400000000 + n, Name: name, On: on, Where: foldrules.WhereEverywhere, ChannelID: channel, ThreadTS: thread,
			SenderIs: sender, TextStarts: starts, FromApp: sender != "", Show: foldrules.ShowStart}
		switch {
		case thread != "":
			r.Where = foldrules.WhereThread
		case channel != "":
			r.Where = foldrules.WhereChannel
		}
		rules = append(rules, r)
	}
	add("Calendar digests", "", "", "Calendar", "", true)
	add("Out of office replies", "", "", "", "I am out of the office", true)
	add("Welcome notes", "", "", "Welcome bot", "", true)
	add("Berth sync reports", "C0DOCK", "", "Berth sync", "", true)
	add("Slot audits", "C0DOCK", "", "Slot audit", "", true)
	add("Staging deploys", "C0DEPLOYS", "", "Deploy notices", "Deployed", true)
	add("Rollback alerts", "C0DEPLOYS", "", "Rollback watch", "", true)
	add("Build finished", "C0DEPLOYS", "", "Build bot", "", true)
	add("Canary reports", "C0DEPLOYS", "", "Canary", "", true)
	add("Crane telemetry", "C0CRANE", "", "Crane telemetry", "", true)
	add("Hoist counters", "C0CRANE", "", "Hoist counter", "", true)
	add("Wind holds", "C0CRANE", "", "Wind watch", "", false)
	add("Customs holds", "C0CUSTOMS", "", "Customs feed", "Holds today", true)
	add("Customs releases", "C0CUSTOMS", "", "Customs feed", "Released", true)
	add("Yard moves", "C0YARD", "", "Yard log", "", true)
	add("Stack audits", "C0YARD", "", "Stack audit", "", true)
	add("Plate reads", "C0YARD", "", "Gate camera", "", true)
	add("Gate opens", "C0GATE", "", "Gate log", "Opened", true)
	add("Gate closes", "C0GATE", "", "Gate log", "Closed", true)
	add("Truck queue", "C0GATE", "", "Queue counter", "", false)
	add("Tide tables", "C0TIDES", "", "Tide table", "", true)
	add("Swell warnings", "C0TIDES", "", "Swell watch", "", true)
	add("Reefer alarms", "C0REEFER", "", "Reefer alarms", "", true)
	add("Plug counts", "C0REEFER", "", "Plug counter", "", true)
	add("Backup finished", "C0DEPLOYS", "1765300000.000100", "Backup bot", "", true)
	add("Brake test results", "C0CRANE", "1765200000.000100", "Brake tester", "", true)
	add("Recount results", "C0YARD", "1765100000.000100", "Stack audit", "Recount", true)
	return rules, names, titles
}

// TestFoldListFixtures keeps the parts the page's checks of the two
// lists of rules read (tools/pagetest/foldlist.mjs, foldall.mjs): the
// lists' story with its rules on, off and gone, a thread nine rules
// reach, one whose rules and channel have long names, the rules parts
// of each, all rules' 31, and the dialog's answers there.
//
//	tools/go.sh test ./internal/gui -run TestFoldListFixtures -args -write-fixtures
func TestFoldListFixtures(t *testing.T) {
	const dir = "foldlist"
	story := foldListStory()
	names := map[string]string{"C0DOCK": "dock-scheduler"}
	titles := map[string]string{story.ThreadTS: "Berth planner: move slot conflict checks to the server"}
	part := func(open Thread, rules []foldrules.Rule, names, titles map[string]string) string {
		rows := make([]FoldRuleRow, len(rules))
		for i, r := range rules {
			rows[i] = listRow(r, open, names, titles)
		}
		return renderFoldRules(open.TeamID, rows)
	}
	drawn := func(thread Thread, rules []foldrules.Rule) string {
		thread.Folds = Folds{Rules: foldrules.Compile(rules)}
		html, _ := renderThread(thread)
		return html
	}
	for _, key := range []string{"RDC_S", "DC_RS", "RC_DS", "RDCS_", "DC_S", "R_", "_R"} {
		checkFixture(t, dir, "thread-"+key+".html", drawn(story, foldListRulesOf(key)))
	}
	checkFixture(t, dir, "thread-none.html", drawn(story, nil))
	// One more review update came in.
	more := story
	more.Replies = append(slices.Clone(story.Replies), appPost(story.ThreadTS, listDay(16, 24), "B0REVIEW", "Claude [reviewing PR 4127]",
		"From the reviewer of PR 4127, Slot conflict check on the server, for the author session; nothing needed from Sam. Round 3 is done and the second step takes no lock."))
	more.Parent.ReplyCount = len(more.Replies)
	checkFixture(t, dir, "thread-RDC_S-arrived.html", drawn(more, foldListRulesOf("RDC_S")))
	checkFixture(t, dir, "head.html", renderHead(story))
	checkFixture(t, dir, "thread-state.html", renderThreadState(ThreadState{TeamID: story.TeamID, ChannelID: story.ChannelID, ThreadTS: story.ThreadTS}))
	checkFixture(t, dir, "rules-4.html", part(story, foldListRules(), names, titles))

	// Nine rules reach one thread: eight fold, the ninth is off.
	senders := []string{"Crane telemetry", "Customs feed", "Gate log", "Tide table", "Berth sync", "Reefer alarms", "Yard log", "Deploy notices", "Standup bot"}
	nine := botThread("C0DOCK", "dock-scheduler", "Cutover week: the berth planner goes live", 27, senders, 3)
	var nineRules []foldrules.Rule
	for i, sender := range senders {
		r := foldrules.Rule{ID: strconv.FormatInt(0x9a000000+int64(i), 16), Created: 1765400000000 + int64(i), Name: sender, On: i < 8, Where: foldrules.WhereChannel, ChannelID: "C0DOCK", SenderIs: sender, FromApp: true, Show: foldrules.ShowStart}
		if i%3 == 1 {
			r.Where, r.ChannelID = foldrules.WhereEverywhere, ""
		}
		nineRules = append(nineRules, r)
	}
	checkFixture(t, dir, "thread-nine.html", drawn(nine, nineRules))
	checkFixture(t, dir, "head-nine.html", renderHead(nine))
	checkFixture(t, dir, "thread-state-nine.html", renderThreadState(ThreadState{TeamID: nine.TeamID, ChannelID: nine.ChannelID, ThreadTS: nine.ThreadTS}))
	checkFixture(t, dir, "rules-nine.html", part(nine, nineRules, names, nil))

	// Long names: the channel's, and three of the four rules'.
	long := botThread("C0NORTH", "north-terminal-reefer-operations", "Reefer plugs: power loss on rows 14 to 19", 12, []string{"Reefer alarms", "Generator log", "Breaker log", "Handover bot"}, 3)
	longRule := func(i int64, name, sender string, everywhere, on bool) foldrules.Rule {
		r := foldrules.Rule{ID: strconv.FormatInt(0x7c000000+i, 16), Created: 1765400000000 + i, Name: name, On: on, Where: foldrules.WhereChannel, ChannelID: "C0NORTH", SenderIs: sender, FromApp: true, Show: foldrules.ShowStart}
		if everywhere {
			r.Where, r.ChannelID = foldrules.WhereEverywhere, ""
		}
		return r
	}
	longRules := []foldrules.Rule{
		longRule(0, "Reefer temperature alarms that cleared on their own", "Reefer alarms", false, true),
		longRule(1, "Generator fuel level reports from the north yard", "Generator log", true, true),
		longRule(2, "Breaker trips", "Breaker log", false, true),
		longRule(3, "Shift handover summaries for the night crew", "Handover bot", false, false),
	}
	checkFixture(t, dir, "thread-long.html", drawn(long, longRules))
	// The same thread once its first rule is turned off.
	longOff := slices.Clone(longRules)
	longOff[0].On = false
	checkFixture(t, dir, "thread-long-off.html", drawn(long, longOff))
	checkFixture(t, dir, "head-long.html", renderHead(long))
	checkFixture(t, dir, "thread-state-long.html", renderThreadState(ThreadState{TeamID: long.TeamID, ChannelID: long.ChannelID, ThreadTS: long.ThreadTS}))
	checkFixture(t, dir, "rules-long.html", part(long, longRules, map[string]string{"C0NORTH": "north-terminal-reefer-operations"}, nil))

	// All rules, and what the dialog answers for three of them over the
	// story's thread.
	all, allNames, allTitles := allRules()
	checkFixture(t, dir, "rules-31.html", part(story, all, allNames, allTitles))
	shown := FoldShownThread(story)
	answer := func(r foldrules.Rule) string {
		conversation := "#" + allNames[r.ChannelID]
		if r.Where == foldrules.WhereEverywhere {
			conversation = "#dock-scheduler"
		}
		p := FoldPreview{TeamID: story.TeamID, ChannelID: story.ChannelID, ThreadTS: story.ThreadTS, Conversation: "#dock-scheduler"}
		checked, err := r.Checked()
		if err != nil {
			t.Fatal(err)
		}
		c, sample := shown.Count(checked, "")
		p.Says, p.Sample = FoldCountSays(checked, c, shown, conversation), sample
		return renderFoldPreview(p)
	}
	byName := func(name string) foldrules.Rule {
		at := slices.IndexFunc(all, func(r foldrules.Rule) bool { return r.Name == name })
		if at < 0 {
			t.Fatalf("all rules has no rule named %q", name)
		}
		return all[at]
	}
	deploys := byName("Deploy notices")
	checkFixture(t, dir, "preview-deploys.html", answer(deploys))
	deploys.TextStarts = "Deployed planner-api 2026.12.14-2"
	checkFixture(t, dir, "preview-deploys-changed.html", answer(deploys))
	checkFixture(t, dir, "preview-elsewhere.html", answer(byName("Crane telemetry")))
	// A rule of the story's channel that matches nothing in its thread.
	checkFixture(t, dir, "preview-other.html", answer(nineRules[3]))
}

// The lists' story is what its fixtures' names say: with the four rules
// as they start, three fold and the fourth, off, would.
func TestFoldListStory_ThreeRulesFoldAndOneWould(t *testing.T) {
	thread := foldListStory()
	thread.Folds = Folds{Rules: foldrules.Compile(foldListRulesOf("RDC_S"))}
	html, _ := renderThread(thread)
	rows := rowsOf(html)
	folds, would := map[string]int{}, map[string]int{}
	for _, id := range rows.ids {
		if rule, ok := rows.fold(id, foldRuleAttr); ok {
			if _, kept := rows.fold(id, foldKeptAttr); !kept {
				folds[rule]++
			}
		}
		if rule, ok := rows.fold(id, foldWouldAttr); ok {
			would[rule]++
		}
	}
	if folds[listReview] != 10 || folds[listDeploy] != 2 || folds[listChecks] != 3 || len(folds) != 3 {
		t.Errorf("the rules fold %v, want 10 by the review's, 2 by the deploys' and 3 by the checks'", folds)
	}
	if would[listStandup] != 2 || len(would) != 1 {
		t.Errorf("the rules that are off would fold %v, want 2 by the standup's", would)
	}
}
