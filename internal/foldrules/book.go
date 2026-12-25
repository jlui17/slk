package foldrules

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"time"
)

// Rows is where the rules are kept: the cache database (internal/cache,
// foldrules_fork.go), each rule as JSON under its workspace and id.
type Rows interface {
	FoldRules(workspaceID string) ([]string, error)
	// PutFoldRule keeps a new row only while the workspace has fewer
	// than most, and says whether it kept it; a row of an id that is
	// there is replaced whatever the count. The limit is the rows' to
	// hold, in one step with the write: several slks share them.
	PutFoldRule(workspaceID, id string, createdAt int64, rule string, most int) (kept bool, err error)
	DeleteFoldRule(workspaceID, id string) error
	// PlaceFoldRules gives the rules named ids their places, in ids'
	// order, and every other rule of the workspace none, in one step.
	// FoldRules then reads the named ones in that order, and after them
	// the rules with no place, the oldest first: a new rule has none.
	PlaceFoldRules(workspaceID string, ids []string) error
}

// Book is a workspace's rules as slk keeps them. Every write is checked
// (Rule.Checked) before it reaches the rows, and every rule read back is
// checked again: a row that is no rule slk takes is left out, not
// obeyed. It keeps no copy, so what it answers is what the rows hold.
type Book struct {
	rows Rows
	// Now is the clock a new rule's Created is read from, and NewID
	// makes its id: eight hex digits. Tests set both.
	Now   func() time.Time
	NewID func() string
}

// NewBook is the rules kept in rows.
func NewBook(rows Rows) *Book {
	return &Book{rows: rows, Now: time.Now, NewID: randomID}
}

