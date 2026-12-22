# Behavior tests

A behavior test starts the real slk with nothing real behind it and looks
only at slk's interfaces: the terminal's screen and keys, the page `slk gui`
serves, and what slk says to Slack. It reads no Go and imports nothing from
`internal/`, so it holds whatever slk is written in.

```sh
tools/behavior-test.sh              # every test
tools/behavior-test.sh slack-wire   # one area: behavior/tests/slack-wire
tools/behavior-test.sh harness      # the harness's own tests: behavior/harness/test
tools/behavior-test.sh --doctor     # prove the barriers below, start no slk
```

`behavior/tests/` holds one folder per area of the behavior catalogue and
nothing else. A test of the harness itself (the doctor refusing, the static
check) lives in `behavior/harness/test/`.

## What a test may touch

- **The terminal**: `w.terminal()` runs slk in a pty; `keys`, `type`, and the
  screen as text (`harness/terminal.mjs`).
- **The page**: `w.gui()` runs `slk gui`; `chromeForThisFile()`, called once
  at a test file's top, opens its way in in headless Chrome through the page
  checks' own driver and slot queue (`harness/page.mjs`). A file's tests
  share that Chrome, so a file takes one slot. Find things by the text shown
  and by a control's role and label, never by class name or the page's own
  script.
- **Slack**: `w.slack` is the fake Slack's record of every request, and
  `w.workspace` is what Slack holds, with `post` and `react` to script what
  Slack does. A method the fake has no answer for fails the test; add the
  answer in `harness/fake-slack/methods.mjs`.

A test waits on what it can see (`until`), never on a sleep. A message on the
screen is matched as a whole run of text (`saidBy`), not as words anywhere.

## A test must be seen to fail

Before a test lands, break the behavior and watch it fail:
`SLK_BEHAVIOR_BREAK=<name>` breaks what Slack says
(`harness/fake-slack/breaks.mjs`), and `SLK_BEHAVIOR_BIN=<path>` runs the
tests on another build of slk, such as one built from a copy where the
behavior was taken out. A test that waits for something to be refused must
wait for a refusal that slk made: the doctor's own probes reach the fake
before slk starts.

## Real Slack cannot be reached

The owner's two state volumes are signed in to his real Slack. A test makes
a world of its own in docker (`harness/world.mjs`): one network and two
containers, the fake Slack's and slk's. The doctor (`harness/doctor.mjs`)
proves each of these, for both containers, before slk starts, or stops the
run:

1. **Containers**: the run has those two and no other. Each was started to
   run one thing, publishes no port and holds no capability.
2. **Mounts**: slk's container has the test binary, read-only, and a volume
   made for this test; the token in it is invented. The binary is one
   regular file that starts as a Linux program: a folder, another kind of
   file or a path with a comma given as `SLK_BEHAVIOR_BIN` is refused before
   anything is made. The fake's container has its own source, read-only.
3. **Route**: the one network was made with `--internal` and with no gateway
   address, which docker 28 is the first to offer; the runner refuses an
   older docker. Neither container has a default route, an IPv6 address, or
   a way to the Mac or the internet. Nothing but the two containers is at
   any address of the network: from each, a connection to a port nothing
   listens on is refused at the two and left unanswered at every other
   address, so no gateway is there for a port that another container
   publishes to answer at. A run makes no container with a route out and
   publishes no port, at any moment.
4. **Names**: Slack's seven names resolve to the fake's container; six other
   names of Slack's resolve to nothing, and the `/etc/hosts` of slk's
   container names localhost and the container itself and nothing else.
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
   cookie.

The lines on what the run's containers are (1, 3's networks and default
routes, 4, 5's files, 7) run again at the end of every test, and a line that
fails there fails the test.

The fake answers a request only when it carries the run's invented token and
the run's invented cookie. Any other request is refused, and fails the test
it came in (`harness/test/fake-credentials.test.mjs`).

`harness/static-check.mjs` fails the run if a file here names the launcher,
a shared backend, a signed-in volume or the owner's folders.

Everything a run makes in docker is named `slk-behavior-<run>-…`, carries
the run's label and no role's, is written to a ledger before it is made, and
is removed by that name at the end, also when a test fails or the run is
interrupted (`harness/docker.mjs`). An interrupt marks the run as ended in
its folder: no test process makes anything after that, and the sweep goes
on looking for a few seconds for what docker was still making. The run's
folder of temporary files, which holds its certificate authority's key,
goes with it.

## Limits

- This Mac only: Chrome's path, and OrbStack is the only docker it ran on.
- Port 7740 is assumed for the owner's app. The harness never listens
  there; it does not find out where his app really is.
- slk's clock cannot be moved, so a behavior that waits minutes or hours
  has no behavior test.
- The page driver loads `tools/pagetest/lib.mjs`, which reads Go source
  when it loads.
- The doctor looks before slk starts and at the test's end, not in between.
- The static check finds whole names only. A name put together from parts,
  or one that arrives in a variable, passes it.
- The doctor's two trust lines that ask the fake over HTTPS measure curl.
  That slk itself refuses a certificate of another authority is measured by
  `harness/test/untrusted-certificate.test.mjs`.
- A test's process is a program of the owner's on the Mac. The emptied
  environment keeps his variables from it, not his files.
- Nothing cleans up after `kill -9` of the runner itself. What the run made
  stays, with its ledgers in its folder under the temporary folder, and
  `node behavior/harness/docker.mjs sweep <that folder>` removes it by name.
- The route check finds a gateway by its refusal. A gateway that drops a
  connection instead of refusing it would not show there; the line on the
  network's own settings (no gateway address) is then the only one that
  holds it. The check that measured the hole itself needed a container
  with a route out that published a port on every address of the Mac, its
  network address included, for a second or two per world, and an
  interrupt could leave it behind. The scan needs nothing outside the
  run's two containers.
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
