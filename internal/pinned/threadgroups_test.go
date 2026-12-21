package pinned

import (
	"math/rand/v2"
	"reflect"
	"strings"
	"testing"
)

func TestThreadGroupName(t *testing.T) {
	long := strings.Repeat("ab", 50)
	for _, c := range []struct{ raw, want string }{
		{"Release", "Release"},
		{"  Release  ", "Release"},
		{`<b>"Q&A"</b>`, `<b>"Q&A"</b>`},
		{"Kiosk 🚀 launch", "Kiosk 🚀 launch"},
		{"Desk 👩‍💻", "Desk 👩‍💻"},
		{"\u200bDock", "\u200bDock"},
		{"שחרור גרסה", "שחרור גרסה"},
		{long, long[:80]},
		{strings.Repeat("é", 90), strings.Repeat("é", 80)},
		{strings.Repeat("x", 79) + " y", strings.Repeat("x", 79)},
	} {
		got, err := ThreadGroupName(c.raw)
		if err != nil || got != c.want {
			t.Errorf("ThreadGroupName(%q) = %q, %v; want %q", c.raw, got, err, c.want)
		}
	}
	for _, raw := range []string{"", "   ", "two\nlines", "tab\there", "bell\a", "del\x7f", "line\u2028sep", "para\u2029sep",
		"\u200b\u200b\u200b", "\ufeff", "\u3164\u3164", " \u200b \u2060 ", "\u00ad",
		"abc\u202edef", "a\u202ab", "a\u2066b\u2069", "a\u2067b", "\u2068x\u2069"} {
		if got, err := ThreadGroupName(raw); err == nil {
			t.Errorf("ThreadGroupName(%q) = %q, want it refused", raw, got)
		}
	}
}

func TestThreadGroupIcon(t *testing.T) {
	for _, raw := range []string{"", " ", "🚀", "❤️", "👍🏽", "👩‍💻", "🏳️‍🌈", "🇯🇵", "R", "R2", "αβ", "é", "é", "字",
		"1️⃣", "1⃣", "#️⃣", "*⃣", "👨‍👩‍👧‍👦", "🏴\U000E0067\U000E0062\U000E0073\U000E0063\U000E0074\U000E007F"} {
		got, err := ThreadGroupIcon(raw)
		if err != nil || got != strings.TrimSpace(raw) {
			t.Errorf("ThreadGroupIcon(%q) = %q, %v; want it kept", raw, got, err)
		}
	}
	for _, raw := range []string{"ABC", "🚀🚀", "a🚀", "<", "&", "\"", "a b", "‍🚀", "🚀‍", "́e", "🇯", "x\ny",
		strings.TrimSuffix(strings.Repeat("😀\u200d", 50), "\u200d"), "a" + strings.Repeat("\u0301", 500), "🏴" + strings.Repeat("\U000E0061", 5000),
		"a" + strings.Repeat("\u0301", 16), "x⃣", "11⃣"} {
		if got, err := ThreadGroupIcon(raw); err == nil {
			t.Errorf("ThreadGroupIcon(%q) = %q, want it refused", raw, got)
		}
	}
}

func groupsOf(m map[string]int64) func(Key) int64 {
	return func(k Key) int64 { return m[k.Thread] }
}

func keysOfBlocks(bs []Block) [][]string {
	var out [][]string
	for _, b := range bs {
		var ks []string
		for _, k := range b.Keys {
			ks = append(ks, k.Thread)
		}
		out = append(out, ks)
	}
	return out
}

// A group's block sits at its first member's place, which Order made its
// most urgent; the rows around it keep their order.
func TestBlocksSitAtTheFirstMember(t *testing.T) {
	top := []Key{key("a"), key("b"), key("c"), key("d"), key("e")}
	got := Blocks([][]Key{top}, groupsOf(map[string]int64{"b": 7, "e": 7, "d": 9}), Key{})
	want := [][]string{{"a"}, {"b", "e"}, {"c"}, {"d"}}
	if g := keysOfBlocks(got[0]); !reflect.DeepEqual(g, want) {
		t.Fatalf("blocks = %v, want %v", g, want)
	}
	if got[0][1].ThreadGroup != 7 || got[0][3].ThreadGroup != 9 || got[0][0].ThreadGroup != 0 {
		t.Fatalf("groups = %+v", got[0])
	}
}

