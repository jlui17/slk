package ui

import (
	"fmt"
	"regexp"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/foldrules"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/sidebar"
)

// foldPageApp is pageApp with a book of rules whose ids count up, the
// reader USELF, and a thread (T1, C1, 1.0) where an app's order checks,
// each under a name of its own, stand between people's messages: three
// checks, one of which mentions the reader.
func foldPageApp(t *testing.T) (*App, *foldRows, string) {
	t.Helper()
	a, _, pageURL := pageApp(t, nil)
	a.currentUserID = "USELF"
	check := func(ts string, order int, text string) messages.MessageItem {
		return messages.MessageItem{TS: ts, ThreadTS: "1.0", UserName: fmt.Sprintf("Till bot [checking order %d]", order), BotID: "B0TILL",
			Text: fmt.Sprintf("From the checker of order %d, tax line. %s", order, text)}
	}
	a.threadPanel.SetThread(messages.MessageItem{TS: "1.0", UserName: "Nadia", Text: "the receipt total is wrong"}, []messages.MessageItem{
		check("2.0", 318, "Round 1 found one problem."),
		check("3.0", 322, "Round 1 found nothing."),
		{TS: "4.0", ThreadTS: "1.0", UserName: "Owen", Text: "I will look at 318"},
		check("5.0", 318, "<@USELF> has to choose a rounding."),
	}, "C1", "1.0")
	rows := newFoldRows()
	book := foldrules.NewBook(rows)
	n := 0
	book.NewID = func() string { n++; return fmt.Sprintf("%08x", n) }
	a.SetFoldRules(book)
	a.threadPage.folds.changes = 0 // the tests read the changes' numbers: 1, 2, 3
	a.Update(threadPageNoopMsg{})
	return a, rows, pageURL
}

const tillRule = `{"name":"Till checks","on":true,"where":"channel","channel":"C1","sender_starts":"Till bot [checking","from_app":true,"show":"after-first-sentence"}`

// foldPost posts an action of Folded messages for the workspace team
// from the thread's column and answers its outcome.
func foldPost(t *testing.T, a *App, pageURL, typ, id, team, args string) string {
	t.Helper()
	postAction(t, a, pageURL, fmt.Sprintf(`{"type":%q,"id":%q,"team":%q,"channel":"C1","thread":"1.0","message":""%s}`, typ, id, team, args))
	return outcomeOf(pageParts(t, pageURL, "outcomes"), id)
}

// folded is which of the thread's rows the page draws folded.
func folded(t *testing.T, pageURL string) string {
	t.Helper()
	page := pageParts(t, pageURL, "thread")
	var out []string
	for _, ts := range []string{"1.0", "2.0", "3.0", "4.0", "5.0"} {
		if strings.Contains(messageTag(t, page, "m-"+ts), "data-fold-line") {
			out = append(out, ts)
		}
	}
	return strings.Join(out, " ")
}

