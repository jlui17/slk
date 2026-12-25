package cache

import (
	"path/filepath"
	"slices"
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
