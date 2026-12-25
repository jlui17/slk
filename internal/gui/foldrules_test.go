package gui

import (
	"github.com/gammons/slk/internal/core"
	"html"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/foldrules"
)

// foldRows is each message row of a drawn part: its classes and its
// attributes, by its id.
type foldRows struct {
	ids   []string
	class map[string]string
	attrs map[string]string
}

var (
	drawnRow  = regexp.MustCompile(`<article class="([^"]*)" id="([^"]*)"([^>]*)>`)
	drawnAttr = regexp.MustCompile(` (data-fold-[a-z]+)="([^"]*)"`)
)

func rowsOf(part string) foldRows {
	rows := foldRows{class: map[string]string{}, attrs: map[string]string{}}
	for _, m := range drawnRow.FindAllStringSubmatch(part, -1) {
		rows.ids = append(rows.ids, m[2])
		rows.class[m[2]], rows.attrs[m[2]] = m[1], m[3]
	}
	return rows
}

// fold is the value of the row's attribute name, unescaped, and whether
// the row has it.
func (r foldRows) fold(id, name string) (string, bool) {
	for _, m := range drawnAttr.FindAllStringSubmatch(r.attrs[id], -1) {
		if m[1] == name {
			return html.UnescapeString(m[2]), true
		}
	}
	return "", false
}

// folded lists the ids of the rows that are folded: matched, and not
// kept whole.
func (r foldRows) folded() []string {
	var out []string
	for _, id := range r.ids {
		_, matched := r.fold(id, foldRuleAttr)
		if _, kept := r.fold(id, foldKeptAttr); matched && !kept {
			out = append(out, id)
		}
	}
	return out
}

func reviewRule(change func(*foldrules.Rule)) foldrules.Rule {
	r := foldrules.Rule{ID: "3f9a1c2e", Name: "Review updates", On: true, Where: foldrules.WhereChannel, ChannelID: "C0DOCK",
		SenderStarts: "Claude [reviewing", FromApp: true, Show: foldrules.ShowAfterFirstSentence}
	if change != nil {
		change(&r)
	}
	return r
}

func foldsOf(rules ...foldrules.Rule) Folds {
	return Folds{Rules: foldrules.Compile(rules), SelfGroups: map[string]bool{"S0DOCK": true}}
}

// minute is the id of the corpus thread's message sent at that minute.
func minute(prefix string, m int) string {
	return prefix + unixTS(foldCorpusStart.Add(durationMinutes(m)))
}

// With no rule and with rules for another place, every row of the thread
// and of the channel is what it is with no Folded messages at all, to
// the byte, and the header too. (A rule that is off: the next test.)
//
// What it is with no Folded messages at all is a kept file: the corpus
// as the renderer drew it before it knew of rules. A change to how any
// message is drawn writes the files again, with no rule in the corpus:
//
//	tools/go.sh test ./internal/gui -run TestFolds_WithNoRuleThatReachesEveryRowIsAsItWas -args -write-fixtures
func TestFolds_WithNoRuleThatReachesEveryRowIsAsItWas(t *testing.T) {
	thread, channel := foldCorpus()
	wantThread, _ := renderThread(thread)
	wantChannel, _ := renderChannel(channel)
	checkFixture(t, "foldrules", "unfolded-thread.html", wantThread)
	checkFixture(t, "foldrules", "unfolded-channel.html", wantChannel)
	checkFixture(t, "foldrules", "unfolded-head.html", renderHead(thread))
	if strings.Contains(wantThread+wantChannel, "data-fold") {
		t.Fatal("with no rules a row carries a fold attribute")
	}
	for name, folds := range map[string]Folds{
		"a rule for another channel":    foldsOf(reviewRule(func(r *foldrules.Rule) { r.ChannelID = "C0YARD" })),
		"a rule for another thread":     foldsOf(reviewRule(func(r *foldrules.Rule) { r.Where, r.ThreadTS = foldrules.WhereThread, "1765400000.000100" })),
		"a rule slk does not take":      foldsOf(reviewRule(func(r *foldrules.Rule) { r.TextMatches = "(" })),
		"a rule that matches no sender": foldsOf(reviewRule(func(r *foldrules.Rule) { r.SenderStarts = "Nobody" })),
	} {
		thread.Folds, channel.Folds = folds, folds
		if got, _ := renderThread(thread); got != wantThread {
			t.Errorf("%s: the thread's rows changed", name)
		}
		if got, _ := renderChannel(channel); got != wantChannel {
			t.Errorf("%s: the channel's rows changed", name)
		}
	}
}