func randomID() string {
	var b [4]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

// Change is what a write did: the rule as it was (nil for one that was
// not there) and as it is (nil for one that is gone). It is all an Undo
// needs: what was made is removed, what was changed or removed is saved
// again as it was, and what left its place goes back to it.
type Change struct {
	Was, Is *Rule
	// Moved says the write took the rule to another place among the
	// workspace's rules and changed nothing in it (Move).
	Moved bool
	// Before is the rule Was stood right before, by its id, "" when it
	// was the last: where a rule that left its place (Remove, Move) goes
	// back to.
	Before string
}

// Rules is the workspace's rules in the reader's order: the order he
// gave them (Move), and a rule he has not placed after those, the oldest
// first. So with no move it is the order the rules were made in. It is
// the order rules are matched in: of two that match a message, the
// first names its fold (Set.Match).
func (b *Book) Rules(workspaceID string) ([]Rule, error) {
	rows, err := b.rows.FoldRules(workspaceID)
	if err != nil {
		return nil, err
	}
	var out []Rule
	for _, row := range rows {
		if r, err := Decode([]byte(row)); err == nil && r.ID != "" {
			out = append(out, r)
		}
	}
	return out, nil
}

// find is the workspace's rules and where the one named id is among
// them, -1 for none.
func (b *Book) find(workspaceID, id string) ([]Rule, int, error) {
	rules, err := b.Rules(workspaceID)
	if err != nil {
		return nil, -1, err
	}
	for i, r := range rules {
		if r.ID == id {
			return rules, i, nil
		}
	}
	return rules, -1, nil
}

func (b *Book) put(workspaceID string, r Rule) error {
	data, err := json.Marshal(r)
	if err != nil {
		return err
	}
	kept, err := b.rows.PutFoldRule(workspaceID, r.ID, r.Created, string(data), MaxRules)
	if err == nil && !kept {
		return tooManyRules()
	}
	return err
}

func tooManyRules() *Refusal {
	return refuse("", "This workspace has %d rules, the most slk keeps. Remove one first.", MaxRules)
}

// Check is why Save would refuse r, by the rules that are kept now; nil
// when it would not. It writes nothing: the dialog and a dry run ask it,
// so a refusal is said before the save. A read that fails is an error
// that is no Refusal.
func (b *Book) Check(workspaceID string, r Rule) error {
	_, _, _, err := b.check(workspaceID, r)
	return err
}

// check is Check, with r checked, the rules it read, and where r's is
// among them, -1 for none.
func (b *Book) check(workspaceID string, r Rule) (Rule, []Rule, int, error) {
	r, err := r.Checked()
	if err != nil {
		return Rule{}, nil, -1, err
	}
	if workspaceID == "" {
		return Rule{}, nil, -1, refuse("", "slk shows no workspace to keep the rule for.")
	}
	rules, at, err := b.find(workspaceID, r.ID)
	if err != nil {
		return Rule{}, nil, -1, err
	}
	if at < 0 && len(rules) >= MaxRules {
		return Rule{}, nil, -1, tooManyRules()
	}
	if refusal := roomFor(r, rules, at); refusal != nil {
		return Rule{}, nil, -1, refusal
	}
	return r, rules, at, nil
}

// Save keeps r, once checked (Check). A rule with no id is new: it gets
// one, and the time it was made (madeNow), and is last in the list. A
// rule with the id of one that is kept takes its place, and keeps its
// place in the list. A rule with an id that is not kept is put back as
// it was, with the Created it carries; it has no place, so Undo then
// puts it where it stood. A
// workspace has at most MaxRules, which the rows hold as they write
// (Rows.PutFoldRule): the rules read here may be older than the write.
func (b *Book) Save(workspaceID string, r Rule) (Change, error) {
	r, rules, at, err := b.check(workspaceID, r)
	if err != nil {
		return Change{}, err
	}
	var change Change
	switch {
	case at >= 0:
		was := rules[at]
		change.Was, r.Created = &was, was.Created
	case r.ID == "":
		r.ID, r.Created = b.newID(rules), b.madeNow(rules)
	case r.Created == 0:
		r.Created = b.madeNow(rules)
	}
	if err := b.put(workspaceID, r); err != nil {
		return Change{}, err
	}
	change.Is = &r
	return change, nil
}

// madeNow is the time a rule made now gets: the clock's, or the
// millisecond after the newest of rules when the clock is not past it,
// so the rules with no place keep the order they were made in.
func (b *Book) madeNow(rules []Rule) int64 {
	now := b.Now().UnixMilli()
	for _, r := range rules {
		now = max(now, r.Created+1)
	}
	return now
}

// newID is an id none of rules has.
func (b *Book) newID(rules []Rule) string {
	for {
		id := b.NewID()
		taken := false
		for _, r := range rules {
			taken = taken || r.ID == id
		}
		if !taken {
			return id
		}
	}
}

func noSuchRule(id string) *Refusal {
	return refuse("id", "slk keeps no rule with the id %q here.", id)
}

// SetOn turns the rule named id on or off. One that is so already is
// answered as it is, unwritten.
func (b *Book) SetOn(workspaceID, id string, on bool) (Change, error) {
	rules, at, err := b.find(workspaceID, id)
	if err != nil {
		return Change{}, err
	}
	if at < 0 {
		return Change{}, noSuchRule(id)
	}
	was, is := rules[at], rules[at]
	if is.On = on; is != was {
		if err := b.put(workspaceID, is); err != nil {
			return Change{}, err
		}
	}
	return Change{Was: &was, Is: &is}, nil
}

// Remove forgets the rule named id, and answers it as it was and where
// it stood.
func (b *Book) Remove(workspaceID, id string) (Change, error) {
	rules, at, err := b.find(workspaceID, id)
	if err != nil {
		return Change{}, err
	}
	if at < 0 {
		return Change{}, noSuchRule(id)
	}
	if err := b.rows.DeleteFoldRule(workspaceID, id); err != nil {
		return Change{}, err
	}
	return Change{Was: &rules[at], Before: idAfter(rules, at)}, nil
}

// idAfter is the id of the rule after rules[at], "" for the last.
func idAfter(rules []Rule, at int) string {
	if at+1 < len(rules) {
		return rules[at+1].ID
	}
	return ""
}

// Move puts the rule named id right before the rule named before, or
// last with before "", and answers where it stood. The others keep
// their order. A move that leaves the rule where it is writes nothing
// and answers Moved false. It is refused for a rule that is not kept,
// and for a place before one that is not.
func (b *Book) Move(workspaceID, id, before string) (Change, error) {
	rules, at, err := b.find(workspaceID, id)
	if err != nil {
		return Change{}, err
	}
	if at < 0 {
		return Change{}, noSuchRule(id)
	}
	rule := rules[at]
	change := Change{Was: &rule, Is: &rule, Before: idAfter(rules, at)}
	if before == id || before == change.Before {
		return change, nil
	}
	ids := make([]string, 0, len(rules))
	placed := before == ""
	for _, r := range rules {
		if r.ID == before {
			ids, placed = append(ids, id), true
		}
		if r.ID != id {
			ids = append(ids, r.ID)
		}
	}
	if !placed {
		return Change{}, refuse("", "The rule to put it before is gone, so nothing was moved.")
	}
	if before == "" {
		ids = append(ids, id)
	}
	if err := b.rows.PlaceFoldRules(workspaceID, ids); err != nil {
		return Change{}, err
	}
	change.Moved = true
	return change, nil
}

// Undo takes c back: a rule it made is removed, one it changed or
// turned is kept again as it was, one it moved goes back before the rule
// it stood before, and one it removed is kept again and put there. A
// rule that stood before one that is gone since is put last. A removed
// rule that is kept again and cannot be put there is a refusal that says
// so. Its caller lets no other write come between c and its Undo.
func (b *Book) Undo(workspaceID string, c Change) error {
	if c.Was == nil {
		_, err := b.Remove(workspaceID, c.Is.ID)
		return err
	}
	if !c.Moved {
		if _, err := b.Save(workspaceID, *c.Was); err != nil {
			return err
		}
		if c.Is != nil {
			return nil
		}
	}
	before := c.Before
	_, at, err := b.find(workspaceID, before)
	if err == nil {
		if at < 0 {
			before = ""
		}
		_, err = b.Move(workspaceID, c.Was.ID, before)
	}
	if err != nil && !c.Moved {
		// The rule is kept again and only its place was not written: a
		// plain failure would say nothing changed.
		return refuse("", "The rule is back, but not where it stood: slk could not save its place.")
	}
	return err
}