// The block of the open thread sits where the open thread is, so a
// sibling that turns urgent does not take the block from under the
// reader.
func TestBlocksKeepTheOpenThreadsPlace(t *testing.T) {
	top := []Key{key("b"), key("a"), key("c"), key("open"), key("d")}
	got := Blocks([][]Key{top}, groupsOf(map[string]int64{"b": 7, "open": 7}), key("open"))
	want := [][]string{{"a"}, {"c"}, {"b", "open"}, {"d"}}
	if g := keysOfBlocks(got[0]); !reflect.DeepEqual(g, want) {
		t.Fatalf("blocks = %v, want %v", g, want)
	}
}

// Members under a later label join the block in the part where the
// block sits.
func TestBlocksGatherAcrossParts(t *testing.T) {
	got := Blocks([][]Key{{key("a"), key("b")}, {key("q1"), key("q2")}}, groupsOf(map[string]int64{"b": 3, "q2": 3}), Key{})
	if g := keysOfBlocks(got[0]); !reflect.DeepEqual(g, [][]string{{"a"}, {"b", "q2"}}) {
		t.Fatalf("top = %v", g)
	}
	if g := keysOfBlocks(got[1]); !reflect.DeepEqual(g, [][]string{{"q1"}}) {
		t.Fatalf("quiet = %v", g)
	}
}

// Over random lists and groups: every key shows once, each group is one
// block, and the ungrouped rows and each group's members keep the order
// they had.
func TestBlocksProperties(t *testing.T) {
	r := rand.New(rand.NewPCG(7, 11))
	for range 2000 {
		n := r.IntN(12)
		var top []Key
		groups := map[string]int64{}
		for i := range n {
			id := string(rune('a' + i))
			top = append(top, key(id))
			groups[id] = int64(r.IntN(4))
		}
		open := Key{}
		if n > 0 && r.IntN(2) == 0 {
			open = top[r.IntN(n)]
		}
		got := Blocks([][]Key{top}, groupsOf(groups), open)[0]
		seen := map[Key]bool{}
		seenGroup := map[int64]bool{}
		var flat []Key
		for _, b := range got {
			if b.ThreadGroup != 0 {
				if seenGroup[b.ThreadGroup] {
					t.Fatalf("group %d drawn twice: %v", b.ThreadGroup, keysOfBlocks(got))
				}
				seenGroup[b.ThreadGroup] = true
			} else if len(b.Keys) != 1 {
				t.Fatalf("ungrouped block with %d keys", len(b.Keys))
			}
			for _, k := range b.Keys {
				if seen[k] || groups[k.Thread] != b.ThreadGroup {
					t.Fatalf("key %v twice or in the wrong block: %v", k, keysOfBlocks(got))
				}
				seen[k] = true
				flat = append(flat, k)
			}
		}
		if len(flat) != n {
			t.Fatalf("drew %d keys of %d", len(flat), n)
		}
		order := func(ks []Key, g int64) []Key {
			var out []Key
			for _, k := range ks {
				if groups[k.Thread] == g {
					out = append(out, k)
				}
			}
			return out
		}
		for g := range int64(4) {
			if !reflect.DeepEqual(order(flat, g), order(top, g)) {
				t.Fatalf("group %d's order changed: %v from %v", g, keysOfBlocks(got), top)
			}
		}
	}
}

// A grouped thread whose agent works stays in the list with its group;
// an ungrouped one goes to Working as before.
func TestOrderKeepsAWorkingGroupedThreadInTheList(t *testing.T) {
	grouped := th("g", agent(AgentWorking), func(t *Thread) { t.ThreadGroup = 5 })
	loose := th("w", agent(AgentWorking))
	quiet := th("q")
	s := Order([]Thread{grouped, loose, quiet}, nil, now, DefaultOptions())
	if !slicesHas(s.Top, key("g")) || slicesHas(s.Working, key("g")) {
		t.Fatalf("grouped working thread: Top %v, Working %v", s.Top, s.Working)
	}
	if !slicesHas(s.Working, key("w")) {
		t.Fatalf("ungrouped working thread not in Working: %v", s.Working)
	}
}

func slicesHas(ks []Key, k Key) bool {
	for _, x := range ks {
		if x == k {
			return true
		}
	}
	return false
}
