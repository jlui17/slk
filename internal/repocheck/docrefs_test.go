package repocheck

import (
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
	"testing"
)

// The fork's own docs: what an agent reads as standing instruction or as
// the record of a design. Each name in backticks that reads as a path of
// the repo, a Go test or a page check must be one.
// Every file under docs/fork is one too (designDocs).
var forkDocs = []string{
	"CLAUDE.md",
	"docs/fork.md",
	"docs/rules.md",
	"docs/developing-on-santa-hosts.md",
	"docs/agent-tui-driving.md",
	".claude/skills/try-it-tab/SKILL.md",
}

// notInTheRepo are names that read as a path of the repo and are not one,
// on purpose: a file of the reader's machine or of the container, a build
// output, a file of another repository, and an upstream file the fork
// deleted (which docs/fork names to say so).
var notInTheRepo = map[string]string{
	"config.toml":          "slk's config on the reader's machine",
	"session.json":         "herdr's own file",
	"children.json":        "the claude host's record of what it runs, in its folder on the Mac",
	"stopped.json":         "the claude host's record of the sessions an asked stop ended, in its folder on the Mac",
	"models.json":          "the claude host's record of the models Claude Code named, in its folder on the Mac",
	"efforts.json":         "the claude host's record of the level each model runs at with none named, in its folder on the Mac",
	"default-runs-on.json": "the claude host's record of the model a session with none named runs, in its folder on the Mac",
	"first-paint.css":      "a stylesheet slk writes as the page asks for it (internal/gui/firstpaint.go)",

	"page.js":                        "the page's core script, which slk joins from its parts (internal/gui/assets/page)",
	"session.js":                     "the Claude Code panel's script, which slk joins from its parts (internal/gui/assets/session)",
	"assets/page.js":                 "page.js, above",
	"assets/session.js":              "session.js, above",
	"internal/gui/assets/page.js":    "page.js, above",
	"internal/gui/assets/session.js": "session.js, above",

	// Upstream's files and tests that the fork deleted: docs/fork,
	// "Upstream files the fork deletes or leaves uncalled", names each so a
	// merge that brings one back is resolved the same way.
	"internal/ui/app_home.go":                                 upstreamDeleted,
	"reducer_app_home.go":                                     upstreamDeleted,
	"cmd/slk/app_home.go":                                     upstreamDeleted,
	"cmd/slk/rtm_view_opened_test.go":                         upstreamDeleted,
	"cmd/slk/usernames.go":                                    upstreamDeleted,
	"usernames.go":                                            upstreamDeleted,
	"usernames_test.go":                                       upstreamDeleted,
	"usernames_handoff_test.go":                               upstreamDeleted,
	"usernames_race_test.go":                                  upstreamDeleted,
	"cmd/slk/rail_threads_cache.go":                           upstreamDeleted,
	"internal/cache/threads.go":                               upstreamDeleted,
	"TestDispatchEphemeralMessageChanged_IsDropped":           upstreamDeleted,
	"TestDraftViewWrapsALongPlaceholder":                      upstreamDeleted,
	"TestUserResolver_RecordsNamesInStore":                    upstreamDeleted,
	"TestOrgFallbackThreadLister_NoOrgSessionYet":             upstreamDeleted,
	"TestEnsureThreadSubscriptions_RecoveredSyncKeepsTheBurn": upstreamDeleted,
}

const upstreamDeleted = "upstream's, deleted by the fork"

// skippedDirs hold no file a doc may name: other checkouts, scratch, build
// outputs.
var skippedDirs = map[string]bool{".git": true, ".luidocs": true, "bin": true, "node_modules": true, "dist": true, "result": true}

var (
	fence      = regexp.MustCompile("^\\s*(```|~~~)")
	span       = regexp.MustCompile("`([^`\n]+)`")
	pathLike   = regexp.MustCompile(`^[A-Za-z0-9_.][A-Za-z0-9_./-]*$`)
	fileExt    = regexp.MustCompile(`\.(go|sh|mjs|js|css|html|md|py|txt|toml|yml|yaml|json|svg|nix|mod|sum)$`)
	testName   = regexp.MustCompile(`^(Test[A-Z_][A-Za-z0-9_]*?)(_?\*)?$`)
	lineSuffix = regexp.MustCompile(`:\d+(-\d+)?$`)
	testFunc   = regexp.MustCompile(`(?m)^func (Test[A-Za-z0-9_]+)\(`)
)

func TestForkDocsNameWhatExists(t *testing.T) {
	root := filepath.Join("..", "..")
	files, tests := repoIndex(t, root)
	used := map[string]bool{}
	for _, doc := range append(designDocs(files), forkDocs...) {
		for _, miss := range docMisses(t, root, doc, files, tests, used) {
			t.Error(miss)
		}
	}
	for name := range notInTheRepo {
		if !used[name] {
			t.Errorf("notInTheRepo lists %q, which no fork doc names any more: take it off the list (internal/repocheck/docrefs_test.go)", name)
		}
	}
}

