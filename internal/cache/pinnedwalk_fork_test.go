package cache

import (
	"flag"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"math/rand/v2"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/cache/pinnedmodel"
	"github.com/gammons/slk/internal/pinned"
)

// The walk: seeded random calls of every exported pinned method, on two
// handles of one database file (two slks on one cache), each call also
// made on the model (pinnedmodel.Store), and everything a reader can ask
// either compared after every call. What must hold, each a sentence:
//
//   - What PinnedThreads, PinnedThreadGroups and AgentThreadMarked answer
//     on either handle is what the model answers, and each call's own
//     answer (an error, a claim, a group's id) is the model's.
//   - The version moves by one with a call that changes any of those
//     answers and stays with a call that changes none
//     (pinnedWalkVersionMoves lists the calls that break this today).
//   - A listed group holds a pinned thread, and a new group's id is
//     higher than every id listed before it.
//   - A Slack thread is marked exactly when it is pinned.
//
// A failure prints its seed and the shortest run of calls that still
// fails. The flags -pinnedwalk.seed and -pinnedwalk.steps run another
// walk by hand (flags, since tools/go.sh passes its arguments into
// docker and only a few named variables).

var (
	pinnedWalkSeed  = flag.Uint64("pinnedwalk.seed", 0, "run the pinned walk once with this seed, in place of its three")
	pinnedWalkSteps = flag.Int("pinnedwalk.steps", 2000, "how many calls the walk of -pinnedwalk.seed makes")
)

// pinnedWalkStore is what the walk calls on the store and on the model.
type pinnedWalkStore interface {
	PinnedThreads(string) ([]pinned.Pin, error)
	PinnedThreadGroups(string) ([]pinned.ThreadGroup, error)
	PinnedThreadsVersion() (int64, error)
	AgentThreadMarked(ws, ch, ts string) (bool, error)

	SavePinnedThread(pinned.Pin) error
	ChangePinnedThread(was, now pinned.Pin) error
	UnpinThread(ws, ch, ts string) error
	MarkAgentThread(ws, ch, ts string) error
	UnmarkAgentThread(ws, ch, ts string) error
	PlacePinnedThread(pinned.Key, int64, time.Time, ...pinned.Place) error
	PlacePinnedThreadBack(pinned.Key, pinned.ThreadGroup, time.Time, time.Time, ...pinned.Place) error
	PlacePinnedThreadGroup(string, int64, time.Time, ...pinned.Place) error
	NewPinnedThreadGroup(pinned.Key, string, time.Time) (int64, error)
	EditPinnedThreadGroup(pinned.ThreadGroup) error
	UngroupPinnedThreads(string, int64) error
	ClaimPinnedThreadTitle(pinned.Key, time.Time, time.Duration, time.Duration) (bool, error)
	NotePinnedThreadTitleFailed(pinned.Key) error
	SavePinnedThreadAutoTitle(pinned.Key, string, bool) (bool, error)
	SavePinnedThreadTypedTitle(pinned.Key, string) error
	ReleasePinnedThreadVerdict(pinned.Key, string) error
	claimVerdict(pinned.Key, string, time.Time, time.Duration) string
	olderBuildMarks(k pinned.Key, at int64) string
}

type pinnedWalkReal struct{ *DB }

func (s pinnedWalkReal) claimVerdict(k pinned.Key, key string, now time.Time, stale time.Duration) string {
	c, err := s.ClaimPinnedThreadVerdict(k, key, now, stale)
	return fmt.Sprintf("pinned=%v verdict=%q claimed=%v %s", c.Pinned, c.Verdict, c.Claimed, pinnedWalkErr(err))
}

func (s pinnedWalkReal) olderBuildMarks(k pinned.Key, at int64) string {
	return pinnedWalkErr(olderBuildMarks(s.DB, k.Team, k.Channel, k.Thread, at)) // pinnedthreadchange_fork_test.go
}

type pinnedWalkModel struct{ *pinnedmodel.Store }

func (s pinnedWalkModel) olderBuildMarks(k pinned.Key, at int64) string {
	s.MarkAsOlderBuild(k.Team, k.Channel, k.Thread, at)
	return "ok"
}

func (s pinnedWalkModel) claimVerdict(k pinned.Key, key string, now time.Time, stale time.Duration) string {
	c, err := s.ClaimPinnedThreadVerdict(k, key, now, stale)
	return fmt.Sprintf("pinned=%v verdict=%q claimed=%v %s", c.Pinned, c.Verdict, c.Claimed, pinnedWalkErr(err))
}

// pinnedWalkSuiteSteps is how many calls each of the suite's three
// walks makes: enough for TestPinnedWalk_ReachesTheCasesItIsFor.
const pinnedWalkSuiteSteps = 700

// pinnedWalkOp is one call: the method, the call as text, and the call
// itself, which answers what the method answered as text.
type pinnedWalkOp struct {
	method string
	call   string
	handle int
	do     func(pinnedWalkStore) string
}

// The small sets the walk draws from. Two workspaces share a channel and
// a thread id; one thread has no Slack thread; one key no thread has.
var (
	pinnedWalkWorkspaces = []string{"T1", "T2"}
	pinnedWalkKeys       = []pinned.Key{
		{Team: "T1", Channel: "C1", Thread: "100.000001"},
		{Team: "T1", Channel: "C1", Thread: "200.000002"},
		{Team: "T1", Channel: "C2", Thread: "100.000001"},
		{Team: "T1", Thread: "t-abcdefghijk1"},
		{Team: "T2", Channel: "C1", Thread: "100.000001"},
		{Team: "T2", Thread: "t-abcdefghijk1"},
	}
	pinnedWalkBadKey  = pinned.Key{Team: "T1", Thread: "not-an-id"}
	pinnedWalkTimes   = []int64{0, 1700000000, 1700000060, 1700003600, 1700086400}
	pinnedWalkNames   = []string{"Deploys", "deploys", "DEPLOYS", "Bikes", ""}
	pinnedWalkIcons   = []string{"", "🚲", "AB"}
	pinnedWalkTitles  = []string{"", "Fix the kiosk", "Order tubes"}
	pinnedWalkPrompts = []string{"", "Why does the till beep?"}
	pinnedWalkMsgs    = []string{"m1", "m2"}
	pinnedWalkStates  = []pinned.AgentState{pinned.AgentNone, pinned.AgentIdle, pinned.AgentBlocked, pinned.AgentWorking}
	pinnedWalkWaits   = []time.Duration{0, 30 * time.Second, 10 * time.Minute}
	pinnedWalkMosts   = []time.Duration{time.Minute, 24 * time.Hour}
	pinnedWalkStales  = []time.Duration{0, 40 * time.Second}
	// Places are Unix nanoseconds: two a nanosecond apart, as the middle
	// of two places is, and none.
	pinnedWalkPlaces = []int64{0, 1700000000_000000000, 1700000000_000000001, 1700003600_500000000}
)

// pinnedWalkPinFields is the fields of pinned.Pin the walk's
// SavePinnedThread sets. TestPinnedWalk_SetsEveryPinField fails on a
// field of Pin that is not here.
var pinnedWalkPinFields = []string{"Key", "PinnedAt", "SettledAt", "AutoSettled", "UnsettledAt", "SnoozeUntil",
	"UntilWoken", "WokeAt", "VerdictKey", "VerdictState", "AutoTitle", "TypedTitle", "ThreadGroup", "PlaceAt", "FirstPrompt"}

func pinnedWalkPick[T any](r *rand.Rand, from []T) T { return from[r.IntN(len(from))] }

// pinnedWalkPlace is a place as the store keeps it (placeTime).
func pinnedWalkPlace(ns int64) time.Time {
	if ns == 0 {
		return time.Time{}
	}
	return time.Unix(0, ns)
}

func pinnedWalkPlaceText(t time.Time) int64 {
	if t.IsZero() {
		return 0
	}
	return t.UnixNano()
}