// The dialog's first ask names a message and no rule: slk fills the
// rule in from it (the sender's name up to its first number, that it is
// from an app, this channel, the line after the first sentence since
// the checks open alike) and answers with it, with what the dialog
// offers unticked, and with the count of it over the thread: the
// matcher that folds counts, so one of the three mentions the reader.
func TestPageFoldPreview_FillsTheRuleInFromTheMessageAndCountsIt(t *testing.T) {
	a, rows, pageURL := foldPageApp(t)
	postAction(t, a, pageURL, `{"type":"fold-rule-preview","id":"p1","team":"T1","channel":"C1","thread":"1.0","message":"3.0","seq":7,"like":true}`)
	part := fetchPart(t, pageURL, "fold-rule-preview")
	for _, want := range []string{
		`data-seq="7"`, `data-channel="C1"`, `data-thread="1.0"`,
		`&#34;sender_starts&#34;:&#34;Till bot [checking order&#34;`, `&#34;from_app&#34;:true`, `&#34;where&#34;:&#34;channel&#34;`, `&#34;channel&#34;:&#34;C1&#34;`,
		`&#34;show&#34;:&#34;after-first-sentence&#34;`, `&#34;name&#34;:&#34;Till bot checking order&#34;`,
		`data-from="Till bot [checking order 322], `, `data-text-starts="From the checker of order"`,
		`<b>Matches 3 of 5 messages in this thread.</b> 1 of them mentions you and stays whole. Each shows like this:`,
		`<span class="fm-who">Till bot [checking order 322]</span><span class="fm-words">Round 1 found nothing.</span>`,
	} {
		if !strings.Contains(part, want) {
			t.Errorf("the answer lacks %s:\n%s", want, part)
		}
	}
	if len(rows.rules) != 0 {
		t.Errorf("an ask kept a rule: %v", rows.rules)
	}

	// The next asks carry the rule as the dialog stands. With the sender
	// unticked the app's every message matches; a pattern slk does not
	// take is said with its field; no condition asks for one.
	for _, c := range []struct{ name, rule, want string }{
		{"a rule with a name still to come", `{"name":"","on":true,"where":"thread","channel":"C1","thread":"1.0","from_app":true}`, `<b>Matches 3 of 5 messages in this thread.</b>`},
		{"a rule that matches nothing here", `{"name":"x","on":true,"where":"channel","channel":"C1","sender_is":"Nobody"}`, `<b>Matches 0 of 5 messages in this thread.</b> Nothing changes here. The rule still applies to other threads in #C1.`},
		{"a pattern slk does not take", `{"name":"x","on":true,"where":"everywhere","text_matches":"("}`, `data-field="text_matches"`},
		{"no condition", `{"name":"x","on":true,"where":"everywhere"}`, `<p class="fd-count">Tick a condition to see what it matches here.</p>`},
	} {
		postAction(t, a, pageURL, `{"type":"fold-rule-preview","id":"p2`+c.name+`","team":"T1","channel":"C1","thread":"1.0","message":"3.0","seq":8,"rule":`+c.rule+`}`)
		if part := fetchPart(t, pageURL, "fold-rule-preview"); !strings.Contains(part, c.want) || !strings.Contains(part, `data-seq="8"`) {
			t.Errorf("%s: the answer lacks %s:\n%s", c.name, c.want, part)
		}
	}
	if len(rows.rules) != 0 {
		t.Errorf("an ask kept a rule: %v", rows.rules)
	}
}

