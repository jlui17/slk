package foldrules

import (
	"regexp"
	"regexp/syntax"
	"strings"
	"sync"
	"unicode/utf8"
)

// MaxPatternSteps is the most steps a pattern may come to. Go's regexp
// compiles a pattern to a program and, at each character of a message,
// can be at every step of it at once, so the steps bound what a
// character costs; a pattern's length does not, since "{1000}" writes
// what it repeats out a thousand times. docs/fork.md, "Folded messages",
// has the measurement the number comes from.
const MaxPatternSteps = 300

// MaxStepsTogether is the most steps the patterns of a workspace's rules
// may come to, the rules that are off included, as they are in MaxRules:
// each pattern runs over the same message, so what a message costs is
// their sum.
const MaxStepsTogether = 900

// roomFor is why r's pattern does not fit beside those of rules, a
// workspace's; nil when it does. at is the rule r takes the place of, -1
// for none.
func roomFor(r Rule, rules []Rule, at int) *Refusal {
	steps := r.patternSteps()
	if steps == 0 {
		return nil
	}
	others := 0
	for i, other := range rules {
		if i != at {
			others += other.patternSteps()
		}
	}
	if others+steps <= MaxStepsTogether {
		return nil
	}
	return refuse("text_matches", "The regular expressions of this workspace's rules would be too costly together: this one is %d steps, the others are %d, and the most is %d. Use words the text starts with or contains, which cost next to nothing, or remove a rule.", steps, others, MaxStepsTogether)
}

// patternSteps is the steps of r's pattern, 0 for none.
func (r Rule) patternSteps() int {
	p, _ := compilePattern(r.TextMatches)
	if p == nil {
		return 0
	}
	return p.steps
}

// pattern is a regular expression ready to match, and its steps.
type pattern struct {
	*regexp.Regexp
	steps int
	// needs is what a text the pattern matches holds in lower case: one
	// of these at least, in each of these. Go's regexp takes some 12 ns a
	// character to find nothing, and a search for words a small part of
	// one.
	needs [][]string
}

// matches reports whether p matches t's text. The words p needs are
// looked for first.
func (p *pattern) matches(t *reading) bool {
	for _, anyOf := range p.needs {
		if !t.holdsOne(anyOf) {
			return false
		}
	}
	return p.MatchString(t.Text())
}

// holdsOne reports whether t's text, in lower case, holds one of words,
// which are ASCII. With case ignored "s" also matches "ſ", which has no
// lower case to be found by: a text with one may hold any of them.
func (t *reading) holdsOne(words []string) bool {
	for _, w := range words {
		if strings.Contains(t.Lower(), w) {
			return true
		}
	}
	return t.longS
}

// The most words a pattern may need one of, and the shortest that are
// worth a look: a shorter one is in most texts.
const (
	maxNeededWords = 8
	minNeededWord  = 3
)

// needsOf is the needs of the parsed pattern re. It is for speed alone:
// what it leaves out, the regular expression finds.
func needsOf(re *syntax.Regexp) [][]string {
	switch re.Op {
	case syntax.OpConcat:
		if re.Sub[0].Op == syntax.OpBeginText && re.Sub[1].Op == syntax.OpLiteral {
			return nil // the regular expression says no at the text's first letters
		}
		var all [][]string
		for _, sub := range re.Sub {
			all = append(all, needsOf(sub)...)
		}
		return all
	case syntax.OpCapture, syntax.OpPlus:
		return needsOf(re.Sub[0])
	case syntax.OpRepeat:
		if re.Min > 0 {
			return needsOf(re.Sub[0])
		}
	case syntax.OpLiteral:
		if word := asciiWord(re.Rune); len(word) >= minNeededWord {
			return [][]string{{word}}
		}
	case syntax.OpAlternate:
		var anyOf []string
		for _, sub := range re.Sub {
			needs := needsOf(sub)
			if len(needs) == 0 {
				return nil
			}
			anyOf = append(anyOf, needs[0]...)
		}
		if len(anyOf) <= maxNeededWords {
			return [][]string{anyOf}
		}
	}
	return nil
}

// asciiWord is the longest run of ASCII in word, in lower case: other
// letters may be matched by one whose lower case is another letter.
func asciiWord(word []rune) string {
	longest := ""
	for i := 0; i < len(word); {
		j := i
		for j < len(word) && word[j] < utf8.RuneSelf {
			j++
		}
		if j-i > len(longest) {
			longest = strings.ToLower(string(word[i:j]))
		}
		i = j + 1
	}
	return longest
}

// compilePattern is the regular expression a rule's TextMatches names,
// nil for none, or why it is refused. Case is ignored, as for the other
// text conditions; "(?-i)" at the pattern's start turns that off. A rule
// is checked each time it is read, listed, saved and made ready to
// match, so the answer is remembered: it is the pattern's alone.
func compilePattern(expr string) (*pattern, *Refusal) {
	if expr == "" {
		return nil, nil
	}
	if len(expr) > MaxPattern {
		return nil, refuse("text_matches", "The regular expression is %d bytes; the most is %d.", len(expr), MaxPattern)
	}
	compiledPatterns.Lock()
	defer compiledPatterns.Unlock()
	answer, ok := compiledPatterns.byExpr[expr]
	if !ok {
		answer.pattern, answer.refusal = compileAnew(expr)
		// A pattern being typed is another at every key: all are
		// forgotten at the bound, and a kept rule's is compiled again.
		if len(compiledPatterns.byExpr) >= maxCompiledPatterns {
			clear(compiledPatterns.byExpr)
		}
		compiledPatterns.byExpr[expr] = answer
	}
	return answer.pattern, answer.refusal
}

// maxCompiledPatterns is how many patterns are remembered compiled.
const maxCompiledPatterns = 2 * MaxRules

type patternAnswer struct {
	pattern *pattern
	refusal *Refusal
}

var compiledPatterns = struct {
	sync.Mutex
	byExpr map[string]patternAnswer
}{byExpr: map[string]patternAnswer{}}

func compileAnew(expr string) (*pattern, *Refusal) {
	parsed, err := syntax.Parse("(?i)"+expr, syntax.Perl)
	if err != nil {
		return nil, refuse("text_matches", "That is not a regular expression slk can read: %s.", patternFault(err))
	}
	needs := needsOf(parsed)
	prog, err := syntax.Compile(parsed.Simplify())
	if err != nil {
		return nil, refuse("text_matches", "That is not a regular expression slk can read: %s.", patternFault(err))
	}
	steps := len(prog.Inst)
	if steps > MaxPatternSteps {
		return nil, refuse("text_matches", "That pattern is too costly: with its repeats written out it is %d steps, and the most is %d. Make the numbers in {} smaller, or use + or * in their place.", steps, MaxPatternSteps)
	}
	return &pattern{Regexp: regexp.MustCompile("(?i)" + expr), steps: steps, needs: needs}, nil
}

// patternFault is what Go's regexp says is wrong with a pattern, without
// the pattern itself (the reader has it in front of him, and it is not
// slk's to repeat into a sentence).
func patternFault(err error) string {
	fault := err.Error()
	fault = strings.TrimPrefix(fault, "error parsing regexp: ")
	if i := strings.Index(fault, ": `"); i >= 0 {
		fault = fault[:i]
	}
	return fault
}
