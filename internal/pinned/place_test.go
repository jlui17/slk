package pinned

import (
	"slices"
	"testing"
	"time"
)

func placed(a time.Time) func(*Thread) { return func(t *Thread) { t.PlaceAt = a } }
func inGroup(id int64, place time.Time) func(*Thread) {
	return func(t *Thread) { t.ThreadGroup, t.GroupPlaceAt = id, place }
}

func listOf(ts ...Thread) []string {
	return ids(Order(ts, nil, now, DefaultOptions()).Top)
}

func TestAPlacedRowSortsAtItsPlaceAndTheRestByActivity(t *testing.T) {
	a := th("a", newest(at(9, 50, 0)))
	b := th("b", newest(at(9, 30, 0)))
	c := th("c", newest(at(8, 0, 0)))
	if got, want := listOf(a, b, c), []string{"a", "b", "c"}; !slices.Equal(got, want) {
		t.Fatalf("no place: %v, want %v (today's order)", got, want)
	}
	place, ok := PlaceBetween(ActivityAt(a), ActivityAt(b), now)
	if !ok {
		t.Fatal("no room between a and b")
	}
	c.PlaceAt = place
	if got, want := listOf(a, b, c), []string{"a", "c", "b"}; !slices.Equal(got, want) {
		t.Errorf("c placed between a and b: %v, want %v", got, want)
	}
	// Its own activity no longer moves it; another row's still moves that row.
	c.Facts.NewestAt = at(10, 1, 0)
	b.Facts.NewestAt = at(10, 0, 0)
	if got, want := listOf(a, b, c), []string{"b", "a", "c"}; !slices.Equal(got, want) {
		t.Errorf("after b's new reply: %v, want %v", got, want)
	}
}

func TestARowThatNeedsHimIsOnTopWhateverItsPlace(t *testing.T) {
	low := th("low", mention("Ines Okafor", "can you sign off?", at(9, 12, 0)), placed(at(7, 0, 3)))
	a := th("a", newest(at(9, 50, 0)))
	b := th("b", newest(at(9, 30, 0)))
	s := Order([]Thread{a, b, low}, nil, now, DefaultOptions())
	if got, want := ids(s.Top), []string{"low", "a", "b"}; !slices.Equal(got, want) || s.Needs != 1 {
		t.Errorf("top %v with %d that need him, want %v with 1", got, s.Needs, want)
	}
	low.Facts.Mention = nil
	if got, want := listOf(a, b, low), []string{"a", "b", "low"}; !slices.Equal(got, want) {
		t.Errorf("once it needs him no longer: %v, want %v (its place)", got, want)
	}
}

func TestAPlacedGroupSortsWholeAtItsPlace(t *testing.T) {
	place := at(9, 40, 0)
	a := th("a", newest(at(9, 50, 0)))
	b := th("b", newest(at(9, 30, 0)))
	g1 := th("g1", newest(at(10, 0, 0)), inGroup(5, place))
	g2 := th("g2", newest(at(6, 0, 0)), inGroup(5, place))
	g3 := th("g3", newest(at(7, 0, 0)), inGroup(5, place), placed(at(11, 0, 0)))
	if got, want := listOf(a, b, g1, g2, g3), []string{"a", "g3", "g1", "g2", "b"}; !slices.Equal(got, want) {
		t.Errorf("list %v, want %v (the group at its place, its rows by their own)", got, want)
	}
	// A group he never placed: each row sorts on its own, as before.
	for _, x := range []*Thread{&g1, &g2, &g3} {
		x.GroupPlaceAt = time.Time{}
	}
	if got, want := listOf(a, b, g1, g2, g3), []string{"g3", "g1", "a", "b", "g2"}; !slices.Equal(got, want) {
		t.Errorf("unplaced group: %v, want %v", got, want)
	}
}

// Ties leave the list one order, whatever order the threads come in: two
// groups he placed at one time stay two blocks, lower id first, though
// their rows' own times interleave; two rows at one place sort by key.
func TestTheListIsOneOrderWithTies(t *testing.T) {
	place := at(9, 0, 0)
	a1 := th("a1", newest(at(9, 50, 0)), inGroup(1, place))
	b1 := th("b1", newest(at(9, 40, 0)), inGroup(2, place))
	a2 := th("a2", newest(at(9, 30, 0)), inGroup(1, place))
	b2 := th("b2", newest(at(9, 20, 0)), inGroup(2, place))
	want := []string{"a1", "a2", "b1", "b2"}
	for _, in := range [][]Thread{{a1, b1, a2, b2}, {b2, a2, b1, a1}, {b1, a1, b2, a2}} {
		if got := listOf(in...); !slices.Equal(got, want) {
			t.Errorf("two groups placed at one time, given as %v: %v, want %v", idsOf(in), got, want)
		}
	}
	p := th("p", newest(at(9, 50, 0)), placed(place))
	q := th("q", newest(at(8, 0, 0)), placed(place))
	if x, y := listOf(p, q), listOf(q, p); !slices.Equal(x, []string{"p", "q"}) || !slices.Equal(y, x) {
		t.Errorf("two rows at one place: %v given p first, %v given q first; want p, q both times", x, y)
	}
}

func idsOf(ts []Thread) []string {
	out := make([]string, len(ts))
	for i, t := range ts {
		out[i] = t.Thread
	}
	return out
}