// A rule that is off folds nothing: every row is drawn as with no rule.
// A row it would fold names it, and that is the whole difference. A row
// that mentions the reader, which it would show whole, does not, and a
// row a rule that is on folds is that rule's.
func TestFolds_ARowARuleThatIsOffWouldFoldNamesItAndIsOtherwiseAsItWas(t *testing.T) {
	thread, _ := foldCorpus()
	plain, _ := renderThread(thread)
	thread.Folds = foldsOf(reviewRule(func(r *foldrules.Rule) { r.On = false }))
	part, _ := renderThread(thread)
	rows := rowsOf(part)

	var would []string
	for _, id := range rows.ids {
		if got, ok := rows.fold(id, foldWouldAttr); ok {
			if got != "3f9a1c2e" {
				t.Errorf("row %s names %q as the rule that would fold it", id, got)
			}
			would = append(would, id)
		}
	}
	want := []string{minute("m-", 8), minute("m-", 9), minute("m-", 10), minute("m-", 14), minute("m-", 20)}
	if strings.Join(would, " ") != strings.Join(want, " ") {
		t.Errorf("the rows the rule would fold are\n%v, want the ones it folds when on:\n%v", would, want)
	}
	if got := strings.ReplaceAll(part, ` data-fold-would="3f9a1c2e"`, ""); got != plain {
		t.Error("with the rule off a row differs from itself with no rule by more than the rule's name")
	}
	if len(rows.folded()) != 0 {
		t.Errorf("with the rule off the rows %v are folded", rows.folded())
	}

	// On, the rule's rows are its own and none says "would".
	thread.Folds = foldsOf(reviewRule(nil), reviewRule(func(r *foldrules.Rule) { r.ID, r.On = "0ff00001", false }))
	part, _ = renderThread(thread)
	if strings.Contains(part, foldWouldAttr) {
		t.Error("a row a rule that is on matches names a rule that is off too")
	}
}

func TestFolds_AMatchedRowSaysItsRuleItsLineAndItsKey(t *testing.T) {
	thread, _ := foldCorpus()
	thread.Folds = foldsOf(reviewRule(nil))
	part, _ := renderThread(thread)
	rows := rowsOf(part)

	want := []string{minute("m-", 8), minute("m-", 9), minute("m-", 10), minute("m-", 14), minute("m-", 20)}
	if got := rows.folded(); strings.Join(got, " ") != strings.Join(want, " ") {
		t.Fatalf("the folded rows are\n%v, want\n%v", got, want)
	}
	first := minute("m-", 8)
	for name, want := range map[string]string{
		foldRuleAttr: "3f9a1c2e",
		foldNameAttr: "Review updates",
		foldKeyAttr:  "PR 4127",
		foldLineAttr: "Round 1 found two blocking problems.",
	} {
		if got, _ := rows.fold(first, name); got != want {
			t.Errorf("%s of the first review update is %q, want %q", name, got, want)
		}
	}
	// A body of blocks is read as it is drawn: the section, then the
	// context line under it.
	if got, _ := rows.fold(minute("m-", 20), foldLineAttr); got != "Round 1 is clean on correctness." {
		t.Errorf("the line of a message of blocks is %q", got)
	}
	// A person's message under the app's name is not from an app, and
	// other senders match nothing.
	for _, m := range []int{0, 1, 2, 4, 12, 15, 30, 34} {
		if _, ok := rows.fold(minute("m-", m), foldRuleAttr); ok {
			t.Errorf("the message of minute %d is matched, want it left alone", m)
		}
	}
}

