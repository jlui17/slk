# Behavior tests

A behavior test starts the real slk with nothing real behind it and looks
only at slk's interfaces: the terminal's screen and keys, the page `slk gui`
serves, and what slk says to Slack. It reads no Go and imports nothing from
`internal/`, so it holds whatever slk is written in.

```sh
tools/behavior-test.sh                       # every test
tools/behavior-test.sh slack-wire            # one area: behavior/tests/slack-wire
tools/behavior-test.sh harness               # the harness's own tests: behavior/harness/test
tools/behavior-test.sh --slow slack-wire     # an area with its slow files too (below)
tools/behavior-test.sh --doctor              # prove the barriers below, start no slk
tools/behavior-test.sh --list [AREA…]        # every test by its id, "chrome" beside one whose file takes a Chrome
tools/behavior-test.sh --missing FILE        # the entries of one catalogue file with no test yet, each with its "Shows at"
tools/behavior-test.sh --mutants AREA        # see each test of an area fail (below)
tools/behavior-test.sh --mutants AREA/NAME   # one mutant
```

`behavior/tests/` holds one folder per area of the behavior catalogue and
nothing else. A test of the harness itself (the doctor refusing, the static
check) lives in `behavior/harness/test/`.

## Writing a test

A writer adds files under `behavior/tests/<area>/` and
`behavior/mutants/<area>/`, and a file under
`behavior/harness/fake-slack/methods/` for a Slack method the fake lacks.
It edits no file another area uses.

A test is one entry of the catalogue. Its id is the entry's,
`<area>/<entry-id>`, and its name is the entry's sentence, so the tests are
the catalogue: `--list` prints them, and `--missing <catalogue file>` prints
the entries of that file (its `### <area>/<entry-id>` headings) with no
test yet.

```js
import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
```

**Chrome is the last resort.** A file that takes a Chrome waits in the
machine's queue of 16 headless Chromes, which every page check of every
checkout shares: minutes a run (8 to 15 on a busy evening), and the same
again for each mutant that names a test in the file. An entry that can be
observed in the terminal, in what slk says to Slack, in the cache, or by a
request made by hand (`app.http`: a route, a status, a header, an action's
refusal; `app.stream`: the event stream, line by line) is tested there,
with no Chrome. Only what a reader sees or
presses in the browser needs one, and an area keeps those tests in as few
files as it can: a file takes one Chrome however many tests it holds.

**The terminal.** `w.terminal()` runs slk in a pty; the test presses keys
and reads the screen as text.

```js
behavior('slack-wire/reload-reconnects-now', 'Ctrl+R closes the socket and dials again at once, and says "Reloading connections…"', async (t) => {
  const w = await world(t);
  const tui = await w.terminal();
  await tui.until((s) => s.includes('● Connected'), '"Connected" in the status bar');
  await tui.keys('C-r');
  await tui.until((s) => s.includes('Reloading connections…'), 'the notice "Reloading connections…"');
  await w.slack.until(() => w.slack.sent('socket').length === 2, 'a new socket');
});
```

**The page.** `w.gui()` runs `slk gui`; the file's one Chrome opens its way
in (`chrome.open(w, app, { look: 'slk' })` has slk show the slk look from
then on, `'t3'` the T3 look; with no look the page opens in the look slk
has, its own first look in a world where no page chose another). Find things by the text shown and by a control's role and label, never
by class name or the page's own script. `await page.press(label)` clicks
the one button, radio button or check box so labelled (`{ near }` is text
of the message it belongs to, `{ group }` the question over a form's radio
buttons), and `await page.buttons()` lists them, each with `checked` where
it can be. Text is typed where the cursor is:
`await page.fields()` lists the fields on screen by label, each with the
text it holds and its cursor, `await page.pressField(label)` clicks one, and
`await page.type(text)` types. `await page.key(k)` presses a key: one
character, or a key by its name (`'Enter'`, `'Escape'`, `'Tab'`,
`'Backspace'`, `'Home'`, `'End'`, `'PageUp'`, `'PageDown'`, the four
arrows), with `{ shift, ctrl, meta, alt }` for what is held with it.
`'Shift'`, `'Control'`, `'Meta'`, `'Alt'` and `'CapsLock'` are that modifier
pressed and let go alone: the page gets its keydown and its keyup, and
nothing is typed. Any other name is refused. The pointer rests, with no press, on the one
thing that shows a text (`await page.hover(text)`) or on a button
(`await page.hoverButton(label)`). `await page.size(width, height)` makes
the window that wide and high, and `await page.reload()` loads the page
again. `await page.copied()` is the text the page last copied, `''` for
nothing, and `await page.paste(text)` is the reader's paste of that text
where the cursor is. A file reaches the page as a reader gives it one:
`await page.pick('Attach a file', [{ name, text }])` picks files in the
dialog that button opens, `await page.pasteFiles(files)` pastes them where
the cursor is, and `await page.drop(files, text)` drops them on the one
thing that shows that text. A file is a name and its text, never a path:
the door writes what Chrome reads under the world's own folder.
`harness/page.mjs` lists every call.

