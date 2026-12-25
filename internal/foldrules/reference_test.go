package foldrules

import (
	"math/rand"
	"regexp"
	"strings"
	"testing"
	"unicode/utf8"
)

// The matcher written the plain way: every rule asked in order, every
// condition worked out from the text again. Set.Match must answer as it
// does for any rules and any message, whatever it does to be fast.

func referenceMatch(rules []Rule, p Place, m Message) (Match, bool) {
	text := ""
	if m.Text != nil {
		text = m.Text()
	}
	for _, r := range rules {
		r, err := r.Checked()
		if err != nil || !r.On || !r.reaches(p) || !referenceMatches(r, m, text) {
			continue
		}
		match := Match{Rule: r, Key: Key(r, m.Sender)}
		if m.MentionsReader {
			match.Kept = KeptMention
		} else {
			match.Line = referenceLine(text, r.Show)
		}
		return match, true
	}
	return Match{}, false
}

func referenceMatches(r Rule, m Message, text string) bool {
	return (r.SenderStarts == "" || strings.HasPrefix(m.Sender, r.SenderStarts)) &&
		(r.SenderIs == "" || m.Sender == r.SenderIs) &&
		(!r.FromApp || m.FromApp) &&
		(r.TextStarts == "" || strings.HasPrefix(strings.ToLower(strings.TrimSpace(text)), strings.ToLower(r.TextStarts))) &&
		(r.TextContains == "" || strings.Contains(strings.ToLower(text), strings.ToLower(r.TextContains))) &&
		(!r.FromAnotherChannel || SentFromAnotherChannel(text)) &&
		(r.TextMatches == "" || regexp.MustCompile("(?i)"+r.TextMatches).MatchString(text))
}

func referenceLine(text, show string) string {
	// Without the "Sent by" line that ends it, when words stand over it.
	lines := strings.Split(text, "\n")
	for len(lines) > 0 && strings.TrimSpace(lines[len(lines)-1]) == "" {
		lines = lines[:len(lines)-1]
	}
	if n := len(lines); n > 1 && sentBy.MatchString(strings.TrimSpace(lines[n-1])) && strings.TrimSpace(strings.Join(lines[:n-1], "\n")) != "" {
		text = strings.Join(lines[:n-1], "\n")
	}
	line := strings.Join(strings.Fields(text), " ")
	if show == ShowAfterFirstSentence {
		if at := regexp.MustCompile(`[.!?] `).FindStringIndex(line); at != nil && at[1] < len(line) {
			line = line[at[1]:]
		}
	}
	if utf8.RuneCountInString(line) > MaxLine {
		line = string([]rune(line)[:MaxLine])
	}
	return line
}

// Words and patterns whose case, letters or shape a shortcut could get
// wrong: letters that fold to a letter of another script (K the Kelvin
// sign, ſ the long s), a capital that lowers to one of another length,
// bytes that are no text, spaces of other kinds, and patterns whose
// words are optional, alternatives, repeated, or with their case kept.
var (
	trickyWords    = []string{"round", "Round 1", "MASK", "mask", "ma\u017f\u212a", "Kiosk", "\u212aio\u017f\u212a", "İstanbul", "istanbul", "ÉCRAN", "écran", "ß", "·", "é", "a", "1"}
	trickyPieces   = []string{" ", "\n", "\u00a0", "\u2003", ". ", "! ", "?\n", ".", "\xff", "\xc2", "Sent by Claude in #code-review", "Sent by A in #b · thread", "\nSent by Claude in #code-review", "\nSent by A in #b · thread\n ", "\t", "  \n "}
	trickyPatterns = []string{`round \d`, `^mask`, `kiosk$`, `(?-i)Kiosk`, `(?-i)mask|KIOSK`, `ma(sk)?`, `(mask|kiosk)s?`, `(round|\d+) 1`, `(ab)*`, `(kiosk)+`, `(mask){2,}`, `(mask){0,2}é`,
		`[km]ask`, `k.osk`, `écran`, `(?:é|mask)`, `istanbul`, `\bround\b`, `round|`, `(?s)a.*mask`, `(?m)^kiosk`, `ß`, `ſ`, `[^a]`, `s`, `K`, `x{0}mask`, `(?i:MASK)1`, `()`, `^$`, `mask(?:round|kiosk)`, `\Qa.b\E`}
)

