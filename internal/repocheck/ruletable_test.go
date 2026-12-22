package repocheck

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// docs/rules.md lists each rule of CLAUDE.md beside what holds it. These
// tests keep the table honest: every heading of CLAUDE.md has rows, every
// row says check, prose or none yet, and a check a row names is there.

func TestRuleTable(t *testing.T) {
	root := filepath.Join("..", "..")
	files, tests := repoIndex(t, root)
	read := func(path string) string {
		b, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(path)))
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	for _, problem := range ruleTableProblems(read("CLAUDE.md"), read("docs/rules.md"), files, tests, read) {
		t.Error(problem)
	}
}

// The test above is known to see a broken table: a heading with no rows,
// a row with no word for what holds it, a check that names nothing, a
// test and a file that are not there, and quoted words its file lacks.
func TestRuleTable_SeesABrokenTable(t *testing.T) {
	claude := "# slk\n\n## Colours\n\ntext\n\n## Layout\n\ntext\n"
	table := strings.Join([]string{
		"## Colours",
		"| Rule | Held by | Runs |",
		"|---|---|---|",
		"| a | check: `TestThere` | Go suite |",
		"| b | maybe a test | |",
		"| c | check: the reviewer | |",
		"| d | check: `TestGone` | |",
		"| e | check: `tools/there.sh` \"it refuses\" | |",
		"| f | check: `tools/there.sh` \"words it lacks\" | |",
		"| g | check: `tools/gone.sh` | |",
		"| h | prose: | |",
		"## Gone",
		"| Rule | Held by | Runs |",
		"|---|---|---|",
		"| i | none yet: a hook | |",
	}, "\n")
	files := map[string]bool{"tools/there.sh": true}
	tests := map[string]bool{"TestThere": true}
	read := func(string) string { return "echo it refuses" }
	got := ruleTableProblems(claude, table, files, tests, read)
	want := []string{
		`"Layout" of CLAUDE.md has no rows`,
		`"Gone", which is not a heading of CLAUDE.md`,
		"row b",
		"row c",
		"`TestGone`",
		`"words it lacks"`,
		"`tools/gone.sh`",
		"row h",
	}
	if len(got) != len(want) {
		t.Fatalf("got %d problems, want %d:\n%s", len(got), len(want), strings.Join(got, "\n"))
	}
	for _, w := range want {
		found := false
		for _, g := range got {
			found = found || strings.Contains(g, w)
		}
		if !found {
			t.Errorf("no problem names %s:\n%s", w, strings.Join(got, "\n"))
		}
	}
}

var (
	heading = regexp.MustCompile(`(?m)^## (.+)$`)
	quoted  = regexp.MustCompile(`"([^"]+)"`)
)

// ruleTableProblems is what is wrong with table, the rule table of the
// instructions claude. files and tests are the repo's paths and Go tests,
// and read gives a file's text.
func ruleTableProblems(claude, table string, files, tests map[string]bool, read func(string) string) []string {
	const where = "docs/rules.md"
	var problems []string
	sections := map[string]int{} // a heading of the table -> its rows
	for _, m := range heading.FindAllStringSubmatch(table, -1) {
		sections[m[1]] = 0
	}
	section := ""
	for _, line := range strings.Split(table, "\n") {
		if m := heading.FindStringSubmatch(line); m != nil {
			section = m[1]
			continue
		}
		if !strings.HasPrefix(line, "|") || strings.HasPrefix(line, "| Rule |") || strings.HasPrefix(line, "|---") {
			continue
		}
		cells := strings.Split(strings.Trim(line, "|"), "|")
		if len(cells) != 3 {
			problems = append(problems, where+": a row has "+itoa(len(cells))+" cells, want rule, held by, runs: "+line)
			continue
		}
		sections[section]++
		rule, held := strings.TrimSpace(cells[0]), strings.TrimSpace(cells[1])
		row := where + ": row " + rule + ": "
		status, rest, _ := strings.Cut(held, ":")
		rest = strings.TrimSpace(rest)
		if status != "check" && status != "prose" && status != "none yet" || status != "none yet" && rest == "" {
			problems = append(problems, row+"what holds it must begin with check:, prose: or none yet:, and say which check or why, got "+strconvQuote(held))
			continue
		}
		var named []string // the files the cell names that are there
		checks, missing := 0, 0
		for _, m := range span.FindAllStringSubmatch(held, -1) {
			name := m[1]
			if tm := testName.FindStringSubmatch(name); tm != nil {
				if hasTest(tests, tm[1], tm[2] != "") {
					checks++
				} else {
					problems = append(problems, row+"`"+name+"` is not a Go test")
					missing++
				}
				continue
			}
			name, _, _ = strings.Cut(name, " ")
			if !looksLikeRepoPath(name) {
				continue
			}
			if files[name] {
				named = append(named, name)
				checks++
			} else {
				problems = append(problems, row+"`"+name+"` is not a path of the repo (write it from the repo's root)")
				missing++
			}
		}
		if status == "check" && checks == 0 && missing == 0 {
			problems = append(problems, row+"says check: and names no Go test and no file in backticks: name the check, or say prose: or none yet:")
		}
		for _, m := range quoted.FindAllStringSubmatch(held, -1) {
			found := false
			for _, file := range named {
				found = found || strings.Contains(read(file), m[1])
			}
			if !found {
				problems = append(problems, row+"none of the files it names holds the words "+strconvQuote(m[1])+": quote the check's own words, or name the file that holds them")
			}
		}
	}
	inClaude := map[string]bool{}
	for _, m := range heading.FindAllStringSubmatch(claude, -1) {
		inClaude[m[1]] = true
		if sections[m[1]] == 0 {
			problems = append(problems, where+": the section "+strconvQuote(m[1])+" of CLAUDE.md has no rows: add a row for each rule in it, beside the check that holds it, or prose: with why none can")
		}
	}
	for name := range sections {
		if !inClaude[name] {
			problems = append(problems, where+": it has a section "+strconvQuote(name)+", which is not a heading of CLAUDE.md: name it as CLAUDE.md does, or take it out")
		}
	}
	return problems
}

func strconvQuote(s string) string { return `"` + s + `"` }
