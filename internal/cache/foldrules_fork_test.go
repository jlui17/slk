package cache

import (
	"database/sql"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// A workspace's rules are kept across a restart, oldest first, each
// replaced or forgotten by its id, and are no other workspace's.
func TestFoldRules_KeptPerWorkspaceAcrossARestart(t *testing.T) {
	dsn := filepath.Join(t.TempDir(), "cache.db")
	db, err := New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := db.FoldRules("T1"); err != nil || len(got) != 0 {
		t.Fatalf("a workspace with no rule has %v (err %v)", got, err)
	}
	for _, put := range []struct {
		ws, id  string
		created int64
		rule    string
	}{
		{"T1", "bbbbbbbb", 200, `{"name":"Deploy notices"}`},
		{"T1", "aaaaaaaa", 300, `{"name":"Review updates"}`},
		{"T2", "aaaaaaaa", 100, `{"name":"Another workspace's"}`},
		{"T1", "cccccccc", 200, `{"name":"Calendar"}`},
	} {
		if kept, err := db.PutFoldRule(put.ws, put.id, put.created, put.rule, 100); err != nil || !kept {
			t.Fatalf("rule %s of %s: kept %t, err %v", put.id, put.ws, kept, err)
		}
	}
	if kept, err := db.PutFoldRule("T1", "aaaaaaaa", 300, `{"name":"Review updates","on":true}`, 100); err != nil || !kept {
		t.Fatalf("the rule written again: kept %t, err %v", kept, err)
	}
	if err := db.DeleteFoldRule("T1", "cccccccc"); err != nil {
		t.Fatal(err)
	}
	if err := db.DeleteFoldRule("T1", "dddddddd"); err != nil {
		t.Errorf("forgetting a rule that is not there: %v", err)
	}
	db.Close()

	db, err = New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	got, err := db.FoldRules("T1")
	if want := []string{`{"name":"Deploy notices"}`, `{"name":"Review updates","on":true}`}; err != nil || !slices.Equal(got, want) {
		t.Errorf("after a restart T1 has %q (err %v), want %q", got, err, want)
	}
	if got, _ := db.FoldRules("T2"); !slices.Equal(got, []string{`{"name":"Another workspace's"}`}) {
		t.Errorf("T2 has %q, want its one rule", got)
	}
}

// A workspace takes a new rule only while it has fewer than the most it
// may: the count and the write are one statement. A rule that is there
// is still replaced, and another workspace has its own count.
func TestFoldRules_AWorkspaceTakesNoRuleBeyondTheMost(t *testing.T) {
	db, err := New(filepath.Join(t.TempDir(), "cache.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	const most = 2
	put := func(ws, id, rule string) bool {
		t.Helper()
		kept, err := db.PutFoldRule(ws, id, 100, rule, most)
		if err != nil {
			t.Fatal(err)
		}
		return kept
	}
	if !put("T1", "aaaaaaaa", `{"name":"Review updates"}`) || !put("T1", "bbbbbbbb", `{"name":"Deploy notices"}`) {
		t.Fatal("a workspace under the most did not take a rule")
	}
	if put("T1", "cccccccc", `{"name":"Calendar"}`) {
		t.Error("a full workspace took one rule more")
	}
	if !put("T1", "bbbbbbbb", `{"name":"Deploy notices","on":true}`) {
		t.Error("a full workspace did not take a change to a rule it has")
	}
	if !put("T2", "cccccccc", `{"name":"Calendar"}`) {
		t.Error("another workspace did not take its first rule")
	}
	got, err := db.FoldRules("T1")
	if want := []string{`{"name":"Review updates"}`, `{"name":"Deploy notices","on":true}`}; err != nil || !slices.Equal(got, want) {
		t.Errorf("T1 has %q (err %v), want %q", got, err, want)
	}
}

// rulesOf is the workspace's rules as db reads them, each by its name.
func rulesOf(t *testing.T, db *DB, ws string) string {
	t.Helper()
	got, err := db.FoldRules(ws)
	if err != nil {
		t.Fatal(err)
	}
	return strings.Join(got, " ")
}

// A cache an slk from before the rules had a place wrote: its table has
// no place column. Opening it adds the column and rewrites no row: the
// rules read in the order they were made, as before.
func TestFoldRules_ACacheFromBeforeThePlaceKeepsTheOrderMade(t *testing.T) {
	dsn := filepath.Join(t.TempDir(), "cache.db")
	old, err := sql.Open("sqlite", dsn)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := old.Exec(`CREATE TABLE fold_rules (workspace_id TEXT NOT NULL, id TEXT NOT NULL, created_at INTEGER NOT NULL, rule TEXT NOT NULL, PRIMARY KEY (workspace_id, id))`); err != nil {
		t.Fatal(err)
	}
	for _, r := range [][2]any{{"cccccccc", 300}, {"aaaaaaaa", 200}, {"bbbbbbbb", 100}} {
		if _, err := old.Exec(`INSERT INTO fold_rules (workspace_id, id, created_at, rule) VALUES ('T1', ?, ?, ?)`, r[0], r[1], r[0]); err != nil {
			t.Fatal(err)
		}
	}
	old.Close()

	db, err := New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if got := rulesOf(t, db, "T1"); got != "bbbbbbbb aaaaaaaa cccccccc" {
		t.Errorf("the old cache's rules read %q, want them in the order made", got)
	}
	if err := db.PlaceFoldRules("T1", []string{"cccccccc", "bbbbbbbb", "aaaaaaaa"}); err != nil {
		t.Fatal(err)
	}
	if got := rulesOf(t, db, "T1"); got != "cccccccc bbbbbbbb aaaaaaaa" {
		t.Errorf("placed, the rules read %q, want the order given", got)
	}
}

// The reader's order is kept across a restart and is his workspace's
// alone. A rule made after it is last, one written again keeps its
// place, and one removed and written again is last until it is placed.
func TestFoldRules_TheReadersOrderIsKept(t *testing.T) {
	dsn := filepath.Join(t.TempDir(), "cache.db")
	db, err := New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	put := func(db *DB, ws, id string, created int64) {
		t.Helper()
		if kept, err := db.PutFoldRule(ws, id, created, id, 100); err != nil || !kept {
			t.Fatalf("rule %s of %s: kept %t, err %v", id, ws, kept, err)
		}
	}
	for i, id := range []string{"aaaaaaaa", "bbbbbbbb", "cccccccc"} {
		put(db, "T1", id, int64(100*(i+1)))
		put(db, "T2", id, int64(100*(i+1)))
	}
	if err := db.PlaceFoldRules("T1", []string{"cccccccc", "aaaaaaaa", "bbbbbbbb"}); err != nil {
		t.Fatal(err)
	}
	put(db, "T1", "dddddddd", 50) // made now, whatever its time says
	put(db, "T1", "aaaaaaaa", 100)
	db.Close()

	db, err = New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if got := rulesOf(t, db, "T1"); got != "cccccccc aaaaaaaa bbbbbbbb dddddddd" {
		t.Errorf("after a restart T1 reads %q, want his order and the new rule last", got)
	}
	if got := rulesOf(t, db, "T2"); got != "aaaaaaaa bbbbbbbb cccccccc" {
		t.Errorf("T2 reads %q, want the order made: T1's order is not its own", got)
	}
	if err := db.DeleteFoldRule("T1", "cccccccc"); err != nil {
		t.Fatal(err)
	}
	put(db, "T1", "cccccccc", 300)
	if got := rulesOf(t, db, "T1"); got != "aaaaaaaa bbbbbbbb dddddddd cccccccc" {
		t.Errorf("a rule removed and written again: T1 reads %q, want it after those that have a place, by the time made", got)
	}
	// A place given to a rule that is not there is no row.
	if err := db.PlaceFoldRules("T1", []string{"eeeeeeee", "bbbbbbbb"}); err != nil {
		t.Fatal(err)
	}
	if got, _ := db.FoldRules("T1"); len(got) != 4 {
		t.Errorf("a place for a rule that is not there: T1 has %q, want its four rules", got)
	}
}

// Two slks on one cache (the app and a pane): the order one writes is
// the order the other reads, and a rule the other makes meanwhile is
// last for both.
func TestFoldRules_TwoSlksReadOneOrder(t *testing.T) {
	dsn := filepath.Join(t.TempDir(), "cache.db")
	one, err := New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer one.Close()
	two, err := New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer two.Close()
	for i, id := range []string{"aaaaaaaa", "bbbbbbbb", "cccccccc"} {
		if _, err := one.PutFoldRule("T1", id, int64(100*(i+1)), id, 100); err != nil {
			t.Fatal(err)
		}
	}
	if err := one.PlaceFoldRules("T1", []string{"bbbbbbbb", "cccccccc", "aaaaaaaa"}); err != nil {
		t.Fatal(err)
	}
	if got := rulesOf(t, two, "T1"); got != "bbbbbbbb cccccccc aaaaaaaa" {
		t.Errorf("the other slk reads %q, want the order the first wrote", got)
	}
	if _, err := two.PutFoldRule("T1", "dddddddd", 400, "dddddddd", 100); err != nil {
		t.Fatal(err)
	}
	// The first places the rules it read before the other's came.
	if err := one.PlaceFoldRules("T1", []string{"aaaaaaaa", "bbbbbbbb", "cccccccc"}); err != nil {
		t.Fatal(err)
	}
	for name, db := range map[string]*DB{"the first": one, "the other": two} {
		if got := rulesOf(t, db, "T1"); got != "aaaaaaaa bbbbbbbb cccccccc dddddddd" {
			t.Errorf("%s reads %q, want the order written and the rule made meanwhile last", name, got)
		}
	}
}

// Two slks that move rules at once: the second places the rules it read
// before the first made a rule and placed it. No two rules then have one
// place: the rule the second did not name has none, and reads last, in
// the other workspace nothing changes.
func TestFoldRules_TwoSlksMovingAtOnceLeaveNoTwoRulesInOnePlace(t *testing.T) {
	dsn := filepath.Join(t.TempDir(), "cache.db")
	one, err := New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer one.Close()
	two, err := New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer two.Close()
	for i, id := range []string{"aaaaaaaa", "bbbbbbbb", "cccccccc"} {
		if _, err := one.PutFoldRule("T1", id, int64(100*(i+1)), id, 100); err != nil {
			t.Fatal(err)
		}
	}
	for i, id := range []string{"eeeeeeee", "ffffffff"} {
		if _, err := one.PutFoldRule("T2", id, int64(100*(i+1)), id, 100); err != nil {
			t.Fatal(err)
		}
	}
	if err := one.PlaceFoldRules("T2", []string{"ffffffff", "eeeeeeee"}); err != nil {
		t.Fatal(err)
	}
	// The first makes a rule and puts it first.
	if _, err := one.PutFoldRule("T1", "dddddddd", 400, "dddddddd", 100); err != nil {
		t.Fatal(err)
	}
	if err := one.PlaceFoldRules("T1", []string{"dddddddd", "aaaaaaaa", "bbbbbbbb", "cccccccc"}); err != nil {
		t.Fatal(err)
	}
	// The second read the rules before that, and puts the third first.
	if err := two.PlaceFoldRules("T1", []string{"cccccccc", "aaaaaaaa", "bbbbbbbb"}); err != nil {
		t.Fatal(err)
	}
	for name, db := range map[string]*DB{"the first": one, "the other": two} {
		if got := rulesOf(t, db, "T1"); got != "cccccccc aaaaaaaa bbbbbbbb dddddddd" {
			t.Errorf("%s reads %q, want the order the second wrote and the rule it did not name last", name, got)
		}
		if got := rulesOf(t, db, "T2"); got != "ffffffff eeeeeeee" {
			t.Errorf("%s reads %q in the other workspace, want its order as it was", name, got)
		}
	}
	var shared int
	if err := one.conn.QueryRow(`SELECT COUNT(*) FROM (SELECT place FROM fold_rules WHERE place != 0 GROUP BY workspace_id, place HAVING COUNT(*) > 1)`).Scan(&shared); err != nil {
		t.Fatal(err)
	}
	if shared != 0 {
		t.Errorf("%d places are held by two rules, want none", shared)
	}
}
