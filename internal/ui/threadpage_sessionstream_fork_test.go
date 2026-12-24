package ui

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/pinned"
)

// The states tools/pagetest/session-stream.mjs draws: a turn as it
// comes, line by line. Their fixtures hold the session part alone
// (TestSessionPageFixtures); the check shows each under the pinned
// sidebar and the thread's state of steps-running, steps-asks or steps.

// streamStep is how far apart the fake's lines are replayed, so that the
// "work in steps" turn, 32 lines, takes the 12 s its result says.
const streamStep = 375 * time.Millisecond

// streamReplayed is thread k's session after the first n events of the
// scenario name, one streamStep apart, the n-th at fixNow: a running
// turn has worked for n steps. An open ask is allowed before the event
// after it.
func streamReplayed(t *testing.T, name string, k pinned.Key, n int) *claudesession.Transcript {
	t.Helper()
	at := func(i int) time.Time { return fixAgo(time.Duration(n-i) * streamStep) }
	tr := claudesession.NewTranscript(sessionKey(k), "/work/project", "Fix the stale cache entry and push the branch", at(0))
	for i, e := range hostEvents(t, name, k)[:n] {
		if ask := tr.OpenAsk(); ask != nil {
			tr.Answered(ask.RequestID, true, "", at(i+1))
		}
		tr.Apply(e, at(i+1))
	}
	return tr
}

// streamLine is a line of claude's for thread k's session.
func streamLine(t *testing.T, k pinned.Key, v any) claudesession.Event {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return claudesession.Event{Key: sessionKey(k), Line: b}
}

// The commands and names no line holds; every one is invented.
const (
	streamLongCommand  = `cd /work/project && GOFLAGS=-mod=mod go test -race -count=1 -run 'TestCache(Hit|Miss|Evict)$' ./internal/cache/... ./internal/kiosk/... 2>&1 | tee /tmp/kiosk-cache-test.log | grep -E '^(--- FAIL|FAIL|ok)' | sort | uniq -c`
	streamLinesCommand = "for shelf in orders stock prices; do\n  curl -s \"http://localhost:5173/api/$shelf?since=2026-03-01\" | jq '.items | length'\ndone"
	streamLongPath     = "/work/project/internal/kiosk/offline/reconcile/strategies/last_writer_wins_with_vector_clock_fallback_test.go"
	streamLongTask     = "Compare the three caching strategies in the design notes and say which one fits the kiosk's offline mode"
	streamLongRunning  = `rsync -az --delete --exclude node_modules --exclude .git ./dist/ deploy@staging.kiosk.example:/srv/kiosk/releases/2026-03-04T09-00-00/ && ssh deploy@staging.kiosk.example 'ln -sfn /srv/kiosk/releases/2026-03-04T09-00-00 /srv/kiosk/current'`
)

// streamLong is a turn whose calls no line holds: two commands done (one
// long line, one of three lines), an edit of a file with a long path, an
// agent with a long task, and with running a long command that runs
// now; else the turn has ended.
func streamLong(t *testing.T, k pinned.Key, running bool) *claudesession.Transcript {
	t.Helper()
	tr := claudesession.NewTranscript(sessionKey(k), "/work/project", "Run the cache tests, then put the build on staging", fixAgo(41*time.Second))
	n := 0
	say := func(text string) {
		tr.Apply(streamLine(t, k, map[string]any{"type": "assistant", "message": map[string]any{"content": []any{map[string]any{"type": "text", "text": text}}}}), fixNow)
	}
	use := func(tool string, in map[string]any, out string, done bool) {
		n++
		id := fmt.Sprintf("toolu_stream_%d", n)
		tr.Apply(streamLine(t, k, map[string]any{"type": "assistant", "message": map[string]any{"content": []any{map[string]any{"type": "tool_use", "id": id, "name": tool, "input": in}}}}), fixNow)
		if done {
			tr.Apply(streamLine(t, k, map[string]any{"type": "user", "message": map[string]any{"content": []any{map[string]any{"type": "tool_result", "tool_use_id": id, "content": out}}}}), fixNow)
		}
	}
	say("Running the cache tests first.")
	use("Bash", map[string]any{"command": streamLongCommand}, "      1 ok  \tkiosk/internal/cache\t0.412s\n      1 ok  \tkiosk/internal/kiosk\t1.038s", true)
	use("Bash", map[string]any{"command": streamLinesCommand}, "128\n64\n311", true)
	use("Edit", map[string]any{"file_path": streamLongPath, "old_string": "\twant := 2", "new_string": "\twant := 3"}, "", true)
	use("Agent", map[string]any{"description": streamLongTask, "prompt": "Read docs/design/caching.md and compare."}, "", true)
	say("The tests pass. Putting the build on staging.")
	use("Bash", map[string]any{"command": streamLongRunning}, "", !running)
	if !running {
		say("The build is on staging.")
		tr.Apply(streamLine(t, k, map[string]any{"type": "result", "subtype": "success", "duration_ms": 41000}), fixNow)
	}
	return tr
}

