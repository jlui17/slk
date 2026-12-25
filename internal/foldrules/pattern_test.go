package foldrules

import (
	"errors"
	"fmt"
	"strings"
	"testing"
)

// costlyPattern is within MaxPattern's 200 bytes and compiles to 188,003
// steps: one message of 40,000 characters took it 34 seconds.
var costlyPattern = "(?:" + strings.Repeat(".?", 94) + "){1000}$"

// dearestPattern is a pattern of the most steps the check takes, of the
// kind that costs most a step: every step is in play at every character,
// and each looks its character up in a table of the letters of every
// script.
const dearestPattern = `(?:\pL?){148}[0-9]$`

func patternRule(pattern string) Rule {
	return Rule{Name: "A pattern", On: true, Where: WhereEverywhere, TextMatches: pattern}
}

// A pattern whose cost is over the bound is refused, whatever its
// length, and the refusal says what to change without repeating it.
func TestChecked_APatternThatIsTooCostlyIsRefused(t *testing.T) {
	for _, pattern := range []string{
		costlyPattern,
		"(?:" + strings.Repeat(`\pL?`, 47) + "){1000}Z$",
		"(?:(?:(?:.?){10}){10}){10}",
		"round.{0,200}clean",
	} {
		_, err := patternRule(pattern).Checked()
		var refusal *Refusal
		if !errors.As(err, &refusal) || refusal.Field != "text_matches" || !strings.HasPrefix(refusal.Why, "That pattern is too costly: ") {
			t.Errorf("the pattern %.40q was answered %v, want it refused as too costly", pattern, err)
		} else if strings.Contains(refusal.Why, pattern) {
			t.Errorf("the refusal repeats the pattern: %s", refusal.Why)
		}
	}
}

// The patterns a reader writes are under the bound, the longest words
// included.
func TestChecked_TakesThePatternsAReaderWrites(t *testing.T) {
	for _, pattern := range []string{
		`round \d+ (found|is clean)`,
		`deployed [0-9a-f]{40} to (staging|production)`,
		`^(from the reviewer of|for the author of) pr \d+.{0,100}(clean|blocking|approved)`,
		`https?://[a-z0-9.-]+/(?:pull|issues)/\d{1,6}`,
		`\b(\d{1,3}\.){3}\d{1,3}\b`,
		strings.Repeat("a", MaxPattern),
		strings.Repeat(".*", MaxPattern/2),
		strings.Repeat("a|b|cd|", MaxPattern/7),
		dearestPattern,
	} {
		if _, err := patternRule(pattern).Checked(); err != nil {
			t.Errorf("%.60q is refused: %v", pattern, err)
		}
	}
}

// A kept rule whose pattern the check does not take, one an slk before
// the bound wrote, is left out: it folds nothing and holds nothing up.
func TestBook_AKeptRuleThatIsTooCostlyIsLeftOut(t *testing.T) {
	b, rows := testBook()
	b.Save("T1", review())
	rows.PutFoldRule("T1", "0000beef", 1, fmt.Sprintf(`{"id":"0000beef","created":1,"name":"Costly","on":true,"where":"everywhere","text_matches":%q,"show":"start"}`, costlyPattern), MaxRules)
	rules, err := b.Rules("T1")
	if err != nil || names(rules) != "Review updates" {
		t.Errorf("the rules are %q (err %v), want only the one slk takes", names(rules), err)
	}
	if set := Compile([]Rule{patternRule(costlyPattern)}); set.Reaches(kiosk) {
		t.Error("a rule with a pattern that is too costly was compiled")
	}
}

// Reading the rules again compiles no pattern again, and what is
// remembered of the patterns asked about is bounded.
func TestCompilePattern_RemembersAPatternAndNoMoreThanItsBound(t *testing.T) {
	first, _ := compilePattern(`round \d+`)
	if again, _ := compilePattern(`round \d+`); again != first {
		t.Error("the same pattern was compiled again")
	}
	for i := range 3 * maxCompiledPatterns {
		compilePattern(fmt.Sprintf(`round %d`, i))
	}
	if n := len(compiledPatterns.byExpr); n > maxCompiledPatterns {
		t.Errorf("%d patterns are remembered, want at most %d", n, maxCompiledPatterns)
	}
}

