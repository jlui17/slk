package pinned

import (
	"errors"
	"strings"
	"time"
	"unicode"
)

// ErrThreadGroupGone is the store's refusal of a write that names a
// thread group that is not there: one of another workspace, or one that
// went since the slk that writes read the store, another slk having
// ungrouped it. slk says it in its own words (internal/ui,
// pinnedWriteFailure).
var ErrThreadGroupGone = errors.New("that group is gone")

// ThreadGroup is a named set of pinned threads that the reader made: the
// sidebar draws its members in the list as one block under a header
// (docs/fork.md, "Thread groups"). A thread is in one group at most
// (Pin.ThreadGroup) and groups do not nest.
type ThreadGroup struct {
	ID   int64
	Team string
	Name string
	Icon string // "" for none, else one emoji or one or two letters or digits
	// PlaceAt is the place he gave the group by hand, zero for none
	// (place.go).
	PlaceAt time.Time
}

// ThreadGroupNameMax is how many characters a group's name keeps.
const ThreadGroupNameMax = 80

var (
	errThreadGroupNameEmpty   = errors.New("a group needs a name")
	errThreadGroupNameControl = errors.New("a group's name cannot hold a tab, a new line or another control character")
	errThreadGroupNameBidi    = errors.New("a group's name cannot hold a character that reorders the text around it")
	errThreadGroupIcon        = errors.New("a group's icon is one emoji, or one or two letters or digits")
)

// ThreadGroupIconMax is how many characters (runes) an icon may hold: a
// long emoji sequence (a family, a flag of a region) fits, and a run of
// joined emoji or stacked marks does not.
const ThreadGroupIconMax = 16

// ThreadGroupName is raw as a group's name: trimmed and cut to
// ThreadGroupNameMax characters. A name with a control character or a
// character that reorders the text around it is refused, and so is one
// that shows nothing (only spaces, format and other invisible characters).
func ThreadGroupName(raw string) (string, error) {
	if strings.IndexFunc(raw, breaksLine) >= 0 {
		return "", errThreadGroupNameControl
	}
	if strings.IndexFunc(raw, reorders) >= 0 {
		return "", errThreadGroupNameBidi
	}
	name := strings.TrimSpace(raw)
	if r := []rune(name); len(r) > ThreadGroupNameMax {
		name = strings.TrimSpace(string(r[:ThreadGroupNameMax]))
	}
	if strings.TrimFunc(name, func(r rune) bool { return unicode.IsSpace(r) || invisible(r) }) == "" {
		return "", errThreadGroupNameEmpty
	}
	return name, nil
}

// reorders says r is a bidi embedding, override or isolate control,
// which would turn the text after it (the count, the row's words) around.
func reorders(r rune) bool {
	return (r >= 0x202A && r <= 0x202E) || (r >= 0x2066 && r <= 0x2069)
}

// invisible says r shows as nothing: a format character or a default
// ignorable one (a zero-width space, a byte order mark, a Hangul filler).
func invisible(r rune) bool {
	return unicode.Is(unicode.Cf, r) || unicode.Is(unicode.Other_Default_Ignorable_Code_Point, r) || unicode.Is(unicode.Variation_Selector, r)
}

// breaksLine says r is a control character or a line or paragraph
// separator: none belongs in a one-line name.
func breaksLine(r rune) bool {
	return unicode.IsControl(r) || unicode.In(r, unicode.Zl, unicode.Zp)
}

// ThreadGroupIcon is raw as a group's icon, trimmed: "" (no icon), one or
// two letters or digits (with their combining marks), or one emoji (a
// flag, a keycap, a sequence joined by zero-width joiners, with its skin
// tone and presentation selectors), in ThreadGroupIconMax characters at
// most. Anything else is refused.
func ThreadGroupIcon(raw string) (string, error) {
	icon := strings.TrimSpace(raw)
	if icon == "" {
		return "", nil
	}
	if len([]rune(icon)) <= ThreadGroupIconMax && (iconLetters(icon) || iconEmoji(icon) || iconKeycap(icon)) {
		return icon, nil
	}
	return "", errThreadGroupIcon
}

