package gui

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/pinned"
)

// Every string in the thread-state part is escaped: the team, the
// thread, its title and place, the New line's reply and the sentence.
func TestRenderThreadStateEscapesEveryString(t *testing.T) {
	bad := `<script>x</script>"'`
	for _, v := range []ThreadState{
		{TeamID: bad},
		{TeamID: bad, ChannelID: bad, ThreadTS: bad, Title: bad, Where: bad, Glyph: bad, NewTS: bad,
			Sentence: pinned.Sentence{Word: pinned.Word{Kind: pinned.Kind(bad), Text: bad, Shape: pinned.ShapeArc, Tone: pinned.Tone(bad)}, Text: bad}},
		{TeamID: bad, ChannelID: bad, ThreadTS: bad, Title: bad, Where: bad, Pinned: true, Snoozed: true, Settled: true,
			Sentence: pinned.Sentence{Word: pinned.Word{Kind: pinned.Kind(bad), Text: bad, Shape: pinned.ShapeTriangle, Chip: true}, Text: bad, Button: "Wake"}},
		{TeamID: bad, ChannelID: bad, ThreadTS: bad, Listed: true, Sentence: pinned.Sentence{Text: bad, Key: bad}},
	} {
		got := renderThreadState(v)
		for _, b := range []string{"<script>", `"'`, `x</script>`} {
			if strings.Contains(got, b) {
				t.Errorf("the part holds %s unescaped:\n%s", b, got)
			}
		}
	}
}

// The zero part draws nothing; a workspace with no open thread says so.
func TestRenderThreadStateZeroAndNoThread(t *testing.T) {
	if got := renderThreadState(ThreadState{}); got != "" {
		t.Errorf("the zero part draws %q", got)
	}
	if got := renderThreadState(ThreadState{TeamID: "T1"}); !strings.Contains(got, "No thread is open.") || strings.Contains(got, "data-action") {
		t.Errorf("no thread open draws %q", got)
	}
}

// A sentence with a key shows it as a key cap before its full stop.
func TestRenderThreadStateSentenceNamesItsKey(t *testing.T) {
	got := renderThreadState(ThreadState{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.000001", Listed: true, Sentence: pinned.UnpinnedSentence()})
	if want := `<span class="tx">It stays in your sidebar until you close it <kbd>q</kbd>.</span>`; !strings.Contains(got, want) {
		t.Errorf("the listed thread's sentence is not %s:\n%s", want, got)
	}
}

// The controls follow the thread's state: Pin alone when it is not
// pinned; Snooze or Wake, Settle or Un-settle, and Unpin when it is.
func TestRenderThreadStateControls(t *testing.T) {
	actions := func(v ThreadState) []string {
		var out []string
		for _, c := range threadStateControls(v) {
			out = append(out, c.action)
		}
		return out
	}
	for _, c := range []struct {
		v    ThreadState
		want string
	}{
		{ThreadState{}, "pin-thread-in-place"},
		{ThreadState{Pinned: true}, "snooze settle-thread unpin-thread"},
		{ThreadState{Pinned: true, Snoozed: true}, "wake-thread settle-thread unpin-thread"},
		{ThreadState{Pinned: true, Settled: true}, "snooze unsettle-thread unpin-thread"},
	} {
		if got := strings.Join(actions(c.v), " "); got != c.want {
			t.Errorf("%+v: controls %q; want %q", c.v, got, c.want)
		}
	}
}