// pinnedWalkRoom is the room a place is written with: none two times in
// three, else one or two other entries of the list, each once, as slk
// makes room (pinned.MakeRoom). moving and movingGroup name the entry
// being placed, which is never in its own room. One entry in eight is
// of the other workspace, which the store refuses.
func pinnedWalkRoom(r *rand.Rand, team string, moving pinned.Key, movingGroup int64) []pinned.Place {
	if r.IntN(3) != 0 {
		return nil
	}
	var room []pinned.Place
	for range 1 + r.IntN(2) {
		at := pinnedWalkPlace(pinnedWalkPick(r, pinnedWalkPlaces))
		if r.IntN(3) == 0 {
			g := int64(1 + r.IntN(4))
			if g != movingGroup && !slices.ContainsFunc(room, func(p pinned.Place) bool { return p.Group == g }) {
				room = append(room, pinned.Place{Group: g, At: at})
			}
			continue
		}
		k := pinnedWalkPick(r, pinnedWalkKeys)
		if k.Team != team && r.IntN(8) != 0 {
			continue
		}
		if k != moving && !slices.ContainsFunc(room, func(p pinned.Place) bool { return p.Group == 0 && p.Key == k }) {
			room = append(room, pinned.Place{Key: k, At: at})
		}
	}
	return room
}

func pinnedWalkRoomText(room []pinned.Place) string {
	out := make([]string, len(room))
	for i, p := range room {
		if p.Group != 0 {
			out[i] = fmt.Sprintf("group %d at %d", p.Group, pinnedWalkPlaceText(p.At))
		} else {
			out[i] = fmt.Sprintf("%v at %d", p.Key, pinnedWalkPlaceText(p.At))
		}
	}
	return "room [" + strings.Join(out, ", ") + "]"
}

func pinnedWalkTime(s int64) time.Time {
	if s == 0 {
		return time.Time{}
	}
	return time.Unix(s, 0)
}

// pinnedWalkPin is a pin of any state on k. Callers pin at a time, and
// give a first prompt only to a thread with no Slack thread, so the walk
// does too.
func pinnedWalkPin(r *rand.Rand, k pinned.Key) pinned.Pin {
	t := func() time.Time { return pinnedWalkTime(pinnedWalkPick(r, pinnedWalkTimes)) }
	p := pinned.Pin{Key: k, PinnedAt: time.Unix(pinnedWalkPick(r, pinnedWalkTimes[1:]), 0)}
	if r.IntN(2) == 0 {
		p.SettledAt, p.AutoSettled, p.UnsettledAt = t(), r.IntN(2) == 0, t()
	}
	if r.IntN(2) == 0 {
		p.SnoozeUntil, p.UntilWoken, p.WokeAt = t(), r.IntN(2) == 0, t()
	}
	if r.IntN(2) == 0 {
		p.VerdictKey, p.VerdictState = pinnedWalkPick(r, pinnedWalkMsgs), pinnedWalkPick(r, pinnedWalkStates)
	}
	if r.IntN(3) == 0 {
		p.AutoTitle, p.TypedTitle = pinnedWalkPick(r, pinnedWalkTitles), pinnedWalkPick(r, pinnedWalkTitles)
	}
	if r.IntN(3) == 0 {
		p.ThreadGroup = int64(r.IntN(5))
	}
	if r.IntN(3) == 0 {
		p.PlaceAt = pinnedWalkPlace(pinnedWalkPick(r, pinnedWalkPlaces))
	}
	if !k.HasSlack() && r.IntN(2) == 0 {
		p.FirstPrompt = pinnedWalkPick(r, pinnedWalkPrompts)
	}
	return p
}

func pinnedWalkPinText(p pinned.Pin) string {
	u := func(t time.Time) int64 {
		if t.IsZero() {
			return 0
		}
		return t.Unix()
	}
	return fmt.Sprintf("{%s/%s/%s pinned=%d settled=%d auto=%v unsettled=%d snooze=%d untilWoken=%v woke=%d verdict=%s:%s titles=%q,%q group=%d prompt=%q place=%d}",
		p.Team, p.Channel, p.Thread, u(p.PinnedAt), u(p.SettledAt), p.AutoSettled, u(p.UnsettledAt), u(p.SnoozeUntil),
		p.UntilWoken, u(p.WokeAt), p.VerdictKey, p.VerdictState, p.AutoTitle, p.TypedTitle, p.ThreadGroup, p.FirstPrompt, pinnedWalkPlaceText(p.PlaceAt))
}

// pinnedWalkErr is err as the walk compares it: the store wraps the
// refusals the model answers bare.
func pinnedWalkErr(err error) string {
	if err == nil {
		return "ok"
	}
	for _, known := range []string{"that group is gone", "that thread is not pinned", "workspace and thread required", "making room"} {
		if strings.Contains(err.Error(), known) {
			return "refused: " + known
		}
	}
	return "error: " + err.Error()
}

// pinnedWalkOlderMark is the one call of the walk that is no method of
// the cache: the :agent mark of a build from before pinned_at, which
// leaves pinned_at 0 and moves no version. Such builds may still run.
const pinnedWalkOlderMark = "an older build's :agent mark"

func pinnedWalkOlderMarks(r *rand.Rand, k pinned.Key) (string, func(pinnedWalkStore) string) {
	at := pinnedWalkPick(r, pinnedWalkTimes[1:])
	return fmt.Sprintf("%s of %v at %d", pinnedWalkOlderMark, k, at), func(s pinnedWalkStore) string {
		return s.olderBuildMarks(k, at)
	}
}

func pinnedWalkUnpin(k pinned.Key) (string, func(pinnedWalkStore) string) {
	return fmt.Sprintf("UnpinThread(%q, %q, %q)", k.Team, k.Channel, k.Thread), func(s pinnedWalkStore) string {
		return pinnedWalkErr(s.UnpinThread(k.Team, k.Channel, k.Thread))
	}
}

func pinnedWalkNewGroup(k pinned.Key, name string) (string, func(pinnedWalkStore) string) {
	return fmt.Sprintf("NewPinnedThreadGroup(%v, %q)", k, name), func(s pinnedWalkStore) string {
		id, err := s.NewPinnedThreadGroup(k, name, time.Unix(1700000000, 0))
		return fmt.Sprintf("id=%d %s", id, pinnedWalkErr(err))
	}
}

// pinnedWalkOutAndBack is a drag of k out of its group and the Undo that
// puts it back, as two calls: the first reads which group k is in, as
// its workspace lists it, and places k in none; the second places it
// back in that group as the Undo remembers it. When k was the group's
// last thread, the second finds the group's row, or makes it again when
// a group write between the two deleted it.
func pinnedWalkOutAndBack(r *rand.Rand, k pinned.Key) (out, back pinnedWalkOp) {
	var left pinned.ThreadGroup // the group the first call took k out of
	at := pinnedWalkPlace(pinnedWalkPick(r, pinnedWalkPlaces))
	out = pinnedWalkOp{method: "PlacePinnedThread", call: fmt.Sprintf("PlacePinnedThread(%v, out of its group, %d)", k, pinnedWalkPlaceText(at)),
		do: func(s pinnedWalkStore) string {
			left = pinned.ThreadGroup{}
			pins, _ := s.PinnedThreads(k.Team)
			groups, _ := s.PinnedThreadGroups(k.Team)
			for _, p := range pins {
				if i := slices.IndexFunc(groups, func(g pinned.ThreadGroup) bool { return g.ID == p.ThreadGroup }); p.Key == k && i >= 0 {
					left = groups[i]
				}
			}
			return pinnedWalkErr(s.PlacePinnedThread(k, 0, at))
		}}
	back = pinnedWalkOp{method: "PlacePinnedThreadBack", call: fmt.Sprintf("PlacePinnedThreadBack(%v, the group the drag took it out of, 0)", k),
		do: func(s pinnedWalkStore) string {
			return pinnedWalkErr(s.PlacePinnedThreadBack(k, left, time.Time{}, time.Unix(1700000000, 0)))
		}}
	return out, back
}

