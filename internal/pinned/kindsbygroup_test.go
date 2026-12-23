package pinned

import (
	"go/ast"
	"go/parser"
	"go/token"
	"slices"
	"testing"
)

// kindsByGroup is every kind of word a row may show in each group: the
// row's word (WordOf) says why the thread is where GroupOf put it, so a
// pair outside this table is a row whose word and place disagree.
var kindsByGroup = map[Group][]Kind{
	Needs:   {KindHalted, KindSessionWaits, KindAgentWaits, KindMentioned, KindChecking, KindPending},
	List:    {KindNew, KindDone, KindWoke, KindTime, KindChecking, KindPending},
	Working: {KindWorking, KindChecking, KindPending},
	Snoozed: {KindSnoozed},
	Settled: {KindSettled},
}

// kindsNoRowShows are the kinds WordOf never gives a pinned row: the
// sentence's word for a thread that is not pinned, and the session's own
// words, which SessionWord gives its chip.
var kindsNoRowShows = []Kind{KindNotPinned, KindCatchingUp, KindFollowing, KindReading, KindSessionWorking, KindStopped, KindConnecting}

func TestEveryRowsWordIsOneItsGroupAllows(t *testing.T) {
	got := map[Group]map[Kind]bool{}
	everyState(func(th Thread) {
		if th.PinnedAt.IsZero() {
			return
		}
		g, k := GroupOf(th, now), WordOf(th, now).Kind
		if got[g] == nil {
			got[g] = map[Kind]bool{}
		}
		got[g][k] = true
	})
	for g, kinds := range got {
		for k := range kinds {
			if !slices.Contains(kindsByGroup[g], k) {
				t.Errorf("a row in group %d shows a %q word, which kindsByGroup does not allow there: fix GroupOf (order.go) or WordOf (words.go) so the two agree, or add the pair to kindsByGroup (kindsbygroup_test.go) if a row there may say that", g, k)
			}
		}
	}
	for g, kinds := range kindsByGroup {
		for _, k := range kinds {
			if !got[g][k] {
				t.Errorf("kindsByGroup allows a %q word in group %d, and no state gives one: take the pair out", k, g)
			}
		}
	}
}

// Every Group and every Kind the package declares is in the tables above,
// so a new one fails here until it says where it may show.
func TestKindsByGroupNamesEveryGroupAndKind(t *testing.T) {
	groups, kinds := map[string]bool{}, map[string]bool{}
	for g, ks := range kindsByGroup {
		groups[groupNames[g]] = true
		for _, k := range ks {
			kinds[string(k)] = true
		}
	}
	for _, k := range kindsNoRowShows {
		if kinds[string(k)] {
			t.Errorf("%q is in kindsByGroup and in kindsNoRowShows", k)
		}
		kinds[string(k)] = true
	}
	declared := constsOf(t, "pinned.go")
	for _, name := range declared["Group"] {
		if !groups[name] {
			t.Errorf("Group %s has no row in kindsByGroup (kindsbygroup_test.go): say which kinds of word a row in it may show", name)
		}
	}
	for _, value := range declared["Kind"] {
		if !kinds[value] {
			t.Errorf("Kind %q is in neither kindsByGroup nor kindsNoRowShows (kindsbygroup_test.go): say which groups' rows may show it", value)
		}
	}
}

var groupNames = map[Group]string{Needs: "Needs", List: "List", Working: "Working", Snoozed: "Snoozed", Settled: "Settled"}

// constsOf lists the constants file declares, by type: a string constant
// by its value, any other by its name.
func constsOf(t *testing.T, file string) map[string][]string {
	t.Helper()
	f, err := parser.ParseFile(token.NewFileSet(), file, nil, 0)
	if err != nil {
		t.Fatal(err)
	}
	out := map[string][]string{}
	for _, d := range f.Decls {
		gd, ok := d.(*ast.GenDecl)
		if !ok || gd.Tok != token.CONST {
			continue
		}
		typ := ""
		for _, spec := range gd.Specs {
			vs := spec.(*ast.ValueSpec)
			if id, ok := vs.Type.(*ast.Ident); ok {
				typ = id.Name
			}
			for i, name := range vs.Names {
				if i < len(vs.Values) {
					if lit, ok := vs.Values[i].(*ast.BasicLit); ok && lit.Kind == token.STRING {
						out[typ] = append(out[typ], lit.Value[1:len(lit.Value)-1])
						continue
					}
				}
				out[typ] = append(out[typ], name.Name)
			}
		}
	}
	return out
}