**The clipboard.** No test reads or writes the Mac's clipboard, and no file
here names the Mac's two commands for it (the static check). The page's
clipboard is a stand-in that `tools/pagetest/lib.mjs` puts in each document
before the page's scripts run: what the page copies is kept in the test's
own process and passed on to nothing, and a read is refused. A paste is an
event made in the page with the text on it. A terminal's copy stays in its
container's tmux.

```js
import { chromeForThisFile } from '../../harness/page.mjs';
const chrome = chromeForThisFile();   // once, at the file's top: the file's tests share it

behavior('message-acts/react-click-adds-or-takes-off', 'a click on a reaction someone else left adds the reader\'s own', async (t) => {
  const w = await world(t);
  const page = await chrome.open(w, await w.gui());
  await page.until((s) => /^#general$/m.test(s), '#general open');
  await page.press(':eyes:', { near: 'the floor plan is pinned' });
  await w.slack.until(() => w.slack.sent('reactions.add').length, 'a reactions.add');
  assert.equal(w.slack.sent('reactions.add')[0].fields.name, 'eyes');
});
```

**What slk says to Slack, and what Slack says back.** `w.slack` records
every request and every frame; the test scripts Slack's side.
`w.slack.requests` and `w.slack.sent(method)` list a request once its answer
has gone, so they do not show one whose answer the test holds back:
`w.slack.asked(method)` lists every request slk made, answered or not.

```js
behavior('slack-wire/gone-thread-closes', 'when Slack answers the open thread\'s replies with thread_not_found, the thread closes', async (t) => {
  const { w, tui } = await openThread(t);   // a helper of the area's own
  await w.slack.answer('conversations.replies', () => ({ ok: false, error: 'thread_not_found' }));
  await w.slack.dropSockets();
  await tui.until((s) => !s.includes('› Thread'), 'the thread\'s side gone');
});
```

The rules. `harness/static-check.mjs` holds the ones a program can check.

- A test reads no Go and loads only `node:assert`, the harness's
  `world.mjs`, `behavior.mjs`, `page.mjs` and `terminal.mjs`, and files of
  its own area; what an import names is judged by the file it resolves
  to, and the name holds letters, digits, `.`, `_`, `-` and `/` and ends
  in `.mjs`, `.js` or `.cjs`. It speaks to slk and to the fake Slack
  through those and through nothing else: no `fetch`, `WebSocket`,
  `process`, `globalThis` or `require`. A `.mutant.mjs` loads nothing at
  all. An area's folder holds code as `.mjs`, `.js` or `.cjs` and data as
  `.json`, `.md`, `.tsv` or `.txt`, and no other file (node runs
  TypeScript, which the check does not read). Data is not read as code,
  is not loaded by an import, and holds those words no more than code
  does. A test file sits in its area's folder itself, not in a folder
  under it. The catalogue's own words may hold them: an entry's id
  and sentence and a todo's reason, in a `behavior(…)` or
  `behavior.todo(…)` that is a statement of the file itself (not inside a
  function or a block), and a `.mutant.mjs`'s `breaks` and `kills`,
  written as plain strings. In exchange the name `behavior` is the
  harness's alone: a file of an area takes it from `behavior.mjs` by
  `import { behavior, … }` and in no other way, calls it, and gives the
  name to nothing else (a property named `behavior` is fine).
- One behavior per test, declared with `behavior(id, sentence, fn)`, both
  written out as plain strings, in the catalogue's words. An id is declared
  once in the repo.