// sessionStreamStates is every state session-stream.mjs draws, by name.
func sessionStreamStates(t *testing.T, k pinned.Key) map[string]*claudesession.Transcript {
	t.Helper()
	out := map[string]*claudesession.Transcript{
		"stream-long":        streamLong(t, k, true),
		"stream-long-ended":  streamLong(t, k, false),
		"stream-interrupted": streamReplayed(t, "interrupted", k, 9),
	}
	// "Work in steps", from its first line to its result.
	for n := 4; n <= 32; n++ {
		out[fmt.Sprintf("stream-%02d", n)] = streamReplayed(t, "steps", k, n)
	}
	// The reader's next message, as slk draws it once the host took it
	// (session-sent.mjs): after the turn's end, while a call runs
	// (stream-17), and while the turn thinks (stream-20).
	for name, n := range map[string]int{"stream-sent": 32, "stream-queued": 17, "stream-queued-thinking": 20} {
		tr := streamReplayed(t, "steps", k, n)
		tr.Prompted(streamSent, fixNow)
		out[name] = tr
	}
	return out
}

// streamSent is the reader's next message: longer than a narrow panel's
// line.
const streamSent = `And tag the release v2.4.1 with the changelog and the notes for the kiosk team, then tell the channel`

// The stream's states show what their names say: a call that runs is
// the transcript's last line, a turn's line stands under its prompt and
// counts the steps the turn has worked, and a long command is kept
// whole.
func TestSessionStreamFixtures_ShowTheirStates(t *testing.T) {
	all := sessionPageFixtures(t)
	const prompt = `<div class="sp-talk" data-slot="talk"><div class="sp-you"><p>Fix the stale cache entry and push the branch</p></div><p class="sp-turn">`
	for name, want := range map[string][]string{
		"stream-04":          {prompt + `<span>Working for <span class="sp-took" data-since="`, `">2 s</span></span></p><div class="sp-text"><p>Looking at the cache first.</p></div><p class="sp-working">`, `<span class="sp-verb">Thinking</span></p></div>`},
		"stream-09":          {`">4 s</span></span></p>`, `>Read 2 files</span></span><svg class="i sp-chev"`, `<span class="sp-verb">Reading</span> <span class="sp-det" title="/work/project/internal/cache/cache_test.go">internal/cache/cache_test.go</span></p></div>`},
		"stream-12":          {`<span class="sp-verb">Searching</span> <span class="sp-det" title="func Hit in internal">func Hit in internal</span></p></div>`},
		"stream-13":          {`>Read 3 files and searched 1 time</span>`, `<span class="sp-verb">Tasks 1/4</span>`, `<span class="sp-verb">Thinking</span></p></div>`}, // the update that runs is in the tasks row at once
		"stream-20":          {`>Edited 1 file and ran 2 commands</span></span><span class="sp-failed">`, `1 failed</span><svg class="i sp-chev"`, `<span class="sp-verb">Thinking</span></p></div>`},
		"stream-27":          {prompt + `Working for 11 s</p>`, `<p class="sp-tool sp-wants">`, `<span class="sp-verb">Wants to run</span> <span class="sp-det" title="git push origin fix-cache">git push origin fix-cache</span></p></div>`},
		"stream-28":          {`run git push origin fix-cache</span></p><p class="sp-working">`, `<span class="sp-verb">Running</span> <span class="sp-det" title="git push origin fix-cache">git push origin fix-cache</span></p></div>`}, // allowed: it runs under his answer
		"stream-32":          {prompt + `Worked for 12 s</p>`, `data-state="following"`, `<span class="sp-verb">Tasks 4/4</span>`},
		"stream-interrupted": {`</div><p class="sp-turn">Interrupted after 12 s</p><div class="sp-text"><p>Starting a long job.</p>`, `data-state="following"`, `<span class="sp-verb">Stopped</span> <span class="sp-det" title="sleep 6"><span class="sp-w">sleep</span> <span class="sp-w">6</span></span><svg class="i sp-chev"`},
		"stream-long":        {`<span class="sp-verb">Ran</span> <span class="sp-det" title="cd /work/project &amp;&amp; GOFLAGS=`, `<span class="sp-w">uniq</span> <span class="sp-w">-c</span></span></span><svg class="i sp-chev"`, `</summary><div class="sp-callbody"><pre class="sp-outtext">`, `<span class="sp-det" title="for shelf in orders stock prices; do` + "\n", `<span class="sp-verb">Ran an agent:</span>`, `<p class="sp-working">`, `<span class="sp-verb">Running</span> <span class="sp-det" title="rsync -az`},
		"stream-long-ended":  {`<p class="sp-turn">Worked for 41 s</p>`, `>Ran 2 commands, edited 1 file and performed 1 other action</span>`},
		// His next message: a turn's line under it once it starts one; above
		// the call that runs, and above Thinking, when the turn is not over.
		"stream-sent": {prompt + `Worked for 12 s</p>`, `<div class="sp-you"><p>` + streamSent + `</p></div><p class="sp-turn"><span>Working for <span class="sp-took" data-since="`,
			`">0 s</span></span></p><p class="sp-working">`, `<span class="sp-verb">Thinking</span></p></div>`, `data-state="session-working"`},
		"stream-queued": {`</details><div class="sp-you"><p>` + streamSent + `</p></div><p class="sp-working">`,
			`<span class="sp-verb">Running</span> <span class="sp-det" title="go test ./internal/cache/">go test ./internal/cache/</span></p></div>`},
		"stream-queued-thinking": {`</details><div class="sp-you"><p>` + streamSent + `</p></div><p class="sp-working">`, `<span class="sp-verb">Thinking</span></p></div>`},
	} {
		for _, w := range want {
			if !strings.Contains(all[name].session, w) {
				t.Errorf("%s: no %s\n%s", name, w, all[name].session)
			}
		}
	}
}