// A matched message that mentions the reader (by name, through a group
// he is in, through @here) is shown whole: its row names the rule and
// says why, and has no line.
func TestFolds_AMatchedMessageThatMentionsTheReaderIsKeptWhole(t *testing.T) {
	thread, _ := foldCorpus()
	thread.Folds = foldsOf(reviewRule(nil))
	part, _ := renderThread(thread)
	rows := rowsOf(part)
	for _, m := range []int{24, 25, 26} {
		id := minute("m-", m)
		kept, _ := rows.fold(id, foldKeptAttr)
		rule, _ := rows.fold(id, foldNameAttr)
		_, line := rows.fold(id, foldLineAttr)
		if kept != foldrules.KeptMention || rule != "Review updates" || line {
			t.Errorf("the message of minute %d: kept %q, rule %q, a line %v; want it kept for its mention, named by its rule, with no line", m, kept, rule, line)
		}
	}
	// A group he is not in is no mention of him.
	thread.Folds.SelfGroups = nil
	part, _ = renderThread(thread)
	if _, kept := rowsOf(part).fold(minute("m-", 25), foldKeptAttr); kept {
		t.Error("a mention of a group the reader is not in kept the message whole")
	}
	// A mention in an attachment under the text counts, as it does for
	// the terminal's highlight; and a mention of someone else does not.
	thread.Folds = foldsOf(foldrules.Rule{ID: "0000beef", Name: "Deploys", On: true, Where: foldrules.WhereEverywhere, SenderIs: "Deploy notices", Show: foldrules.ShowStart})
	part, _ = renderThread(thread)
	if _, kept := rowsOf(part).fold(minute("m-", 30), foldKeptAttr); kept {
		t.Error("a mention of someone else in an attachment kept the message whole")
	}
	thread.SelfID = "U0NOOR"
	part, _ = renderThread(thread)
	if kept, _ := rowsOf(part).fold(minute("m-", 30), foldKeptAttr); kept != foldrules.KeptMention {
		t.Error("a mention of the reader in an attachment did not keep the message whole")
	}
}

// A matched row never continues a run, and neither does the row after a
// folded one: each draws its sender's name.
func TestFolds_AMatchedRowAndTheRowAfterAFoldedOneNameTheirSender(t *testing.T) {
	thread, _ := foldCorpus()
	plain, _ := renderThread(thread)
	before := rowsOf(plain)
	second, after := minute("m-", 9), minute("m-", 15)
	if !strings.Contains(before.class[second], "cont") || !strings.Contains(before.class[after], "cont") {
		t.Fatalf("with no rules the corpus's second review update (%q) and the message after the last (%q) continue no run: the case tests nothing", before.class[second], before.class[after])
	}
	thread.Folds = foldsOf(reviewRule(nil))
	part, _ := renderThread(thread)
	rows := rowsOf(part)
	for _, id := range append(rows.folded(), after, minute("m-", 24)) {
		if strings.Contains(rows.class[id], "cont") {
			t.Errorf("the row %s continues a run (%q)", id, rows.class[id])
		}
		if !regexp.MustCompile(`id="` + regexp.QuoteMeta(id) + `"[^>]*>.*?<div class="who"><span class="name">`).MatchString(part) {
			t.Errorf("the row %s does not draw its sender's name", id)
		}
	}
	// A run no fold touches is as it was.
	if id := minute("m-", 2); !strings.Contains(rows.class[id], "cont") {
		t.Errorf("the second message of a person's run no longer continues it (%q)", rows.class[id])
	}
}

// A folded row and a row kept whole for its mention draw their sender's
// name also when the row before them is the same sender's and is not
// folded: one whose text the rule does not match, or one kept whole.
func TestFolds_AMatchedRowAfterItsSendersUnfoldedOneNamesItsSender(t *testing.T) {
	start := time.Date(2026, 12, 14, 15, 0, 0, 0, time.UTC)
	msg := func(minute int, text string) core.MessageItem {
		at := start.Add(time.Duration(minute) * time.Minute)
		return core.MessageItem{TS: unixTS(at), ThreadTS: unixTS(start), UserID: "B0REVIEW/Claude [reviewing PR 4127]", UserName: "Claude [reviewing PR 4127]", BotID: "B0REVIEW", Text: text, Timestamp: at.Format("3:04 PM")}
	}
	thread := Thread{TeamID: "T0TIDE", ChannelID: "C0DOCK", ThreadTS: unixTS(start), SelfID: "U0SAM", Now: start.Add(time.Hour),
		UserNames: map[string]string{"U0SAM": "Sam Okoro"}, ChannelNames: map[string]string{"C0DOCK": "dock-scheduler"},
		Parent: core.MessageItem{TS: unixTS(start), ThreadTS: unixTS(start), UserID: "U0NOOR", UserName: "Noor Haddad", Text: "the totals are off"},
		Replies: []core.MessageItem{
			msg(1, "Picking this up."),             // no rule matches its text
			msg(2, "Still reading the diff."),      // the same
			msg(3, "Round 1 is clean."),            // folded, after an unfolded one of its sender
			msg(9, "Reading the second commit."),   // after a folded one
			msg(10, "<@U0SAM> round 2 needs you."), // kept whole, after an unfolded one of its sender
			msg(11, "Round 3 is done."),            // folded, after one kept whole
		}}
	plain, _ := renderThread(thread)
	before := rowsOf(plain)
	ids := before.ids
	for _, i := range []int{2, 3, 5, 6} {
		if !strings.Contains(before.class[ids[i]], "cont") {
			t.Fatalf("with no rules reply %d continues no run (%q): the case tests nothing", i, before.class[ids[i]])
		}
	}
	thread.Folds = foldsOf(reviewRule(func(r *foldrules.Rule) { r.TextContains = "round" }))
	part, _ := renderThread(thread)
	rows := rowsOf(part)
	if got := rows.folded(); !slices.Equal(got, []string{ids[3], ids[6]}) {
		t.Fatalf("the folded rows are %v, want replies 3 and 6", got)
	}
	if kept, _ := rows.fold(ids[5], foldKeptAttr); kept != foldrules.KeptMention {
		t.Fatalf("reply 5 is not kept whole for its mention")
	}
	for _, i := range []int{3, 4, 5, 6} {
		if strings.Contains(rows.class[ids[i]], "cont") {
			t.Errorf("reply %d continues the run before it (%q)", i, rows.class[ids[i]])
		}
	}
	if !strings.Contains(rows.class[ids[2]], "cont") {
		t.Errorf("reply 2, which no rule matches and no fold touches, no longer continues its run (%q)", rows.class[ids[2]])
	}
}

