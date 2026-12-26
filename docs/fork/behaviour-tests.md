## Behaviour tests: slk in a sealed container against a fake Slack

`tools/behavior-test.sh` runs the real slk binary with nothing real behind
it and looks only at slk's interfaces: the terminal's screen and keys, the
page `slk gui` serves, and what slk says to Slack (`behavior/README.md`).
The tests read no Go, so they hold across a rewrite of slk.

Each test makes a world of its own in docker (`behavior/harness/world.mjs`):

- one network made with `--internal` and with no gateway address
  (`com.docker.network.bridge.gateway_mode_ipv4=isolated`, docker 28 or
  later), and on it two containers and no other (three when a test asks
  for a second slk container on the same volume). None has a route out,
  none publishes a port or holds a capability, and each has a limit on
  its memory and processes;
- the fake Slack's container (`behavior/harness/fake-slack/main.mjs`),
  which answers on that network to the seven host names slk speaks to.
  The test speaks to it through `docker run -i`'s input and output;
- the slk container: the test binary mounted read-only, a volume made for
  this test that holds an invented token, and one trusted certificate
  authority, made for this run.

The page's port exists only in a page test: the test's own process listens
on the Mac's loopback and passes each connection into the slk container
with `docker exec`. `slk gui` runs there in the agent role, so nothing of
a test answers at the user role's name, where the reader's browser would
send its cookie; a test cannot name another role. Chrome, which runs on
the Mac, is sent to that page and nowhere else, whatever address slk
gave.

The test's process itself runs on the Mac. The runner starts it with an
emptied environment, and a world refuses a process that holds a variable
the runner does not name. What a writer adds runs there as the reader: a
test file, and a mutant of the fake. The seals are slk's, not theirs.
`behavior/harness/static-check.mjs` holds a test to four files of the
harness and both to no `fetch`, `WebSocket`, `process`, `globalThis` or
`require`, which catches a mistake and not an attempt.

The doctor (`behavior/harness/doctor.mjs`) proves each barrier for every
container before slk starts, and refuses to start it otherwise. Its lines
on what the run's containers are run again at the end of every test, and a
line that fails there fails the test.

**What stands in for the rest lives inside the slk container.** A world
that asks for it holds a claude host (`tools/claude-host/host.py`) that
starts the repo's stand-in for claude (`tools/claude-host/fake_claude.py`),
behind a relay of the harness's own that checks the launch's token as the
launch's relay does (`behavior/harness/claude-host-relay.py`), and a
stand-in for herdr that decides nothing and asks the test for each answer
(`behavior/harness/fake-herdr.mjs`). The files are copied into the
container, so no mount is added, and each listens on the container's
loopback alone. A host a test names beside Slack's
(`api.anthropic.com`) resolves to the fake Slack, which answers there only
what the test says.

**The tests are the catalogue.** A test is declared under its catalogue
entry's id and sentence (`behavior/harness/behavior.mjs`), as plain
strings, so `tools/behavior-test.sh --list` lists every test without
running one and `--missing <catalogue file>` names the entries with no
test; the catalogue itself stays out of the repo. An area's tests live in
its own folder and state Slack's answers themselves; the fake's standard
answers are one file a method (`behavior/harness/fake-slack/methods/`), so
writers of different areas edit no file in common.

**Every test is seen failing.** `tools/behavior-test.sh --mutants <area>`
runs the area's tests on slk as it is, then under each mutant of
`behavior/mutants/<area>/`: a small change to slk's source, applied to a
copy inside a build container with no network and no capability and
built there on the shared Go caches, a change to the claude host's
`host.py` or `claude-host.sh` (those two and no other file outside slk's
Go source, `behavior/harness/mutant-file.mjs`), which a world with a
claude host then holds in the checkout's place and its doctor holds it
to, or a change to what the fake Slack says. Each mutant names the
tests that must fail and the words the failure must say, and the command
fails on a mutant that survives, a failure for another reason, and a test
no mutant kills (`behavior/harness/mutants.mjs`).