// designDocs is every file under docs/fork, one per design.
func designDocs(files map[string]bool) []string {
	var docs []string
	for f := range files {
		if strings.HasPrefix(f, "docs/fork/") && strings.HasSuffix(f, ".md") {
			docs = append(docs, f)
		}
	}
	sort.Strings(docs)
	return docs
}

// docs/fork.md was one file that nearly every branch edited, so branches
// waited for each other and clashed there. It keeps the layout rule and
// the merge runbook; a design is a file under docs/fork.
func TestForkDocTakesNoDesign(t *testing.T) {
	src, err := os.ReadFile(filepath.Join("..", "..", "docs", "fork.md"))
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, m := range heading.FindAllStringSubmatch(string(src), -1) {
		got = append(got, m[1])
	}
	want := []string{"Layout rule: fork code lives in fork-only files", "Merging upstream"}
	if !slices.Equal(got, want) {
		t.Errorf("docs/fork.md has the sections %q, want %q: a design goes in a file of its own under docs/fork", got, want)
	}
}

// repoIndex is every path of the checkout (files and folders, slash
// separated, relative to root) and every Go test function's name.
func repoIndex(t *testing.T, root string) (files, tests map[string]bool) {
	t.Helper()
	files, tests = map[string]bool{}, map[string]bool{}
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(root, p)
		rel = filepath.ToSlash(rel)
		if d.IsDir() && (skippedDirs[d.Name()] || rel == ".claude/worktrees") {
			return filepath.SkipDir
		}
		files[rel] = true
		if strings.HasSuffix(rel, "_test.go") {
			src, err := os.ReadFile(p)
			if err != nil {
				return err
			}
			for _, m := range testFunc.FindAllSubmatch(src, -1) {
				tests[string(m[1])] = true
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return files, tests
}

// docMisses lists what doc names in backticks, outside its fenced blocks,
// that is not there: a path that no path of the repo is or ends with, and a
// Go test (or a prefix written Test…_*) that no test function has.
func docMisses(t *testing.T, root, doc string, files, tests, used map[string]bool) []string {
	t.Helper()
	src, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(doc)))
	if err != nil {
		t.Fatal(err)
	}
	var misses []string
	seen := map[string]bool{}
	fenced := false
	for i, line := range strings.Split(string(src), "\n") {
		if fence.MatchString(line) {
			fenced = !fenced
			continue
		}
		if fenced {
			continue
		}
		for _, m := range span.FindAllStringSubmatch(line, -1) {
			name := m[1]
			if seen[name] {
				continue
			}
			seen[name] = true
			if _, ok := notInTheRepo[name]; ok {
				used[name] = true
				if hasPath(files, name) || tests[name] {
					misses = append(misses, doc+":"+itoa(i+1)+": `"+name+"` is in notInTheRepo and is in the repo: take it off the list (internal/repocheck/docrefs_test.go)")
				}
				continue
			}
			if tm := testName.FindStringSubmatch(name); tm != nil {
				if !hasTest(tests, tm[1], tm[2] != "") {
					misses = append(misses, doc+":"+itoa(i+1)+": `"+name+"` is not a Go test: name the test that holds the claim, or delete the sentence")
				}
				continue
			}
			// A command names its tool first; a citation may end in a line.
			if strings.HasPrefix(name, "tools/") {
				name, _, _ = strings.Cut(name, " ")
			}
			name = lineSuffix.ReplaceAllString(name, "")
			if !looksLikeRepoPath(name) || hasPath(files, strings.TrimSuffix(name, "/")) {
				continue
			}
			misses = append(misses, doc+":"+itoa(i+1)+": `"+name+"` is not a path of the repo: write the path that is there, delete the sentence, or, for a file that is outside the repo on purpose, add it to notInTheRepo with why (internal/repocheck/docrefs_test.go)")
		}
	}
	return misses
}

// looksLikeRepoPath: only letters, digits, _ . / and -, and either a file
// name with one of the repo's extensions or a path under one of its top
// folders. A bare extension (.json) is not a path.
func looksLikeRepoPath(name string) bool {
	if !pathLike.MatchString(name) || strings.Contains(name, "..") || strings.HasPrefix(name, ".") && !strings.Contains(name, "/") {
		return false
	}
	if fileExt.MatchString(name) {
		return true
	}
	for _, top := range []string{"cmd/", "internal/", "tools/", "docs/", "wiki/", "plugins/", ".claude/skills/", ".claude/hooks/", ".github/"} {
		if strings.HasPrefix(name, top) {
			return true
		}
	}
	return false
}

func hasPath(files map[string]bool, name string) bool {
	if files[name] {
		return true
	}
	for f := range files {
		if strings.HasSuffix(f, "/"+name) {
			return true
		}
	}
	return false
}

func hasTest(tests map[string]bool, name string, prefix bool) bool {
	if tests[name] {
		return true
	}
	if prefix {
		for test := range tests {
			if strings.HasPrefix(test, name) {
				return true
			}
		}
	}
	return false
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var b []byte
	for ; n > 0; n /= 10 {
		b = append([]byte{byte('0' + n%10)}, b...)
	}
	return string(b)
}
