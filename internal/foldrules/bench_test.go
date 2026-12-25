package foldrules

import (
	"encoding/json"
	"fmt"
	"math/rand"
	"strings"
	"testing"
)

// The benchmarks of Folded messages' matching (docs/fork.md, "Folded
// messages", has the numbers and what they led to):
//
//	tools/go.sh test -run xxx -bench Folds -benchmem ./internal/foldrules/ ./internal/gui/ ./internal/cache/
//
// Here is the matcher alone, over texts at hand; internal/gui measures
// it with the drawing.

const benchMessages = 1000

var benchHere = Place{ChannelID: "C0DOCK01", ThreadTS: "1765400000.000100"}

// benchText is n characters of made-up sentences on lines of their own.
func benchText(rnd *rand.Rand, n int) string {
	words := strings.Fields("The index on holds is unused so the planner reads every berth and Pier 6 waits for the tide while a crane operator checks the plate again")
	var b strings.Builder
	for b.Len() < n {
		for range 8 + rnd.Intn(10) {
			b.WriteString(words[rnd.Intn(len(words))])
			b.WriteByte(' ')
		}
		b.WriteString("done.\n")
	}
	return b.String()
}

// benchConversation is a thread of 1,000 messages: people, an app that
// names itself on each message, and one message in fifty of 40,000
// characters.
func benchConversation() []Placed {
	rnd := rand.New(rand.NewSource(7))
	out := make([]Placed, 0, benchMessages)
	for i := range benchMessages {
		m := Message{Sender: fmt.Sprintf("Person %d", i%9)}
		n := 100 + rnd.Intn(900)
		if i%50 == 0 {
			n = 40000
		}
		text := benchText(rnd, n)
		if i%4 == 0 {
			m.Sender, m.FromApp = fmt.Sprintf("Claude [reviewing PR %d]", 4100+i%13), true
			text += "Sent by Claude in #code-review · thread"
		}
		m.Text = TextOf(text)
		out = append(out, Placed{Place: benchHere, Message: m})
	}
	return out
}

// benchRules is n rules: one in ten reaches benchHere, at least one,
// with the conditions of a rule a reader makes (the sender, some words,
// a pattern), and the others are for other channels.
func benchRules(n int) []Rule {
	here := []Rule{
		{SenderStarts: "Claude [reviewing", FromApp: true, Show: ShowAfterFirstSentence},
		{TextContains: "deployed to staging"},
		{TextMatches: `deployed [0-9a-f]{7} to (staging|production)`},
		{SenderIs: "Deploy notices", TextStarts: "Deployed"},
		{FromApp: true, FromAnotherChannel: true},
	}
	var out []Rule
	for i := range n {
		r := here[i/10%len(here)]
		r.ID, r.Created, r.Name, r.On = fmt.Sprintf("%08x", i+1), int64(i+1), fmt.Sprintf("Rule %d", i), true
		r.Where, r.ChannelID = WhereChannel, benchHere.ChannelID
		if i%10 != 0 {
			r.ChannelID = fmt.Sprintf("C0OTHER%02d", i%40)
		}
		out = append(out, r)
	}
	return out
}

// benchTextRules is n rules on the text alone that reach everywhere and
// match nothing: the most work a workspace can ask of a draw.
func benchTextRules(n int) []Rule {
	var out []Rule
	for i := range n {
		r := Rule{ID: fmt.Sprintf("%08x", i+1), Created: int64(i + 1), Name: fmt.Sprintf("Rule %d", i), On: true, Where: WhereEverywhere}
		switch i % 3 {
		case 0:
			r.TextContains = fmt.Sprintf("Kiosk %d", i)
		case 1:
			r.TextMatches = fmt.Sprintf(`kiosk-%d v[0-9]+`, i)
		case 2:
			r.TextStarts = fmt.Sprintf("Kiosk %d", i)
		}
		out = append(out, r)
	}
	return out
}

func BenchmarkFolds_Match(b *testing.B) {
	msgs := benchConversation()
	run := func(name string, rules []Rule) {
		b.Run(name, func(b *testing.B) {
			b.ReportAllocs()
			for b.Loop() {
				set := Compile(rules)
				for _, m := range msgs {
					set.Match(m.Place, m.Message)
				}
			}
		})
	}
	for _, n := range []int{1, 10, 100} {
		run(fmt.Sprintf("rules=%d", n), benchRules(n))
	}
	run("textrules=100", benchTextRules(100))
}