**At most 12 worlds at once on the machine**, on the page checks' queue
code (`tools/pagetest/slots.mjs`) in a folder of its own.

**A killed run is reaped by the next one.** A run removes what it made by
its ledgers, also after an interrupt; a runner killed outright removes
nothing, and each world it left holds one of the machine's docker
networks. The runner writes its pid and that process's start time into
its folder, and a run's first act is to remove what the ledgers of a
folder beside its own name, and the folder, once the process in its
record no longer runs (`behavior/harness/docker.mjs`, `begin`). Only
`ps` ending with status 1 and no word says so: a `ps` that could not
answer, on a machine where many runs press on the process table, leaves
the folder to a later run.

**No seam in slk.** slk builds Slack's production addresses and sends them
through Go's default resolver and transport, so names on the network and
`SSL_CERT_FILE` are enough: the unchanged binary booted against the fake
on the first run past the doctor. A variable that names Slack's address
would be a seam every test goes through and the shipped slk never does.

Measured (2026-12-22, this Mac, OrbStack): a world is up and past the
doctor in 1.4 to 1.7 s; a terminal test takes 2.6 to 3.1 s from nothing;
the thirty-nine tests of the harness itself take 24 s on four lanes,
nearly all of it the test that breaks each barrier in turn. A mutant's
build takes 1 to 3 s, and the twelve mutants of `slack-wire` with their
ten tests 1 min 48 s, 58 s of it the tests as slk is. Under other load, 48 terminal
tests took 46 s at 4 worlds at once, 36 s at 12 and 34 s at 16; at 24 the
doctor's scan timed out in 4 of 48 worlds, and at 32 docker ran out of
network addresses.

Rejected:

- **The fake Slack in the test's process on the Mac**, behind a relay
  container on two networks. It worked (the first shape built), but the
  relay needed a route out to reach the Mac, and a world took 1.3 to
  4.8 s.
- **A relay on a bridge without masquerade**
  (`com.docker.network.bridge.enable_ip_masquerade=false`). From it
  `1.1.1.1:443` and `8.8.8.8:53` are closed, and so is the Mac.
- **A network with a gateway address** (docker's default). A port that
  any other container on the machine publishes on all addresses answered
  at the gateway address, from both containers of a run.
- **A container that publishes a port, to measure that hole in every
  world.** It sat on a network with a route out and its port was open on
  every address of the Mac for a second or two. The doctor now asks every
  address of the run's network on a closed port and takes a refusal from
  any but the two containers as a gateway; one that drops would not show.
- **A port published by docker for the page.** It needs a container on a
  network with a route out.
- **The shared backends and the launcher.** Their volumes are signed in to
  real Slack. `behavior/harness/static-check.mjs` fails the run if a file
  of the harness names one.
- **One file of fake answers and one of fake data for every test.** Two
  writers adding a method, or a channel a test needs, met in the same
  file. An answer one test needs is now said in that test (`answer`,
  `adjust`), and the fake asks the test's process for it over its pipe.
- **A mutant applied to the checkout.** A run interrupted between the
  change and its undo would leave slk broken where the reader builds it.
- **A mutant applied to a copy in the run's folder, mounted into the
  build.** A file rewritten on the Mac is read in a container at its old
  size or with its old bytes for a while (7 of 15 rewrites, OrbStack):
  three of twelve mutants built half a file, and a build could as well
  have held the mutant before it. The copy lives in the build container's
  own files.
- **The claude host's folder mounted into the slk container.** The
  doctor's mounts line (the binary and the run's volume, nothing else)
  would no longer hold as written; three files copied in keep it.
- **Removing at a run's start whatever docker holds under the harness's
  name or label.** Other runs are up at the same moment, from other
  checkouts too. Only a folder's own record says its runner is gone.
- **The runner's pid alone as that record.** A pid is given to a later
  process, and the folder of a run killed long ago would then stand for
  as long as that process does; the start time tells the two apart.
- **More worlds at once than 12.** Past it the machine makes and removes
  worlds no faster (about 1.3 tests a second), and at 24 the doctor's own
  probes start to time out.