- A test waits on what it can observe: `until(check, what)` for what must
  come, `stays(check, what, ms)` for what must not change. No timer. What
  it waits for is named in words, because a mutant is matched on them.
- A message on the screen is matched as a whole run of text (`saidBy` in
  `harness/terminal.mjs`), not as words anywhere.
- A test that needs Chrome says so with `chromeForThisFile()` at its file's
  top and shares the file's Chrome. It runs through the runner only. Every test of that file waits for the
  Chrome, so a test that needs none lives in another file, and the area's
  page tests share as few files as they can. A file whose tests need two
  pages of one app at once calls `chromeForThisFile()` a second time, for a
  second browser with a profile of its own, and waits for two Chromes
  (`harness/test/page-second-chrome.test.mjs`); a tab behind another, or
  two pages that share a cookie, has no door yet.
- An entry the harness cannot test yet is declared with
  `behavior.todo(id, sentence, why)`.

### Slack's side

What a test needs from Slack it states itself, or in a file of its own
area.

- **Channels, people, messages**: `world(t, { workspace })`. `kiosk()`
  (exported by `world.mjs`) is the default: three people, two channels, one
  thread. A test's own data starts from it or from nothing, in a file
  beside the test (`./workspace.mjs`). A person, channel or message takes
  `slack: { … }`, fields that go into what Slack says of it as they are.
- **Two workspaces**: `world(t, { workspaces: [kiosk(), depot()] })` in
  place of `workspace` (both at once is refused). slk is signed in to each,
  with an invented token and cookie of its own; `w.workspaces[0]` and
  `w.workspaces[1]` are what `w.workspace` is for one (it stays the first),
  and a request's `team` says whose token it carried. An event goes to its
  workspace's sockets alone, and a frame a test sends names its workspace:
  `w.slack.send(frame, w.workspaces[1])`. Which workspace slk shows first
  is slk's rule (`default_workspace` in the test's `config`). The two are
  two organisations, not two teams of one Enterprise Grid: there slk asks
  the edge API about a conversation under the team that owns it, with the
  token of the workspace that shows it (`ChannelsInfo`,
  `internal/slack/edge/cache.go`), and the fake refuses one workspace's
  token in the other team's edge path as crossed, which fails the test.
- **What happens later**: `w.workspace.post(channel, { from, text, thread })`
  and `react(…)` change what Slack holds and send the event; `w.slack.send(frame)`
  puts any frame on the socket.
- **Days and times**: messages are a minute apart, the first an hour before
  the run. A test that reads days and times (a whole screen) says when the
  first was posted, `world(t, { workspace: { ...kiosk(), firstMessageAt: '2019-03-04T12:00:00Z' } })`,
  and reads the same ones on every run: slk's containers are in UTC, so
  the terminal shows that message at 12:00 PM under Monday, March 4, 2019.