// A message only the reader sees is never folded, and no count is over
// it: the renderer and the count leave out the same messages.
func TestFolds_AMessageOnlyTheReaderSeesIsNotMatched(t *testing.T) {
	thread, _ := foldCorpus()
	everyone := foldrules.Rule{ID: "0000beef", Name: "All", On: true, Where: foldrules.WhereEverywhere, TextContains: "e", Show: foldrules.ShowStart}
	thread.Folds = foldsOf(everyone)
	part, _ := renderThread(thread)
	rows := rowsOf(part)
	marked := 0
	for _, id := range rows.ids {
		_, ok := rows.fold(id, foldRuleAttr)
		if ok {
			marked++
		}
		if left := strings.Contains(rows.class[id], "ephemeral") || strings.Contains(rows.class[id], "pending"); left && ok {
			t.Errorf("the row %s (%q) is matched", id, rows.class[id])
		}
	}
	thread.Folds = Folds{SelfGroups: thread.Folds.SelfGroups}
	if c := foldrules.CountOf(everyone, FoldMessages(thread)); c.Matches != marked || c.Of != len(rows.ids)-2 {
		t.Errorf("the count is %d of %d; the renderer marks %d of the %d messages a rule may fold", c.Matches, c.Of, marked, len(rows.ids)-2)
	}
}

// The count reads a message's attachments as the renderer does: a
// mention of the reader in one keeps the message whole in both.
func TestFoldMessages_AMentionInAnAttachmentIsCounted(t *testing.T) {
	thread, _ := foldCorpus()
	thread.SelfID = "U0NOOR" // whom the deploy notice's attachment mentions
	rule := foldrules.Rule{ID: "0000beef", Name: "Deploys", On: true, Where: foldrules.WhereEverywhere, SenderIs: "Deploy notices", Show: foldrules.ShowStart}
	if c := foldrules.CountOf(rule, FoldMessages(thread)); c.Matches != 1 || c.Mentions != 1 {
		t.Errorf("the count is %d matched, %d that mention him; want the one deploy notice, kept whole", c.Matches, c.Mentions)
	}
}

// The conditions on the text read the body as it is drawn: the line an
// app adds when it posts from another channel is found as the text's
// last line and as a context block under it.
func TestFolds_SentFromAnotherChannelIsReadFromTheDrawnBody(t *testing.T) {
	thread, _ := foldCorpus()
	thread.Folds = foldsOf(foldrules.Rule{ID: "0000beef", Name: "From elsewhere", On: true, Where: foldrules.WhereEverywhere, FromAnotherChannel: true, Show: foldrules.ShowStart})
	part, _ := renderThread(thread)
	rows := rowsOf(part)
	for _, m := range []int{8, 9, 10, 14, 20, 24, 25, 26} {
		if _, ok := rows.fold(minute("m-", m), foldRuleAttr); !ok {
			t.Errorf("the review update of minute %d is not matched as sent from another channel", m)
		}
	}
	for _, m := range []int{1, 4, 12, 15, 30} {
		if _, ok := rows.fold(minute("m-", m), foldRuleAttr); ok {
			t.Errorf("the message of minute %d is matched as sent from another channel", m)
		}
	}
}

