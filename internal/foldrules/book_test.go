package foldrules

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"
)

// memRows keeps rows as the cache's table does: by workspace and id,
// read back oldest first.
type memRows struct {
	rows   map[string]map[string]memRow
	writes int
	fail   error
}

type memRow struct {
	created int64
	rule    string
}

func (m *memRows) FoldRules(ws string) ([]string, error) {
	if m.fail != nil {
		return nil, m.fail
	}
	ids := make([]string, 0, len(m.rows[ws]))
	for id := range m.rows[ws] {
		ids = append(ids, id)
	}
	slices.SortFunc(ids, func(a, b string) int {
		if d := m.rows[ws][a].created - m.rows[ws][b].created; d != 0 {
			return int(d)
		}
		return strings.Compare(a, b)
	})
	out := make([]string, len(ids))
	for i, id := range ids {
		out[i] = m.rows[ws][id].rule
	}
	return out, nil
}

func (m *memRows) PutFoldRule(ws, id string, created int64, rule string, most int) (bool, error) {
	if m.fail != nil {
		return false, m.fail
	}
	if m.rows == nil {
		m.rows = map[string]map[string]memRow{}
	}
	if m.rows[ws] == nil {
		m.rows[ws] = map[string]memRow{}
	}
	if _, there := m.rows[ws][id]; !there && len(m.rows[ws]) >= most {
		return false, nil
	}
	m.rows[ws][id] = memRow{created, rule}
	m.writes++
	return true, nil
}

func (m *memRows) DeleteFoldRule(ws, id string) error {
	if m.fail != nil {
		return m.fail
	}
	delete(m.rows[ws], id)
	m.writes++
	return nil
}

// testBook is a book whose ids count up and whose clock moves a second
// a rule.
func testBook() (*Book, *memRows) {
	rows := &memRows{}
	b := NewBook(rows)
	n := 0
	b.NewID = func() string { n++; return fmt.Sprintf("%08x", n) }
	at := time.UnixMilli(1765400000000)
	b.Now = func() time.Time { at = at.Add(time.Second); return at }
	return b, rows
}

func names(rules []Rule) string {
	var out []string
	for _, r := range rules {
		out = append(out, r.Name)
	}
	return strings.Join(out, ", ")
}

func TestBook_ANewRuleGetsItsIdAndItsPlace(t *testing.T) {
	b, _ := testBook()
	made, err := b.Save("T1", review())
	if err != nil || made.Was != nil || made.Is.ID != "00000001" || made.Is.Created == 0 {
		t.Fatalf("the first save answered %+v (err %v), want a new rule with an id and a time", made, err)
	}
	deploys := Rule{Name: "Deploy notices", On: true, Where: WhereEverywhere, SenderIs: "Deploy notices", Show: ShowStart}
	if _, err := b.Save("T1", deploys); err != nil {
		t.Fatal(err)
	}
	if _, err := b.Save("T2", deploys); err != nil {
		t.Fatal(err)
	}
	got, err := b.Rules("T1")
	if err != nil || names(got) != "Review updates, Deploy notices" {
		t.Errorf("T1 has %q (err %v), want the two in the order made", names(got), err)
	}
	if got, _ := b.Rules("T2"); names(got) != "Deploy notices" {
		t.Errorf("T2 has %q, want its one rule", names(got))
	}
	if got, _ := b.Rules("T3"); len(got) != 0 {
		t.Errorf("a workspace with no rule has %q", names(got))
	}
}

func TestBook_AChangedRuleKeepsItsPlaceAndAnswersWhatItWas(t *testing.T) {
	b, _ := testBook()
	first, _ := b.Save("T1", review())
	b.Save("T1", Rule{Name: "Deploy notices", On: true, Where: WhereEverywhere, FromApp: true})
	edit := *first.Is
	edit.Name, edit.Created = "Reviews", 1 // the time it was made is slk's to say
	changed, err := b.Save("T1", edit)
	if err != nil || changed.Was == nil || changed.Was.Name != "Review updates" || changed.Is.Name != "Reviews" || changed.Is.Created != first.Is.Created {
		t.Fatalf("the change answered %+v (err %v), want what it was and what it is, made when it was", changed, err)
	}
	if got, _ := b.Rules("T1"); names(got) != "Reviews, Deploy notices" {
		t.Errorf("the rules are %q, want the changed one in its place", names(got))
	}
}

