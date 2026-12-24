package ui

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/pinned"
)

// The states tools/pagetest/session-coming.mjs draws: a reply as claude
// writes it, piece by piece (docs/fork.md, "A reply grows in place").
// Their fixtures hold the session part alone, as the other stream
// states' do (TestSessionPageFixtures). Every word is invented.

// comingAsked is the reader's message, and comingFirst the text claude
// writes first: a paragraph, a list, a code block with a line longer
// than a narrow panel, a table, a last line. comingSecond is the text
// after the call.
const (
	comingAsked = "How did the cache fix go?"
	comingFirst = "The fix is in. A write now drops the cached price, so the next read takes the new one.\n\n" +
		"What changed:\n\n" +
		"- `cache.Put` drops the entry before it writes\n" +
		"- the kiosk reads through `cache.Get` alone\n\n" +
		"```go\nfunc (c *Cache) Put(key string, p Price) {\n\tc.drop(key)\n\tc.store.Write(key, p) // the store keeps one price for each item and region, north to west\n}\n```\n\n" +
		"The timings, before and after:\n\n" +
		"| Read | Before | After |\n|---|---|---|\n| cold | 41 ms | 41 ms |\n| warm | 9 ms | 2 ms |\n\n" +
		"I will run the cache tests next."
	comingSecond = "The cache tests pass. Nothing else reads the old entry."
	// comingPiece is how many characters a piece of these has: about twice
	// a real piece's, which keeps the frames few.
	comingPiece = 24
	// comingStep is how far apart the pieces are replayed: a real reply's
	// came 19 a second.
	comingStep = 50 * time.Millisecond
)

// comingPieces is text in pieces of comingPiece characters.
func comingPieces(text string) []string {
	var out []string
	for r := []rune(text); len(r) > 0; {
		n := min(comingPiece, len(r))
		out = append(out, string(r[:n]))
		r = r[n:]
	}
	return out
}

// comingSteps is the reply as the steps a reader sees, each the lines
// claude writes for it in their order (a block's whole line comes before
// its stop): each piece of the first text, its whole line, the call that
// runs, the call done, each piece of the second text, its whole line,
// and the turn's end.
func comingSteps(t *testing.T, k pinned.Key) [][]claudesession.Event {
	t.Helper()
	stream := func(event map[string]any) claudesession.Event {
		return streamLine(t, k, map[string]any{"type": "stream_event", "event": event, "parent_tool_use_id": nil})
	}
	whole := func(block map[string]any) claudesession.Event {
		return streamLine(t, k, map[string]any{"type": "assistant", "message": map[string]any{"content": []any{block}}})
	}
	var steps [][]claudesession.Event
	text := func(s string) {
		start := []claudesession.Event{
			stream(map[string]any{"type": "message_start", "message": map[string]any{"content": []any{}}}),
			stream(map[string]any{"type": "content_block_start", "index": 0, "content_block": map[string]any{"type": "text", "text": ""}}),
		}
		for i, p := range comingPieces(s) {
			piece := stream(map[string]any{"type": "content_block_delta", "index": 0, "delta": map[string]any{"type": "text_delta", "text": p}})
			if i == 0 {
				steps = append(steps, append(start, piece))
				continue
			}
			steps = append(steps, []claudesession.Event{piece})
		}
		steps = append(steps, []claudesession.Event{
			whole(map[string]any{"type": "text", "text": s}),
			stream(map[string]any{"type": "content_block_stop", "index": 0}),
		})
	}
	text(comingFirst)
	steps = append(steps,
		[]claudesession.Event{whole(map[string]any{"type": "tool_use", "id": "toolu_coming_1", "name": "Bash", "input": map[string]any{"command": "go test ./internal/cache/"}})},
		[]claudesession.Event{streamLine(t, k, map[string]any{"type": "user", "message": map[string]any{"content": []any{map[string]any{"type": "tool_result", "tool_use_id": "toolu_coming_1", "content": "ok  \tkiosk/internal/cache\t0.412s"}}}})},
	)
	text(comingSecond)
	return append(steps, []claudesession.Event{streamLine(t, k, map[string]any{"type": "result", "subtype": "success", "duration_ms": 6000})})
}