// A rule the dialog saves is kept for the workspace the page named,
// folds the thread at once, and its outcome says how many it folded
// there and numbers the change; the rules part lists it as a sentence.
// Off, On and Remove each say what they did, and Undo takes the last
// one back: the rule is as it was, with its id and its place.
func TestPageFoldRules_SaveTurnRemoveAndUndoEach(t *testing.T) {
	a, rows, pageURL := foldPageApp(t)
	if got := folded(t, pageURL); got != "" {
		t.Fatalf("rows folded before any rule: %q", got)
	}
	got := foldPost(t, a, pageURL, "save-fold-rule", "s1", "T1", `,"rule":`+tillRule)
	if !strings.Contains(got, `data-state="done"`) || !strings.Contains(got, `"said":"Till checks saved · 2 folded"`) || !strings.Contains(got, `"undo":1`) {
		t.Fatalf("the save's outcome: %s", got)
	}
	if got := folded(t, pageURL); got != "2.0 3.0" {
		t.Errorf("folded after the save: %q, want the two checks that do not mention the reader", got)
	}
	list := fetchPart(t, pageURL, "fold-rules")
	if !strings.Contains(list, `data-team="T1"`) || !strings.Contains(list, `data-id="00000001" data-name="Till checks" data-on="1" data-conversation="#C1"`) ||
		!strings.Contains(list, `The sender&#39;s name starts with “Till bot [checking” and it is from an app, in #C1.`) {
		t.Errorf("the rules part: %s", list)
	}

	got = foldPost(t, a, pageURL, "set-fold-rule-on", "o1", "T1", `,"rule_id":"00000001","on":false`)
	if !strings.Contains(got, `"said":"Till checks is off"`) || !strings.Contains(got, `"undo":2`) || folded(t, pageURL) != "" {
		t.Errorf("turned off: %s; folded %q", got, folded(t, pageURL))
	}
	if got := foldPost(t, a, pageURL, "undo-fold-rule", "u1", "T1", `,"change":1`); !strings.Contains(got, `data-state="refused"`) || !strings.Contains(got, "nothing to undo") {
		t.Errorf("an Undo of a change that is not the last: %s", got)
	}
	if got := foldPost(t, a, pageURL, "undo-fold-rule", "u2", "T1", `,"change":2`); !strings.Contains(got, `data-state="done"`) || folded(t, pageURL) != "2.0 3.0" {
		t.Errorf("the Undo of Off: %s; folded %q", got, folded(t, pageURL))
	}
	if got := foldPost(t, a, pageURL, "undo-fold-rule", "u3", "T1", `,"change":2`); !strings.Contains(got, `data-state="refused"`) {
		t.Errorf("the same Undo a second time: %s", got)
	}

	before := rows.rules["T1/00000001"]
	got = foldPost(t, a, pageURL, "remove-fold-rule", "r1", "T1", `,"rule_id":"00000001"`)
	if !strings.Contains(got, `"said":"Till checks removed"`) || len(rows.rules) != 0 || folded(t, pageURL) != "" {
		t.Errorf("removed: %s; kept %v; folded %q", got, rows.rules, folded(t, pageURL))
	}
	foldPost(t, a, pageURL, "undo-fold-rule", "u4", "T1", `,"change":3`)
	if rows.rules["T1/00000001"] != before || folded(t, pageURL) != "2.0 3.0" {
		t.Errorf("the Undo of Remove: kept %v, want the rule as it was (%s); folded %q", rows.rules, before, folded(t, pageURL))
	}

	// An edit keeps the rule's id; its Undo keeps the rule as it was.
	got = foldPost(t, a, pageURL, "save-fold-rule", "s2", "T1", `,"rule":`+strings.Replace(tillRule, `{"name":"Till checks"`, `{"id":"00000001","name":"Checks","sender_is":"","text_contains":"nothing"`, 1))
	if !strings.Contains(got, `"said":"Checks saved · 1 folded"`) || folded(t, pageURL) != "3.0" {
		t.Errorf("the edit: %s; folded %q", got, folded(t, pageURL))
	}
	foldPost(t, a, pageURL, "undo-fold-rule", "u5", "T1", `,"change":4`)
	if rows.rules["T1/00000001"] != before {
		t.Errorf("the Undo of an edit: %v, want %s", rows.rules, before)
	}

	// The Undo of a new rule removes it.
	foldPost(t, a, pageURL, "save-fold-rule", "s3", "T1", `,"rule":{"name":"Owen","on":true,"where":"everywhere","sender_is":"Owen"}`)
	if len(rows.rules) != 2 {
		t.Fatalf("a second rule: %v", rows.rules)
	}
	foldPost(t, a, pageURL, "undo-fold-rule", "u6", "T1", `,"change":5`)
	if len(rows.rules) != 1 || rows.rules["T1/00000001"] != before {
		t.Errorf("the Undo of a new rule: %v", rows.rules)
	}
}

// A save slk does not take says why and which field, and keeps nothing;
// one that names a workspace slk does not show is refused before it
// reaches the rules, so no rule is kept for either workspace.
func TestPageFoldRules_ARefusedSaveKeepsNothing(t *testing.T) {
	a, rows, pageURL := foldPageApp(t)
	got := foldPost(t, a, pageURL, "save-fold-rule", "s1", "T1", `,"rule":`+strings.Replace(tillRule, `"name":"Till checks"`, `"name":" "`, 1))
	if !strings.Contains(got, `data-state="refused"`) || !strings.Contains(got, "The rule needs a name.") || !strings.Contains(got, `"field":"name"`) {
		t.Errorf("a rule with no name: %s", got)
	}
	got = foldPost(t, a, pageURL, "save-fold-rule", "s2", "T2", `,"rule":`+tillRule)
	if !strings.Contains(got, `data-state="refused"`) || !strings.Contains(got, "another workspace") {
		t.Errorf("a save for another workspace: %s", got)
	}
	if len(rows.rules) != 0 {
		t.Errorf("a refused save kept a rule: %v", rows.rules)
	}
}

