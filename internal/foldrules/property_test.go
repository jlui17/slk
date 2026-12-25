package foldrules

import (
	"encoding/json"
	"math/rand"
	"regexp"
	"strings"
	"testing"
	"unicode/utf8"
)

// The properties below hold for any rule and any message. Each runs over
// rules and messages drawn from a few names, words and places, so that
// a rule matches about as often as it does not; the seed is fixed, so a
// failure names a case that fails again.

const propertyRuns = 20000

var (
	someSenders  = []string{"Claude [reviewing PR 4127]", "Claude [reviewing PR 4131]", "Claude", "Deploy notices", "Noor Haddad", "claude [reviewing"}
	someStarts   = []string{"Claude", "Claude [reviewing", "Deploy", "Noor Haddad"}
	someExact    = []string{"Claude", "Deploy notices"}
	someTexts    = []string{"Round 1 found two blocking problems. The index is unused.", "round 2 is clean.\nSent by Claude in #code-review · thread", "The build is on the tablets.", "", "Deployed kiosk-app to staging.\nSent by Deploy notices in #deploys"}
	someWords    = []string{"round", "Round 1", "the", "Deployed"}
	somePatterns = []string{`round \d`, `^the`, `clean\.$`, `staging|tablets`}
	somePlaces   = []Place{kiosk, {ChannelID: kiosk.ChannelID, ThreadTS: "1765400999.000100"}, {ChannelID: kiosk.ChannelID}, {ChannelID: "C0YARDOPS"}, {ChannelID: "C0YARDOPS", ThreadTS: kiosk.ThreadTS}}
	someWheres   = []string{WhereThread, WhereChannel, WhereEverywhere}
)

func pick[T any](rnd *rand.Rand, from []T) T { return from[rnd.Intn(len(from))] }

// someRule is a rule with any of the conditions, at any of the places.
// It may have no condition, or both conditions on the name: Checked
// refuses those, and Compile leaves them out.
func someRule(rnd *rand.Rand) Rule {
	at := pick(rnd, somePlaces[:2])
	r := Rule{
		Name: "A rule", On: rnd.Intn(8) > 0, Where: pick(rnd, someWheres), ChannelID: at.ChannelID, ThreadTS: at.ThreadTS,
		Show: pick(rnd, []string{ShowStart, ShowAfterFirstSentence}),
	}
	// Each condition is in about one rule of four.
	has := func() bool { return rnd.Intn(4) == 0 }
	if has() {
		r.SenderStarts = pick(rnd, someStarts)
	}
	if has() {
		r.SenderIs = pick(rnd, someExact)
	}
	r.FromApp, r.FromAnotherChannel = has(), has()
	if has() {
		r.TextStarts = pick(rnd, someWords)
	}
	if has() {
		r.TextContains = pick(rnd, someWords)
	}
	if has() {
		r.TextMatches = pick(rnd, somePatterns)
	}
	return r
}

func someMessage(rnd *rand.Rand) (Message, string) {
	text := pick(rnd, someTexts)
	return Message{Sender: pick(rnd, someSenders), FromApp: rnd.Intn(2) == 0, MentionsReader: rnd.Intn(6) == 0, Text: TextOf(text)}, text
}

// holds says, apart from the matcher, whether each condition r has holds
// for a message: the test's own reading of the rule.
func holds(r Rule, p Place, m Message, text string) bool {
	reaches := r.Where == WhereEverywhere ||
		(r.Where == WhereChannel && p.ChannelID == r.ChannelID) ||
		(r.Where == WhereThread && p == Place{r.ChannelID, r.ThreadTS})
	lower := strings.ToLower(text)
	lines := strings.Split(strings.TrimSpace(text), "\n")
	last := lines[len(lines)-1]
	return reaches && r.On &&
		(r.SenderStarts == "" || strings.HasPrefix(m.Sender, r.SenderStarts)) &&
		(r.SenderIs == "" || m.Sender == r.SenderIs) &&
		(!r.FromApp || m.FromApp) &&
		(!r.FromAnotherChannel || strings.HasPrefix(last, "Sent by ") && strings.Contains(last, " in #")) &&
		(r.TextStarts == "" || strings.HasPrefix(lower, strings.ToLower(r.TextStarts))) &&
		(r.TextContains == "" || strings.Contains(lower, strings.ToLower(r.TextContains))) &&
		(r.TextMatches == "" || regexp.MustCompile("(?i)"+r.TextMatches).MatchString(text))
}