// How the slk that makes a change read the pin it makes it on.
const (
	pinnedWalkReadNow          = iota // as the store holds it: the change lands
	pinnedWalkReadLongAgo             // any pin: a column or the pinning has moved on
	pinnedWalkReadOtherSideOld        // as the store holds it, but for the side the change leaves alone: it lands
)

// pinnedWalkOther is a value of from other than now; n picks which.
func pinnedWalkOther[T comparable](now T, from []T, n int) T {
	var others []T
	for _, v := range from {
		if v != now {
			others = append(others, v)
		}
	}
	return others[n%len(others)]
}

func pinnedWalkOtherTime(now time.Time, n int) time.Time {
	var s int64
	if !now.IsZero() {
		s = now.Unix()
	}
	return pinnedWalkTime(pinnedWalkOther(s, pinnedWalkTimes, n))
}

// pinnedWalkColumns is the columns a change may write
// (pinnedChangeColumns), each with how to give it another value than
// it has.
var pinnedWalkColumns = []struct {
	name string
	move func(p *pinned.Pin, n int)
}{
	{"settled_at", func(p *pinned.Pin, n int) { p.SettledAt = pinnedWalkOtherTime(p.SettledAt, n) }},
	{"auto_settled", func(p *pinned.Pin, _ int) { p.AutoSettled = !p.AutoSettled }},
	{"unsettled_at", func(p *pinned.Pin, n int) { p.UnsettledAt = pinnedWalkOtherTime(p.UnsettledAt, n) }},
	{"snooze_until", func(p *pinned.Pin, n int) { p.SnoozeUntil = pinnedWalkOtherTime(p.SnoozeUntil, n) }},
	{"until_woken", func(p *pinned.Pin, _ int) { p.UntilWoken = !p.UntilWoken }},
	{"woke_at", func(p *pinned.Pin, n int) { p.WokeAt = pinnedWalkOtherTime(p.WokeAt, n) }},
	{"verdict_key", func(p *pinned.Pin, n int) {
		p.VerdictKey = pinnedWalkOther(p.VerdictKey, append([]string{""}, pinnedWalkMsgs...), n)
	}},
	{"verdict_state", func(p *pinned.Pin, n int) { p.VerdictState = pinnedWalkOther(p.VerdictState, pinnedWalkStates, n) }},
}

// pinnedWalkChangeOneMoved is a change of k made on the pin as the
// store holds it but for one column, which another slk has changed
// since: the change writes that column and one more, and must be
// refused for that column alone. It answers whether the thread was
// pinned, where the refusal counts.
func pinnedWalkChangeOneMoved(r *rand.Rand, k pinned.Key) (string, func(pinnedWalkStore) string) {
	moved := r.IntN(len(pinnedWalkColumns))
	held := (moved + 1 + r.IntN(len(pinnedWalkColumns)-1)) % len(pinnedWalkColumns)
	n := [3]int{r.IntN(12), r.IntN(12), r.IntN(12)}
	text := fmt.Sprintf("ChangePinnedThread(%v, was as stored but for %s, which has moved on; it changes that and %s)",
		k, pinnedWalkColumns[moved].name, pinnedWalkColumns[held].name)
	return text, func(s pinnedWalkStore) string {
		was, found := pinned.Pin{Key: k, PinnedAt: time.Unix(pinnedWalkTimes[1], 0)}, false
		pins, _ := s.PinnedThreads(k.Team)
		for _, p := range pins {
			if p.Key == k {
				was, found = p, true
			}
		}
		pinnedWalkColumns[moved].move(&was, n[0])
		now := was
		pinnedWalkColumns[moved].move(&now, n[1])
		pinnedWalkColumns[held].move(&now, n[2])
		return fmt.Sprintf("pinned=%v %s", found, pinnedWalkErr(s.ChangePinnedThread(was, now)))
	}
}

// pinnedWalkChange is a change of k made on the pin as a slk read it.
func pinnedWalkChange(r *rand.Rand, k pinned.Key, read int) (string, func(pinnedWalkStore) string) {
	old, now := pinnedWalkPin(r, k), pinnedWalkPin(r, k)
	// One side of a pin is left alone at a time, as slk changes them.
	side := r.IntN(3)
	keep := func(to *pinned.Pin, from pinned.Pin) {
		switch side {
		case 0:
			to.SettledAt, to.AutoSettled, to.UnsettledAt = from.SettledAt, from.AutoSettled, from.UnsettledAt
		case 1:
			to.SnoozeUntil, to.UntilWoken, to.WokeAt = from.SnoozeUntil, from.UntilWoken, from.WokeAt
		case 2:
			to.VerdictKey, to.VerdictState = from.VerdictKey, from.VerdictState
		}
	}
	keep(&now, old)
	was := map[int]string{pinnedWalkReadNow: "as stored", pinnedWalkReadLongAgo: pinnedWalkPinText(old),
		pinnedWalkReadOtherSideOld: "as stored but for the side it leaves alone, read long ago"}[read]
	return "ChangePinnedThread(was " + was + ", now " + pinnedWalkPinText(now) + ")", func(s pinnedWalkStore) string {
		was := old
		if read != pinnedWalkReadLongAgo {
			pins, _ := s.PinnedThreads(k.Team)
			for _, p := range pins {
				if p.Key == k {
					was = p
				}
			}
		}
		if read == pinnedWalkReadOtherSideOld {
			keep(&was, old)
		}
		return pinnedWalkErr(s.ChangePinnedThread(was, now))
	}
}