// Undo of a Remove saves the rule as Remove answered it: it has its id
// again and its place in the list.
func TestBook_ARemovedRuleIsPutBackWhereItWas(t *testing.T) {
	b, _ := testBook()
	first, _ := b.Save("T1", review())
	b.Save("T1", Rule{Name: "Deploy notices", On: true, Where: WhereEverywhere, FromApp: true})
	removed, err := b.Remove("T1", first.Is.ID)
	if err != nil || removed.Is != nil || *removed.Was != *first.Is {
		t.Fatalf("remove answered %+v (err %v), want the rule as it was", removed, err)
	}
	if got, _ := b.Rules("T1"); names(got) != "Deploy notices" {
		t.Fatalf("after the remove the rules are %q", names(got))
	}
	back, err := b.Save("T1", *removed.Was)
	if err != nil || back.Was != nil || *back.Is != *first.Is {
		t.Fatalf("putting it back answered %+v (err %v), want the same rule", back, err)
	}
	if got, _ := b.Rules("T1"); names(got) != "Review updates, Deploy notices" {
		t.Errorf("put back, the rules are %q, want it first again", names(got))
	}
	if _, err := b.Remove("T1", "0000dead"); err == nil {
		t.Error("removing a rule that is not there was taken")
	}
}

func TestBook_SetOnWritesOnlyAChange(t *testing.T) {
	b, rows := testBook()
	made, _ := b.Save("T1", review())
	writes := rows.writes
	same, err := b.SetOn("T1", made.Is.ID, true)
	if err != nil || !same.Was.On || !same.Is.On || rows.writes != writes {
		t.Errorf("turning on a rule that is on answered %+v (err %v) with %d writes, want it as it is and none", same, err, rows.writes-writes)
	}
	off, err := b.SetOn("T1", made.Is.ID, false)
	if err != nil || !off.Was.On || off.Is.On {
		t.Fatalf("turning it off answered %+v (err %v)", off, err)
	}
	if got, _ := b.Rules("T1"); len(got) != 1 || got[0].On {
		t.Errorf("the rule is kept as %+v, want it off", got)
	}
	var refusal *Refusal
	if _, err := b.SetOn("T1", "0000dead", false); !errors.As(err, &refusal) {
		t.Errorf("a rule that is not there: %v, want a refusal", err)
	}
	if _, err := b.SetOn("T2", made.Is.ID, false); !errors.As(err, &refusal) {
		t.Errorf("another workspace's rule: %v, want a refusal", err)
	}
}

func TestBook_RefusesWhatCheckedRefusesAndWritesNothing(t *testing.T) {
	b, rows := testBook()
	bad := review()
	bad.TextMatches = "("
	var refusal *Refusal
	if _, err := b.Save("T1", bad); !errors.As(err, &refusal) || rows.writes != 0 {
		t.Errorf("a rule Checked refuses: err %v and %d writes, want a refusal and none", err, rows.writes)
	}
	if _, err := b.Save("", review()); !errors.As(err, &refusal) || rows.writes != 0 {
		t.Errorf("a rule for no workspace: err %v and %d writes, want a refusal and none", err, rows.writes)
	}
}

func TestBook_KeepsAtMostMaxRulesAWorkspace(t *testing.T) {
	b, _ := testBook()
	for i := 0; i < MaxRules; i++ {
		if _, err := b.Save("T1", review()); err != nil {
			t.Fatalf("rule %d: %v", i+1, err)
		}
	}
	var refusal *Refusal
	if _, err := b.Save("T1", review()); !errors.As(err, &refusal) {
		t.Errorf("rule %d: %v, want a refusal", MaxRules+1, err)
	}
	rules, _ := b.Rules("T1")
	edit := rules[3]
	edit.Name = "Changed"
	if _, err := b.Save("T1", edit); err != nil {
		t.Errorf("changing a rule of a full workspace: %v", err)
	}
	if _, err := b.Save("T2", review()); err != nil {
		t.Errorf("another workspace's first rule: %v", err)
	}
}

// lateRows is rows read a moment before another slk's write: the read
// answers without the newest row, and the write meets all of them.
type lateRows struct{ *memRows }

