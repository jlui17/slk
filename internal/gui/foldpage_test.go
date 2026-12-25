package gui

import (
	"errors"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/foldrules"
)

// storyShown is the story's thread as the dialog counts over it, and
// the ts of its first review update.
func storyShown() (FoldShown, string) {
	thread, _ := foldStory()
	return FoldShownThread(thread), thread.Replies[2].TS
}

// "Fold messages like this…" on a review update fills in the sender's
// name up to its first number and that it is from an app, for the
// channel, names the rule by those words without their bracket, offers
// the text's first words up to its first number, and shows what follows
// the first sentence: every update opens with "From the reviewer of".
func TestFoldLike_FillsTheRuleInFromTheMessage(t *testing.T) {
	shown, first := storyShown()
	like, ok := shown.Like(first)
	if !ok {
		t.Fatal("the story's first update is not among its messages")
	}
	want := foldrules.Rule{Name: "Claude reviewing", On: true, Where: foldrules.WhereChannel, ChannelID: "C0DOCK",
		SenderStarts: "Claude [reviewing", FromApp: true, Show: foldrules.ShowAfterFirstSentence}
	if like.Rule != want {
		t.Errorf("the rule:\n got %+v\nwant %+v", like.Rule, want)
	}
	if like.From != "Claude [reviewing PR 4127], 3:02 PM" || like.TextStarts != "From the reviewer of PR" {
		t.Errorf("from %q, text starts %q", like.From, like.TextStarts)
	}
	if _, err := like.Rule.Checked(); err != nil {
		t.Errorf("the rule filled in is not one slk keeps: %v", err)
	}

	// A person's message gives his name whole, and the line from its
	// start: one message here, so no opening is shared.
	person, _ := shown.Like(shown.items[1].TS)
	if person.Rule.SenderIs != "Noor Haddad" || person.Rule.FromApp || person.Rule.Show != foldrules.ShowStart || person.Rule.Name != "Noor Haddad" {
		t.Errorf("a person's message: %+v", person.Rule)
	}
	if _, ok := shown.Like("1.0"); ok {
		t.Error("a message the thread does not hold gave a rule")
	}
}

// The count is the matcher's over the thread, and the line under it is
// the message the reader started from when the rule folds it, else the
// first it folds.
func TestFoldShown_CountsAndShowsTheLine(t *testing.T) {
	shown, first := storyShown()
	rule := foldStoryRule()
	c, sample := shown.Count(rule, shown.items[9].TS) // the update at 3:31, alone between two people
	if c.Of != 19 || c.Matches != 11 || c.Mentions != 1 {
		t.Errorf("the count: %+v, want 11 of 19 with 1 mention", c)
	}
	if sample == nil || sample.Time != "3:31 PM" || sample.Who != "Claude [reviewing PR 4127]" || sample.Line[:15] != "Round 2 is done" {
		t.Errorf("the line of the message started from: %+v", sample)
	}
	if _, sample = shown.Count(rule, shown.items[1].TS); sample == nil || sample.Time != "3:02 PM" {
		t.Errorf("started from a message the rule does not fold, the line is the first it folds: %+v", sample)
	}
	if got := shown.ThreadOf(first); got != shown.ThreadTS {
		t.Errorf("the thread of a thread's column: %q", got)
	}
}

// A conversation's column counts its messages, each in the thread it
// heads or answers, so a rule for one thread counts that thread's.
func TestFoldShownChannel_PlacesEachMessageInItsThread(t *testing.T) {
	_, channel := foldCorpus()
	shown := FoldShownChannel(channel)
	if shown.Thread || shown.ChannelID != channel.ChannelID || len(shown.Placed) == 0 {
		t.Fatalf("the channel's column: %+v", shown)
	}
	for i, p := range shown.Placed {
		m := shown.items[i]
		want := m.ThreadTS
		if want == "" {
			want = m.TS
		}
		if p.Place.ChannelID != channel.ChannelID || p.Place.ThreadTS != want || shown.ThreadOf(m.TS) != want {
			t.Errorf("message %s is placed at %+v, want its thread %s", m.TS, p.Place, want)
		}
	}
}