// pinnedWalkOps is every method the walk calls, each with how it draws
// one call. TestPinnedWalk_CallsEveryPinnedMethod holds it to the
// cache's own methods.
var pinnedWalkOps = map[string]func(r *rand.Rand) (call string, do func(pinnedWalkStore) string){
	"SavePinnedThread": func(r *rand.Rand) (string, func(pinnedWalkStore) string) {
		k := pinnedWalkPick(r, pinnedWalkKeys)
		if r.IntN(20) == 0 {
			k = pinnedWalkBadKey
		}
		p := pinnedWalkPin(r, k)
		return "SavePinnedThread(" + pinnedWalkPinText(p) + ")", func(s pinnedWalkStore) string {
			return pinnedWalkErr(s.SavePinnedThread(p))
		}
	},
	"ChangePinnedThread": func(r *rand.Rand) (string, func(pinnedWalkStore) string) {
		return pinnedWalkChange(r, pinnedWalkPick(r, pinnedWalkKeys), []int{pinnedWalkReadNow, pinnedWalkReadNow, pinnedWalkReadLongAgo, pinnedWalkReadOtherSideOld}[r.IntN(4)])
	},
	"UnpinThread": func(r *rand.Rand) (string, func(pinnedWalkStore) string) {
		return pinnedWalkUnpin(pinnedWalkPick(r, pinnedWalkKeys))
	},
	pinnedWalkOlderMark: func(r *rand.Rand) (string, func(pinnedWalkStore) string) {
		return pinnedWalkOlderMarks(r, pinnedWalkSlackKey(r))
	},
	// :agent marks the open Slack thread, so the walk marks Slack threads.
	"MarkAgentThread": func(r *rand.Rand) (string, func(pinnedWalkStore) string) {
		k := pinnedWalkSlackKey(r)
		return fmt.Sprintf("MarkAgentThread(%q, %q, %q)", k.Team, k.Channel, k.Thread), func(s pinnedWalkStore) string {
			return pinnedWalkErr(s.MarkAgentThread(k.Team, k.Channel, k.Thread))
		}
	},
	"UnmarkAgentThread": func(r *rand.Rand) (string, func(pinnedWalkStore) string) {
		k := pinnedWalkSlackKey(r)
		return fmt.Sprintf("UnmarkAgentThread(%q, %q, %q)", k.Team, k.Channel, k.Thread), func(s pinnedWalkStore) string {
			return pinnedWalkErr(s.UnmarkAgentThread(k.Team, k.Channel, k.Thread))
		}
	},
	"PlacePinnedThread": func(r *rand.Rand) (string, func(pinnedWalkStore) string) {
		k, g := pinnedWalkPick(r, pinnedWalkKeys), int64(r.IntN(5))
		// One place in six writes what the store holds, the room too: a
		// write that must change nothing.
		if other := pinnedWalkPick(r, pinnedWalkKeys); r.IntN(6) == 0 {
			return fmt.Sprintf("PlacePinnedThread(%v, where it is, room [%v where it is])", k, other), func(s pinnedWalkStore) string {
				var at time.Time
				var room []pinned.Place
				pins, _ := s.PinnedThreads(k.Team)
				for _, p := range pins {
					if p.Key == k {
						g, at = p.ThreadGroup, p.PlaceAt
					} else if p.Key == other {
						room = []pinned.Place{{Key: other, At: p.PlaceAt}}
					}
				}
				return pinnedWalkErr(s.PlacePinnedThread(k, g, at, room...))
			}
		}
		at, room := pinnedWalkPlace(pinnedWalkPick(r, pinnedWalkPlaces)), pinnedWalkRoom(r, k.Team, k, 0)
		return fmt.Sprintf("PlacePinnedThread(%v, %d, %d, %s)", k, g, pinnedWalkPlaceText(at), pinnedWalkRoomText(room)), func(s pinnedWalkStore) string {
			return pinnedWalkErr(s.PlacePinnedThread(k, g, at, room...))
		}
	},
	// An Undo as no slk makes one: a group by its number, which the store
	// may never have had, under any name or none. One in three puts the
	// thread where it is, in the group whose id its row holds: when that
	// group is gone (an unpin's Undo brought the row back with it), the
	// group is made again and nothing else is written.
	"PlacePinnedThreadBack": func(r *rand.Rand) (string, func(pinnedWalkStore) string) {
		k := pinnedWalkPick(r, pinnedWalkKeys)
		g := pinned.ThreadGroup{ID: int64(r.IntN(5)), Team: k.Team, Name: pinnedWalkPick(r, pinnedWalkNames),
			Icon: pinnedWalkPick(r, pinnedWalkIcons), PlaceAt: pinnedWalkPlace(pinnedWalkPick(r, pinnedWalkPlaces))}
		if r.IntN(3) == 0 {
			return fmt.Sprintf("PlacePinnedThreadBack(%v, where it is, its group as %q %q)", k, g.Name, g.Icon), func(s pinnedWalkStore) string {
				var at time.Time
				pins, _ := s.PinnedThreads(k.Team)
				for _, p := range pins {
					if p.Key == k {
						g.ID, at = p.ThreadGroup, p.PlaceAt
					}
				}
				return pinnedWalkErr(s.PlacePinnedThreadBack(k, g, at, time.Unix(1700000000, 0)))
			}
		}
		at, room := pinnedWalkPlace(pinnedWalkPick(r, pinnedWalkPlaces)), pinnedWalkRoom(r, k.Team, k, 0)
		return fmt.Sprintf("PlacePinnedThreadBack(%v, %+v, %d, %s)", k, g, pinnedWalkPlaceText(at), pinnedWalkRoomText(room)), func(s pinnedWalkStore) string {
			return pinnedWalkErr(s.PlacePinnedThreadBack(k, g, at, time.Unix(1700000000, 0), room...))
		}
	},
	// Half the places are of a group by its number, which is seldom
	// listed, and half of the newest group the workspace lists.
	"PlacePinnedThreadGroup": func(r *rand.Rand) (string, func(pinnedWalkStore) string) {
		ws, g := pinnedWalkPick(r, pinnedWalkWorkspaces), int64(r.IntN(5))
		at, room := pinnedWalkPlace(pinnedWalkPick(r, pinnedWalkPlaces)), pinnedWalkRoom(r, ws, pinned.Key{}, g)
		if r.IntN(2) == 0 {
			return fmt.Sprintf("PlacePinnedThreadGroup(%q, %d, %d, %s)", ws, g, pinnedWalkPlaceText(at), pinnedWalkRoomText(room)), func(s pinnedWalkStore) string {
				return pinnedWalkErr(s.PlacePinnedThreadGroup(ws, g, at, room...))
			}
		}
		return fmt.Sprintf("PlacePinnedThreadGroup(%q, the newest group it lists, %d, %s but for that group)", ws, pinnedWalkPlaceText(at), pinnedWalkRoomText(room)), func(s pinnedWalkStore) string {
			g := g
			if listed, _ := s.PinnedThreadGroups(ws); len(listed) > 0 {
				g = listed[len(listed)-1].ID
			}
			others := slices.DeleteFunc(slices.Clone(room), func(p pinned.Place) bool { return p.Group == g })
			return pinnedWalkErr(s.PlacePinnedThreadGroup(ws, g, at, others...))
		}
	},
	"NewPinnedThreadGroup": func(r *rand.Rand) (string, func(pinnedWalkStore) string) {
		return pinnedWalkNewGroup(pinnedWalkPick(r, pinnedWalkKeys), pinnedWalkPick(r, pinnedWalkNames))
	},
	// Half the edits are of a group by its number, which is seldom
	// listed, and half of the newest group the workspace lists.
	"EditPinnedThreadGroup": func(r *rand.Rand) (string, func(pinnedWalkStore) string) {
		g := pinned.ThreadGroup{ID: int64(r.IntN(5)), Team: pinnedWalkPick(r, pinnedWalkWorkspaces),
			Name: pinnedWalkPick(r, pinnedWalkNames), Icon: pinnedWalkPick(r, pinnedWalkIcons)}
		if r.IntN(2) == 0 {
			return fmt.Sprintf("EditPinnedThreadGroup(%+v)", g), func(s pinnedWalkStore) string {
				return pinnedWalkErr(s.EditPinnedThreadGroup(g))
			}
		}
		return fmt.Sprintf("EditPinnedThreadGroup(the newest group %s lists, to %q %q)", g.Team, g.Name, g.Icon), func(s pinnedWalkStore) string {
			g := g
			if listed, _ := s.PinnedThreadGroups(g.Team); len(listed) > 0 {
				g.ID = listed[len(listed)-1].ID
			}
			return pinnedWalkErr(s.EditPinnedThreadGroup(g))
		}
	},
	"UngroupPinnedThreads": func(r *rand.Rand) (string, func(pinnedWalkStore) string) {
		ws, g := pinnedWalkPick(r, pinnedWalkWorkspaces), int64(r.IntN(5))
		if r.IntN(2) == 0 {
			return fmt.Sprintf("UngroupPinnedThreads(%q, %d)", ws, g), func(s pinnedWalkStore) string {
				return pinnedWalkErr(s.UngroupPinnedThreads(ws, g))
			}
		}
		return fmt.Sprintf("UngroupPinnedThreads(%q, the newest group it lists)", ws), func(s pinnedWalkStore) string {
			if listed, _ := s.PinnedThreadGroups(ws); len(listed) > 0 {
				g = listed[len(listed)-1].ID
			}
			return pinnedWalkErr(s.UngroupPinnedThreads(ws, g))
		}
	},
	"ClaimPinnedThreadTitle": func(r *rand.Rand) (string, func(pinnedWalkStore) string) {
		k, now := pinnedWalkPick(r, pinnedWalkKeys), time.Unix(pinnedWalkPick(r, pinnedWalkTimes[1:]), 0)
		wait, most := pinnedWalkPick(r, pinnedWalkWaits), pinnedWalkPick(r, pinnedWalkMosts)
		return fmt.Sprintf("ClaimPinnedThreadTitle(%v, %d, %s, %s)", k, now.Unix(), wait, most), func(s pinnedWalkStore) string {
			ok, err := s.ClaimPinnedThreadTitle(k, now, wait, most)
			return fmt.Sprintf("claimed=%v %s", ok, pinnedWalkErr(err))
		}
	},
	"NotePinnedThreadTitleFailed": func(r *rand.Rand) (string, func(pinnedWalkStore) string) {
		k := pinnedWalkPick(r, pinnedWalkKeys)
		return fmt.Sprintf("NotePinnedThreadTitleFailed(%v)", k), func(s pinnedWalkStore) string {
			return pinnedWalkErr(s.NotePinnedThreadTitleFailed(k))
		}
	},
	"SavePinnedThreadAutoTitle": func(r *rand.Rand) (string, func(pinnedWalkStore) string) {
		k, title, asked := pinnedWalkPick(r, pinnedWalkKeys), pinnedWalkPick(r, pinnedWalkTitles), r.IntN(2) == 0
		return fmt.Sprintf("SavePinnedThreadAutoTitle(%v, %q, %v)", k, title, asked), func(s pinnedWalkStore) string {
			changed, err := s.SavePinnedThreadAutoTitle(k, title, asked)
			return fmt.Sprintf("changed=%v %s", changed, pinnedWalkErr(err))
		}
	},
	"SavePinnedThreadTypedTitle": func(r *rand.Rand) (string, func(pinnedWalkStore) string) {
		k, title := pinnedWalkPick(r, pinnedWalkKeys), pinnedWalkPick(r, pinnedWalkTitles)
		return fmt.Sprintf("SavePinnedThreadTypedTitle(%v, %q)", k, title), func(s pinnedWalkStore) string {
			return pinnedWalkErr(s.SavePinnedThreadTypedTitle(k, title))
		}
	},
	"ClaimPinnedThreadVerdict": func(r *rand.Rand) (string, func(pinnedWalkStore) string) {
		k, key := pinnedWalkPick(r, pinnedWalkKeys), pinnedWalkPick(r, pinnedWalkMsgs)
		now, stale := time.Unix(pinnedWalkPick(r, pinnedWalkTimes[1:]), 0), pinnedWalkPick(r, pinnedWalkStales)
		return fmt.Sprintf("ClaimPinnedThreadVerdict(%v, %q, %d, %s)", k, key, now.Unix(), stale), func(s pinnedWalkStore) string {
			return s.claimVerdict(k, key, now, stale)
		}
	},
	"ReleasePinnedThreadVerdict": func(r *rand.Rand) (string, func(pinnedWalkStore) string) {
		k, key := pinnedWalkPick(r, pinnedWalkKeys), pinnedWalkPick(r, pinnedWalkMsgs)
		return fmt.Sprintf("ReleasePinnedThreadVerdict(%v, %q)", k, key), func(s pinnedWalkStore) string {
			return pinnedWalkErr(s.ReleasePinnedThreadVerdict(k, key))
		}
	},
}

