package gui

import (
	"fmt"
	"math/rand"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/foldrules"
)

// The benchmarks of Folded messages with the drawing they are part of;
// internal/foldrules/bench_test.go has the matcher's alone and the
// command that runs both.

// foldBenchThread is a thread of 1,000 messages: people, an app that
// names itself on each message, links, code and mentions, and one
// message in fifty of 40,000 characters.
func foldBenchThread() Thread {
	start := time.Date(2026, 12, 14, 9, 0, 0, 0, time.UTC)
	rnd := rand.New(rand.NewSource(7))
	line := func(i int) string {
		return fmt.Sprintf("Berth %d: the *holds* table in `planner/totals.ts` locks & waits, see <https://tidewater.invalid/%d|note %d> or ask <@U%d>.\n", rnd.Intn(90), i, i, rnd.Intn(9))
	}
	t := Thread{TeamID: "T0TIDE", ChannelID: "C0DOCK", ThreadTS: unixTS(start), Now: start.Add(24 * time.Hour), SelfID: "U0SAM",
		UserNames: map[string]string{"U0SAM": "Sam Okoro"}, ChannelNames: map[string]string{"C0REVIEW": "code-review"}}
	for i := range 9 {
		t.UserNames[fmt.Sprintf("U%d", i)] = fmt.Sprintf("Person %d", i)
	}
	for i := range 1000 {
		m := core.MessageItem{TS: unixTS(start.Add(time.Duration(i) * time.Minute)), ThreadTS: t.ThreadTS, UserID: fmt.Sprintf("U%d", i%9), UserName: fmt.Sprintf("Person %d", i%9), Timestamp: "9:00 AM"}
		n := 100 + rnd.Intn(900)
		if i%50 == 0 {
			n = 40000
		}
		var text strings.Builder
		for text.Len() < n {
			text.WriteString(line(i))
		}
		if i%4 == 0 {
			m.UserName, m.BotID = fmt.Sprintf("Claude [reviewing PR %d]", 4100+i%13), "B0REVIEW"
			text.WriteString("_Sent by Claude in <#C0REVIEW|code-review> · <https://tidewater.invalid/t|thread>_")
		}
		m.Text = text.String()
		if i == 0 {
			t.Parent = m
			continue
		}
		t.Replies = append(t.Replies, m)
	}
	return t
}

// foldBenchRules is n rules, one in ten of them for foldBenchThread's
// channel.
func foldBenchRules(n int) []foldrules.Rule {
	here := []foldrules.Rule{
		{SenderStarts: "Claude [reviewing", FromApp: true, Show: foldrules.ShowAfterFirstSentence},
		{TextContains: "deployed to staging"},
		{TextMatches: `deployed [0-9a-f]{7} to (staging|production)`},
		{SenderIs: "Deploy notices", TextStarts: "Deployed"},
		{FromApp: true, FromAnotherChannel: true},
	}
	var out []foldrules.Rule
	for i := range n {
		r := here[i/10%len(here)]
		r.ID, r.Name, r.On, r.Where, r.ChannelID = fmt.Sprintf("%08x", i+1), fmt.Sprintf("Rule %d", i), true, foldrules.WhereChannel, "C0DOCK"
		if i%10 != 0 {
			r.ChannelID = fmt.Sprintf("C0OTHER%02d", i%40)
		}
		out = append(out, r)
	}
	return out
}

// The whole draw of the thread as slk repeats it after any change of the
// conversation: a message arrived, was edited or got a reaction.
func BenchmarkFolds_Redraw(b *testing.B) {
	t := foldBenchThread()
	for _, n := range []int{0, 1, 10, 100} {
		b.Run(fmt.Sprintf("rules=%d", n), func(b *testing.B) {
			t.Folds = Folds{Rules: foldrules.Compile(foldBenchRules(n))}
			b.ReportAllocs()
			for b.Loop() {
				renderThread(t)
			}
		})
	}
}

// foldBenchBodies is each message of t drawn: what foldRow is given.
func foldBenchBodies(t Thread) (msgs []core.MessageItem, bodies []string) {
	msgs = append([]core.MessageItem{t.Parent}, t.Replies...)
	r := &renderer{t: t, images: map[string]imageRef{}}
	for _, m := range msgs {
		bodies = append(bodies, r.bodyText(m, false))
	}
	return msgs, bodies
}