func TestFoldCountSays(t *testing.T) {
	thread := FoldShown{Thread: true, ChannelID: "C0DOCK", ThreadTS: "1.0"}
	channel := FoldShown{ChannelID: "C0DOCK"}
	partial := FoldShown{Thread: true, Partial: true, ChannelID: "C0DOCK", ThreadTS: "1.0"}
	sample := &foldrules.Match{}
	in := func(where, ch, ts string) foldrules.Rule {
		return foldrules.Rule{Where: where, ChannelID: ch, ThreadTS: ts}
	}
	for _, c := range []struct {
		name  string
		rule  foldrules.Rule
		count foldrules.Count
		shown FoldShown
		want  [2]string
	}{
		{"matches, one mention", in("channel", "C0DOCK", ""), foldrules.Count{Of: 162, Matches: 23, Mentions: 1, Sample: sample}, thread,
			[2]string{"Matches 23 of 162 messages in this thread.", "1 of them mentions you and stays whole. Each shows like this:"}},
		{"one fold", in("channel", "C0DOCK", ""), foldrules.Count{Of: 1, Matches: 1, Sample: sample}, thread,
			[2]string{"Matches 1 of 1 message in this thread.", "It shows like this:"}},
		{"only mentions", in("channel", "C0DOCK", ""), foldrules.Count{Of: 9, Matches: 2, Mentions: 2}, thread,
			[2]string{"Matches 2 of 9 messages in this thread.", "2 of them mention you and stay whole."}},
		{"none, this thread", in("thread", "C0DOCK", "1.0"), foldrules.Count{Of: 9}, thread,
			[2]string{"Matches 0 of 9 messages in this thread.", "Nothing would change."}},
		{"none, this channel", in("channel", "C0DOCK", ""), foldrules.Count{Of: 9}, thread,
			[2]string{"Matches 0 of 9 messages in this thread.", "Nothing changes here. The rule still applies to other threads in #dock-scheduler."}},
		{"none, every channel", in("everywhere", "", ""), foldrules.Count{Of: 9}, thread,
			[2]string{"Matches 0 of 9 messages in this thread.", "Nothing changes here. The rule still applies in every other channel and thread."}},
		{"another channel's rule", in("channel", "C0YARD", ""), foldrules.Count{Of: 9}, thread,
			[2]string{"This rule is for #dock-scheduler, so it folds nothing in this thread.", ""}},
		{"another thread's rule", in("thread", "C0DOCK", "7.0"), foldrules.Count{Of: 9}, thread,
			[2]string{"This rule is for #dock-scheduler, so it folds nothing in this thread.", ""}},
		{"another channel's rule, over a channel's column", in("channel", "C0YARD", ""), foldrules.Count{Of: 40}, channel,
			[2]string{"This rule is for #dock-scheduler, so it folds nothing in this channel.", ""}},
		{"a thread's rule, over its channel's column, where the thread's first message stands", in("thread", "C0DOCK", "5.0"), foldrules.Count{Of: 40, Matches: 1, Sample: sample}, channel,
			[2]string{"Matches 1 of the 40 messages loaded in this channel.", "It shows like this:"}},
		{"a thread's rule, none in its channel's column", in("thread", "C0DOCK", "5.0"), foldrules.Count{Of: 40}, channel,
			[2]string{"Matches 0 of the 40 messages loaded in this channel.", "Nothing changes here. The rule still applies to the replies in #dock-scheduler."}},
		{"a thread's rule of another channel, over a channel's column", in("thread", "C0YARD", "5.0"), foldrules.Count{Of: 40}, channel,
			[2]string{"This rule is for #dock-scheduler, so it folds nothing in this channel.", ""}},
		{"a channel's column", in("channel", "C0DOCK", ""), foldrules.Count{Of: 40, Matches: 3, Sample: sample}, channel,
			[2]string{"Matches 3 of the 40 messages loaded in this channel.", "Each shows like this:"}},
		{"none in a channel's column", in("channel", "C0DOCK", ""), foldrules.Count{Of: 40}, channel,
			[2]string{"Matches 0 of the 40 messages loaded in this channel.", "Nothing changes here. The rule still applies to messages that come to #dock-scheduler."}},
		{"a thread slk holds part of", in("channel", "C0DOCK", ""), foldrules.Count{Of: 3, Matches: 2, Sample: sample}, partial,
			[2]string{"Matches 2 of the 3 messages loaded in this thread.", "Each shows like this:"}},
		{"none, this thread, held in part", in("thread", "C0DOCK", "1.0"), foldrules.Count{Of: 3}, partial,
			[2]string{"Matches 0 of the 3 messages loaded in this thread.", "Nothing changes in the messages loaded."}},
	} {
		if got := FoldCountSays(c.rule, c.count, c.shown, "#dock-scheduler"); got != c.want {
			t.Errorf("%s:\n got %q\nwant %q", c.name, got, c.want)
		}
	}
}