// streamComing is thread k's session after the first n steps of the
// reply (comingSteps), one comingStep apart, the n-th at fixNow: the
// transcript after n pieces, while n is no more than the first text has.
func streamComing(t *testing.T, k pinned.Key, n int) *claudesession.Transcript {
	t.Helper()
	// The turn had worked for two seconds when the first piece came.
	at := func(i int) time.Time { return fixAgo(time.Duration(n-i) * comingStep) }
	tr := claudesession.NewTranscript(sessionKey(k), "/work/project", comingAsked, at(0).Add(-2*time.Second))
	for i, step := range comingSteps(t, k)[:n] {
		for _, e := range step {
			tr.Apply(e, at(i+1))
		}
	}
	return tr
}

// comingFrames is how many steps the reply has, and comingWhole the step
// at which the first text's whole line is in.
func comingFrames(t *testing.T, k pinned.Key) (frames, whole int) {
	t.Helper()
	return len(comingSteps(t, k)), len(comingPieces(comingFirst)) + 1
}

// sessionComingStates is every state session-coming.mjs draws, by name:
// the reply after each step, from none, and the reply interrupted in the middle of
// its first text, which ends as what was written of it.
func sessionComingStates(t *testing.T, k pinned.Key) map[string]*claudesession.Transcript {
	t.Helper()
	out := map[string]*claudesession.Transcript{}
	frames, _ := comingFrames(t, k)
	for n := 0; n <= frames; n++ { // from the turn before its first piece
		out[fmt.Sprintf("stream-coming-%02d", n)] = streamComing(t, k, n)
	}
	// The lines an interrupt in the middle of a text brings, in the order
	// a real session wrote them (claudesession's testdata/real-partial.jsonl):
	// the text's whole line with what was written, the stops, the line
	// that says he interrupted, and the result.
	cut := streamComing(t, k, 9)
	for _, line := range []map[string]any{
		{"type": "assistant", "message": map[string]any{"content": []any{map[string]any{"type": "text", "text": strings.Join(comingPieces(comingFirst)[:9], "")}}}},
		{"type": "stream_event", "event": map[string]any{"type": "content_block_stop", "index": 0}, "parent_tool_use_id": nil},
		{"type": "stream_event", "event": map[string]any{"type": "message_stop"}, "parent_tool_use_id": nil},
		{"type": "user", "message": map[string]any{"content": []any{map[string]any{"type": "text", "text": "[Request interrupted by user]"}}}},
		{"type": "result", "subtype": "error_during_execution", "is_error": true, "duration_ms": 2400, "terminal_reason": "aborted_streaming"},
	} {
		cut.Apply(streamLine(t, k, line), fixNow)
	}
	out["stream-coming-interrupted"] = cut
	for name, text := range comingMarks {
		out[name] = comingText(t, k, text)
	}
	// Claude Code's Write tool runs: what the line of what runs now says
	// then, beside the "Writing" of a text that comes.
	write := comingText(t, k, "I will write the cache.")
	for _, line := range []map[string]any{
		{"type": "assistant", "message": map[string]any{"content": []any{map[string]any{"type": "text", "text": "I will write the cache."}}}},
		{"type": "assistant", "message": map[string]any{"content": []any{map[string]any{"type": "tool_use", "id": "toolu_coming_2", "name": "Write",
			"input": map[string]any{"file_path": "/work/project/internal/cache/cache.go", "content": "package cache\n"}}}}},
	} {
		write.Apply(streamLine(t, k, line), fixNow)
	}
	out["stream-coming-write-tool"] = write
	return out
}