// The rules' part of the draw alone, over bodies already drawn: "first"
// with rules just compiled, as after a rule changed or slk started;
// "again" when slk has drawn the thread with these rules before and one
// message arrived since.
func BenchmarkFolds_Rows(b *testing.B) {
	t := foldBenchThread()
	msgs, bodies := foldBenchBodies(t)
	rows := func(folds Folds, arrived int) {
		r := &renderer{t: t, fold: &folding{}}
		r.t.Folds = folds
		for i, m := range msgs {
			body := bodies[i]
			if i == len(msgs)-1 {
				body = fmt.Sprintf("<p>Message %d, just in.</p>", arrived)
			}
			r.foldRow(m, false, body)
		}
	}
	for _, n := range []int{1, 10, 100} {
		rules := foldBenchRules(n)
		b.Run(fmt.Sprintf("first/rules=%d", n), func(b *testing.B) {
			b.ReportAllocs()
			for b.Loop() {
				rows(Folds{Rules: foldrules.Compile(rules)}, 0)
			}
		})
		b.Run(fmt.Sprintf("again/rules=%d", n), func(b *testing.B) {
			folds := Folds{Rules: foldrules.Compile(rules)}
			rows(folds, 0)
			b.ReportAllocs()
			for i := 0; b.Loop(); i++ {
				rows(folds, i)
			}
		})
	}
}

// The rules' part of a draw after the first, with one rule on the text
// (the dearest kind to ask about again: every message's text is read),
// on and then off. A rule that is off folds nothing, and the draw asks
// which messages it would fold (foldrules.Set.Would), for the list of
// the rules here.
func BenchmarkFolds_RowsAgainOneTextRule(b *testing.B) {
	t := foldBenchThread()
	msgs, bodies := foldBenchBodies(t)
	rows := func(folds Folds, arrived int) {
		r := &renderer{t: t, fold: &folding{}}
		r.t.Folds = folds
		for i, m := range msgs {
			body := bodies[i]
			if i == len(msgs)-1 {
				body = fmt.Sprintf("<p>Message %d, just in.</p>", arrived)
			}
			r.foldRow(m, false, body)
		}
	}
	for _, on := range []bool{true, false} {
		b.Run(fmt.Sprintf("on=%t", on), func(b *testing.B) {
			folds := Folds{Rules: foldrules.Compile([]foldrules.Rule{{ID: "00000001", Name: "Staging", On: on, Where: foldrules.WhereChannel, ChannelID: "C0DOCK", TextContains: "deployed to staging"}})}
			rows(folds, 0)
			b.ReportAllocs()
			for i := 0; b.Loop(); i++ {
				rows(folds, i)
			}
		})
	}
}

// What the count of the dialog and the command line costs: the thread
// read as the rules read it, and one rule counted over it.
func BenchmarkFolds_Count(b *testing.B) {
	t := foldBenchThread()
	for name, r := range map[string]foldrules.Rule{
		"sender":   {SenderStarts: "Claude [reviewing", FromApp: true},
		"contains": {TextContains: "deployed to staging"},
		"pattern":  {TextMatches: `deployed [0-9a-f]{7} to`},
	} {
		r.Name, r.Where = "A rule", foldrules.WhereEverywhere
		b.Run(name, func(b *testing.B) {
			b.ReportAllocs()
			for b.Loop() {
				foldrules.CountOf(r, FoldMessages(t))
			}
		})
	}
}

// The dialog's answer at a key typed in it: its rule counted over the
// column slk read at the key before, and the first message it folds, for
// words many messages hold, the last one alone, and none.
func BenchmarkFolds_DialogKey(b *testing.B) {
	t := foldBenchThread()
	t.Replies[len(t.Replies)-1].Text += " Deployed to staging."
	shown := FoldShownThread(t)
	for name, words := range map[string]string{"many": "berth 4", "last": "deployed to staging", "none": "deployed to production"} {
		b.Run(name, func(b *testing.B) {
			b.ReportAllocs()
			for b.Loop() {
				shown.Count(foldrules.Rule{Name: "A rule", Where: foldrules.WhereEverywhere, TextContains: words}, "")
			}
		})
	}
}

func BenchmarkFolds_PlainOfBody(b *testing.B) {
	_, bodies := foldBenchBodies(foldBenchThread())
	b.ReportAllocs()
	for b.Loop() {
		for _, body := range bodies {
			plainOfBody(body)
		}
	}
}
