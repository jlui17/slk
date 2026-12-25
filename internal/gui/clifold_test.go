package gui

import (
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/foldrules"
)

// The count line says how many messages the rule matches, and how many
// of those mention the reader and stay whole, in words that agree in
// number.
func TestCLIFoldCountSays(t *testing.T) {
	for want, c := range map[string]CLIFoldCount{
		"matches 23 of 162 messages of that thread; 1 mentions you and stays whole": {Of: 162, Matches: 23, Mentions: 1},
		"matches 4 of 6 messages of that thread; 2 mention you and stay whole":      {Of: 6, Matches: 4, Mentions: 2},
		"matches 0 of 1 message of that thread":                                     {Of: 1},
		"matches 3 of 3 messages of that thread":                                    {Of: 3, Matches: 3},
	} {
		if got := CLIFoldCountSays(c); got != want {
			t.Errorf("%+v says %q; want %q", c, got, want)
		}
	}
}

// Every field of a rule that a shell's line can set has its option, by
// the name the rule's JSON gives the field, so a refusal of the field
// is said under the option that set it; and every option of fold that
// takes a value sets one.
func TestCLIFoldFlagOf_NamesTheOptionOfEachFieldALineSets(t *testing.T) {
	rule := reflect.TypeOf(foldrules.Rule{})
	fields := map[string]reflect.Kind{}
	for i := range rule.NumField() {
		name, _, _ := strings.Cut(rule.Field(i).Tag.Get("json"), ",")
		fields[name] = rule.Field(i).Type.Kind()
	}
	var flags []string
	for field, flag := range CLIFoldFlagOf {
		if fields[field] != reflect.String {
			t.Errorf("CLIFoldFlagOf names %q, which is no text field of a rule", field)
		}
		flags = append(flags, flag)
	}
	for _, o := range cliFold.Options {
		if o.Value && !slices.Contains(flags, o.Flag) {
			t.Errorf("fold's option %s takes a value and sets no field CLIFoldFlagOf names", o.Flag)
		}
	}
	if got := CLIFoldRefused(&foldrules.Refusal{Field: "text_matches", Why: "That is not a regular expression."}); got != CLITextMatches+": That is not a regular expression." {
		t.Errorf("a refusal of the pattern is said %q", got)
	}
	if got := CLIFoldRefused(&foldrules.Refusal{Why: "The rule needs a condition."}); got != "The rule needs a condition." {
		t.Errorf("a refusal of the whole rule is said %q", got)
	}
}

// The four commands are rows of the one table: the help lists them and
// each names the listing as the command that checks it.
func TestCLIFoldCommands_AreRowsOfTheTable(t *testing.T) {
	for _, name := range []string{CLIFold, CLIFoldRules, CLIFoldOff, CLIFoldOn} {
		c, ok := CLICommandNamed(name)
		if !ok {
			t.Fatalf("%s has no command %s", CLIName, name)
		}
		if c.Check != CLIFoldRules {
			t.Errorf("%s is checked with %q; want %s", name, c.Check, CLIFoldRules)
		}
		if !strings.Contains(c.Help(), CLIName+" "+name) {
			t.Errorf("%s's help does not show its usage", name)
		}
	}
	for _, c := range CLICommands {
		if _, ok := CLICommandNamed(c.Check); !ok || c.Check == "" {
			t.Errorf("%s is checked with %q, which is no command", c.Name, c.Check)
		}
	}
}
