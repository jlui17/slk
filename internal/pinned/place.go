package pinned

import "time"

// A place is where he put a row of the list by hand (docs/fork.md,
// "Thread groups"): a time on the scale the list sorts by, so one drop
// changes one row and every row he never placed still sorts by its
// newest activity. A place lasts until he places the row again or gives
// the place up. The rows that need him are above the list in an order
// that is slk's alone, whatever place they hold.

// ListAt is where t sorts in the list: the place he gave it, else its
// newest activity.
func ListAt(t Thread) time.Time {
	if !t.PlaceAt.IsZero() {
		return t.PlaceAt
	}
	return ActivityAt(t)
}

// placedGroup is t's ThreadGroup when he gave that group a place, else 0.
func placedGroup(t Thread) int64 {
	if t.ThreadGroup == 0 || t.GroupPlaceAt.IsZero() {
		return 0
	}
	return t.ThreadGroup
}

// listLess orders the list, newest first: a row sorts at ListAt, and the
// members of a ThreadGroup he placed sort together at the group's place,
// each at its own ListAt among them.
func listLess(a, b Thread) bool {
	at := func(t Thread) time.Time {
		if placedGroup(t) != 0 {
			return t.GroupPlaceAt
		}
		return ListAt(t)
	}
	if x, y := at(a), at(b); !x.Equal(y) {
		return x.After(y)
	}
	// Two blocks at one time: a placed group's members stay together.
	if x, y := placedGroup(a), placedGroup(b); x != y {
		return x < y
	}
	if x, y := ListAt(a), ListAt(b); !x.Equal(y) {
		return x.After(y)
	}
	return keyLess(a.Key, b.Key)
}

// PlaceBetween is the place of a row dropped between the row at above
// and the row at below, in a list that sorts newest first: halfway
// between the two. A zero above is the top of the list: now, or a second
// over below when below is no older than now. A zero below is the end: a
// second under above. ok is false when the two leave no time between
// them.
func PlaceBetween(above, below, now time.Time) (at time.Time, ok bool) {
	switch {
	case above.IsZero() && below.IsZero():
		return now, true
	case above.IsZero():
		if now.After(below) {
			return now, true
		}
		return below.Add(time.Second), true
	case below.IsZero():
		return above.Add(-time.Second), true
	}
	room := above.Sub(below)
	if room < 2 {
		return time.Time{}, false
	}
	return below.Add(room / 2), true
}

// Place is a place of one entry of the list: a thread's (Key), or a
// ThreadGroup's (Group, with no Key).
type Place struct {
	Key   Key
	Group int64
	At    time.Time
}

// Spot is an entry beside the slot of a drop: where it sorts, and
// whether he placed it by hand, so that slk may place it again.
type Spot struct {
	At     time.Time
	Placed bool
}

// MakeRoom is the place of a row dropped where PlaceBetween finds no
// time: between above[0] and below[0], the entries over and under the
// slot, each list nearest first. It moves entries beside the slot to
// make room and keeps their order: at is the dropped row's place, and
// down and up are new places for the first entries of below and of above
// (one of the two is empty). It moves entries he placed, the fewest that
// reach a gap with time to spare, under the slot or else over it; only
// when the slot is between two entries he never placed, which then sort
// at one time, does it place the ones under the slot. Past the list's
// end the entries are a second apart.
func MakeRoom(above, below []Spot) (at time.Time, up, down []time.Time) {
	// spread moves the first n entries of run away from edge, the time on
	// the slot's other side, for the smallest n that works, and answers
	// the dropped row's place and theirs; away is -1 down the list and 1
	// up it.
	spread := func(edge time.Time, run []Spot, away time.Duration, any bool) []time.Time {
		for n := 0; n <= len(run); n++ {
			if n > 0 && !any && !run[n-1].Placed {
				return nil
			}
			span := time.Duration(n+2) * time.Second
			if n < len(run) {
				span = run[n].At.Sub(edge) * away
			}
			if span < time.Duration(n+2) {
				continue
			}
			out := make([]time.Time, n+1)
			for i := range out {
				out[i] = edge.Add(away * (span / time.Duration(n+2)) * time.Duration(i+1))
			}
			return out
		}
		return nil
	}
	if out := spread(above[0].At, below, -1, false); out != nil {
		return out[0], nil, out[1:]
	}
	if out := spread(below[0].At, above, 1, false); out != nil {
		return out[0], out[1:], nil
	}
	out := spread(above[0].At, below, -1, true)
	return out[0], nil, out[1:]
}

// PlaceNotice is the notice that confirms a place he gave t by hand, in
// the two lines of Notice. The first is what and, after it, the name of
// the ThreadGroup the move is about (group: the one t joined or left, ""
// for a move within one), which the page cuts where the line is narrow.
// The second is t's title and tail, words a long title never pushes
// out: that the row is now where he put it and keeps that place (a row
// he placed stops following its activity), or that it still needs him,
// so it shows above the list and not where he put it. from and to name
// the ThreadGroup it left and the one it is in now ("" for none).
func PlaceNotice(t Thread, from, to string, needs bool) (what, group, title, tail string) {
	title = t.Facts.Title
	if !t.PlaceAt.IsZero() && !needs {
		tail = PlaceStaysTail
	}
	switch {
	case to != "" && to != from:
		return "Moved to", to, title, tail
	case to == "" && from != "":
		return "Moved out of", from, title, tail
	case needs:
		return PlacedLaterNotice, "", title, PlaceNeedsTail
	}
	return PlacedNotice, "", title, tail
}

// The notices of the other moves by hand: a row or a group placed where
// it was, in the list or in its group; a place given to a row that
// needs him, or to a group one of whose threads does, so it shows above
// the list; and a place given up. Each fits one line of the notice: the
// reason is in the tail, on the line under it.
const (
	PlacedNotice      = "Moved"
	PlacedLaterNotice = "Placed for later"
	PlaceResetNotice  = "Back in activity order"
)

// The tails of a place's notice: what follows the row's title, or the
// group's name, on the notice's second line.
const (
	PlaceStaysTail      = " · stays here"
	PlaceNeedsTail      = " · still needs you"
	GroupPlaceNeedsTail = " · a thread needs you"
)