// pinnedWalkReads is the methods the walk calls after every call, to
// compare the store with the model.
var pinnedWalkReads = []string{"PinnedThreads", "PinnedThreadGroups", "PinnedThreadsVersion", "AgentThreadMarked"}

// pinnedWalkLeftOut is the cache's methods that name the pinned tables
// and that the walk does not call, each with why.
var pinnedWalkLeftOut = map[string]string{
	"PruneSessionRecords":      "reads agent_thread_marks to keep a pinned thread's session record, and writes no pinned row",
	"ShowUnpinnedThread":       "reads agent_thread_marks to leave a pinned thread as it is, and writes no pinned row",
	"PutUnpinnedThreadBack":    "ShowUnpinnedThread without its trim: it reads agent_thread_marks to leave a pinned thread as it is, and writes no pinned row",
	"UndoPinOfUnpinnedThread":  "UnpinThreadInPlace without its trim: to the pins it is UnpinThread's delete of the row, which the walk draws (TestUnpinnedThreads_AnUndoTakesNoThreadOut holds what it lists)",
	"PinnedAndUnpinnedThreads": "PinnedThreads, which the walk reads after every call, in a read transaction with the unpinned threads (TestPinnedAndUnpinnedThreads_ReadsBothAsOneWriteLeftThem)",
	"UnpinThreadInPlace":       "to the pins it is UnpinThread's delete of the row, which the walk draws; what it adds is a row of unpinned_threads, no pinned table (TestUnpinThreadInPlace_ListsTheThreadAndEndsItsSessionAsAnUnpinDoes holds both)",
}

// pinnedWalkVersionMoves is the calls that move the version though no
// answer changed: today's breaches of "a write that changes nothing
// leaves the version", by method. The walk fails on one that is not
// here, and on an entry no walk still needs.
var pinnedWalkVersionMoves = map[string]string{}

func pinnedWalkSlackKey(r *rand.Rand) pinned.Key {
	for {
		if k := pinnedWalkPick(r, pinnedWalkKeys); k.HasSlack() {
			return k
		}
	}
}

// pinnedWalkCalls is steps calls drawn from seed. Each is drawn without
// looking at the store, so any part of the run is a run too, which is
// what lets a failing one be cut down.
func pinnedWalkCalls(seed uint64, steps int) []pinnedWalkOp {
	r := rand.New(rand.NewPCG(seed, 0))
	methods := make([]string, 0, len(pinnedWalkOps))
	for m := range pinnedWalkOps {
		methods = append(methods, m)
	}
	sort.Strings(methods)
	// A third of the calls save a pin, so the other methods find rows.
	out := make([]pinnedWalkOp, 0, steps)
	add := func(m string, call string, do func(pinnedWalkStore) string) {
		if len(out) < steps {
			out = append(out, pinnedWalkOp{method: m, call: call, handle: r.IntN(2), do: do})
		}
	}
	for len(out) < steps {
		// Now and then an older build marks a thread that is not pinned
		// and a slk changes it as it read it: three calls that seldom
		// fall in this order by themselves.
		if r.IntN(40) == 0 {
			k := pinnedWalkSlackKey(r)
			call, do := pinnedWalkUnpin(k)
			add("UnpinThread", call, do)
			call, do = pinnedWalkOlderMarks(r, k)
			add(pinnedWalkOlderMark, call, do)
			call, do = pinnedWalkChange(r, k, pinnedWalkReadNow)
			add("ChangePinnedThread", call, do)
			continue
		}
		// Now and then he drags a thread out of a new group and Undo
		// puts it back, which finds the group's row though no thread was
		// in it. Half the time another thread goes into a new group
		// between the two, a group write that deletes that row, and the
		// Undo makes it again. Calls that seldom fall in this order by
		// themselves.
		if r.IntN(40) == 0 {
			k := pinnedWalkPick(r, pinnedWalkKeys)
			call, do := pinnedWalkNewGroup(k, pinnedWalkPick(r, pinnedWalkNames))
			add("NewPinnedThreadGroup", call, do)
			out, back := pinnedWalkOutAndBack(r, k)
			add(out.method, out.call, out.do)
			if r.IntN(2) == 0 {
				call, do := pinnedWalkNewGroup(pinnedWalkPick(r, pinnedWalkKeys), pinnedWalkPick(r, pinnedWalkNames))
				add("NewPinnedThreadGroup", call, do)
			}
			add(back.method, back.call, back.do)
			continue
		}
		m := pinnedWalkPick(r, methods)
		if r.IntN(3) == 0 {
			m = "SavePinnedThread"
		}
		call, do := pinnedWalkOps[m](r)
		// One call in twelve is a change that one column refuses, so
		// each column's turn comes in the suite's walks.
		if r.IntN(12) == 0 {
			m = "ChangePinnedThread"
			call, do = pinnedWalkChangeOneMoved(r, pinnedWalkPick(r, pinnedWalkKeys))
		}
		add(m, call, do)
	}
	return out
}

// pinnedWalkSeen is everything a reader can ask a store, but the
// version: text holds all of it, for comparing.
type pinnedWalkSeen struct {
	pins   map[string][]pinned.Pin
	groups map[string][]pinned.ThreadGroup
	marked map[pinned.Key]bool
	text   string
}

