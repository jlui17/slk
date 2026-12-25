package gui

import (
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// followState is a pinned open thread whose header has the follow
// control f with the session's word w.
func followState(f Follow, w pinned.Word, line pinned.SessionLine) ThreadState {
	return ThreadState{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.000100", Title: "Kiosk receipt layout", Where: "kiosk-app", Glyph: "hash",
		Pinned: true, Follow: f, Session: w, Line: line}
}

// The header's Claude Code control: the Follow button sends
// start-session, the unset button sends nothing, the chip shows or hides
// the session's panel ("panel", the page's own move) but on a stopped
// session, where it starts a new one; no control is drawn for FollowNone. Every one names the key s.
func TestRenderThreadStateFollowControl(t *testing.T) {
	word := func(s pinned.SessionState) pinned.Word {
		return pinned.SessionWord(pinned.Session{State: s}, time.Time{})
	}
	cases := []struct {
		name   string
		v      ThreadState
		action string // the control's data-action, "" for none
		has    []string
	}{
		{"none", followState(FollowNone, pinned.Word{}, pinned.SessionLine{}), "", nil},
		{"start", followState(FollowStart, pinned.Word{}, pinned.SessionLine{}), "panel", []string{`aria-label="Claude Code"`, `Claude<span class="long"> Code</span>`}},
		{"unset", followState(FollowUnset, pinned.Word{}, pinned.SessionLine{}), "", []string{`aria-disabled="true"`, "Set [claude_code] in config.toml to follow threads"}},
		{"following", followState(FollowChip, word(pinned.StateFollowing), pinned.SessionLine{}), "panel", []string{`data-s="following"`, `<span class="lbl">Claude Code</span>`, ">Following</span>"}},
		{"working", followState(FollowChip, word(pinned.StateWorking), pinned.SessionLine{}), "panel", []string{`data-s="session-working"`, ">Working</span>", `class="i spin"`}},
		{"asks", followState(FollowChip, word(pinned.StateAsks), pinned.SessionLine{}), "panel", []string{`data-s="session-waits"`, ">Waits for you</span>"}},
		{"stopped", followState(FollowChip, word(pinned.StateStopped), pinned.SessionLine{}), "panel", []string{`data-s="stopped"`, ">Stopped</span>", `aria-label="Claude Code session"`}},
	}
	for _, c := range cases {
		got := renderThreadState(c.v)
		slot := between(got, `data-slot="session">`, `</span><button`)
		if c.name == "none" {
			if slot != "" {
				t.Errorf("none: the session slot holds %q", slot)
			}
			continue
		}
		action := between(slot, `data-action="`, `"`)
		if action != c.action {
			t.Errorf("%s: the control sends %q, want %q", c.name, action, c.action)
		}
		if c.name != "unset" && !strings.Contains(slot, `data-key="session"`) {
			t.Errorf("%s: the control names no key: %s", c.name, slot)
		}
		if c.name == "unset" && strings.Contains(slot, "data-key") {
			t.Errorf("unset: the control names a key: %s", slot)
		}
		for _, h := range c.has {
			if !strings.Contains(slot, h) {
				t.Errorf("%s: the control has no %s: %s", c.name, h, slot)
			}
		}
		// Where a start can be sent (no session, a stopped one) the slot
		// holds, after its control and hidden, the chip the page shows
		// while a start is on its way: Working's chip with the word
		// Starting.
		// Beside a stopped one it also holds the chip of a continue on its
		// way, the same chip with the word Continuing.
		continuing := `<button type="button" class="ts-chip" data-action="panel" data-key="session" data-s="session-working" data-continuing hidden `
		if at := strings.Index(slot, continuing); (at > 0) != (c.name == "stopped") || (at > 0 && (!strings.Contains(slot[at:], ">Continuing</span>") || !strings.Contains(slot[at:], `class="i spin"`))) {
			t.Errorf("%s: the slot's chip of a continue on its way (want one beside a stopped session only, Working's with the word Continuing): %s", c.name, slot)
		}
		starting := `<button type="button" class="ts-chip" data-action="panel" data-key="session" data-s="session-working" data-starting hidden `
		wantStarting := c.name == "start" || c.name == "stopped"
		if n := strings.Count(slot, "data-starting"); (n == 1) != wantStarting || (n == 0) == wantStarting {
			t.Errorf("%s: the slot holds %d chips of a start on its way, want one: %v: %s", c.name, n, wantStarting, slot)
		}
		if at := strings.Index(slot, starting); wantStarting && (at <= 0 || !strings.Contains(slot[at:], ">Starting</span>") || !strings.Contains(slot[at:], `class="i spin"`)) {
			t.Errorf("%s: the chip of a start on its way is not Working's, hidden, after the control, with the word Starting: %s", c.name, slot)
		}
	}
}

// The line above the box says what the session asks and shows its
// panel; without a session that asks the slot is empty.
func TestRenderThreadStateSessionLine(t *testing.T) {
	ask := followState(FollowChip, pinned.Word{}, pinned.SessionLine{Lead: "Your Claude Code session asks:", Text: "May it run Bash: git push?", Button: "Answer"})
	got := between(renderThreadState(ask), `data-slot="line">`, `</div></div>`)
	for _, h := range []string{"<b>Your Claude Code session asks:</b> May it run Bash: git push?", `data-action="panel"`, `data-key="session"`, ">Answer</button>"} {
		if !strings.Contains(got, h) {
			t.Errorf("the line has no %s: %s", h, got)
		}
	}
	if got := renderThreadState(followState(FollowChip, pinned.Word{}, pinned.SessionLine{})); !strings.Contains(got, `<div class="ts-line" data-slot="line"></div>`) {
		t.Errorf("with nothing asked the line is drawn: %s", got)
	}
}

// Every string of the follow control and the line is escaped.
func TestRenderThreadStateFollowEscapes(t *testing.T) {
	bad := `<script>x</script>"'`
	v := followState(FollowChip, pinned.Word{Kind: pinned.Kind(bad), Text: bad, Shape: pinned.ShapeRing, Tone: pinned.Tone(bad)}, pinned.SessionLine{Lead: bad, Text: bad, Button: "Show"})
	got := renderThreadState(v)
	for _, b := range []string{"<script>", `"'`, `x</script>`} {
		if strings.Contains(got, b) {
			t.Errorf("the part holds %s unescaped:\n%s", b, got)
		}
	}
}

// The sessions line counts and names the most urgent word, and the list
// has one row per session; with no session the slot is empty.
func TestRenderPinnedSessions(t *testing.T) {
	if got := pinnedSessionsHTML(PinnedSessions{}); got != "" {
		t.Errorf("no session draws %q", got)
	}
	waits := pinned.SessionWord(pinned.Session{State: pinned.StateAsks}, time.Time{})
	following := pinned.SessionWord(pinned.Session{State: pinned.StateFollowing}, time.Time{})
	got := pinnedSessionsHTML(PinnedSessions{Line: "2 sessions", Word: waits, Rows: []PinnedSessionRow{
		{Key: pinned.Key{Team: "T1", Channel: "C1", Thread: "1.000100"}, Title: "Kiosk receipt layout", Folder: "~/src/tidewater/kiosk", Started: "started 3 h ago", Word: waits},
		{Key: pinned.Key{Team: "T1", Channel: "C2", Thread: "2.000100"}, Title: "Van rota", Folder: "~/src/tidewater/ops", Word: following},
	}})
	for _, h := range []string{`data-nav="sessions"`, `class="pn-sessline pn-stop"`, ">2 sessions</span>", ">Waits for you</span>", "Claude Code sessions on this Mac",
		`data-key="C1/1.000100"`, "· started 3 h ago", `data-key="C2/2.000100"`, ">~/src/tidewater/ops</span></span></div>"} {
		if !strings.Contains(got, h) {
			t.Errorf("the sessions line has no %s: %s", h, got)
		}
	}
	if n := strings.Count(got, `class="pn-sr"`); n != 2 {
		t.Errorf("the list has %d rows; want 2", n)
	}
}

// between is the text of s after the first from, up to the next to.
func between(s, from, to string) string {
	_, rest, ok := strings.Cut(s, from)
	if !ok {
		return ""
	}
	got, _, _ := strings.Cut(rest, to)
	return got
}