// A change from the command line ends the page's Undo: the rule as it
// was would overwrite the later change.
func TestPageFoldRules_ALaterWriteEndsTheUndo(t *testing.T) {
	a, rows, pageURL := foldPageApp(t)
	foldPost(t, a, pageURL, "save-fold-rule", "s1", "T1", `,"rule":`+tillRule)
	if _, err := a.setFoldRuleOn("T1", "00000001", false); err != nil {
		t.Fatal(err)
	}
	if got := foldPost(t, a, pageURL, "undo-fold-rule", "u1", "T1", `,"change":1`); !strings.Contains(got, `data-state="refused"`) || len(rows.rules) != 1 {
		t.Errorf("the Undo after another write: %s; kept %v", got, rows.rules)
	}
}

// switchedTo has slk switch to the workspace T2, whose one conversation
// is C7, as a switch from the terminal does.
func switchedTo(a *App) {
	a.Update(WorkspaceSwitchedMsg{TeamID: "T2", TeamName: "Other", Channels: []sidebar.ChannelItem{{ID: "C7", Name: "yard", Type: "channel"}}})
}

const foldSwitched = "slk has switched to another workspace, so nothing was done."

// The dialog was open over a thread of T1 when slk switched to T2. The
// page names the workspace each write was made for (the dialog's, the
// list's), so its save, a rule's switch and Remove, and the Undo are
// each refused, and T1's rule stays as it was.
func TestPageFoldRules_AWriteForTheWorkspaceSlkLeftIsRefused(t *testing.T) {
	a, rows, pageURL := foldPageApp(t)
	foldPost(t, a, pageURL, "save-fold-rule", "s1", "T1", `,"rule":`+tillRule)
	before := rows.rules["T1/00000001"]
	switchedTo(a)
	for id, c := range map[string]struct{ typ, args string }{
		"w1": {"save-fold-rule", `,"rule":{"name":"Owen","on":true,"where":"everywhere","sender_is":"Owen"}`},
		"w2": {"save-fold-rule", `,"rule":` + strings.Replace(tillRule, `{"name":"Till checks"`, `{"id":"00000001","name":"Checks"`, 1)},
		"w3": {"set-fold-rule-on", `,"rule_id":"00000001","on":false`},
		"w4": {"remove-fold-rule", `,"rule_id":"00000001"`},
		"w5": {"undo-fold-rule", `,"change":1`},
	} {
		if got := foldPost(t, a, pageURL, c.typ, id, "T1", c.args); !strings.Contains(got, `data-state="refused"`) || !strings.Contains(got, foldSwitched) {
			t.Errorf("%s for the workspace slk left: %s", c.typ, got)
		}
	}
	if len(rows.rules) != 1 || rows.rules["T1/00000001"] != before {
		t.Errorf("the rules after the refused writes: %v, want T1's rule as it was (%s)", rows.rules, before)
	}
}