func pinnedWalkAnswers(s pinnedWalkStore) pinnedWalkSeen {
	seen := pinnedWalkSeen{pins: map[string][]pinned.Pin{}, groups: map[string][]pinned.ThreadGroup{}, marked: map[pinned.Key]bool{}}
	var b strings.Builder
	for _, ws := range pinnedWalkWorkspaces {
		pins, err := s.PinnedThreads(ws)
		fmt.Fprintf(&b, "%s pins %s\n", ws, pinnedWalkErr(err))
		for _, p := range pins {
			fmt.Fprintf(&b, "  %s\n", pinnedWalkPinText(p))
		}
		groups, gerr := s.PinnedThreadGroups(ws)
		fmt.Fprintf(&b, "%s groups %s %+v\n", ws, pinnedWalkErr(gerr), groups)
		seen.pins[ws], seen.groups[ws] = pins, groups
	}
	for _, k := range pinnedWalkKeys {
		if k.HasSlack() {
			marked, err := s.AgentThreadMarked(k.Team, k.Channel, k.Thread)
			fmt.Fprintf(&b, "marked %v %v %s\n", k, marked, pinnedWalkErr(err))
			seen.marked[k] = marked
		}
	}
	seen.text = b.String()
	return seen
}

// pinnedWalkListed is the ids of the groups seen lists, of every
// workspace.
func pinnedWalkListed(seen pinnedWalkSeen) []int64 {
	var ids []int64
	for _, groups := range seen.groups {
		for _, g := range groups {
			ids = append(ids, g.ID)
		}
	}
	return ids
}

// pinnedWalkFailure is the call a run failed at and what did not hold.
type pinnedWalkFailure struct {
	step int
	why  string
}

// pinnedWalkRun makes calls in order on two handles of a new database
// file and on a new model, and answers the first thing that did not
// hold, nil when everything did. moved collects the methods whose call
// moved the version with no answer changed and that
// pinnedWalkVersionMoves allows.
func pinnedWalkRun(t *testing.T, calls []pinnedWalkOp, moved map[string]bool) *pinnedWalkFailure {
	t.Helper()
	dir, err := os.MkdirTemp(t.TempDir(), "walk")
	if err != nil {
		t.Fatal(err)
	}
	var handles [2]pinnedWalkReal
	for i := range handles {
		db, err := New(filepath.Join(dir, "cache.db"))
		if err != nil {
			t.Fatal(err)
		}
		defer db.Close()
		handles[i] = pinnedWalkReal{db}
	}
	model := pinnedWalkModel{pinnedmodel.New()}
	var markedAt int64
	model.Now = func() time.Time { return time.Unix(markedAt, 0) }
	before, vBefore := pinnedWalkAnswers(handles[0]), int64(0)
	listed, highest := map[int64]bool{}, int64(0)
	var own [2]int64 // the version each handle's latest changing call moved to
	for i, c := range calls {
		// One handle writes and the other reads: what one slk wrote,
		// another sees.
		db, other := handles[c.handle], handles[1-c.handle]
		// :agent pins at the wall clock: the model's clock takes the
		// second the store wrote, when this call spans it.
		from := time.Now().Unix()
		got := c.do(db)
		after := pinnedWalkAnswers(other)
		markedAt = from
		for _, ws := range pinnedWalkWorkspaces {
			for _, p := range after.pins[ws] {
				isNew := !slices.ContainsFunc(before.pins[ws], func(was pinned.Pin) bool { return was.Key == p.Key })
				if at := p.PinnedAt.Unix(); c.method == "MarkAgentThread" && isNew && at >= from && at <= time.Now().Unix() {
					markedAt = at
				}
			}
		}
		if want := c.do(model); got != want {
			return &pinnedWalkFailure{i, fmt.Sprintf("the store answered %q, the model %q", got, want)}
		}
		if want := pinnedWalkAnswers(model); after.text != want.text {
			return &pinnedWalkFailure{i, "the store and the model no longer answer alike.\nThe store:\n" + after.text + "The model:\n" + want.text}
		}
		vAfter, err := other.PinnedThreadsVersion()
		if err != nil {
			return &pinnedWalkFailure{i, "reading the version: " + err.Error()}
		}
		if want, _ := model.PinnedThreadsVersion(); vAfter != want {
			return &pinnedWalkFailure{i, fmt.Sprintf("the store's version is %d, the model's %d", vAfter, want)}
		}
		if vAfter != vBefore {
			own[c.handle] = vAfter
		}
		for h, want := range own {
			if got := handles[h].PinnedThreadsOwnVersion(); got != want {
				return &pinnedWalkFailure{i, fmt.Sprintf("handle %d says its latest write moved the pins to version %d; it was %d (the call was handle %d's, and the version went from %d to %d): a slk takes PinnedThreadsOwnVersion for its own write and reads nothing at that version, so it must be the version this handle's write moved to, set in writePinnedThreads", h, got, want, c.handle, vBefore, vAfter)}
			}
		}
		switch changed := after.text != before.text; {
		case c.method == pinnedWalkOlderMark && vAfter == vBefore:
			// That build knows no version: no slk learns of its mark
			// until another write moves one.
		case changed && vAfter != vBefore+1:
			return &pinnedWalkFailure{i, fmt.Sprintf("the call changed what a reader is answered and the version moved by %d: another slk reads the pins again only when it moves by one write", vAfter-vBefore)}
		case !changed && vAfter != vBefore:
			if _, allowed := pinnedWalkVersionMoves[c.method]; !allowed {
				return &pinnedWalkFailure{i, fmt.Sprintf("the call changed nothing a reader is answered and the version moved by %d: every slk on the cache reads the pins again for nothing. Make %s leave the version when it changes no row (as SavePinnedThread's IS NOT does), or list it in pinnedWalkVersionMoves with why", vAfter-vBefore, c.method)}
			}
			moved[c.method] = true
		}
		for _, ws := range pinnedWalkWorkspaces {
			for _, g := range after.groups[ws] {
				if !slices.ContainsFunc(after.pins[ws], func(p pinned.Pin) bool { return p.ThreadGroup == g.ID }) {
					return &pinnedWalkFailure{i, fmt.Sprintf("group %d of %s is listed and no pinned thread is in it", g.ID, ws)}
				}
				// The walk's own Undo numbers a group itself (the
				// PlacePinnedThreadBack op): the store numbered none
				// of those, so its rule for a new id is not in play.
				if !listed[g.ID] && g.ID <= highest && c.method != "PlacePinnedThreadBack" {
					return &pinnedWalkFailure{i, fmt.Sprintf("a new group took id %d, and id %d was listed before it: a row restored with an old group's id would land in the new group", g.ID, highest)}
				}
			}
			for _, g := range after.groups[ws] {
				listed[g.ID], highest = true, max(highest, g.ID)
			}
		}
		for k, marked := range after.marked {
			if isPinned := slices.ContainsFunc(after.pins[k.Team], func(p pinned.Pin) bool { return p.Key == k }); marked != isPinned {
				return &pinnedWalkFailure{i, fmt.Sprintf("%v is marked=%v and pinned=%v: a mark is a pin", k, marked, isPinned)}
			}
		}
		before, vBefore = after, vAfter
	}
	return nil
}

// pinnedWalkShrink is the shortest run it finds, by leaving calls out of
// calls, that still fails.
func pinnedWalkShrink(t *testing.T, calls []pinnedWalkOp) []pinnedWalkOp {
	t.Helper()
	fails := func(c []pinnedWalkOp) bool { return pinnedWalkRun(t, c, map[string]bool{}) != nil }
	for chunk := max(len(calls)/2, 1); len(calls) > 1; chunk = max(chunk/2, 1) {
		cut := false
		for at := 0; at+chunk <= len(calls); {
			if without := append(slices.Clone(calls[:at]), calls[at+chunk:]...); fails(without) {
				calls, cut = without, true
			} else {
				at += chunk
			}
		}
		if chunk == 1 && !cut {
			break
		}
	}
	return calls
}

func pinnedWalkText(calls []pinnedWalkOp) string {
	var b strings.Builder
	for i, c := range calls {
		fmt.Fprintf(&b, "  %2d. slk %d: %s\n", i+1, c.handle+1, c.call)
	}
	return b.String()
}