// comingMarks is texts that are still coming, cut where a real reply's
// pieces end (12, 16, 23 and 28 characters in: the sizes of the captured
// session's first pieces), by the state that shows each: a mark half
// written and the piece that closes it, and a line that is a paragraph
// until the next piece makes it a list; and code blocks in a list and in
// a quote, being written and gone past.
var comingMarks = map[string]string{
	"stream-coming-bold-1":       "The build **pass",
	"stream-coming-bold-2":       "The build **passes** no",
	"stream-coming-code-1":       "It reads through `cache",
	"stream-coming-code-2":       "It reads through `cache.Get`",
	"stream-coming-kind-1":       "The steps:\n\n1",
	"stream-coming-kind-2":       "The steps:\n\n1. Run the cache tests",
	"stream-coming-copy-inner-1": "1. List the store\n   - with the shell\n     ```sh\n     ls",
	"stream-coming-copy-inner-2": "1. List the store\n   - with the shell\n     ```sh\n     ls\n     ```\n2. Read the first pri",
	"stream-coming-copy-quote":   "> The note says:\n> ```\n> one price",
}

// comingText is thread k's session with text as a text that is still
// coming, two seconds into its turn.
func comingText(t *testing.T, k pinned.Key, text string) *claudesession.Transcript {
	t.Helper()
	tr := claudesession.NewTranscript(sessionKey(k), "/work/project", comingAsked, fixAgo(2*time.Second))
	for _, event := range []map[string]any{
		{"type": "message_start", "message": map[string]any{"content": []any{}}},
		{"type": "content_block_start", "index": 0, "content_block": map[string]any{"type": "text", "text": ""}},
		{"type": "content_block_delta", "index": 0, "delta": map[string]any{"type": "text_delta", "text": text}},
	} {
		tr.Apply(streamLine(t, k, map[string]any{"type": "stream_event", "event": event, "parent_tool_use_id": nil}), fixNow)
	}
	return tr
}