func TestFolds_AMessageStillBeingSentIsNotMatched(t *testing.T) {
	thread, _ := foldCorpus()
	thread.Folds = foldsOf(foldrules.Rule{ID: "0000beef", Name: "Mine", On: true, Where: foldrules.WhereEverywhere, SenderIs: "Sam Okoro", Show: foldrules.ShowStart})
	part, _ := renderThread(thread)
	rows := rowsOf(part)
	if _, ok := rows.fold("m-local:1", foldRuleAttr); ok {
		t.Error("the message still being sent is matched")
	}
	if got := rows.folded(); len(got) != 2 {
		t.Errorf("the reader's sent messages folded are %v, want his two", got)
	}
}

// The key is what differs in a poster's name, which the poster chose:
// it cannot leave its attribute either.
func TestFolds_TheKeyIsEscaped(t *testing.T) {
	thread, _ := foldCorpus()
	thread.Replies[3].UserName = `Claude [reviewing "><img src=x> PR 9]`
	thread.Folds = foldsOf(reviewRule(nil))
	part, _ := renderThread(thread)
	if strings.Contains(part, `data-fold-key=""><img`) || strings.Count(part, "<img src=x>") != 0 {
		t.Fatal("a poster's name reached the page as markup through the key")
	}
	if got, _ := rowsOf(part).fold(minute("m-", 8), foldKeyAttr); got != `"><img src=x> PR 9` {
		t.Errorf("the key reads back as %q", got)
	}
}

// What a rule's name and a message's words hold cannot leave the
// attribute it is written in.
func TestFolds_TheAttributesAreEscaped(t *testing.T) {
	thread, _ := foldCorpus()
	thread.Replies[3].Text = `He said "stop" &amp; left &lt;b&gt; there` // as Slack sends it
	thread.Folds = foldsOf(reviewRule(func(r *foldrules.Rule) { r.Name = `"><script>alert(1)</script>` }))
	part, _ := renderThread(thread)
	if strings.Contains(part, "<script>") {
		t.Fatal("a rule's name reached the page as markup")
	}
	rows := rowsOf(part)
	id := minute("m-", 8)
	if got, _ := rows.fold(id, foldNameAttr); got != `"><script>alert(1)</script>` {
		t.Errorf("the rule's name reads back as %q", got)
	}
	if got, _ := rows.fold(id, foldLineAttr); got != `He said "stop" & left <b> there` {
		t.Errorf("the line reads back as %q", got)
	}
}

// In the channel a message is in the thread it belongs to: a thread's
// rule reaches that thread's parent and a reply sent to the channel too,
// and no other message; a channel's rule reaches them all.
func TestFolds_InTheChannelARuleReachesItsThreadsMessages(t *testing.T) {
	_, channel := foldCorpus()
	channel.Folds = foldsOf(reviewRule(func(r *foldrules.Rule) {
		r.Where, r.ThreadTS = foldrules.WhereThread, unixTS(foldCorpusStart)
	}))
	part, _ := renderChannel(channel)
	if got := rowsOf(part).folded(); len(got) != 1 || got[0] != minute("c-", 41) {
		t.Errorf("the thread's rule folds %v in the channel, want only the reply sent to the channel", got)
	}
	channel.Folds = foldsOf(reviewRule(nil))
	part, _ = renderChannel(channel)
	want := []string{minute("c-", 41), minute("c-", 42), minute("c-", 43)}
	if got := rowsOf(part).folded(); strings.Join(got, " ") != strings.Join(want, " ") {
		t.Errorf("the channel's rule folds %v, want %v", got, want)
	}
	// The new line stands where it stood.
	if !strings.Contains(part, `<div class="newline" id="c-new">New</div><article class="msg" id="`+minute("c-", 42)+`"`) {
		t.Error("the new line is not before the first new message")
	}
}