// The patterns of a workspace have a bound together, so that the most
// rules of the dearest kind cost a message no more than a few would. A
// rule that would pass it is refused and nothing is written; a rule
// changed in its place is weighed without what it was; and rules that
// are in the store all the same are not all obeyed.
func TestBook_ThePatternsOfAWorkspaceHaveABoundTogether(t *testing.T) {
	b, _ := testBook()
	var last Change
	kept := 0
	for range MaxRules {
		c, err := b.Save("T1", patternRule(dearestPattern))
		if err != nil {
			var refusal *Refusal
			if !errors.As(err, &refusal) || refusal.Field != "text_matches" || !strings.Contains(refusal.Why, "too costly together") {
				t.Fatalf("the rule over the bound was answered %v", err)
			}
			continue
		}
		last, kept = c, kept+1
	}
	rules, _ := b.Rules("T1")
	if want := MaxStepsTogether / patternRule(dearestPattern).patternSteps(); kept != want || len(rules) != want {
		t.Fatalf("%d rules were taken and %d are kept, want %d", kept, len(rules), want)
	}
	if _, err := b.Save("T1", review()); err != nil {
		t.Errorf("a rule with no pattern is refused beside them: %v", err)
	}
	renamed := *last.Is
	renamed.Name = "Renamed"
	if _, err := b.Save("T1", renamed); err != nil {
		t.Errorf("a rule kept already is refused its new name: %v", err)
	}
	if _, err := b.Save("T2", patternRule(dearestPattern)); err != nil {
		t.Errorf("another workspace's rule is refused: %v", err)
	}

	many := make([]Rule, MaxRules)
	for i := range many {
		many[i] = patternRule(dearestPattern)
	}
	if got := len(Compile(many).rules); got != kept {
		t.Errorf("%d of the hundred are matched, want %d", got, kept)
	}
}

// The words a pattern needs are words every match holds; how the property
// against the plain matcher holds them is only as good as the patterns it
// draws, so the shapes are named here.
func TestCompilePattern_TheWordsAPatternNeeds(t *testing.T) {
	for expr, want := range map[string]string{
		`deployed [0-9a-f]{7} to`:             "[[deployed ] [ to]]",
		`(?-i)Deployed`:                       "[[deployed]]",
		`staging|production`:                  "[[staging production]]",
		`(round|\d+) one`:                     "[[ one]]",
		`(kiosk)+|(plates){2,}`:               "[[kiosk plates]]",
		`(kiosk)?(plates){0,2}(tide)*`:        "[]",
		`écran partagé`:                       "[[cran partag]]",
		`^round \d+ found`:                    "[]",
		`ab`:                                  "[]",
		`one|two|six|ten|elf|via|dry|sea|bay`: "[]",
	} {
		p, refusal := compilePattern(expr)
		if refusal != nil {
			t.Fatal(refusal)
		}
		if got := fmt.Sprint(p.needs); got != want {
			t.Errorf("%s needs %s, want %s", expr, got, want)
		}
	}
}

// Check says of a rule what Save would, and writes nothing: a pattern
// past the workspace's bound and a rule past the most a workspace keeps
// are refused with the same words, and a rule changed in its place is
// weighed without what it was.
func TestBook_CheckSaysWhatSaveWould(t *testing.T) {
	b, _ := testBook()
	var last Rule
	for {
		c, err := b.Save("T1", patternRule(dearestPattern))
		if err != nil {
			break
		}
		last = *c.Is
	}
	before, _ := b.Rules("T1")
	for name, r := range map[string]Rule{
		"a pattern past the workspace's bound": patternRule(dearestPattern),
		"a pattern past a rule's bound":        patternRule(costlyPattern),
		"no condition":                         {Name: "Nothing", On: true, Where: WhereEverywhere},
		"a kept rule in its place":             last,
		"a rule with no pattern":               review(),
	} {
		checkErr := b.Check("T1", r)
		if after, _ := b.Rules("T1"); len(after) != len(before) {
			t.Fatalf("%s: the check wrote a rule", name)
		}
		saved, saveErr := b.Save("T1", r)
		if fmt.Sprint(checkErr) != fmt.Sprint(saveErr) {
			t.Errorf("%s: the check says %v and the save %v", name, checkErr, saveErr)
		}
		if saveErr == nil && r.ID == "" {
			b.Remove("T1", saved.Is.ID)
		}
	}

	for range MaxRules {
		b.Save("T2", review())
	}
	checkErr := b.Check("T2", review())
	if _, saveErr := b.Save("T2", review()); saveErr == nil || fmt.Sprint(checkErr) != fmt.Sprint(saveErr) {
		t.Errorf("in a full workspace the check says %v and the save %v", checkErr, saveErr)
	}
}