// TestFoldPageFixtures keeps what the page's checks of the dialog and
// of Settings read (tools/pagetest/foldrules.mjs): the rules part with
// the story's rule and a second one that is off, and the dialog's
// answers over the story's thread. Each answer's seq is 0: the check's
// stub writes the ask's.
func TestFoldPageFixtures(t *testing.T) {
	thread, _ := foldStory()
	shown, first := storyShown()
	rule := foldStoryRule()
	row := func(r foldrules.Rule, conversation string) FoldRuleRow {
		return FoldRuleRow{Rule: r, Says: foldrules.Sentence(r, conversation), Conversation: conversation, Reach: foldrules.Reach(r, conversation, "", false)}
	}
	deploys := foldrules.Rule{ID: "7b20d4a1", Created: 1765400000001, Name: "Deploy notices", Where: foldrules.WhereEverywhere, SenderIs: "Deploy notices", FromApp: true, Show: foldrules.ShowStart}
	off := rule
	off.On = false
	checkFixture(t, "foldrules", "rules.html", renderFoldRules(thread.TeamID, []FoldRuleRow{row(rule, "#dock-scheduler"), row(deploys, "")}))
	checkFixture(t, "foldrules", "rules-off.html", renderFoldRules(thread.TeamID, []FoldRuleRow{row(off, "#dock-scheduler"), row(deploys, "")}))
	checkFixture(t, "foldrules", "rules-other.html", renderFoldRules(thread.TeamID, []FoldRuleRow{row(deploys, "")}))
	checkFixture(t, "foldrules", "rules-none.html", renderFoldRules(thread.TeamID, nil))

	answer := func(r foldrules.Rule, like *FoldLike) string {
		p := FoldPreview{TeamID: thread.TeamID, ChannelID: thread.ChannelID, ThreadTS: thread.ThreadTS, Conversation: "#dock-scheduler", Like: like}
		checked, err := r.Checked()
		if err != nil {
			t.Fatal(err)
		}
		c, sample := shown.Count(checked, first)
		p.Says, p.Sample = FoldCountSays(checked, c, shown, "#dock-scheduler"), sample
		return renderFoldPreview(p)
	}
	like, _ := shown.Like(first)
	checkFixture(t, "foldrules", "preview-like.html", answer(like.Rule, &like))
	named := like.Rule
	named.Name = "Review updates"
	checkFixture(t, "foldrules", "preview-rule.html", answer(named, nil))
	app := named
	app.SenderStarts = ""
	checkFixture(t, "foldrules", "preview-app.html", answer(app, nil))
	none := named
	none.SenderStarts, none.SenderIs = "", "Nobody at all"
	checkFixture(t, "foldrules", "preview-none.html", answer(none, nil))
	empty := FoldPreview{TeamID: thread.TeamID, ChannelID: thread.ChannelID, ThreadTS: thread.ThreadTS, Conversation: "#dock-scheduler"}
	empty.Says[0] = FoldPreviewNoCondition
	checkFixture(t, "foldrules", "preview-empty.html", renderFoldPreview(empty))
	// A rule slk would refuse: its reason stands where the count does.
	costly := named
	costly.TextMatches = "round.{0,400}done"
	refused := FoldPreview{TeamID: thread.TeamID, ChannelID: thread.ChannelID, ThreadTS: thread.ThreadTS, Conversation: "#dock-scheduler"}
	if _, err := costly.Checked(); !errors.As(err, &refused.Refused) {
		t.Fatalf("a pattern of 400 repeats was taken (err %v)", err)
	}
	checkFixture(t, "foldrules", "preview-refused.html", renderFoldPreview(refused))
}

// A thread slk holds part of is counted as that: with 2 of a parent's
// 40 replies loaded, the count is of the 3 messages loaded, not of the
// thread. The whole thread is not read from Slack for a count, which
// the dialog asks for as he types.
func TestFoldShownThread_AThreadHeldInPartSaysSo(t *testing.T) {
	at := time.Date(2026, 12, 14, 15, 0, 0, 0, time.UTC)
	thread := Thread{
		TeamID: "T0HARBOR", ChannelID: "C0DOCK", ThreadTS: "1.0", Now: at,
		Parent: core.MessageItem{TS: "1.0", UserID: "U0NOOR", UserName: "Noor Haddad", Text: "Crane 4 is back in service", ReplyCount: 40},
		Replies: []core.MessageItem{
			{TS: "39.0", ThreadTS: "1.0", UserName: "Crane log", BotID: "B0CRANE", Text: "Lift 39 done."},
			{TS: "40.0", ThreadTS: "1.0", UserName: "Crane log", BotID: "B0CRANE", Text: "Lift 40 done."},
		},
	}
	shown := FoldShownThread(thread)
	rule, err := foldrules.Rule{Name: "Crane log", On: true, Where: foldrules.WhereChannel, ChannelID: "C0DOCK", FromApp: true}.Checked()
	if err != nil {
		t.Fatal(err)
	}
	c, _ := shown.Count(rule, "39.0")
	if got := FoldCountSays(rule, c, shown, "#dock-scheduler")[0]; got != "Matches 2 of the 3 messages loaded in this thread." {
		t.Errorf("2 of 40 replies loaded: %q", got)
	}
	thread.Parent.ReplyCount = 2
	shown = FoldShownThread(thread)
	c, _ = shown.Count(rule, "39.0")
	if got := FoldCountSays(rule, c, shown, "#dock-scheduler")[0]; got != "Matches 2 of 3 messages in this thread." {
		t.Errorf("every reply loaded: %q", got)
	}
}