// A rule is kept only for a conversation of its workspace. A page that
// named the workspace slk shows now with the channel its dialog was
// opened over, in the workspace slk left, keeps nothing there; nor does
// an edit of a rule that workspace does not have, which would copy the
// other workspace's rule under its id. A conversation of the workspace
// is taken.
func TestPageFoldRules_ARuleIsKeptOnlyForAConversationOfItsWorkspace(t *testing.T) {
	a, rows, pageURL := foldPageApp(t)
	foldPost(t, a, pageURL, "save-fold-rule", "s1", "T1", `,"rule":`+tillRule)
	before := rows.rules["T1/00000001"]
	switchedTo(a)
	save := func(id, rule string) string {
		t.Helper()
		postAction(t, a, pageURL, fmt.Sprintf(`{"type":"save-fold-rule","id":%q,"team":"T2","channel":"C1","thread":"1.0","message":"","rule":%s}`, id, rule))
		return outcomeOf(pageParts(t, pageURL, "outcomes"), id)
	}
	if got := save("x1", tillRule); !strings.Contains(got, `data-state="refused"`) || !strings.Contains(got, "slk has no such conversation in this workspace, so no rule was saved.") {
		t.Errorf("a rule for a channel of the workspace slk left: %s", got)
	}
	if got := save("x2", `{"id":"00000001","name":"Checks","on":true,"where":"everywhere","from_app":true}`); !strings.Contains(got, `data-state="refused"`) || !strings.Contains(got, "slk has no such rule in this workspace, so nothing was saved.") {
		t.Errorf("an edit of a rule this workspace does not have: %s", got)
	}
	if len(rows.rules) != 1 || rows.rules["T1/00000001"] != before {
		t.Errorf("the rules after the refused saves: %v, want only T1's rule as it was", rows.rules)
	}
	if got := save("x3", strings.Replace(tillRule, `"channel":"C1"`, `"channel":"C7"`, 1)); !strings.Contains(got, `data-state="done"`) || len(rows.ids["T2"]) != 1 {
		t.Errorf("a rule for a conversation of this workspace: %s; kept %v", got, rows.rules)
	}
	// An edit that leaves the rule in its conversation is taken whether
	// or not slk still lists that conversation.
	a.setChannels(nil, nil)
	if got := save("x4", strings.Replace(tillRule, `{"name":"Till checks"`, `{"id":"`+rows.ids["T2"][0]+`","name":"Checks"`, 1)); !strings.Contains(got, `data-state="refused"`) {
		t.Errorf("an edit that moves a rule to a channel slk does not know: %s", got)
	}
	if got := save("x5", strings.Replace(strings.Replace(tillRule, `"channel":"C1"`, `"channel":"C7"`, 1), `{"name":"Till checks"`, `{"id":"`+rows.ids["T2"][0]+`","name":"Checks"`, 1)); !strings.Contains(got, `data-state="done"`) {
		t.Errorf("an edit that leaves the rule in a conversation slk no longer lists: %s", got)
	}
}

// An Undo is of the workspace its change was made in. Its number, named
// for the workspace slk shows now, takes nothing back: the rule the
// change made in T1 stays.
func TestPageFoldRules_AnUndoNamedForAnotherWorkspaceTakesNothingBack(t *testing.T) {
	a, rows, pageURL := foldPageApp(t)
	foldPost(t, a, pageURL, "save-fold-rule", "s1", "T1", `,"rule":`+tillRule)
	before := rows.rules["T1/00000001"]
	switchedTo(a)
	if got := foldPost(t, a, pageURL, "undo-fold-rule", "u1", "T2", `,"change":1`); !strings.Contains(got, `data-state="refused"`) || !strings.Contains(got, "nothing to undo") {
		t.Errorf("the Undo of T1's change, named for T2: %s", got)
	}
	if len(rows.rules) != 1 || rows.rules["T1/00000001"] != before {
		t.Errorf("the rules after it: %v, want T1's rule kept (%s)", rows.rules, before)
	}
}

// The numbers of the changes do not start again with slk: an Undo the
// page still shows from before a restart names no change of the slk
// that runs now, whose first change it would else take back.
func TestPageFoldRules_UndoNumbersDoNotRepeatAcrossARestart(t *testing.T) {
	undoOf := regexp.MustCompile(`"undo":(\d+)`)
	started := func() (*App, *foldRows, string, string) {
		t.Helper()
		a, rows, pageURL := foldPageApp(t)
		a.SetFoldRules(a.threadPage.folds.book) // as a starting slk does: the numbers are its own
		got := foldPost(t, a, pageURL, "save-fold-rule", "s1", "T1", `,"rule":`+tillRule)
		n := undoOf.FindStringSubmatch(got)
		if n == nil {
			t.Fatalf("the save's outcome numbers no change: %s", got)
		}
		return a, rows, pageURL, n[1]
	}
	_, _, _, earlier := started()
	a, rows, pageURL, now := started()
	if earlier == now {
		t.Errorf("the first change of two slks has the same number, %s", now)
	}
	if got := foldPost(t, a, pageURL, "undo-fold-rule", "u1", "T1", `,"change":`+earlier); !strings.Contains(got, `data-state="refused"`) || len(rows.rules) != 1 {
		t.Errorf("an Undo from before the restart: %s; kept %v", got, rows.rules)
	}
	if got := foldPost(t, a, pageURL, "undo-fold-rule", "u2", "T1", `,"change":`+now); !strings.Contains(got, `data-state="done"`) || len(rows.rules) != 0 {
		t.Errorf("the Undo of this slk's change: %s; kept %v", got, rows.rules)
	}
}
