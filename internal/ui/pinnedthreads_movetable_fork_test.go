package ui

import (
	"errors"
	"go/ast"
	"go/parser"
	"go/token"
	"reflect"
	"slices"
	"strconv"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// pinnedMoveOwns is the fields of a pin's record each move may change; a
// move changes no other. Pin and unpin make and drop the record itself
// (movePinned), and a place is a drop's, which writes the group and the
// place itself (placePinnedThread), so pinnedMoved refuses all three.
var pinnedMoveOwns = map[pinned.Move][]string{
	pinned.MoveSettle:   {"SettledAt", "AutoSettled", "SnoozeUntil", "UntilWoken"},
	pinned.MoveUnsettle: {"SettledAt", "AutoSettled", "UnsettledAt"},
	pinned.MoveSnooze:   {"SnoozeUntil", "UntilWoken", "WokeAt", "SettledAt", "AutoSettled"},
	pinned.MoveWake:     {"SnoozeUntil", "UntilWoken", "WokeAt"},
	pinned.MovePin:      nil,
	pinned.MoveUnpin:    nil,
	pinned.MovePlace:    nil,
	// An unpin in place drops the record as an unpin does, and a close
	// is of a thread that has none (unpinnedthreads_fork.go).
	pinned.MoveUnpinInPlace: nil,
	pinned.MoveClose:        nil,
}

// pinnedMoved over every way a pin is parked, every move and every snooze
// choice: a move is refused exactly when the table below says, a refused
// move changes nothing, a move changes only the fields it owns, and no
// move leaves a pin both snoozed and settled.
func TestPinnedMoved_EveryParkMoveAndChoice(t *testing.T) {
	now := time.Date(2026, 12, 9, 10, 2, 0, 0, time.UTC)
	before := now.Add(-time.Hour)
	base := pinned.Pin{
		Key:      pinned.Key{Team: "T1", Channel: "C1", Thread: "1.2"},
		PinnedAt: before, UnsettledAt: before, VerdictKey: "k", VerdictState: pinned.AgentIdle,
		AutoTitle: "auto", TypedTitle: "typed", ThreadGroup: 3, PlaceAt: before, FirstPrompt: "first",
	}
	parkFields := []string{"SettledAt", "AutoSettled", "SnoozeUntil", "UntilWoken", "WokeAt"}
	fields := reflect.TypeOf(base)
	for i := 0; i < fields.NumField(); i++ {
		if name := fields.Field(i).Name; reflect.ValueOf(base).Field(i).IsZero() && !slices.Contains(parkFields, name) {
			t.Fatalf("pinned.Pin has a field %s this table gives no value: give base one, so a move that clears it is seen", name)
		}
	}
	parks := map[string]func(*pinned.Pin){
		"plain":               func(*pinned.Pin) {},
		"woke":                func(p *pinned.Pin) { p.WokeAt = before },
		"snoozed until":       func(p *pinned.Pin) { p.SnoozeUntil = now.Add(time.Hour) },
		"snoozed, ran out":    func(p *pinned.Pin) { p.SnoozeUntil = before },
		"until woken":         func(p *pinned.Pin) { p.UntilWoken = true },
		"settled":             func(p *pinned.Pin) { p.SettledAt = before },
		"settled by slk":      func(p *pinned.Pin) { p.SettledAt, p.AutoSettled = before, true },
		"settled and snoozed": func(p *pinned.Pin) { p.SettledAt, p.SnoozeUntil = before, now.Add(time.Hour) },
	}
	declared := pinnedConsts(t)
	moves := append([]string{"bogus"}, declared["Move"]...)
	choices := append([]string{"", "bogus"}, declared["SnoozeChoice"]...)
	for _, m := range declared["Move"] {
		if _, ok := pinnedMoveOwns[pinned.Move(m)]; !ok {
			t.Errorf("pinned.Move %q has no row in pinnedMoveOwns (pinnedthreads_movetable_fork_test.go): say which fields of a pin it may change", m)
		}
	}
	snoozed := func(p pinned.Pin) bool { return p.UntilWoken || !p.SnoozeUntil.IsZero() }
	settled := func(p pinned.Pin) bool { return !p.SettledAt.IsZero() }

	for parkName, park := range parks {
		for _, moveName := range moves {
			for _, choiceName := range choices {
				pin := base
				park(&pin)
				m, choice := pinned.Move(moveName), pinned.SnoozeChoice(choiceName)
				got, err := pinnedMoved(pin, m, choice, now)
				where := parkName + ", " + moveName + " " + strconv.Quote(choiceName)

				var want error
				switch m {
				case pinned.MoveSettle:
					if settled(pin) && !snoozed(pin) {
						want = errPinnedSettled
					}
				case pinned.MoveUnsettle:
					if !settled(pin) {
						want = errPinnedNotSettled
					}
				case pinned.MoveSnooze:
					if !slices.Contains(declared["SnoozeChoice"], choiceName) {
						want = errPinnedSnoozeWhen
					}
				case pinned.MoveWake:
					if !snoozed(pin) {
						want = errPinnedNotSnoozed
					}
				default:
					want = errPinnedMoveUnknown
				}
				if !errors.Is(err, want) {
					t.Errorf("%s: error %v, want %v", where, err, want)
					continue
				}
				if err != nil {
					if got != pin {
						t.Errorf("%s: refused, and the pin changed: %+v", where, got)
					}
					continue
				}
				for i := 0; i < fields.NumField(); i++ {
					name := fields.Field(i).Name
					if slices.Contains(pinnedMoveOwns[m], name) {
						continue
					}
					if !reflect.DeepEqual(reflect.ValueOf(got).Field(i).Interface(), reflect.ValueOf(pin).Field(i).Interface()) {
						t.Errorf("%s: changed %s, which pinnedMoveOwns does not give that move", where, name)
					}
				}
				if snoozed(got) && settled(got) {
					t.Errorf("%s: left the pin both snoozed and settled: %+v", where, got)
				}
				ok := true
				switch m {
				case pinned.MoveSettle:
					ok = got.SettledAt.Equal(now) && !got.AutoSettled && !snoozed(got)
				case pinned.MoveUnsettle:
					ok = !settled(got) && !got.AutoSettled && got.UnsettledAt.Equal(now)
				case pinned.MoveSnooze:
					until, woken := pinned.SnoozeUntil(choice, now)
					ok = got.SnoozeUntil.Equal(until) && got.UntilWoken == woken && got.WokeAt.IsZero() && !settled(got)
				case pinned.MoveWake:
					ok = !snoozed(got) && got.WokeAt.Equal(now)
				}
				if !ok {
					t.Errorf("%s: the pin after it is %+v", where, got)
				}
			}
		}
	}
}

// pinnedConsts lists internal/pinned's string constants by type, as the
// values the source declares.
func pinnedConsts(t *testing.T) map[string][]string {
	t.Helper()
	f, err := parser.ParseFile(token.NewFileSet(), "../pinned/pinned.go", nil, 0)
	if err != nil {
		t.Fatal(err)
	}
	out := map[string][]string{}
	for _, d := range f.Decls {
		gd, ok := d.(*ast.GenDecl)
		if !ok || gd.Tok != token.CONST {
			continue
		}
		for _, spec := range gd.Specs {
			vs := spec.(*ast.ValueSpec)
			typ, ok := vs.Type.(*ast.Ident)
			if !ok || len(vs.Values) != 1 {
				continue
			}
			if lit, ok := vs.Values[0].(*ast.BasicLit); ok && lit.Kind == token.STRING {
				value, _ := strconv.Unquote(lit.Value)
				out[typ.Name] = append(out[typ.Name], value)
			}
		}
	}
	if len(out["Move"]) == 0 || len(out["SnoozeChoice"]) == 0 {
		t.Fatalf("internal/pinned/pinned.go declares no Move or no SnoozeChoice constants as this test reads them: %v", out)
	}
	return out
}