// The words the dialog offers for "The text starts with" are words a
// rule takes, and the message starts with them: they stop before the
// first character a rule's words may not hold (an emoji's variation
// selector, a space that is not " ", a tab), and keep the spaces
// between them as the text has them.
func TestFoldLike_OffersOnlyWordsTheMessageStartsWithAndARuleTakes(t *testing.T) {
	for text, want := range map[string]string{
		"From the reviewer of PR 4127, slot check.":            "From the reviewer of PR",
		"\u26a0\ufe0f Deploy finished for order 318. Round 1.": "\u26a0",
		"Deploy\u00a0finished for order 318":                   "Deploy",
		"Deploy finished\tfor order 318":                       "Deploy finished",
		"Deploy  finished for order 318":                       "Deploy  finished for order",
		"Deploy fin\u200bished for order 318":                  "Deploy fin",
		"one two three four five six seven":                    "one two three four five six",
		"318 orders":                                           "",
		" Deploy finished":                                     "",
		"Deploy finished\nfor order 318":                       "Deploy finished",
	} {
		got := likeTextStarts(text)
		if got != want {
			t.Errorf("%q offers %q, want %q", text, got, want)
		}
		if got == "" {
			continue
		}
		rule, err := foldrules.Rule{Name: "x", On: true, Where: foldrules.WhereEverywhere, TextStarts: got}.Checked()
		if err != nil || rule.TextStarts != got || !strings.HasPrefix(text, got) {
			t.Errorf("%q offers %q, which no rule holds for it (kept %q, err %v)", text, got, rule.TextStarts, err)
		}
	}
}

// What a rule is named and says, and what a message's sender and text
// are, come to the page as text: markup in them is not markup in the
// rules part or in the dialog's answer.
func TestFoldParts_NamesAndMessagesAreText(t *testing.T) {
	rule := foldrules.Rule{ID: "3f9a1c2e", Name: `Deploys <b>&"loud"</b>`, On: true, Where: foldrules.WhereEverywhere, FromApp: true, TextStarts: "<u>Out</u>"}
	part := renderFoldRules("T0HARBOR", []FoldRuleRow{{Rule: rule, Says: "From <i>an app</i>.", Conversation: "#a<b>", Thread: "Gate <b>3</b>"}})
	for _, want := range []string{
		`data-name="Deploys &lt;b&gt;&amp;&#34;loud&#34;&lt;/b&gt;"`, `data-conversation="#a&lt;b&gt;"`, `>From &lt;i&gt;an app&lt;/i&gt;.</div>`,
		`data-thread-title="Gate &lt;b&gt;3&lt;/b&gt;"`, `data-short="text starts with “&lt;u&gt;Out&lt;/u&gt;” · from an app"`,
	} {
		if !strings.Contains(part, want) {
			t.Errorf("the rules part lacks %s:\n%s", want, part)
		}
	}
	if strings.Contains(part, "<b>") || strings.Contains(part, "<i>") {
		t.Errorf("the rules part carries a name's markup as its own:\n%s", part)
	}

	p := FoldPreview{TeamID: "T0HARBOR", ChannelID: "C0DOCK", ThreadTS: "1.0", Conversation: "#dock",
		Like:   &FoldLike{Rule: rule, From: `<i>Mallory</i> "x", 3:02 PM`, TextStarts: `<img src=x> "now"`},
		Sample: &FoldSample{Who: `<b>Bot</b> "one"`, Line: `<script>alert(1)</script> & more`, Time: "3:02 PM"},
	}
	p.Says = [2]string{"Matches 1 of 1 message in this thread.", "It shows like this:"}
	answer := renderFoldPreview(p)
	for _, want := range []string{
		`data-from="&lt;i&gt;Mallory&lt;/i&gt; &#34;x&#34;, 3:02 PM"`, `data-text-starts="&lt;img src=x&gt; &#34;now&#34;"`,
		`<span class="fm-who">&lt;b&gt;Bot&lt;/b&gt; &#34;one&#34;</span>`, `<span class="fm-words">&lt;script&gt;alert(1)&lt;/script&gt; &amp; more</span>`,
	} {
		if !strings.Contains(answer, want) {
			t.Errorf("the dialog's answer lacks %s:\n%s", want, answer)
		}
	}
	for _, markup := range []string{"<i>", "<img", "<b>Bot", "<script"} {
		if strings.Contains(answer, markup) {
			t.Errorf("the dialog's answer carries %s as markup:\n%s", markup, answer)
		}
	}
}