// What the dialog and the command line count over is what the renderer
// reads: the count of a rule is the number of rows the page folds, and
// the ones it keeps whole.
func TestFoldMessages_CountWhatTheRendererMarks(t *testing.T) {
	thread, _ := foldCorpus()
	rule := reviewRule(nil)
	thread.Folds = foldsOf(rule)
	part, _ := renderThread(thread)
	rows := rowsOf(part)
	matched, kept := 0, 0
	for _, id := range rows.ids {
		if _, ok := rows.fold(id, foldRuleAttr); ok {
			matched++
		}
		if _, ok := rows.fold(id, foldKeptAttr); ok {
			kept++
		}
	}
	thread.Folds = Folds{SelfGroups: thread.Folds.SelfGroups} // the count needs no rule kept
	c := foldrules.CountOf(rule, FoldMessages(thread))
	// The message still being sent and the one only he sees are not
	// messages a rule may fold.
	if c.Matches != matched || c.Mentions != kept || c.Of != len(rows.ids)-2 {
		t.Errorf("counted %d of %d with %d mentions; the renderer marks %d of %d messages and keeps %d", c.Matches, c.Of, c.Mentions, matched, len(rows.ids)-2, kept)
	}
	if c.Sample == nil || c.Sample.Line != "Round 1 found two blocking problems." {
		t.Errorf("the sample is %+v, want the first review update's line", c.Sample)
	}
	if got := FoldMessages(Thread{}); got != nil {
		t.Errorf("no thread gave %d messages", len(got))
	}
}

func TestPlainOfBody(t *testing.T) {
	for name, tc := range map[string]struct{ body, want string }{
		"paragraphs and a break":   {`<p>One<br>two</p><p>three</p>`, "One\ntwo\nthree"},
		"markup and entities":      {`<p>A <strong>bold</strong> &amp; <em>plain</em> &lt;b&gt; <code>x_y</code></p>`, "A bold & plain <b> x_y"},
		"a mention and a link":     {`<p>Ask <button type="button" class="mention" data-user="U1">@Noor Haddad</button> in <button type="button" class="mention" data-channel="C1" data-name="dock">#dock</button>: <a href="https://x.invalid/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">the list</a></p>`, "Ask @Noor Haddad in #dock: the list"},
		"a list":                   {`<ul class="indent0"><li><p>one</p></li><li><p>two</p></li></ul>`, "one\ntwo"},
		"code, a line each":        {`<div class="code"><pre><span class="l">if a &lt; b {</span><span class="l">  go()</span><span class="l"><br></span><span class="l">}</span></pre></div>`, "if a < b {\ngo()\n}"},
		"a context block":          {`<p>Text</p><div class="context"><div><p>Sent by Claude in <button type="button" class="mention" data-channel="C1" data-name="r">#r</button></p></div></div>`, "Text\nSent by Claude in #r"},
		"an emoji image":           {`<p>Done <img class="emoji" src="img/1" alt=":shipit:"> now</p>`, "Done :shipit: now"},
		"the edited mark is slk's": {`<p>Tonight works.<span class="edited">(edited)</span></p>`, "Tonight works."},
		"the edited mark alone":    {`<div class="context"><div><p>x</p></div></div><p><span class="edited">(edited)</span></p>`, "x"},
		"nothing":                  {``, ""},
		"a tag that never ends":    {`<p>Kept<br`, "Kept"},
	} {
		if got := plainOfBody(tc.body); got != tc.want {
			t.Errorf("%s: %q, want %q", name, got, tc.want)
		}
	}
}

// The parts the page's checks of Folded messages draw
// (tools/pagetest/foldrules.mjs): the story's thread with its rule and
// turned off (each row names the rule that would fold it) and with no
// rule, its header and its New line.
//
//	tools/go.sh test ./internal/gui -run TestFoldRulesFixtures -args -write-fixtures
func TestFoldRulesFixtures(t *testing.T) {
	thread, state := foldStory()
	none, _ := renderThread(thread)
	rule := foldStoryRule()
	thread.Folds = Folds{Rules: foldrules.Compile([]foldrules.Rule{rule})}
	on, _ := renderThread(thread)
	rule.On = false
	thread.Folds = Folds{Rules: foldrules.Compile([]foldrules.Rule{rule})}
	off, _ := renderThread(thread)
	checkFixture(t, "foldrules", "thread.html", on)
	checkFixture(t, "foldrules", "thread-off.html", off)
	checkFixture(t, "foldrules", "thread-none.html", none)
	checkFixture(t, "foldrules", "head.html", renderHead(thread))
	checkFixture(t, "foldrules", "thread-state.html", renderThreadState(state))
	_, channel := foldCorpus()
	channel.Folds = foldsOf(reviewRule(nil))
	rows, _ := renderChannel(channel)
	checkFixture(t, "foldrules", "channel.html", rows)
	checkFixture(t, "foldrules", "channel-head.html", renderChannelHead(channel))
}