// iconKeycap says s is a keycap emoji: a digit, # or *, its emoji
// selector if any, and the enclosing keycap.
func iconKeycap(s string) bool {
	rs := []rune(s)
	if len(rs) == 3 && rs[1] == 0xFE0F {
		rs = []rune{rs[0], rs[2]}
	}
	return len(rs) == 2 && rs[1] == 0x20E3 && (unicode.IsDigit(rs[0]) && rs[0] < 0x80 || rs[0] == '#' || rs[0] == '*')
}

// iconLetters says s is one or two letters or digits, each with any
// combining marks after it.
func iconLetters(s string) bool {
	n := 0
	for i, r := range []rune(s) {
		switch {
		case unicode.IsLetter(r) || unicode.IsDigit(r):
			n++
		case unicode.Is(unicode.Mn, r) || unicode.Is(unicode.Mc, r):
			if i == 0 {
				return false
			}
		default:
			return false
		}
	}
	return n >= 1 && n <= 2
}

// iconEmoji says s is one emoji: a pair of regional indicators (a flag),
// or pictographs joined by zero-width joiners, each with its selectors
// and modifiers.
func iconEmoji(s string) bool {
	rs := []rune(s)
	regional := func(r rune) bool { return r >= 0x1F1E6 && r <= 0x1F1FF }
	if len(rs) == 2 && regional(rs[0]) && regional(rs[1]) {
		return true
	}
	base := false // a pictograph since the last joiner
	for i, r := range rs {
		switch {
		case r == 0x200D: // zero-width joiner
			if !base || i == len(rs)-1 {
				return false
			}
			base = false
		case r == 0xFE0F || r == 0xFE0E || r == 0x20E3 || (r >= 0x1F3FB && r <= 0x1F3FF) || (r >= 0xE0020 && r <= 0xE007F):
			if !base {
				return false
			}
		case pictograph(r):
			if base {
				return false
			}
			base = true
		default:
			return false
		}
	}
	return base
}

// pictograph says r is a symbol an emoji starts from.
func pictograph(r rune) bool {
	if r >= 0x1F1E6 && r <= 0x1F1FF { // a regional indicator is half a flag
		return false
	}
	return unicode.Is(unicode.So, r) || (r >= 0x1F000 && r <= 0x1FAFF) || (r >= 0x2600 && r <= 0x27BF)
}

// Block is one entry of the list as the sidebar draws it: an ungrouped
// thread (ThreadGroup 0, one key), or one group's members.
type Block struct {
	ThreadGroup int64
	Keys        []Key
}

// Blocks is lists (the list's parts in drawing order: Top, then the
// rows under a label) as the sidebar draws them, each group's members
// together as one block. A block sits where its first member is, which
// in Order's ranking is its most urgent, or where open is when open is a
// member, so the block of the thread being read keeps its place.
// Members keep their order inside the block and come from every part; an
// ungrouped row keeps its order. groupOf names a key's group, 0 for none.
func Blocks(lists [][]Key, groupOf func(Key) int64, open Key) [][]Block {
	members := map[int64][]Key{}
	anchor := map[int64]Key{}
	for _, l := range lists {
		for _, k := range l {
			g := groupOf(k)
			if g == 0 {
				continue
			}
			if _, ok := anchor[g]; !ok || k == open {
				anchor[g] = k
			}
			members[g] = append(members[g], k)
		}
	}
	out := make([][]Block, len(lists))
	for i, l := range lists {
		for _, k := range l {
			switch g := groupOf(k); {
			case g == 0:
				out[i] = append(out[i], Block{Keys: []Key{k}})
			case anchor[g] == k:
				out[i] = append(out[i], Block{ThreadGroup: g, Keys: members[g]})
			}
		}
	}
	return out
}