// 100 rules that each ask for some words everywhere, one in five for a
// pattern in their place, over 1,000 messages of one length: no rule
// matches, and every one is asked.
func BenchmarkFolds_HundredTextRules(b *testing.B) {
	var rules []Rule
	for i := range 100 {
		r := Rule{Name: "A rule", On: true, Where: WhereEverywhere, TextContains: fmt.Sprintf("no such words %d", i)}
		if i%5 == 0 {
			r.TextContains, r.TextMatches = "", fmt.Sprintf(`round \d+ (found|is clean) %d\b.*never`, i)
		}
		rules = append(rules, r)
	}
	if n := len(Compile(rules).rules); n != len(rules) {
		b.Fatalf("%d of the %d rules are matched", n, len(rules))
	}
	for _, chars := range []int{2000, 40000} {
		text := TextOf(benchText(rand.New(rand.NewSource(7)), chars)[:chars])
		b.Run(fmt.Sprintf("chars=%d", chars), func(b *testing.B) {
			b.ReportAllocs()
			for b.Loop() {
				set := Compile(rules)
				for range benchMessages {
					set.Match(benchHere, Message{Text: text})
				}
			}
		})
	}
}

// A conversation no rule reaches, 100 rules for other channels: what
// they cost it.
func BenchmarkFolds_RulesElsewhere(b *testing.B) {
	set := Compile(benchRules(MaxRules))
	msgs := benchConversation()
	b.ReportAllocs()
	for b.Loop() {
		for _, m := range msgs {
			set.Match(Place{ChannelID: "C0ELSEWHERE", ThreadTS: benchHere.ThreadTS}, m.Message)
		}
	}
}

// One condition alone over the conversation, the ones that read the
// text.
func BenchmarkFolds_Condition(b *testing.B) {
	msgs := benchConversation()
	for name, r := range map[string]Rule{
		"starts":              {TextStarts: "Kiosk"},
		"contains":            {TextContains: "kiosk 14"},
		"pattern-literal":     {TextMatches: `deployed [0-9a-f]{7} to`},
		"pattern-no-literal":  {TextMatches: `[0-9]{4}-[0-9]{2}`},
		"pattern-start":       {TextMatches: `^round \d+`},
		"pattern-alternation": {TextMatches: `staging|production`},
		"another-channel":     {FromAnotherChannel: true},
		"from-app":            {FromApp: true},
	} {
		b.Run(name, func(b *testing.B) {
			b.ReportAllocs()
			r.Name, r.On, r.Where = "A rule", true, WhereEverywhere
			for b.Loop() {
				CountOf(r, msgs)
			}
		})
	}
}

func BenchmarkFolds_Compile(b *testing.B) {
	for name, rules := range map[string][]Rule{"rules=100": benchRules(100), "textrules=100": benchTextRules(100)} {
		b.Run(name, func(b *testing.B) {
			b.ReportAllocs()
			for b.Loop() {
				Compile(rules)
			}
		})
	}
}

func BenchmarkFolds_Decode(b *testing.B) {
	data, _ := json.Marshal(benchRules(1)[0])
	b.ReportAllocs()
	for b.Loop() {
		if _, err := Decode(data); err != nil {
			b.Fatal(err)
		}
	}
}

// What the bounds on patterns (MaxPatternSteps, MaxStepsTogether) leave,
// over one message of the most characters Slack takes: the dearest
// pattern the check takes, and the most rules, each with it.
func BenchmarkFolds_DearestPattern(b *testing.B) {
	text := benchText(rand.New(rand.NewSource(7)), 40000)[:40000]
	m := Message{Text: TextOf(text), Source: text}
	set := func(n int) Set {
		var rules []Rule
		for range n {
			rules = append(rules, patternRule(dearestPattern))
		}
		return Compile(rules)
	}
	for _, n := range []int{1, MaxRules} {
		b.Run(fmt.Sprintf("rules=%d", n), func(b *testing.B) {
			for b.Loop() {
				set(n).Match(benchHere, m)
			}
		})
	}
	b.Run("again", func(b *testing.B) {
		s := set(MaxRules)
		s.Match(benchHere, m)
		for b.Loop() {
			s.Match(benchHere, m)
		}
	})
	b.Run("conversation", func(b *testing.B) {
		msgs := benchConversation()
		for b.Loop() {
			s := set(MaxRules)
			for _, m := range msgs {
				s.Match(m.Place, m.Message)
			}
		}
	})
}