// A rule from the page with a field a rule does not have is not read,
// as foldrules.Decode refuses it: a misspelt condition is never dropped
// and the rest kept, which would fold more than the page asked for. The
// rule as the dialog sends it, every field, is taken.
func TestFoldRuleActions_ARuleWithAnUnknownFieldIsNotRead(t *testing.T) {
	_, srv := serveTest(t, nil)
	const on = `"team":"T1","channel":"C1","thread":"1.0","message":""`
	for name, body := range map[string]string{
		"a save with a misspelt condition": `{"type":"save-fold-rule","id":"s1",` + on + `,"rule":{"name":"x","on":true,"where":"everywhere","from_app":true,"bogus":1,"sender_start":"typo"}}`,
		"an ask with a misspelt condition": `{"type":"fold-rule-preview","id":"p1",` + on + `,"seq":3,"rule":{"name":"x","on":true,"where":"everywhere","from_app":true,"sender_start":"typo"}}`,
		"a save with two rules":            `{"type":"save-fold-rule","id":"s3",` + on + `,"rule":{"name":"x","on":true,"where":"everywhere","from_app":true} {"name":"y"}}`,
	} {
		if code, text := write(t, srv, body, nil); code != http.StatusBadRequest {
			t.Errorf("%s: %d %q, want 400", name, code, text)
		}
		if got := queued(srv); len(got) != 0 {
			t.Errorf("%s: queued %+v", name, got)
		}
	}
	const whole = `{"id":"3f9a1c2e","created":1765400000000,"on":true,"name":"Review updates","where":"thread","show":"after-first-sentence","channel":"C0DOCK","thread":"1.0","sender_starts":"Claude [reviewing","sender_is":"","from_app":true,"from_another_channel":true,"text_starts":"From","text_contains":"round","text_matches":"done"}`
	want := foldrules.Rule{ID: "3f9a1c2e", Created: 1765400000000, On: true, Name: "Review updates", Where: foldrules.WhereThread, Show: foldrules.ShowAfterFirstSentence, ChannelID: "C0DOCK", ThreadTS: "1.0",
		SenderStarts: "Claude [reviewing", FromApp: true, FromAnotherChannel: true, TextStarts: "From", TextContains: "round", TextMatches: "done"}
	if code, text := write(t, srv, `{"type":"save-fold-rule","id":"s4",`+on+`,"rule":`+whole+`}`, nil); code != http.StatusAccepted {
		t.Fatalf("the rule as the dialog sends it: %d %q", code, text)
	}
	if got := queued(srv); len(got) != 1 || got[0].Args.(*SaveFoldRule).Rule != want {
		t.Errorf("the save queued %+v, want %+v", got, want)
	}
	for body, wantRule := range map[string]*foldrules.Rule{
		`{"type":"fold-rule-preview","id":"p2",` + on + `,"seq":4,"rule":` + whole + `}`: &want,
		`{"type":"fold-rule-preview","id":"p3",` + on + `,"seq":4,"like":true}`:          nil,
		`{"type":"fold-rule-preview","id":"p4",` + on + `,"seq":4,"rule":null}`:          nil,
	} {
		if code, text := write(t, srv, body, nil); code != http.StatusAccepted {
			t.Fatalf("%s: %d %q", body, code, text)
		}
		got := queued(srv)
		if len(got) != 1 {
			t.Fatalf("%s: queued %+v", body, got)
		}
		ask := got[0].Args.(*FoldRulePreviewAsk)
		if ask.Seq != 4 || (ask.Rule == nil) != (wantRule == nil) || (wantRule != nil && *ask.Rule != *wantRule) {
			t.Errorf("%s: queued %+v (rule %+v)", body, ask, ask.Rule)
		}
	}
}