// The frames show what their names say: one text that is still coming
// from the first piece to the step before its whole line, in one place,
// under "Writing"; then the whole text under "Thinking", the call, the
// second text, and the turn's end with neither.
func TestSessionComingFixtures_ShowTheirStates(t *testing.T) {
	all := sessionPageFixtures(t)
	open := fixDay()[6].Key
	open.Thread = fixOpenTS
	frames, whole := comingFrames(t, open)
	if whole < 21 {
		t.Fatalf("the first text comes in %d pieces: session-coming.mjs holds a selection through twenty draws of it", whole-1)
	}
	const coming = `<div class="sp-text" data-coming="true">`
	verb := func(w string) string { return `<span class="sp-verb">` + w + `</span></p>` }
	for n := 0; n <= frames; n++ {
		name := fmt.Sprintf("stream-coming-%02d", n)
		got := all[name].session
		if got == "" {
			t.Fatalf("no fixture %s", name)
		}
		first, second := n > 0 && n < whole, n > whole+2 && n < frames-1
		if want := first || second; strings.Contains(got, coming) != want {
			t.Errorf("%s: a text that is still coming: %v, want %v", name, !want, want)
		}
		if want := first || second; strings.Contains(got, verb("Writing")) != want {
			t.Errorf("%s: the line says Writing: %v, want %v", name, !want, want)
		}
		if strings.Count(got, `class="sp-text"`) > 2 {
			t.Errorf("%s: more than the reply's two texts:\n%s", name, got)
		}
	}
	for name, want := range map[string][]string{
		// Before the first piece the turn thinks.
		"stream-coming-00": {`<div class="sp-turnwork"></div></details><p class="sp-working">`, verb("Thinking")},
		// The first piece: the text after the fold of a stretch with no work yet, the line of what runs now after it.
		"stream-coming-01": {`<div class="sp-turnwork"></div></details>` + coming + `<p>The fix is in. A write n</p></div><p class="sp-working">`, verb("Writing")},
		// A code block that is still being written is the coming text's last block.
		"stream-coming-12": {coming, `<span class="hl-c">// the s</span></code></pre><button type="button" class="md-copy" title="Copy the code">Copy</button></div></div><p class="sp-working">`},
		// The whole line took the coming text's place: the same text, no longer coming, and the turn thinks.
		fmt.Sprintf("stream-coming-%02d", whole): {`<div class="sp-turnwork"></div></details><div class="sp-text"><p>The fix is in.`, `<p>I will run the cache tests next.</p></div><p class="sp-working">`, verb("Thinking")},
		// The call that runs is the line of what runs now: the first text is the reply still.
		fmt.Sprintf("stream-coming-%02d", whole+1): {`<div class="sp-turnwork"></div></details><div class="sp-text"><p>The fix is in.`, `<span class="sp-verb">Running</span> <span class="sp-det" title="go test ./internal/cache/">`},
		// The second text's first piece makes the first text and the call work: they stand in the fold, and the text that comes is the reply.
		fmt.Sprintf("stream-coming-%02d", whole+3): {`<div class="sp-turnwork"><div class="sp-text"><p>The fix is in.`, `<span class="sp-verb">Ran</span>`, `</details></div></details>` + coming + `<p>The cache tests pass.`, verb("Writing")},
		// The turn's end: the first text and the call under the line, the second text the reply.
		fmt.Sprintf("stream-coming-%02d", frames): {`<span>Worked for 6 s</span>`, `</details><div class="sp-text"><p>` + comingSecond + `</p></div>`, `data-state="following"`},
		// Interrupted in the middle of the first text: it ends as what was written, and nothing runs.
		"stream-coming-interrupted": {`<span>Interrupted after 2 s</span>`, `<div class="sp-text"><p>The fix is in.`, `<span class="hl-o">*</span>Cache)</code></pre>`},
		// A mark half written stands as itself, and the piece that closes it marks the words.
		"stream-coming-bold-1": {coming + `<p>The build **pass</p></div>`, verb("Writing")},
		"stream-coming-bold-2": {coming + `<p>The build <strong>passes</strong> no</p></div>`},
		"stream-coming-code-1": {coming + "<p>It reads through `cache</p></div>"},
		"stream-coming-code-2": {coming + `<p>It reads through <code>cache.Get</code></p></div>`},
		// A line that is a paragraph until the next piece makes it a list.
		"stream-coming-kind-1": {coming + `<p>The steps:</p><p>1</p></div>`},
		"stream-coming-kind-2": {coming + `<p>The steps:</p><ol><li>Run the cache tests</li></ol></div>`},
		// A code block in an inner list: the text's last block while it is written, and not once a second item of the outer list follows.
		"stream-coming-copy-inner-1": {coming + `<ol><li>List the store`, `<pre><code>ls</code></pre><button type="button" class="md-copy" title="Copy the code">Copy</button></div></li></ul></li></ol></div>`},
		"stream-coming-copy-inner-2": {`<pre><code>ls</code></pre><button type="button" class="md-copy" title="Copy the code">Copy</button></div></li></ul></li><li>Read the first pri</li></ol></div>`},
		// A code block being written in a quote.
		"stream-coming-copy-quote": {coming + `<blockquote><p>The note says:</p><div class="md-code"><pre><code>one price</code></pre><button type="button" class="md-copy" title="Copy the code">Copy</button></div></blockquote></div>`},
		// The Write tool runs: its line names the file.
		"stream-coming-write-tool": {`<div class="sp-text"><p>I will write the cache.</p></div>`, `<span class="sp-verb">Writing</span>`},
	} {
		for _, w := range want {
			if !strings.Contains(all[name].session, w) {
				t.Errorf("%s: no %s\n%s", name, w, all[name].session)
			}
		}
	}
	if got := all["stream-coming-interrupted"].session; strings.Contains(got, coming) || strings.Contains(got, `class="sp-working"`) {
		t.Errorf("the interrupted reply still comes or still runs:\n%s", got)
	}
}
