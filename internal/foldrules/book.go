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
// needs: what was made is removed, and what was changed or removed is
// saved again as it was.
type Change struct {
	Was, Is *Rule
}

// Rules is the workspace's rules, the oldest first.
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

// Save keeps r, once checked (Check). A rule with no id is new: it gets one, and
// the time it was made, which is its place in the list: last (madeNow).
// A rule with the id of one that is kept takes its place, and keeps its
// place in the list. A rule with an id that is not kept is put back as
// it was (the Undo of a Remove), with the Created it carries. A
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
// so the list keeps the order the rules were made in.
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

// Remove forgets the rule named id, and answers it as it was.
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
	return Change{Was: &rules[at]}, nil
}