func TestPlaceBetween(t *testing.T) {
	hi, lo := at(9, 0, 0), at(8, 0, 0)
	cases := []struct {
		name         string
		above, below time.Time
		want         time.Time
		ok           bool
	}{
		{"halfway between two rows", hi, lo, at(8, 30, 0), true},
		{"an empty list: now", time.Time{}, time.Time{}, now, true},
		{"the top of the list: now", time.Time{}, hi, now, true},
		{"the top, over a row placed later than now", time.Time{}, now.Add(time.Hour), now.Add(time.Hour + time.Second), true},
		{"the end: a second under the last row", lo, time.Time{}, lo.Add(-time.Second), true},
		{"two nanoseconds apart", lo.Add(2), lo, lo.Add(1), true},
		{"no time between them", lo.Add(1), lo, time.Time{}, false},
		{"the same time", lo, lo, time.Time{}, false},
	}
	for _, c := range cases {
		got, ok := PlaceBetween(c.above, c.below, now)
		if ok != c.ok || !got.Equal(c.want) {
			t.Errorf("%s: %v %v, want %v %v", c.name, got, ok, c.want, c.ok)
		}
	}
}

// MakeRoom moves the fewest entries he placed that reach a gap with time
// to spare, keeps every entry in its order, and places an entry he never
// placed only when nothing else can move.
func TestMakeRoom(t *testing.T) {
	top := at(9, 0, 0)
	spots := func(placed string, gaps ...time.Duration) []Spot {
		out := make([]Spot, len(gaps))
		for i, g := range gaps {
			out[i] = Spot{At: top.Add(g), Placed: placed[i] == 'p'}
		}
		return out
	}
	cases := []struct {
		name         string
		above, below []Spot
		up, down     int // how many entries of each it moves
	}{
		{"the row under the slot was placed: it moves down", spots("-", 0), spots("p-", -1, -time.Hour), 0, 1},
		{"two placed rows under the slot with no time between them: both move", spots("-", 0), spots("pp-", -1, -2, -time.Hour), 0, 2},
		{"the row under was never placed, the row over was: that one moves up", spots("p-", 0, time.Hour), spots("-", -1), 1, 0},
		{"placed rows on both sides: the ones under move", spots("p-", 0, time.Hour), spots("p-", -1, -time.Hour), 0, 1},
		{"a placed row under, and nothing under it: the end of the list", spots("-", 0), spots("p", -1), 0, 1},
		{"a placed row over, and nothing over it: the top of the list", spots("p", 0), spots("-", -1), 1, 0},
		{"neither was placed: the one under is placed", spots("-", 0), spots("--", 0, -time.Hour), 0, 1},
	}
	for _, c := range cases {
		got, up, down := MakeRoom(c.above, c.below)
		if len(up) != c.up || len(down) != c.down {
			t.Errorf("%s: it moves %d over and %d under; want %d and %d", c.name, len(up), len(down), c.up, c.down)
			continue
		}
		// The list as it is after: the entries over the slot from the far
		// end, the dropped row, the entries under it.
		var list []time.Time
		for i := len(c.above) - 1; i >= 0; i-- {
			if i < len(up) {
				list = append(list, up[i])
			} else {
				list = append(list, c.above[i].At)
			}
		}
		list = append(list, got)
		for i, sp := range c.below {
			if i < len(down) {
				list = append(list, down[i])
			} else {
				list = append(list, sp.At)
			}
		}
		for i := 1; i < len(list); i++ {
			if !list[i-1].After(list[i]) {
				t.Errorf("%s: entry %d at %v is not over entry %d at %v", c.name, i-1, list[i-1], i, list[i])
			}
		}
	}
}

func TestPlaceNotice(t *testing.T) {
	th := th("a", title("Dock lights timer"))
	cases := []struct {
		from, to      string
		placed, needs bool
		want, group   string
		tail          string
	}{
		{"", "", true, false, "Moved", "", " · stays here"},
		{"", "Kiosk launch", true, false, "Moved to", "Kiosk launch", " · stays here"},
		{"", "Kiosk launch", false, false, "Moved to", "Kiosk launch", ""}, // from the menu: no place
		{"Shop floor", "Kiosk launch", true, false, "Moved to", "Kiosk launch", " · stays here"},
		{"Kiosk launch", "", true, false, "Moved out of", "Kiosk launch", " · stays here"},
		{"Kiosk launch", "", false, false, "Moved out of", "Kiosk launch", ""},
		{"Kiosk launch", "Kiosk launch", true, false, "Moved", "", " · stays here"},
		{"", "", true, true, "Placed for later", "", " · still needs you"},
		{"", "Kiosk launch", true, true, "Moved to", "Kiosk launch", ""},
	}
	for _, c := range cases {
		th.PlaceAt = time.Time{}
		if c.placed {
			th.PlaceAt = at(9, 0, 0)
		}
		what, group, title, tail := PlaceNotice(th, c.from, c.to, c.needs)
		if what != c.want || group != c.group || title != "Dock lights timer" || tail != c.tail {
			t.Errorf("from %q to %q (placed %v, needs %v): %q %q, %q%q; want %q %q, tail %q", c.from, c.to, c.placed, c.needs, what, group, title, tail, c.want, c.group, c.tail)
		}
		// slk's own words keep to one line of the notice beside Undo: about
		// thirty letters fit there (tools/pagetest/sidebar-drag.mjs measures it).
		if len(what) > 24 {
			t.Errorf("%q is %d letters; a notice's first line has room for about thirty with the group's name", what, len(what))
		}
	}
}