// A rule matches a message exactly when the rule is one slk takes, is
// on, reaches the message's place and every condition it has holds; so
// it never matches a message for a condition it has not, and a rule with
// no condition matches nothing.
func TestProperty_ARuleMatchesExactlyWhenEachOfItsConditionsHolds(t *testing.T) {
	rnd := rand.New(rand.NewSource(1))
	matched := 0
	for i := 0; i < propertyRuns; i++ {
		r, p := someRule(rnd), pick(rnd, somePlaces)
		m, text := someMessage(rnd)
		_, refused := r.Checked()
		want := refused == nil && holds(r, p, m, text)
		got, ok := Compile([]Rule{r}).Match(p, m)
		if ok != want {
			t.Fatalf("run %d: the rule %+v (refused: %v) at %+v matched %v the message %+v %q, want %v", i, r, refused, p, ok, m, text, want)
		}
		if !ok {
			continue
		}
		matched++
		// One that mentions the reader is kept whole, and only that one.
		if (got.Kept == KeptMention) != m.MentionsReader {
			t.Fatalf("run %d: kept %q for a message that mentions the reader: %v", i, got.Kept, m.MentionsReader)
		}
		if utf8.RuneCountInString(got.Line) > MaxLine || strings.ContainsAny(got.Line, "\n\t") {
			t.Fatalf("run %d: the line %q is not one line of at most %d characters", i, got.Line, MaxLine)
		}
	}
	if matched < propertyRuns/20 || matched > propertyRuns/2 {
		t.Errorf("%d of %d runs matched: the cases are not spread over both answers", matched, propertyRuns)
	}
}

// Adding a condition to a rule never makes it match a message it did
// not match.
func TestProperty_AddingAConditionNeverMatchesMore(t *testing.T) {
	rnd := rand.New(rand.NewSource(2))
	narrowed := 0
	for i := 0; i < propertyRuns; i++ {
		r := someRule(rnd)
		more := r
		switch rnd.Intn(7) {
		case 0:
			more.FromApp = true
		case 1:
			more.FromAnotherChannel = true
		case 2:
			if more.TextStarts == "" {
				more.TextStarts = pick(rnd, someWords)
			}
		case 3:
			if more.TextContains == "" {
				more.TextContains = pick(rnd, someWords)
			}
		case 4:
			if more.TextMatches == "" {
				more.TextMatches = pick(rnd, somePatterns)
			}
		case 5:
			if more.SenderStarts == "" && more.SenderIs == "" {
				more.SenderStarts = pick(rnd, someStarts)
			}
		case 6:
			if more.SenderStarts == "" && more.SenderIs == "" {
				more.SenderIs = pick(rnd, someExact)
			}
		}
		if _, err := r.Checked(); err != nil {
			continue // a rule with no condition yet matches nothing: its first condition is not an added one
		}
		p := pick(rnd, somePlaces)
		m, text := someMessage(rnd)
		_, before := Compile([]Rule{r}).Match(p, m)
		_, after := Compile([]Rule{more}).Match(p, m)
		if after && !before {
			t.Fatalf("run %d: %+v did not match %+v %q at %+v, and with a condition more (%+v) it does", i, r, m, text, p, more)
		}
		if before && !after {
			narrowed++
		}
	}
	if narrowed == 0 {
		t.Error("no added condition ever stopped a match: the property was not exercised")
	}
}

// Turning a rule off, or moving a message out of its place, never
// leaves a match.
func TestProperty_OffOrOutOfPlaceNeverMatches(t *testing.T) {
	rnd := rand.New(rand.NewSource(3))
	for i := 0; i < propertyRuns; i++ {
		r := someRule(rnd)
		m, _ := someMessage(rnd)
		off := r
		off.On = false
		if _, ok := Compile([]Rule{off}).Match(pick(rnd, somePlaces), m); ok {
			t.Fatalf("run %d: the rule %+v is off and matched", i, off)
		}
		if r.Where != WhereEverywhere {
			if _, ok := Compile([]Rule{r}).Match(Place{ChannelID: "C0ELSEWHERE", ThreadTS: r.ThreadTS}, m); ok {
				t.Fatalf("run %d: the rule %+v matched in a channel it does not reach", i, r)
			}
		}
	}
}

// A rule Checked takes is the same rule after a second check, and after
// a trip through JSON.
func TestProperty_ACheckedRuleStaysAsItIs(t *testing.T) {
	rnd := rand.New(rand.NewSource(4))
	taken := 0
	for i := 0; i < propertyRuns; i++ {
		r := someRule(rnd)
		r.Name = pick(rnd, []string{" Review updates ", "A", "", "Deploy\tnotices"})
		checked, err := r.Checked()
		if err != nil {
			continue
		}
		taken++
		if again, err := checked.Checked(); err != nil || again != checked {
			t.Fatalf("run %d: checked twice gave %+v (err %v), want %+v", i, again, err, checked)
		}
		data, _ := json.Marshal(checked)
		if back, err := Decode(data); err != nil || back != checked {
			t.Fatalf("run %d: through JSON gave %+v (err %v), want %+v", i, back, err, checked)
		}
	}
	if taken == 0 {
		t.Error("no rule was taken: the property was not exercised")
	}
}