// pinnedWalk runs one seed's walk and, when it fails, reports the seed,
// the shortest failing run and what did not hold in it.
func pinnedWalk(t *testing.T, seed uint64, steps int, moved map[string]bool) {
	t.Helper()
	calls := pinnedWalkCalls(seed, steps)
	f := pinnedWalkRun(t, calls, moved)
	if f == nil {
		return
	}
	short := pinnedWalkShrink(t, calls[:f.step+1])
	last := pinnedWalkRun(t, short, map[string]bool{})
	t.Fatalf("pinned walk, seed %d, failed at call %d of %d. Run it again with: tools/go.sh test ./internal/cache/ -run TestPinnedWalk_TheStoreAnswersAsTheModel -pinnedwalk.seed=%d -pinnedwalk.steps=%d\nThe shortest run that still fails (%d calls):\n%sAt its last call: %s",
		seed, f.step+1, steps, seed, steps, len(short), pinnedWalkText(short), last.why)
}

func TestPinnedWalk_TheStoreAnswersAsTheModel(t *testing.T) {
	moved := map[string]bool{}
	if *pinnedWalkSeed != 0 {
		pinnedWalk(t, *pinnedWalkSeed, *pinnedWalkSteps, moved)
		return
	}
	for _, seed := range []uint64{1, 2, 3} {
		pinnedWalk(t, seed, pinnedWalkSuiteSteps, moved)
	}
	for m, why := range pinnedWalkVersionMoves {
		if !moved[m] {
			t.Errorf("pinnedWalkVersionMoves lists %s (%s), and no walk saw it move the version for nothing: take it off the list", m, why)
		}
	}
}

// The walk's Undo names a group by a number the store may never have had
// (PlacePinnedThreadBack, above), so it can make group 3 and then group 2.
// Neither is a group the store numbered: no row holds an old group's id
// that the second could take over, and the walk passes such a run.
func TestPinnedWalk_AGroupTheWalkNumberedIsNotOneTheStoreNumbered(t *testing.T) {
	one, two := pinnedWalkKeys[0], pinnedWalkKeys[1]
	save := func(handle int, k pinned.Key) pinnedWalkOp {
		p := pinned.Pin{Key: k, PinnedAt: time.Unix(1700000000, 0)}
		return pinnedWalkOp{method: "SavePinnedThread", call: "SavePinnedThread(" + pinnedWalkPinText(p) + ")", handle: handle,
			do: func(s pinnedWalkStore) string { return pinnedWalkErr(s.SavePinnedThread(p)) }}
	}
	back := func(k pinned.Key, id int64) pinnedWalkOp {
		g := pinned.ThreadGroup{ID: id, Team: k.Team, Name: "DEPLOYS", PlaceAt: pinnedWalkPlace(1700000000000000001)}
		return pinnedWalkOp{method: "PlacePinnedThreadBack", call: fmt.Sprintf("PlacePinnedThreadBack(%v, %+v)", k, g), handle: 1,
			do: func(s pinnedWalkStore) string {
				return pinnedWalkErr(s.PlacePinnedThreadBack(k, g, pinnedWalkPlace(1700000000000000001), time.Unix(1700000000, 0)))
			}}
	}
	calls := []pinnedWalkOp{save(0, two), save(1, one), back(one, 3), back(two, 2)}
	if f := pinnedWalkRun(t, calls, map[string]bool{}); f != nil {
		t.Fatalf("the walk fails a run the store handles as it should:\n%sAt call %d: %s", pinnedWalkText(calls), f.step+1, f.why)
	}
}

// The walk must reach what it is for: a run that pins nothing, groups
// nothing or claims nothing would pass whatever the store did.
func TestPinnedWalk_ReachesTheCasesItIsFor(t *testing.T) {
	reached := map[string]bool{}
	note := func(what string, ok bool) {
		if ok {
			reached[what] = true
		}
	}
	model := pinnedWalkModel{pinnedmodel.New()}
	model.Now = func() time.Time { return time.Unix(1700000000, 0) }
	olderChanged, remade := 0, 0
	for _, seed := range []uint64{1, 2, 3} {
		for _, c := range pinnedWalkCalls(seed, pinnedWalkSuiteSteps) {
			vBefore, _ := model.PinnedThreadsVersion()
			seenBefore := pinnedWalkAnswers(model)
			before, listedBefore := seenBefore.text, pinnedWalkListed(seenBefore)
			answer := c.do(model)
			vAfter, _ := model.PinnedThreadsVersion()
			seenAfter := pinnedWalkAnswers(model)
			after, listedAfter := seenAfter.text, pinnedWalkListed(seenAfter)
			note("a call of "+c.method, true)
			note("a call of "+c.method+" that changed an answer", after != before)
			note("a refusal: "+answer, strings.HasPrefix(answer, "refused") || strings.Contains(answer, " refused"))
			note("a call that changed nothing and left the version", after == before && vAfter == vBefore)
			stale := c.method == "ChangePinnedThread" && !strings.Contains(c.call, "was as stored,")
			note("a change made on a pin read long ago that wrote nothing", stale && after == before)
			note("a change made on a pin read long ago whose columns still held", stale && after != before)
			note("a change that landed on a thread an older build marked", c.method == "ChangePinnedThread" && model.OlderChanged > olderChanged)
			for _, col := range pinnedWalkColumns {
				note("a change refused because "+col.name+" alone had moved on",
					strings.Contains(c.call, "but for "+col.name+",") && answer == "pinned=true ok" && after == before)
			}
			olderChanged = model.OlderChanged
			placed := strings.HasPrefix(c.method, "PlacePinnedThread")
			note("a place that made room", placed && !strings.Contains(c.call, "room []") && answer == "ok" && after != before)
			note("a place whose room is places the entries hold, which changed nothing", placed && !strings.Contains(c.call, "room []") && answer == "ok" && after == before)
			undo := strings.Contains(c.call, "the group the drag took it out of")
			note("a group listed again by a thread placed back in it", undo && len(listedAfter) > len(listedBefore) && model.Remade == remade)
			note("a group made again by the Undo of the drag that emptied it", undo && len(listedAfter) > len(listedBefore) && model.Remade > remade)
			note("a group made again round a thread whose row held its id", strings.Contains(c.call, "where it is, its group as") && model.Remade > remade)
			remade = model.Remade
			note("a title claim won", answer == "claimed=true ok")
			note("a title claim lost", answer == "claimed=false ok")
			note("a verdict claim won", strings.Contains(answer, "claimed=true") && c.method == "ClaimPinnedThreadVerdict")
			note("a verdict claim that found the verdict stored", c.method == "ClaimPinnedThreadVerdict" && strings.Contains(answer, `pinned=true verdict="`) && !strings.Contains(answer, `verdict=""`))
			for _, ws := range pinnedWalkWorkspaces {
				pins, _ := model.PinnedThreads(ws)
				groups, _ := model.PinnedThreadGroups(ws)
				note("three threads pinned at once", len(pins) >= 3)
				note("two groups listed at once", len(groups) >= 2)
				note("a thread with no Slack thread pinned", slices.ContainsFunc(pins, func(p pinned.Pin) bool { return !p.HasSlack() }))
				note("a thread with no Slack thread in a group", slices.ContainsFunc(pins, func(p pinned.Pin) bool {
					return !p.HasSlack() && slices.ContainsFunc(groups, func(g pinned.ThreadGroup) bool { return g.ID == p.ThreadGroup })
				}))
				note("a thread that keeps the id of a group that is gone", slices.ContainsFunc(pins, func(p pinned.Pin) bool {
					return p.ThreadGroup != 0 && !slices.ContainsFunc(groups, func(g pinned.ThreadGroup) bool { return g.ID == p.ThreadGroup })
				}))
				note("a pin with a title", slices.ContainsFunc(pins, func(p pinned.Pin) bool { return p.AutoTitle != "" || p.TypedTitle != "" }))
				note("a pin with a first prompt", slices.ContainsFunc(pins, func(p pinned.Pin) bool { return p.FirstPrompt != "" }))
			}
		}
	}
	want := []string{
		"a refusal: refused: that group is gone", "a refusal: refused: that thread is not pinned",
		"a refusal: refused: workspace and thread required", "a refusal: id=0 refused: that thread is not pinned",
		"a refusal: refused: making room", "a place that made room",
		"a place whose room is places the entries hold, which changed nothing",
		"a group listed again by a thread placed back in it",
		"a group made again by the Undo of the drag that emptied it",
		"a group made again round a thread whose row held its id",
		"a call that changed nothing and left the version", "a title claim won", "a title claim lost",
		"a change made on a pin read long ago that wrote nothing", "a change made on a pin read long ago whose columns still held",
		"a change that landed on a thread an older build marked",
		"a verdict claim won", "a verdict claim that found the verdict stored",
		"three threads pinned at once", "two groups listed at once", "a thread with no Slack thread pinned",
		"a thread with no Slack thread in a group", "a thread that keeps the id of a group that is gone",
		"a pin with a title", "a pin with a first prompt",
	}
	for i, col := range pinnedWalkColumns {
		want = append(want, "a change refused because "+col.name+" alone had moved on")
		if len(pinnedWalkColumns) != len(pinnedChangeColumns) || col.name != pinnedChangeColumns[i].name {
			t.Errorf("pinnedWalkColumns has %s where pinnedChangeColumns (pinnedthreadchange_fork.go) has another column or none: give the walk every column a change may write, in that order", col.name)
		}
	}
	for m := range pinnedWalkOps {
		want = append(want, "a call of "+m)
		if m != "ClaimPinnedThreadTitle" && m != "NotePinnedThreadTitleFailed" && m != "ClaimPinnedThreadVerdict" && m != "ReleasePinnedThreadVerdict" {
			want = append(want, "a call of "+m+" that changed an answer")
		}
	}
	sort.Strings(want)
	for _, w := range want {
		if !reached[w] {
			t.Errorf("the walk's three seeds never reached %s: it would pass whatever the store did there. Widen the walk (pinnedWalkCalls) until it does", w)
		}
	}
}