func trickyText(rnd *rand.Rand) string {
	var b strings.Builder
	for range rnd.Intn(9) {
		b.WriteString(pick(rnd, trickyWords))
		if rnd.Intn(3) > 0 {
			b.WriteString(pick(rnd, trickyPieces))
		}
	}
	if rnd.Intn(8) == 0 {
		b.WriteString(strings.Repeat(pick(rnd, trickyWords)+pick(rnd, trickyPieces), 90))
	}
	return b.String()
}

func trickyRules(rnd *rand.Rand) []Rule {
	var rules []Rule
	for range rnd.Intn(7) {
		r := someRule(rnd)
		if rnd.Intn(3) == 0 {
			r.SenderStarts, r.SenderIs, r.FromApp, r.FromAnotherChannel = "", "", false, rnd.Intn(4) == 0
		}
		if r.TextStarts != "" {
			r.TextStarts = pick(rnd, trickyWords)
		}
		if rnd.Intn(3) == 0 {
			r.TextContains = pick(rnd, trickyWords)
		}
		if rnd.Intn(3) == 0 {
			r.TextMatches = pick(rnd, trickyPatterns)
		}
		rules = append(rules, r)
	}
	return rules
}

func TestProperty_TheMatcherAnswersAsThePlainOne(t *testing.T) {
	rnd := rand.New(rand.NewSource(5))
	matched := 0
	for i := range propertyRuns {
		rules := trickyRules(rnd)
		set := Compile(rules)
		for range 3 {
			p, text := pick(rnd, somePlaces), trickyText(rnd)
			m := Message{Sender: pick(rnd, someSenders), FromApp: rnd.Intn(2) == 0, MentionsReader: rnd.Intn(6) == 0, Text: TextOf(text)}
			if rnd.Intn(2) == 0 {
				m.Source = text
			}
			want, wantOK := referenceMatch(rules, p, m)
			for _, time := range []string{"first", "second"} {
				if got, ok := set.Match(p, m); ok != wantOK || got != want {
					t.Fatalf("run %d, asked the %s time: %q from %q at %+v gives\n%+v %v, want\n%+v %v\nrules %+v", i, time, text, m.Sender, p, got, ok, want, wantOK, rules)
				}
			}
			if got, ok := set.MatchPlaced(&Placed{Place: p, Message: m}); ok != wantOK || got != want {
				t.Fatalf("run %d: held by its caller, %q gives %+v %v, want %+v %v", i, text, got, ok, want, wantOK)
			}
			if wantOK {
				matched++
			}
		}
	}
	if matched < propertyRuns/10 {
		t.Errorf("%d matches in %d runs: the rules were hardly exercised", matched, propertyRuns)
	}
}

// The count is what the plain matcher counts.
func TestProperty_TheCountIsThePlainOnes(t *testing.T) {
	rnd := rand.New(rand.NewSource(6))
	var msgs []Placed
	for range 60 {
		msgs = append(msgs, Placed{Place: pick(rnd, somePlaces), Message: Message{Sender: pick(rnd, someSenders), FromApp: rnd.Intn(2) == 0,
			MentionsReader: rnd.Intn(6) == 0, Text: TextOf(trickyText(rnd))}})
	}
	for i := range propertyRuns / 20 {
		rules := trickyRules(rnd)
		if len(rules) == 0 {
			continue
		}
		r, err := rules[0].Checked()
		if err != nil {
			continue
		}
		on := r
		on.On = true
		want := Count{Of: len(msgs)}
		for _, pm := range msgs {
			m, ok := referenceMatch([]Rule{on}, pm.Place, pm.Message)
			switch {
			case !ok:
				continue
			case m.Kept == KeptMention:
				want.Mentions++
			case want.Sample == nil:
				want.Sample = &m
			}
			want.Matches++
		}
		got := CountOf(r, msgs)
		sameSample := got.Sample == nil && want.Sample == nil || got.Sample != nil && want.Sample != nil && *got.Sample == *want.Sample
		if got.Of != want.Of || got.Matches != want.Matches || got.Mentions != want.Mentions || !sameSample {
			t.Fatalf("run %d: the count of %+v is %+v (sample %+v), want %+v (sample %+v)", i, r, got, got.Sample, want, want.Sample)
		}
	}
}

func TestProperty_TheLineIsThePlainOnes(t *testing.T) {
	rnd := rand.New(rand.NewSource(8))
	for i := range propertyRuns {
		text := trickyText(rnd)
		for _, show := range []string{ShowStart, ShowAfterFirstSentence} {
			if got, want := Line(text, show), referenceLine(text, show); got != want {
				t.Fatalf("run %d: the line of %q (%s) is\n%q, want\n%q", i, text, show, got, want)
			}
		}
	}
}