- **A method's answer**: `await w.slack.answer(method, (fields, request) => body)`
  answers in the fake's place, `await w.slack.adjust(method, (standard, fields) => body)`
  changes the fake's own answer, and `w.slack.http(status, headers, body)`
  is a whole HTTP answer (a rate limit). The names `socket`, `event` and
  `pong` do the same for the event socket; a host's name answers a request
  that is no method call (a file's address). `harness/fake-slack/remote.mjs`
  lists the rest.
- **A method the fake lacks** fails the test that met it. Add one file,
  `harness/fake-slack/methods/<method>.mjs` (an edge call:
  `methods/edge/<group>/<call>.mjs`), which exports
  `(workspace, fields, record) => body`: what real Slack answers for the
  kiosk workspace, nothing a single test needs. Two writers who need two
  methods add two files. When the file is already there, it is the answer:
  a test that needs another one uses `answer` or `adjust` and leaves the
  file alone. Two writers who add the same file at once meet in git; the
  second takes the first's file and keeps its own needs in its tests.
- **A host beside Slack's** (`world(t, { hosts: ['api.anthropic.com'] })`)
  resolves to the fake, which answers there only what the test says.

### What else a world gives

| A test needs | It writes |
| --- | --- |
| slk's config and theme files | `world(t, { config: { 'config.toml': text, 'themes/dusk.toml': text } })` |
| slk stopped and started on the same data | `await tui.stop()` or `await app.stop('KILL')`, then `w.terminal()` or `w.gui()` again |
| two slks on one data folder | a second `w.terminal()`; in a container of its own: `world(t, { slks: 2 })` and `w.second.terminal()` |
| a cell's colours and attributes, a hyperlink's address | `await tui.coloured()`: the screen with the escape sequences that set them |
| what slk copied to the clipboard | `await tui.copied()`: the last thing copied, `''` for nothing |
| a terminal's slk and its page | `const tui = await w.terminal({ page: true })`: the page is at `localhost:<port>`, as the launcher names it, and `await tui.openPage()` answers its way in |
| a terminal's page in Chrome | `const tui = await w.terminal({ page: '127.0.0.1' })`, then `chrome.open(w, await tui.openPage())`: slk is told its page is at `127.0.0.1:<port>`, since a test's Chrome resolves no `localhost` |
| a request no page would make | `await app.http({ method, path, headers, body, host })`; `await app.pageHeaders()` is what the page's own requests carry |
| an answer that does not end (slk gui's `/events`) | `const stream = await app.stream({ path: '/events', headers })`: `stream.status`, `stream.headers`, `stream.lines` so far, `await stream.until((lines) => …, what)` (15 s unless a third argument says otherwise), `stream.close()`. `app.http` answers only when a response ends |
| one slk command to its end | `await w.slk(args, { input })`: its exit code and output |
| a row of slk's cache | `await w.cache('select … from …')` (read-only) |
| a file in the volume | `w.write(file, text)`, `w.read(file)`, under `w.paths` |
| a command in slk's container | `await w.exec(args, { env, input, detach })`: its exit code and output; no flag of docker's own, and no word of `SLK_ROLE` or `SLK_THREAD_PAGE_ADDR` |
| a program slk runs (a browser, a notifier) | `const p = await w.recorder('notify')`: give slk `p.path`, read `await p.calls()` |
| a Claude Code session | `world(t, { claude: true })`: a claude host that starts the repo's stand-in (`tools/claude-host/fake_claude.py` lists its scripts); `w.claude.client()` is a second client of the host, `w.claude.hostFolder` the host's own folder (its `--dir`), and `w.exec([w.claude.script, 'status', '--dir', w.claude.hostFolder])` runs the repo's `tools/claude-host.sh` there. From the page a session starts in the pinned thread's own view: pin the thread (`f`), open it from the pinned list, `s` shows the panel with the cursor in its box, and a first message typed there and Enter start the session with those words; "Follow this thread" over the box starts a follow (`harness/test/session-from-the-page.test.mjs`) |
| herdr | `const herdr = await w.herdr()` before slk starts; `herdr.requests`, `herdr.answer(method, fn)` (`harness/herdr.mjs`) |
| a variable of slk's | `w.terminal({ env })`, `w.gui({ env })`, `w.slk(args, { env })`; not `SLK_ROLE` or `SLK_THREAD_PAGE_ADDR`, which are the world's |

Time is real. A wait of up to about half a minute is waited (the socket's
ping at 15 to 25 s is); a longer one, a time of day or a date has no test
and is declared `todo`.

### Seeing it fail

A test that has never failed proves nothing. Each area keeps its mutants,
one file each, in `behavior/mutants/<area>/`: a break made on purpose, and
the tests that must fail under it with the words their failure must say.

A break of slk, `<name>.mutant` (the one place a writer reads Go):

```
breaks: thread_not_found is read as any other failure, and the thread stays open
kills: slack-wire/gone-thread-closes | the thread's side gone
file: cmd/slk/history_fork.go
--- find
return errors.As(err, &refused) && refused.Err == "thread_not_found"
--- replace
	return errors.As(err, &refused) && refused.Err == "thread_never_found"
```

`find` must match once in the file, compared line by line without the
indent; every run's static check holds each mutant to that, so a change to
slk that rewrites those lines fails the next run and the mutant is written
again for the code as it is. `file:` is a Go file under `cmd/` or `internal/`, or one of the
claude host's two files, `tools/claude-host/host.py` and
`tools/claude-host.sh`, and no other file: a break of those builds
nothing, and each world with a claude host that the named tests make holds
the changed file in the checkout's place. A break of Slack, `<name>.mutant.mjs`, for a test that must notice
what Slack says:

```js
export const breaks = 'Slack refuses every reactions.add';
export const kills = { 'message-acts/react-click-adds-or-takes-off': 'the :eyes: reaction pressed, counting two' };
export default (slack) => slack.answer('reactions.add', () => ({ ok: false, error: 'too_many_reactions' }));
```

`tools/behavior-test.sh --mutants <area>` runs the area's tests on slk as it
is, which must pass. Then, for each mutant, it changes a copy of the source
inside the run's build container (never the checkout), builds it there
with no network, runs the named tests on that binary, and wants each to
fail saying its words. It fails on a mutant that survives, on a test that
fails for another reason, on a mutant that no longer applies or builds, and
on a test of the area that no mutant kills. A build takes one to three
seconds.

The words are the test's own `until` or `assert` message. When a test
fails at an earlier wait than the one the mutant is about, the verdict is
WRONG REASON: reorder the test so the wait that matters is reached, or
name the earlier words if they are the behavior.

### Done

An area is done when `tools/behavior-test.sh --slow <area>` passes,
`tools/behavior-test.sh --mutants <area>` passes, and
`tools/behavior-test.sh --missing <the area's catalogue file>` names no
entry: each has its test, or a `todo` that says why not.

### A test that waits a minute

A test whose behavior takes a minute or more of real time (a socket that
stayed up 60 seconds) goes in a file named `<name>.slow.test.mjs`, beside
the area's other files. `tools/behavior-test.sh` with no area runs it, and
so does `tools/behavior-test.sh --slow <area>`. A run of named areas
without `--slow` leaves the slow files out and names them. A mutants run
never runs one: it names the tests it left out, refuses a mutant that
names one of them, and refuses `--slow`. The mark is read in one place,
`slow` in `harness/declared.mjs`.

No tool puts `--slow` in a landing's gate. Whoever writes the gate of a
landing that touches what a slow file tests names it there: a landing
that touches `internal/slack` has `tools/behavior-test.sh --slow slack-wire`
in its gate.

### A clock a test moves on

A behavior that waits minutes or hours (a socket given up after 60 s of
silence, a snooze that ends) is tested in a clock world:
`const w = await world(t, { clock: true })`, then
`await w.clock.forward(60_000)` moves slk's clock on by that many
milliseconds, a whole number, zero or more. A timer that is now due fires
at once, and the wall clock moves with the timers. It answers
`{ ahead, slks }`: how far the world's clock is ahead of the real one, and
how many slk processes were moved, none when none runs. A slk started
later starts that far ahead. When a slk process runs that does not listen
for the clock (started with the world's `SLK_BEHAVIOR_CLOCK` taken away),
`forward` moves the others and throws, naming it.

A clock world runs a second build of slk: the same source, with the clock
of Go's runtime made movable and one listener file laid into the main
package (`harness/clock.mjs`, `harness/clock/listener.go.txt`). Every
other world runs the slk the runner built. The runner builds the clock
binary only when a test file of the run says `clock: true` in so many
words, into the run's own folder. The test's own file says it: a world
asked for a clock by another spelling (`{ 'clock': true }`, `{ clock }`),
or by a file of the area that makes the world for the test, is refused,
and a file that moves a clock without saying so fails the static check.
`SLK_BEHAVIOR_BIN` does not reach a clock world, which runs this
checkout's source: a line of the run says so when both apply. Under a
mutant that changes slk's source, a test that asks for a clock runs on
that mutant built with one. The doctor's lines hold for a clock world as
for any other; its container is told one variable more, the folder of
the clock's sockets, which is the container's own.

What it costs: the harness's own clock test asks for a clock, so every
full run and every `harness` run builds the clock binary (4 to 12 s; an
area run builds it only when a file of the area asks).

What a clock world does not do:

- Only slk's own Go processes move. The fake Slack's message times, the
  kernel, files' dates and slk's child processes (git, tmux, the claude
  host's Python) keep real time.
- The clock only goes forward.
- slk processes are moved one after the other, a few milliseconds apart.
- 36 hours ahead is the most. The run's own certificate ends two days
  after the world is made: measured, slk dials the fake Slack again at 36
  and at 47 hours ahead, and at 49 it refuses the fake's certificate.
  `forward` refuses to go past 36.
- linux/arm64 only, which a container on this Mac is. Elsewhere nothing
  is built: on linux/amd64 Go reads the wall clock in another file, which
  the patch does not reach. The run says so in one line and goes on, each
  test that asks for a clock fails with that line, and the harness's own
  clock test skips its rows that need a clock world, saying the same.
- The two runtime files are made from the Go image's own at each build, by
  the exact edits in `harness/clock.mjs`. When Go changes those lines the
  build fails with "Go's clock files changed, make the patch again", and
  the edits are written anew. A rename of what they call in the runtime
  fails the build too, and so does a change of the line that says which
  platforms Go builds each file for.

## A second run, in a landing's gate

In the gate of `tools/land.sh`, and nowhere else, a test file that holds a
failed test runs once more, alone and after the others, and the run passes
if that second run does: never a third time. Each prints `passed on a
second run: FILE (first run failed: its tests)`, which `tools/land.sh`
writes to its list of second runs (`.git/slk-land/second-runs.tsv`): the
tests to fix. A mutants run has no second run.

## Many runs at once

At most 12 worlds stand at once on this machine, whichever checkout or
runner made them: a world past that waits its turn before it makes
anything (`WORLDS_MAX` in `harness/world.mjs`, on the page checks' queue
code). Measured on this Mac under other load (2026-12-22), 48 terminal
tests took 46 s at 4 worlds at once, 36 s at 12 and 34 s at 16; at 24 the
doctor's scan timed out in 4 of 48 worlds, and at 32 docker ran out of
network addresses. Past 12 the machine makes and removes worlds no faster
(about 1.3 tests a second), so more at once only makes each slower.

## Real Slack cannot be reached

The owner's two state volumes are signed in to his real Slack. A test makes
a world of its own in docker (`harness/world.mjs`): one network and two
containers, the fake Slack's and slk's, or three when the test asked for a
second one of slk's on the same volume. The doctor (`harness/doctor.mjs`)
proves each of these, for every container, before slk starts, or stops the
run:

1. **Containers**: the run has those and no other. Each was started to
   run one thing, publishes no port, holds no capability, and may use no
   more than 2 GB of memory and 1024 processes. A command a test runs in
   one is given variables and input, and no flag of docker's.
2. **Mounts**: slk's container has the test binary, read-only, and a volume
   made for this test; the token in it is invented. The binary is one
   regular file that starts as a Linux program: a folder, another kind of
   file or a path with a comma given as `SLK_BEHAVIOR_BIN` is refused before
   anything is made. The fake's container has its own source, read-only.
3. **Route**: the one network was made with `--internal` and with no gateway
   address, which docker 28 is the first to offer; the runner refuses an
   older docker. Neither container has a default route, an IPv6 address, or
   a way to the Mac or the internet. Nothing but the run's containers is at
   any address of the network: from each, a connection to a port nothing
   listens on is refused at the two and left unanswered at every other
   address, so no gateway is there for a port that another container
   publishes to answer at. On a busy machine a refusal can come late: a
   scan that lacks one of the two proves nothing, so it is made again
   with a longer wait, twice at most, and the line fails if the last
   still lacks it, or if any scan found another address. A run makes no container with a route out and
   publishes no port, at any moment.
4. **Names**: Slack's seven names resolve to the fake's container (one
   more for each further workspace of the world: its own address), and so
   does a host the test named beside them, which may be neither Slack's nor
   a name of the machine's own, nor an address; six other names of Slack's resolve to
   nothing, and the `/etc/hosts` of slk's container names localhost and the
   container itself and nothing else.
5. **Trust**: slk's container holds one certificate authority, made for this
   run. The image has none, and the ones OrbStack adds at start are deleted.
6. **Environment**: the containers hold only the variables `world.mjs`
   names. The test's own process runs on the Mac: the runner starts it with
   an emptied environment (`PATH`, `HOME`, `TMPDIR`, which docker to speak
   to, which Chrome, and the harness's own switches), and a world refuses a
   process that holds any other variable, so a test file started without
   the runner makes nothing.
7. **The page** (a page test only): no container publishes its port. The
   test's own process listens on the Mac's loopback and passes each
   connection into slk's container. `slk gui` runs in the agent role, so it
   refuses the user role's name, where the owner's browser would send its
   cookie: a test's `env` for slk cannot name the role or the page's
   address, and an app that answers at the user role's name behind the
   page's port fails the doctor, at the test's end too. Chrome is sent to
   the world's page and nowhere else: the address a terminal's slk gives
   its browser comes from inside the container, and is refused unless it
   starts with `http://localhost:<the world's page port>/`.
8. **Claude** (a world with a claude host only): the host, its stand-in for
   claude and the relay to it are the checkout's own files, byte for byte,
   copied into slk's container; no program named claude is on its PATH,
   and the one executable the host starts is the stand-in, which makes no
   model call. The host, the relay and a stand-in for herdr listen on the
   container's loopback alone. In a mutants run that names a mutant of
   the claude host, the one file that mutant changes must be the
   checkout's with that one change, which the doctor works out again
   itself, and every other file is still the checkout's. The doctor has
   docker hand each file out of the container (`docker cp`) and compares
   the bytes on the Mac: no program of the container runs for it, so a
   changed `host.py` has no say in what the doctor finds of any file.
   It takes them after its own question to the host, which runs the
   world's `host.py`, so slk does not start on a file that run changed.
   Where the host is and what it was copied from are the harness's own
   record, not the world a test holds.

`--mutants` makes one more container per run: the build's, with no network
at all and no capability, limited to 4 GB of memory and 1024 processes,
which mounts the two Go caches and nothing else, holds a copy of slk's
source in its own files, and is removed with the run.

The lines on what the run's containers are (1, 3's networks and default
routes, 4, 5's files, 7, 8) run again at the end of every test, and a line that
fails there fails the test.

The fake answers a call to a method, and opens the event socket, only for
a request that carries the run's invented token and the run's invented
cookie. It judges every token and every `d` cookie a request gives, in its
address, its body and its headers, however often it gives one, and before
the test is asked for an answer of its own. A file's address may give
neither, and what it gives is judged the same. Any other request is
refused, and fails the test
it came in (`harness/test/fake-credentials.test.mjs`). In a world of two
workspaces each has its own pair, and so is a request that carries one
workspace's token with the other's token or cookie, at the other's own
address, in the other team's edge path, or beside the other team's id as
a call's route or the event socket's gateway
(`harness/test/two-workspaces.test.mjs`).

`harness/static-check.mjs` fails the run if a file here names the launcher,
a shared backend, a signed-in volume or the owner's folders, and if a test
or a `.mutant.mjs` reaches past the harness in one of the plain ways
(the rules under "Writing a test").

Everything a run makes in docker is named `slk-behavior-<run>-…`, carries
the run's label and no role's, is written to a ledger before it is made, and
is removed by that name at the end, also when a test fails or the run is
interrupted (`harness/docker.mjs`). An interrupt marks the run as ended in
its folder: no test process makes anything after that, and the sweep goes
on looking for a few seconds for what docker was still making. The run's
folder of temporary files, which holds its certificate authority's key,
goes with it.

A runner that is killed outright (`kill -9`, a command that timed out)
cleans nothing up. Its folder names its runner, by pid and by when that
process started, and the next run of the runner, before it makes anything,
removes what the ledgers of such a folder name and then the folder, once
that process no longer runs. A folder with no such record, or whose runner
lives, is not touched; nor is one whose runner `ps` could not answer for
(only its plain "no such process" says a runner is gone).

## Limits

- This Mac only: Chrome's path, and OrbStack is the only docker it ran on.
- Port 7740 is assumed for the owner's app. The harness never listens
  there; it does not find out where his app really is.
- slk's clock is moved in a clock world alone ("A clock a test moves
  on"), 36 hours at most and never back. A behavior that waits up to about
  half a minute is tested by waiting; one that turns on a time of day, or
  on a date further off, has no behavior test. Neither has one that turns on how fast keys
  follow each other: the terminal's keys go in through tmux, a key at a
  time.
- One build of slk a run: nothing here tests an older slk's data read by a
  newer one.
- The claude host and herdr are in the first slk container: a second
  container's slk reaches neither.
- The page driver loads `tools/pagetest/lib.mjs`, which reads Go source
  when it loads.
- The doctor looks before slk starts and at the test's end, not in between.
- The static check is not a wall. It stops a writer who reaches outside
  the harness by mistake or by the nearest shortcut (a `fetch`, an import
  of `node:fs`, a timer), and it makes the harness's way the easy one. A
  writer who sets out to get round it does, on the first try:
  `[].constructor.constructor('return pro' + 'cess')()` passes it and
  answers node's `process`, as does any name put together from parts or
  arriving in a variable. What a file means to do is for the independent
  reader of each wave to judge, and for the sealing of the test's node
  process when it runs (today its emptied environment and nothing more);
  a check that reads a file sees neither. It does not see what a file
  does to node's own objects either: one that replaces
  `String.prototype.trim`, `RegExp.prototype.exec` or `Set.prototype.add`
  before it declares a test is handed the id and the sentence the check
  left unread, and a `.mutant.mjs` that replaces `Object.keys` or
  `Object.assign` is handed its own `breaks` and `kills`. Two plainer
  ways are left open on purpose, because closing them cost an honest
  writer more than it kept out: a test is given node's own context, so
  `t.name` holds its id and sentence, and a `.mutant.mjs`'s code may read
  its own `breaks` and `kills`.
  It reads a writer's file with acorn, the parser node carries for its
  own REPL and does not offer to programs (`harness/writers-file.mjs`
  takes its source from node's table of built-in sources): a node that
  no longer holds it stops every run until the check is given another
  parser.
- The doctor's two trust lines that ask the fake over HTTPS measure curl.
  That slk itself refuses a certificate of another authority is measured by
  `harness/test/untrusted-certificate.test.mjs`.
- A test's process is a program of the owner's on the Mac, and so is a
  `.mutant.mjs`, which is loaded there by the mutants run and by each test
  process it breaks. The emptied environment keeps his variables from
  them, not his files, and the static check on what they load and use
  catches a mistake, not an attempt. The world a test is given holds no
  way to docker but its seats, and its page no way to Chrome but the
  page's own doors: what makes a container, the run's ledger and labels,
  and the Chrome driver stay inside the harness (`harness/inside.mjs`,
  which a file of an area cannot load).
- A mutant of the claude host is text: the changed `host.py` or
  `claude-host.sh` is made in the test's process from the checkout's file
  (read, never written), put into the slk container, and run there and
  nowhere else. The relay to the host in a world is the harness's own
  (`harness/claude-host-relay.py`), not the one the launcher's bridge
  runs on the Mac, which no mutant may name: a behavior of the launch's
  relay has no behavior test. The doctor's line on which executable the
  host starts asks the host through the world's `host.py`: under a mutant
  of `host.py` that line is the changed file's own word.
- The doctor reads the world a test holds for what the run should be:
  which containers, the slk container's name, the page's port
  (`w.expect`, `w.container`, `w.page`). A test that rewrites those
  changes what the doctor compares. Kept out of a test's hands
  (`harness/inside.mjs`): where the claude host is and what it was
  copied from, the doctor at the test's end, and the one before the
  page's address is handed out.
- A command a test runs in slk's container cannot name `SLK_ROLE` or
  `SLK_THREAD_PAGE_ADDR`, but a script the test wrote there can put the
  name together. What holds then is the doctor's line on the user role's
  name, which fails the test at its end while such an app runs.
- The doctor compares the claude host's four files and says nothing of a
  file beside them: a test that writes `/claude-host/uuid.py` gets it
  loaded by the stand-in, which python starts from that folder.
- What a killed runner left stays until the runner is next run. Until
  then `node behavior/harness/docker.mjs sweep <its folder>` removes it by
  name. A test file started without the runner leaves no record of a
  runner, and what it leaves when killed is removed by that command alone.
- The route check finds a gateway by its refusal. A gateway that drops a
  connection instead of refusing it would not show there; the line on the
  network's own settings (no gateway address) is then the only one that
  holds it. The check that measured the hole itself needed a container
  with a route out that published a port on every address of the Mac, its
  network address included, for a second or two per world, and an
  interrupt could leave it behind. The scan needs nothing outside the
  run's own containers.
- docker's own config (`~/.docker/config.json`, or `DOCKER_CONFIG`) can name
  a proxy, and docker then puts proxy variables into every container. The
  doctor refuses to start slk for it (its environment line), and its output
  then holds the proxy's host.
- "Publishes no port" is docker's word, and the doctor does not try the way
  in from the Mac. Both `slk gui` and the fake listen on every interface of
  their containers. On OrbStack, with the network made as above, a
  connection from the Mac straight to either container timed out, by its
  address and by `<container>.orb.local` (2026-12-22). `slk gui` answers at
  the agent role's name and at `localhost:<port>`, and at both only to who
  holds the test's token.