// pinnedTableMethods is the exported methods of DB that name the pinned
// threads' tables, in their own body or in a function of this package
// they call, read from the package's source; exported is every exported
// method of DB.
func pinnedTableMethods(t *testing.T) (pinnedTables []string, exported map[string]bool) {
	t.Helper()
	fset := token.NewFileSet()
	pkgs, err := parser.ParseDir(fset, ".", func(fi os.FileInfo) bool { return !strings.HasSuffix(fi.Name(), "_test.go") }, 0)
	if err != nil {
		t.Fatal(err)
	}
	names := map[string]bool{}     // a function that names a pinned table itself
	calls := map[string][]string{} // each function's callees, by name
	exported = map[string]bool{}
	for _, pkg := range pkgs {
		for _, f := range pkg.Files {
			for _, d := range f.Decls {
				fn, ok := d.(*ast.FuncDecl)
				if !ok || fn.Body == nil {
					continue
				}
				name, recv := fn.Name.Name, ""
				if fn.Recv != nil && len(fn.Recv.List[0].Names) == 1 {
					recv = fn.Recv.List[0].Names[0].Name
					if star, ok := fn.Recv.List[0].Type.(*ast.StarExpr); ok && fn.Name.IsExported() {
						if id, ok := star.X.(*ast.Ident); ok && id.Name == "DB" {
							exported[name] = true
						}
					}
				}
				ast.Inspect(fn.Body, func(n ast.Node) bool {
					switch n := n.(type) {
					case *ast.BasicLit:
						// The version's table is not a pinned row: a session's
						// record moves it too.
						sql := strings.ReplaceAll(n.Value, "agent_thread_marks_version", "")
						if n.Kind == token.STRING && (strings.Contains(sql, "agent_thread_marks") || strings.Contains(sql, "pinned_thread_groups")) {
							names[name] = true
						}
					case *ast.CallExpr:
						// A call of a function of this package, or of a
						// method on the receiver.
						switch f := n.Fun.(type) {
						case *ast.Ident:
							calls[name] = append(calls[name], f.Name)
						case *ast.SelectorExpr:
							if x, ok := f.X.(*ast.Ident); ok && x.Name == recv {
								calls[name] = append(calls[name], f.Sel.Name)
							}
						}
					}
					return true
				})
			}
		}
	}
	for grew := true; grew; {
		grew = false
		for fn, callees := range calls {
			if names[fn] {
				continue
			}
			for _, c := range callees {
				if names[c] {
					names[fn], grew = true, true
					break
				}
			}
		}
	}
	for m := range exported {
		if names[m] {
			pinnedTables = append(pinnedTables, m)
		}
	}
	sort.Strings(pinnedTables)
	return pinnedTables, exported
}

// A pinned method the walk does not call is a rule of the store no check
// holds.
func TestPinnedWalk_CallsEveryPinnedMethod(t *testing.T) {
	walked := map[string]bool{}
	for m := range pinnedWalkOps {
		if m != pinnedWalkOlderMark {
			walked[m] = true
		}
	}
	for _, m := range pinnedWalkReads {
		walked[m] = true
	}
	methods, exported := pinnedTableMethods(t)
	if len(methods) < 10 {
		t.Fatalf("found %d methods of DB that name the pinned tables (%v): the search of the source is broken", len(methods), methods)
	}
	for _, m := range methods {
		_, left := pinnedWalkLeftOut[m]
		if !walked[m] && !left {
			t.Errorf("DB.%s reads or writes the pinned threads' tables and the walk never calls it. Add how to draw a call of it to pinnedWalkOps in internal/cache/pinnedwalk_fork_test.go and what it does to internal/cache/pinnedmodel, or list it in pinnedWalkLeftOut with why", m)
		}
		if walked[m] && left {
			t.Errorf("DB.%s is walked and listed in pinnedWalkLeftOut: take it off the list", m)
		}
	}
	for m := range walked {
		if !exported[m] {
			t.Errorf("the walk calls %s, which is no exported method of DB: it was renamed or removed", m)
		}
	}
	for m := range pinnedWalkLeftOut {
		if !slices.Contains(methods, m) {
			t.Errorf("pinnedWalkLeftOut lists %s, which is no method of DB that names the pinned tables", m)
		}
	}
}

// A column the model has no field for is a column whose rule the walk
// cannot hold.
func TestPinnedWalk_TheModelKnowsEveryColumn(t *testing.T) {
	db := newPaneStateTestDB(t)
	for table, want := range map[string][]string{"agent_thread_marks": pinnedmodel.Columns(), "pinned_thread_groups": pinnedmodel.GroupColumns()} {
		rows, err := db.conn.Query(`SELECT name FROM pragma_table_info(?)`, table)
		if err != nil {
			t.Fatal(err)
		}
		var got []string
		for rows.Next() {
			var name string
			if err := rows.Scan(&name); err != nil {
				t.Fatal(err)
			}
			got = append(got, name)
		}
		rows.Close()
		sort.Strings(got)
		want = slices.Clone(want)
		sort.Strings(want)
		if !slices.Equal(got, want) {
			t.Errorf("%s has columns %v and the model keeps %v. Give internal/cache/pinnedmodel a field for the new column, say in the method that writes it what it does, and name it in pinnedmodel.Columns", table, got, want)
		}
	}
}

// A field of Pin the walk never sets is never written through
// SavePinnedThread in the walk, so its column's rule is not checked.
func TestPinnedWalk_SetsEveryPinField(t *testing.T) {
	typ := reflect.TypeOf(pinned.Pin{})
	var got []string
	for i := range typ.NumField() {
		got = append(got, typ.Field(i).Name)
	}
	if !slices.Equal(got, pinnedWalkPinFields) {
		t.Errorf("pinned.Pin has fields %v and the walk sets %v. Set the new field in pinnedWalkPin, print it in pinnedWalkPinText, and name it in pinnedWalkPinFields", got, pinnedWalkPinFields)
	}
}