func (l lateRows) FoldRules(ws string) ([]string, error) {
	rows, err := l.memRows.FoldRules(ws)
	if len(rows) > 0 {
		rows = rows[:len(rows)-1]
	}
	return rows, err
}

// The limit holds when another slk took the last place between this
// one's read and its write: the rows refuse the write, not the list
// read before it.
func TestBook_TheLimitHoldsAgainstAWriteItDidNotRead(t *testing.T) {
	b, rows := testBook()
	for i := 0; i < MaxRules; i++ {
		if _, err := b.Save("T1", review()); err != nil {
			t.Fatalf("rule %d: %v", i+1, err)
		}
	}
	late := NewBook(lateRows{rows})
	late.NewID = func() string { return "0000cafe" }
	var refusal *Refusal
	if _, err := late.Save("T1", review()); !errors.As(err, &refusal) || !strings.Contains(refusal.Why, "Remove one first") {
		t.Errorf("a rule past the limit, read one short: %v, want it refused as one too many", err)
	}
	if got := len(rows.rows["T1"]); got != MaxRules {
		t.Errorf("the workspace has %d rows, want %d", got, MaxRules)
	}
}

// A row that is no rule slk takes (a newer slk's, a damaged one) is left
// out and the others are read.
func TestBook_ARowThatIsNoRuleIsLeftOut(t *testing.T) {
	b, rows := testBook()
	b.Save("T1", review())
	rows.PutFoldRule("T1", "0000beef", 1, `{"id":"0000beef","name":"From a newer slk","on":true,"where":"everywhere","from_app":true,"show":"start","sound":"chime"}`, MaxRules)
	rows.PutFoldRule("T1", "0000feed", 2, `not json`, MaxRules)
	rows.PutFoldRule("T1", "0000f00d", 3, `{"name":"No id","on":true,"where":"everywhere","from_app":true,"show":"start"}`, MaxRules)
	if got, err := b.Rules("T1"); err != nil || names(got) != "Review updates" {
		t.Errorf("the rules are %q (err %v), want only the one slk takes", names(got), err)
	}
}

func TestBook_AStoreThatDoesNotAnswerIsAnError(t *testing.T) {
	b, rows := testBook()
	made, _ := b.Save("T1", review())
	rows.fail = errors.New("database is locked")
	var refusal *Refusal
	for name, err := range map[string]error{
		"rules":  func() error { _, err := b.Rules("T1"); return err }(),
		"save":   func() error { _, err := b.Save("T1", review()); return err }(),
		"set on": func() error { _, err := b.SetOn("T1", made.Is.ID, false); return err }(),
		"remove": func() error { _, err := b.Remove("T1", made.Is.ID); return err }(),
	} {
		if err == nil || errors.As(err, &refusal) {
			t.Errorf("%s: %v, want the store's error, which is no refusal of the rule", name, err)
		}
	}
}

// Two rules made in the same millisecond are listed in the order they
// were made, whatever their ids: a new rule's time is after the time of
// every rule kept.
func TestBook_RulesMadeInOneMillisecondKeepTheOrderMade(t *testing.T) {
	rows := &memRows{}
	b := NewBook(rows)
	at := time.UnixMilli(1765400000000)
	b.Now = func() time.Time { return at }
	ids := []string{"ffffffff", "00000000", "88888888"}
	b.NewID = func() string { id := ids[0]; ids = ids[1:]; return id }
	for _, name := range []string{"First", "Second", "Third"} {
		if _, err := b.Save("T1", Rule{Name: name, On: true, Where: WhereEverywhere, FromApp: true}); err != nil {
			t.Fatal(err)
		}
	}
	rules, err := b.Rules("T1")
	if err != nil || len(rules) != 3 || rules[0].Name != "First" || rules[1].Name != "Second" || rules[2].Name != "Third" {
		t.Errorf("the rules are listed %+v, %v; want First, Second, Third", rules, err)
	}
	// A clock that went back does not put a new rule before an old one.
	at = at.Add(-time.Hour)
	ids = []string{"11111111"}
	if _, err := b.Save("T1", Rule{Name: "Fourth", On: true, Where: WhereEverywhere, FromApp: true}); err != nil {
		t.Fatal(err)
	}
	if rules, _ := b.Rules("T1"); len(rules) != 4 || rules[3].Name != "Fourth" {
		t.Errorf("after the clock went back the rules are listed %+v; want Fourth last", rules)
	}
}
