package ui

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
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
	return streamReplayedAfter(t, "Fix the stale cache entry and push the branch", name, k, n)
}

// streamReplayedAfter is streamReplayed for a session whose first
// message is first.
func streamReplayedAfter(t *testing.T, first, name string, k pinned.Key, n int) *claudesession.Transcript {
	t.Helper()
	at := func(i int) time.Time { return fixAgo(time.Duration(n-i) * streamStep) }
	tr := claudesession.NewTranscript(sessionKey(k), "/work/project", first, at(0))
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

// streamFailed is a turn that failed for one cause, the rate limit: a
// command that failed, the error claude reported, and the turn's end,
// which says only that it failed. No recorded real session has a failed
// turn; the lines are as Claude Code's own types have them (an error's
// code on the assistant line, then a result of the kind "success" with
// is_error).
func streamFailed(t *testing.T, k pinned.Key) *claudesession.Transcript {
	t.Helper()
	tr := claudesession.NewTranscript(sessionKey(k), "/work/project", "Run the cache tests until they pass", fixAgo(62*time.Second))
	said := func(v map[string]any) { tr.Apply(streamLine(t, k, v), fixNow) }
	said(map[string]any{"type": "assistant", "message": map[string]any{"content": []any{map[string]any{"type": "text", "text": "Running the cache tests."}}}})
	said(map[string]any{"type": "assistant", "message": map[string]any{"content": []any{map[string]any{"type": "tool_use", "id": "toolu_failed_1", "name": "Bash", "input": map[string]any{"command": "go test ./internal/cache/"}}}}})
	said(map[string]any{"type": "user", "message": map[string]any{"content": []any{map[string]any{"type": "tool_result", "tool_use_id": "toolu_failed_1", "is_error": true, "content": "--- FAIL: TestEvict (0.00s)\nexit status 1"}}}})
	said(map[string]any{"type": "assistant", "error": "rate_limit", "message": map[string]any{"content": []any{}}})
	said(map[string]any{"type": "result", "subtype": "success", "is_error": true, "duration_ms": 62000})
	return tr
}

// streamAsked is the reader's question after the "work in steps" turn,
// and streamAnswer the reply to it, which needs no work: three
// paragraphs, the last of them a list.
const streamAsked = `What does the fix change for the kiosk?`

var streamAnswer = []string{
	"Nothing a customer sees. The kiosk read a price from the cache after the price had changed, for up to a minute; now a write drops the entry, so the next read takes the new price.",
	"Two things to know before the release:",
	"- The cache is a little colder after a price change, by one read per changed item.\n- The offline mode is untouched: it has its own copy and does not read this cache.",
}

// streamReply is the "work in steps" turn, ended, then streamAsked and
// the first n paragraphs of its reply; with ended the turn is over.
func streamReply(t *testing.T, k pinned.Key, n int, ended bool) *claudesession.Transcript {
	t.Helper()
	tr := streamReplayed(t, "steps", k, 32)
	tr.Prompted(streamAsked, fixAgo(4*time.Second))
	for _, text := range streamAnswer[:n] {
		tr.Apply(streamLine(t, k, map[string]any{"type": "assistant", "message": map[string]any{"content": []any{map[string]any{"type": "text", "text": text}}}}), fixNow)
	}
	if ended {
		tr.Apply(streamLine(t, k, map[string]any{"type": "result", "subtype": "success", "duration_ms": 4000}), fixNow)
	}
	return tr
}

// streamSentInTurn is the "work in steps" turn with the reader's next
// message sent after its first sent events, while it ran, and the rest
// of the turn after that, to its n-th event.
func streamSentInTurn(t *testing.T, k pinned.Key, sent, n int) *claudesession.Transcript {
	t.Helper()
	at := func(i int) time.Time { return fixAgo(time.Duration(n-i) * streamStep) }
	tr := streamReplayed(t, "steps", k, sent)
	for i := range tr.Items {
		tr.Items[i].At = tr.Items[i].At.Add(-time.Duration(n-sent) * streamStep) // the first sent events, n-sent steps earlier
	}
	tr.Prompted(streamSent, at(sent))
	for i, e := range hostEvents(t, "steps", k)[sent:n] {
		if ask := tr.OpenAsk(); ask != nil {
			tr.Answered(ask.RequestID, true, "", at(sent+i+1))
		}
		tr.Apply(e, at(sent+i+1))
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
		"stream-failed":      streamFailed(t, k),
		// A stretch with no work: his question, the reply as it comes,
		// and the turn's end, where the line with nothing under it goes.
		"stream-reply-1":      streamReply(t, k, 1, false),
		"stream-reply-coming": streamReply(t, k, 3, false),
		"stream-reply":        streamReply(t, k, 3, true),
		// His message while the turn ran ended a stretch and started
		// one: as the turn goes on, and once it ended.
		"stream-sent-in-turn-27": streamSentInTurn(t, k, 20, 27),
		"stream-sent-in-turn":    streamSentInTurn(t, k, 20, 32),
	}
	// A turn that left work running in the background (the fake's "work
	// in background"): the frame before its end, with its reply, and its
	// end. The line that says what runs in the background is under both.
	out["stream-background-29"] = streamReplayedAfter(t, "Do the release work in background", "background-work", k, 29)
	out["stream-background-30"] = streamReplayedAfter(t, "Do the release work in background", "background-work", k, 30)
	// A turn whose end slk never saw: the session's process went in it.
	gone := streamReplayed(t, "steps", k, 20)
	crash := hostEvents(t, "crash", k)
	gone.Apply(crash[len(crash)-1], fixNow)
	out["stream-no-end"] = gone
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
	// A reply as it is written (threadpage_sessioncomingframes_fork_test.go).
	for name, tr := range sessionComingStates(t, k) {
		out[name] = tr
	}
	return out
}

// streamSent is the reader's next message: longer than a narrow panel's
// line.
const streamSent = `And tag the release v2.4.1 with the changelog and the notes for the kiosk team, then tell the channel`

// withTurnTime is a session part with how long a running turn has worked
// written in its line, as the page writes it (session.js, countTurn).
func withTurnTime(part string) string {
	at := regexp.MustCompile(` data-now="(\d+)"`).FindStringSubmatch(part)
	if at == nil {
		return part
	}
	now, _ := strconv.Atoi(at[1])
	part = strings.Replace(part, at[0], "", 1)
	for _, since := range regexp.MustCompile(`data-since="(\d+)">`).FindAllStringSubmatch(part, -1) {
		began, _ := strconv.Atoi(since[1])
		part = strings.Replace(part, since[0], since[0]+claudesession.Took(time.Duration(now-began)*time.Second), 1)
	}
	return part
}

// The stream's states show what their names say: a call that runs is
// the transcript's last line, a turn's line stands under its prompt and
// counts the steps the turn has worked, and a long command is kept
// whole.
func TestSessionStreamFixtures_ShowTheirStates(t *testing.T) {
	all := sessionPageFixtures(t)
	// The turn's line under his prompt: the summary of the turn's fold, which is open while the turn runs (live) and drawn shut once it ended (ended).
	const prompt = `<div class="sp-talk" data-slot="talk"><div class="sp-you"><p>Fix the stale cache entry and push the branch</p></div>`
	const live = prompt + `<details class="sp-turnfold" data-fold="t0" data-live="true" open><summary class="sp-turn" tabindex="-1">`
	const ended = prompt + `<details class="sp-turnfold" data-fold="t0"><summary class="sp-turn">`
	for name, want := range map[string][]string{
		"stream-04": {live + `<span>Working for <span class="sp-took" data-since="`, `">2 s</span></span></summary><div class="sp-turnwork"></div></details><div class="sp-text"><p>Looking at the cache first.</p></div><p class="sp-working">`, `<span class="sp-verb">Thinking</span></p></div>`},
		"stream-09": {`">4 s</span></span></summary><div class="sp-turnwork"><div class="sp-text"><p>Looking at the cache first.</p></div>`, `>Read 2 files</span></span><svg class="i sp-chev"`, `<span class="sp-verb">Reading</span> <span class="sp-det" title="/work/project/internal/cache/cache_test.go">internal/cache/cache_test.go</span></p></div>`},
		"stream-12": {`<span class="sp-verb">Searching</span> <span class="sp-det" title="func Hit in internal">func Hit in internal</span></p></div>`},
		"stream-13": {`>Read 3 files and searched 1 time</span>`, `<span class="sp-verb">Tasks 1/4</span>`, `<span class="sp-verb">Thinking</span></p></div>`}, // the update that runs is in the tasks row at once
		"stream-20": {`>Edited 1 file and ran 2 commands</span></span><span class="sp-failed">`, `1 failed</span><svg class="i sp-chev"`, `<span class="sp-verb">Thinking</span></p></div>`},
		"stream-27": {live + `<span>Working for 11 s</span></summary>`, `<p class="sp-tool sp-wants">`, `<span class="sp-verb">Wants to run</span> <span class="sp-det" title="git push origin fix-cache">git push origin fix-cache</span></p></div>`},
		"stream-28": {`run git push origin fix-cache</span></p></div></details><p class="sp-working">`, `<span class="sp-verb">Running</span> <span class="sp-det" title="git push origin fix-cache">git push origin fix-cache</span></p></div>`}, // allowed: it runs under his answer
		// An ended stretch: the line, shut, with the call that failed under it as a count, then the reply.
		"stream-32":          {ended + `<span>Worked for 12 s</span><span class="sp-failed"><svg`, `</svg>1 failed</span><svg class="i sp-chev"`, `</pre></div></details></div></details><div class="sp-text"><p>Pushed. The fix is on`, `data-state="following"`, `<span class="sp-verb">Tasks 4/4</span>`},
		"stream-interrupted": {prompt + `<details class="sp-turnfold" data-fold="t0" data-stopped="true" open><summary class="sp-turn"><span>Interrupted after 12 s</span><svg class="i sp-chev"`, `</summary><div class="sp-turnwork"><div class="sp-text"><p>Starting a long job.</p>`, `data-state="following"`, `<span class="sp-verb">Stopped</span> <span class="sp-det" title="sleep 6"><span class="sp-w">sleep</span> <span class="sp-w">6</span></span><svg class="i sp-chev"`},
		// A failed turn says why once, on its line, in words; the line counts no failed call (it is the failure's amber already), and the call that failed and the error claude reported are in the fold.
		"stream-failed": {`<summary class="sp-turn"><span class="sp-failed" title="Failed after 1 min 2 s: the rate limit was reached">`, `<span>Failed after 1 min 2 s: the rate limit was reached</span></span><svg class="i sp-chev"`,
			`<span class="sp-failed"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.4 14.2 13H1.8z"/><path d="M8 6.6v3M8 11.3v.1"/></svg>failed</span>`, `</pre></div></details></div></details></div><div class="sp-card"`},
		"stream-long":       {`<span class="sp-verb">Ran</span> <span class="sp-det" title="cd /work/project &amp;&amp; GOFLAGS=`, `<span class="sp-w">uniq</span> <span class="sp-w">-c</span></span></span><svg class="i sp-chev"`, `</summary><div class="sp-callbody"><pre class="sp-outtext">`, `<span class="sp-det" title="for shelf in orders stock prices; do` + "\n", `<span class="sp-verb">Ran an agent:</span>`, `<p class="sp-working">`, `<span class="sp-verb">Running</span> <span class="sp-det" title="rsync -az`},
		"stream-long-ended": {`<summary class="sp-turn"><span>Worked for 41 s</span><svg class="i sp-chev"`, `>Ran 2 commands, edited 1 file and performed 1 other action</span>`},
		// His next message after the turn's end: the line of the stretch it starts is under it.
		"stream-sent": {ended + `<span>Worked for 12 s</span><span class="sp-failed">`, `<div class="sp-you"><p>` + streamSent + `</p></div><details class="sp-turnfold" data-fold="t`, `data-live="true" open><summary class="sp-turn" tabindex="-1"><span>Working for <span class="sp-took" data-since="`,
			`">0 s</span></span></summary><div class="sp-turnwork"></div></details><p class="sp-working">`, `<span class="sp-verb">Thinking</span></p></div>`, `data-state="session-working"`},
		// His message while the turn ran, above the call that runs and above Thinking: the stretch above it ended there and is folded under how long it worked, and the line of the stretch it started counts under it.
		"stream-queued": {ended + `<span>Worked for 6 s</span><svg class="i sp-chev"`, `</div></details><div class="sp-you"><p>` + streamSent + `</p></div><details class="sp-turnfold" data-fold="t8" data-live="true" open><summary class="sp-turn" tabindex="-1"><span>Working for <span class="sp-took" data-since="`, `">0 s</span></span></summary><div class="sp-turnwork"></div></details><p class="sp-working">`,
			`<span class="sp-verb">Running</span> <span class="sp-det" title="go test ./internal/cache/">go test ./internal/cache/</span></p></div>`},
		"stream-queued-thinking": {ended + `<span>Worked for 8 s</span><span class="sp-failed">`, `</div></details><div class="sp-you"><p>` + streamSent + `</p></div><details class="sp-turnfold" data-fold="t10" data-live="true" open>`, `</summary><div class="sp-turnwork"></div></details><p class="sp-working">`, `<span class="sp-verb">Thinking</span></p></div>`},
		// The turn went on after his message, and ended: each of his two messages has one line under it, and the reply stands after the second's.
		"stream-sent-in-turn-27": {ended + `<span>Worked for 8 s</span><span class="sp-failed">`, `<details class="sp-turnfold" data-fold="t10" data-live="true" open><summary class="sp-turn" tabindex="-1"><span>Working for 3 s</span></summary>`},
		"stream-sent-in-turn":    {ended + `<span>Worked for 8 s</span><span class="sp-failed">`, `</p></div><details class="sp-turnfold" data-fold="t10"><summary class="sp-turn"><span>Worked for 5 s</span><svg class="i sp-chev"`, `</div></details><div class="sp-text"><p>Pushed. The fix is on`},
		// A stretch with no work: its line counts under his question while the reply comes, and is drawn gone once the turn ended.
		"stream-reply-coming": {`<div class="sp-you"><p>` + streamAsked + `</p></div><details class="sp-turnfold" data-fold="t18" data-live="true" open><summary class="sp-turn" tabindex="-1"><span>Working for <span class="sp-took" data-since="`, `">4 s</span></span></summary><div class="sp-turnwork"></div></details><div class="sp-text"><p>Nothing a customer sees.`},
		"stream-reply":        {`<div class="sp-you"><p>` + streamAsked + `</p></div><details class="sp-turnfold" data-fold="t18" data-gone="true"><summary class="sp-turn" tabindex="-1"><span>Worked for 4 s</span></summary><div class="sp-turnwork"></div></details><div class="sp-text"><p>Nothing a customer sees.`, `data-state="following"`},
		// Work in the background: its line under the reply, and the line of what runs now under it, the transcript's last, which the turn's end takes away.
		"stream-background-29": {`<div class="sp-text"><p>They run in the background now.</p></div><details class="sp-group sp-workfold" data-fold="work">`, `</div></details><p class="sp-working">`, `<span class="sp-verb">Thinking</span></p></div><div class="sp-card"`},
		"stream-background-30": {`<div class="sp-text"><p>They run in the background now.</p></div><details class="sp-group sp-workfold" data-fold="work">`, `</summary></details></div></details></div><div class="sp-card"`},
		// A turn whose end slk never saw: the work under a line with no time.
		"stream-no-end": {ended + `<span>Worked</span><span class="sp-failed">`, `data-state="stopped"`},
	} {
		for _, w := range want {
			if got := withTurnTime(all[name].session); !strings.Contains(got, w) {
				t.Errorf("%s: no %s\n%s", name, w, got)
			}
		}
	}
}
