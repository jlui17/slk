## slk gui: the page with no terminal

`slk gui` (`tools/run-docker.sh gui` in docker) runs slk with no
terminal, only to serve the thread page, T3Slack, at
`http://t3slack.localhost:<port>/` once the reader came in through
`http://t3slack.localhost:<port>/<token>/` (the way in, what `w` opens),
with the same port and token after every restart. Before it, the page was a second view of the slk where `w`
was pressed: one thread panel, one workspace, one mode, so the
terminal's `q` closed the page's thread, a picker in the terminal
refused the page's opens, and quitting that slk ended the page, its
address and its Claude Code sessions.

- **The same App, no terminal.** `run()` builds the App as for a pane;
  the program has no renderer and no input (`tea.WithoutRenderer`,
  `tea.WithInput(nil)`, a fixed 160x48 size), and `GUIStartMsg` starts
  the page as the program starts. Every page action keeps running slk's
  own path. `os.Stdin` is `/dev/null`, so the terminal probes find
  none; descriptor 0 stays the one slk started with (Many slks, one
  cache).
- **The address.** `[gui] port` (default 7740). In docker the launcher
  reads it from the host's config.toml for the user role and takes a
  free port for the agent role; the bridge binds `127.0.0.1` and `::1`
  at that port only, or stops the launch before slk starts when it is
  still taken after 10 s (at a restart the launch before lets go of the
  port only as it ends, and a launch that stopped at once came back 30 s
  later, when launchd next started it); slk listens on every interface of the container at the same
  port, as a pane's page does. Outside docker slk listens on
  `127.0.0.1:<port>` and `[::1]:<port>` and does not start when either
  is taken (a machine with no IPv6 loopback takes `127.0.0.1` alone:
  there is no `::1` for another process to take either). The token is `gui-token` in slk's data dir: 128
  random bits, mode 0600, made once; a file that is wider than 0600,
  not a plain file, or not one token is replaced. The Host and Origin
  checks, the CSP and `no-referrer` are the page's own, unchanged.
- **A port that only closed connections hold counts as free.** slk closes
  the browser's connections as it stops, so the bridge's side of each
  closes first, and the kernel keeps such a connection for 30 s after the
  bridge is gone (TIME_WAIT, twice `net.inet.tcp.msl`). A plain bind of
  the port is refused all that time, with nothing listening there. So a
  restart with the app open in a browser gave up after its 10 s and came
  back when launchd next started it: the port was down 31.31 s on a test
  job with one connection held open, where the same restart with nothing
  connected took 0.53 s. The bridge binds past those connections with
  `SO_REUSEADDR` (`bind_page`, `tools/host-bridge.py`): 0.44 to 0.59 s
  over three restarts with connections held. It sets that only for a
  bind that was refused, and only once a connection to the address is
  refused too, since `SO_REUSEADDR` also binds `127.0.0.1` and `::1`
  beside a listener on `0.0.0.0` or `::`, which a plain bind refuses.
  Rejected: `SO_REUSEADDR` on every bind (slk would take this Mac's
  connections from another program that listens at the port on every
  address, where today the launch stops with "is taken"), and a longer
  wait for the port (the app stays down for the 30 s).
- **One at a time.** `gui.lock` in the data dir is held while slk gui
  runs; a second one starts nothing, rewrites nothing, and says where the
  first runs. `gui-address` (host:port, no token) is written while it
  runs. slk gui tries its lock again for a moment before it gives up,
  since a pane's `w` holds it for an instant to look.
- **What runs.** In docker the launcher writes what each slk gui launch
  runs into the launch's directory (`gui-build`): the fingerprint of the
  build's sources, the commit it was built at, whether its inputs were
  that commit's, and the commit of the launcher and bridge. slk gets the
  first three as `SLK_BUILD_SRC`, `SLK_BUILD_COMMIT` and
  `SLK_BUILD_DIRTY`. `tools/gui-status.sh` reads the record and says how
  far main is ahead of the running app and what kind of change each
  commit is (docs/developing-on-santa-hosts.md). The record is per
  launch because any other launch of the role can rebuild `bin/<bin>`
  under a running app. Rejected: stamping the commit into the binary,
  which links it again at every commit that changes no source.
- **A new build reaches it through `tools/gui-refresh.sh`.** A restart of
  the launchd job built with the port down, and a failed build left the
  app down. The refresh builds while the app runs, runs the new binary
  once, and restarts the job only then, from a clean main checkout: a
  failed build leaves the app running, and the port is down for the
  restart alone (0.38 to 0.68 s over five runs on a test job, where the
  build took about 3 s more). In an agent's session it runs only with
  `--owner-said-restart`, the owner's word. Rejected: a watcher that
  builds or restarts when main changes, which would take a half-applied
  merge live with nobody's word.
- **The app keeps its build.** In docker the user role's slk gui runs
  `bin/slk-linux-gui`, which its launch builds only when it is missing.
  The refresh builds into `bin/slk-linux-gui.next` and renames that over
  the binary just before its restart; nothing else does. Before, every
  start built main's working tree as it was that second, so a crash, a
  reboot or a docker restart took a change live, and any pane launch
  rebuilt the binary the app started from next. Two limits: the launcher
  and the bridge still run from the checkout, so they move with main at
  any start, and an app nobody refreshes stays old
  (`tools/gui-status.sh` says how far). Because the launcher can now be
  newer than the binary it starts, a value it gives slk goes in the
  environment, which an older binary ignores, never in a new argument,
  which would stop that binary at its next start. Rejected: letting the
  build-ahead overwrite the app's binary (a crash would then take the
  new build), and running the job from a worktree pinned to a ref, which
  pins the launcher and bridge too but changes the job's plist.
- **`--new-token`** writes a new token and is refused while slk gui runs
  (the running app keeps the address it started with): stop it, rotate,
  start it.
- **`w` in a pane** takes slk gui to run while `gui.lock` is held (a
  try of the flock on the data dir they share), and then opens the
  address in `gui-address`; it sends nothing to the port, so no program
  there sees the token, and one that answers anything is never taken for
  the app. A free lock is no slk gui: `w` removes a `gui-address` left
  behind (slk gui killed) and opens the pane's own page, as it also does
  when the app's opener cannot open the page. Rejected: asking the port
  for the page under the token, which handed the token to whatever held
  the port and took any 200 for the app.
- **The token is in no command line, log line, error or message.** slk
  gui and `w` open the app's URL through the launch's spool, a 0600 file,
  not through `$BROWSER`'s argv; the bridge opens any `http://localhost:`
  URL, and any at an app host name (`APP_HOSTS`, below), with
  `osascript` reading `open location` on stdin, where `open
  <url>` put it in an argv any process on the Mac can read (this covers a
  pane's own page too). Outside docker on a Mac slk does the same; on
  another system with no spool slk does not open the app at all (the
  only openers there take the URL in argv).
- **The page says when its slk stopped** (`stream.js`): while its event
  stream is down, a notice at the top says so and moves no control
  (fixed, out of the layout). It takes a press on it itself and does
  nothing with it, so no press reaches a control it hides, and when it
  goes the press rule counts what it hid as come into sight (`measure`,
  beside `.complete`): a press there waits
  the still time; `slk.post` sends nothing then and answers "slk is not
  running, so nothing was sent.", so no press waits to fire when slk is
  back. The browser redials every quarter second (`events` starts with
  `retry: 250`; the browser's own time is about 3 s); when slk answers
  at the same address the notice goes and the page applies slk's
  snapshot (its ask names the slk it spoke to before, and the slk that
  answers is another: "One update is one commit"). A 404 at the address
  (another token) ends the stream, and the notice says to open the page
  again from slk. The notice is as wide as its words and one line
  wherever the window leaves it 24 px at each side, which its words are
  short enough for from 520 px up ("slk stopped. Until it is back,
  nothing you press is sent."). Before, it was sized to the room right
  of the window's middle, so it was half the window wide at most: 260 px
  on three lines at 520 px, down over the first row under the header.
  Its sentence was also a few pixels longer than its 560 px cap in the
  t3 look's face, so there it took two lines in a wide window too.
- **The page says when slk was updated under it** (`build.go`,
  `stream.js`). A tab keeps the scripts and styles it loaded. After a
  refresh the tab redials by itself and goes on drawing the new slk's
  parts with the old build's page code, and until now nothing said so.
  The frame names the build that served it (`<meta name="build">`) and
  every commit event names the build that sends it (`"build"` beside
  `"version"`). When an event names another build than the frame, the
  page shows "slk was updated." with one button, Reload page, on one
  line, where the notice that slk stopped sits, in its shape and sized
  by the same rule. It
  names slk as the page's other notices do, and says no more than that:
  the button says what to do. The page never reloads by itself, and it
  keeps working as far as the old code can. The notice stays until he
  reloads, with two exceptions, in which it is hidden: while slk is
  stopped that notice has the place, and while he types in a box that
  lies under it. An event that
  names the frame's build again (the update taken back) removes it. The
  button has no key: the page has none of its own for a reload. It is a
  control as any other to the press rule, so a press where it just came
  into sight waits the still time and no click meant for what was there
  reloads the page.
  What he wrote in a Slack box and did not send is there after the
  reload: its text is its draft, which the page that goes away writes
  to slk (`box.js`). The Claude Code panel's box has no draft at slk,
  and this change keeps nothing of it: a reload loses what he typed
  there unless that box keeps its text itself, and the notice shows
  whether or not it holds any.

  The build is 16 hex digits of the hash of the program that runs
  (`/proc/self/exe`, read as the server starts; a refresh puts the next
  build at the same path while this one still serves). It was picked
  for never staying silent: any rebuild that changed the program changes
  it, so it also says "updated" after a change the page cannot see (a
  fix in the terminal's code). A restart of the same build keeps it, and
  so does a rebuild of the same commit, which gives the same program.
  Rejected: a hash of the embedded assets, which never speaks without
  cause but stays silent when only the Go that renders a part changed
  (new markup drawn by old scripts and styles, the case that breaks);
  and the commit of the build, which slk's builds do not carry (they
  run with `-buildvcs=false`), is the same for two builds of a checkout
  with uncommitted changes, and speaks for every commit just as the
  program's hash does.
  Limits: a tab loaded before this change has no such code and says
  nothing at the first refresh that brings it; the notice says a build
  differs, not what changed or whether the old page code still works
  with it.
- **It comes back where it was.** slk gui keeps the saved place every
  pane keeps (workspace, conversation, open thread; `[restore]`) under a
  key of its own, `gui` (`guiPaneStateKey`, through `paneStateKey`),
  whatever pane started it, and starts there: a restart to take a new
  build no longer lands the reader in the default conversation with no
  thread. One slk gui runs per data dir, so one writer has the key. The
  place is written as it changes and read once at the start
  (`openPaneState`); a conversation or a thread that is gone falls back
  as a pane's does (`paneChannelIn`, `closeGoneThread`). Coming back
  sends Slack no read mark: the conversation's entry is slk gui's own,
  so it marks nothing (the table's first row), and the thread it fetches
  is staged like every thread slk gui fetches, and goes out only once a
  page someone is looking at shows it at its newest reply
  (`TestGUI_ASavedPlaceOpensAndMarksNothingRead`,
  `TestGUI_ASavedPlacesThreadWaitsForAPageLook`). The page asks for
  nothing as it redials: it shows slk's one place, and still holds the
  keys once ("slk restarted."). Rejected: the page putting its own place
  back after a redial, which is one place per tab for a slk that has
  one, nothing when no tab is open, and an entry a page asked for, which
  marks the conversation read; and the slot panes outside herdr share
  (`default`), which any of them moves. The row is no pane: `slk herdr
  pane states`, `reboot` and `pin open threads` leave it out
  (`savedPanes`).

What a terminal slk does and slk gui does not:

| Terminal slk | slk gui |
|---|---|
| Marks a conversation read on entry, and an app's direct message when its Messages tab takes the Home's place; marks arrivals and fetched threads read while the terminal has focus | Never has focus. An entry marks only when a page asked for it (the update is a page request or its chain, `notePageStep`; one mark per entry, the App's fresh-cache mark and the fetch's in cmd/slk through `EntryMarkAllowed`), and an app's Messages tab only when a page asked for the tab (`stepMayMark`). Arrivals and fetched threads stay staged until a page someone looks at shows them, the page's rule |
| Onboards when no workspace is set up | Exits and says to run `slk --add-workspace` |
| Reads and writes the pane's saved state, under its herdr pane's id | Its own, under the key `gui` ("It comes back where it was", above) |
| herdr: agent status, tab label, resume command, focus watcher, `W` | None (`[herdr]` off in memory). The pinned threads' titles and the agent status judge's verdicts still run: they need `herdr.tab_name_model`, not herdr |
| Desktop notifications, their leader lock, the status command | None (off in memory; the leader lock is taken on a first notification, which never comes) |
| `slk --open`'s control socket | Not taken |
| Terminal probes, kitty and sixel output, image drawing | None (stdin is `/dev/null`, `image_protocol` and `emoji_images` off in memory) |
| Theme and sidebar width saved to config.toml on a key | No keys. `version_ts` is still refreshed in config.toml, as by every slk |

Why: one more slk process costs one more Slack socket per workspace and
about 39 MiB ("One slk per pane, measured and kept"), and buys a page
whose state no terminal can move and that outlives every pane, with every
page feature kept as it is.

Rejected:

- **The page with state of its own inside every slk** (a second thread
  panel, compose and mode, and the page moving to another slk when its
  own quits): every page feeder and action reads the App's one thread
  panel, focus, mode and workspace (66 `threadpage_*_fork.go` files), so
  this is a second set of each, through upstream files.
- **One front address relaying to any live slk**: the page would still
  show the serving pane's terminal, so `q` there would still close it,
  and a failover would move the page to whatever another pane shows.
- **Rotating the token in a running app**: a window where the file and
  the server disagree, for a step the reader takes rarely; a restart
  says plainly what holds.

Code: `cmd/slk/gui_fork.go`, `internal/ui/gui_fork.go`,
`internal/config/config_gui_fork.go`, `gui.ServeAt`, `build.go`,
`stream.js` and `stream.css`. Hooks: in `main.go` the `gui` arm, `applyGUIConfig`, the
onboarding refusal, `wireGUI`, `programOptions` and `startGUIPage`,
`startControlSocketUnlessGUI` and the fetch's `entryMayMark`
(`TestTheFetchsEntryMarkAsksEntryMayMark` reads `main.go` for it, a
closure no test runs); the
`GUI` member of `config.Config`; in `app.go` `notePageStep` and
`reduceGUI`'s row; in `reducer_channels.go` `noteEntry` and the fresh
cache's `entryMark`; `serveThreadPage` in `startThreadPage`; in `page.js`
`slk.watchStream` and `slk.post`'s `slk.streamDown` refusal. Checks:
`gui_fork_test.go` (cmd/slk and internal/ui), `serveat_test.go`,
`config_gui_fork_test.go`, `host-bridge-test.py`'s given-port,
osascript and not-UTF-8 rows, `tools/pagetest/stream.mjs`.

**T3Slack's own host name** (`internal/gui/apphost.go`). Each role has
one fixed name: `t3slack.localhost` for the user role,
`t3slack-agent.localhost` for the agent role (`AppHostFor(SLK_ROLE)`;
the bridge's `APP_HOSTS` names both), and a server takes only its own.
Chrome answers every `*.localhost` name with loopback itself and counts
it as a secure context. The Mac's own resolver also answers it with
`::1` and `127.0.0.1` (`dscacheutil -q host -a name t3slack.localhost`),
so Safari reaches the server, but whether Safari keeps a `Secure` cookie
on `http://*.localhost` is not verified: if it does not, the way in lands
on not found there. curl answers `*.localhost` with loopback itself. A pane's own page
keeps `localhost:<free port>/<token>/`: cookies ignore the port, so a
short address per pane would need a name per pane.

- **The way in.** `GET /<token>/` on the app's host (the token compared
  in constant time) answers 303 to `/` and sets `__Host-t3slack`:
  host-only, `Path=/`, `HttpOnly`, `Secure`, `SameSite=Strict`, 400 days
  (Chrome's cap), renewed by every `GET /`. Its value is an HMAC-SHA256
  of a fixed label keyed by the token, not the token, so a leaked cookie
  is no way in, and `--new-token` ends every old cookie. Measured in
  headless Chrome: it keeps a `Secure`, `__Host-` cookie on
  `http://*.localhost`, and after the redirect the tab's history holds
  `/` alone. The browser's own history does keep the way in, token and
  all, not hidden, one more visit for each `w` (measured in headless
  Chrome's History database). That is no worse than before, when the
  token address was the page's address. The short address takes the
  token out of the address bar, the tab's history and the page, but not
  out of the browser's history or its sync.
- **The cookie form.** With no valid cookie the app's host answers
  not found, as a wrong token does, with no word of a cookie. With it,
  only the page's own requests are served: `Sec-Fetch-Site` must be
  `same-origin`, or `none` for `GET /` as a document. Chrome sends `none`
  for any address the browser opened itself: the address bar, a bookmark,
  a link opened from another app (Slack's desktop app, Mail, a terminal),
  and any redirect that opening followed, even one from another site.
  So `none` opens `/` alone, and any other route opened that way is
  refused. An absent header or anything else is refused, and every write
  must carry `Origin` exactly `http://t3slack.localhost:<port>` (none is
  refused, unlike the token form, where a same-origin write may omit it).
  Why not SameSite: measured in headless Chrome, `localhost`,
  `127.0.0.1`, `other.localhost` and `t3slack-agent.localhost` are
  cross-site to `t3slack.localhost` and get no cookie, but
  `t3slack.localhost` at another port is the same site, and the browser
  sends that page's requests the cookie. Any program on the machine
  can serve a page there.
- **Every response**, both forms, also sends
  `Cross-Origin-Resource-Policy: same-origin` and `X-Frame-Options:
  DENY`, so no other page loads or frames what the app serves. Host
  `localhost:<port>` is the token form alone (a cookie opens nothing
  there); a foreign host is refused as before.
- **Refused though the reader meant it** (fail-closed, by design). The
  way in as a link on a web page: `GET /<token>/` arrives cross-site,
  answers 303 and sets the cookie, but the `GET /` that follows is still
  cross-site and carries no cookie, so it answers not found. The short
  address as a link on any web page: cross-site, no cookie, not found,
  though the browser holds a valid cookie. In both cases, pressing Enter
  in the address bar opens the page. Only the address bar, a bookmark
  and an opening from another app reach the app.
- **Known limit: the cookie is not bound to a port.** A cookie names a
  host, never a port, so if the browser went to a server on another port
  of `t3slack.localhost` (a typed address, a link, a redirect), that
  server would be sent `__Host-t3slack`. It would get the cookie, not
  the token. With the cookie it could ask the app directly, outside the
  browser, with whatever headers it likes, and the app would serve it,
  because `Sec-Fetch-Site` and `Origin` only bind a browser.
  `SameSite=Strict` is no guard here. A page of another site can send
  the tab to `t3slack.localhost:<other port>`; that navigation carries
  no cookie, but the browser's next request there (the favicon) does
  (measured in headless Chrome). So any web page can hand the cookie to
  whatever listens on another port, with nothing typed. Who can listen
  there: a program running as the reader, which can already read
  `gui-token` and slk's Slack tokens in the data dir, so the cookie
  hands it nothing it lacked; but also a container or VM whose port is
  published or relayed to the Mac's loopback, and an `ssh -L` forward,
  none of which can read `gui-token`. A container can also reach the
  app to use the cookie. On this machine the agent-role containers are
  such listeners. They can already write the checkout the reader's slk
  runs from, so the cookie hands them little, but they are not shut out
  by the file's permissions. What still holds: a web page itself gains
  nothing, because only a program outside the browser can use the
  cookie (it has to forge `Sec-Fetch-Site` and `Origin`). Accepted for
  a Mac with one user, where every such listener is one the reader
  started. What would change this decision: a shared machine, where
  another user can listen on a loopback port and the reader's browser
  could be sent there. There the short address would go, and the token
  would be in every address again.
- Rejected: a cookie on plain `localhost`, which every program serving
  any port of localhost would receive; and a name chosen in config.toml
  (one that resolves off the machine would send the token away).

Code: `internal/gui/apphost.go`, its hooks in `server.go`'s `handler` and
`actions.go`'s `refuseWriteOf`, `guiAddress` in `cmd/slk/gui_fork.go`,
`APP_HOSTS` in `tools/host-bridge.py`. Checks: `apphost_test.go`,
`TestGUIAddress` and `TestGUIUsage_NamesTheShortAddress`,
`host-bridge-test.py`'s app-host rows. `tools/pagetest/shortaddress.mjs`
runs against the stub's JavaScript copy of the rules: it proves what
Chrome sends, stores and refuses, and the Go tests prove the server's
rules.

When this landed: a slk pane started before it must be restarted
before `w` is pressed there. Its bridge is the old one, which sends only
`http://localhost:` URLs to osascript, and it would pass the way in,
token and all, to `open` on a command line once.

**The address is a secret, and stays one until `--new-token`.** It
opens the page, which acts on Slack as the reader. It sits in the
browser's history and bookmarks. While the app is down, an open page
keeps redialing the same address, so a program that takes the port in
that time receives what the page sends: at the short address, the
cookie (see the port limit above); at the token address, the token in
its first request. Rotate with `slk gui --new-token` after anything
else held the port: it ends both. This is accepted: one
reader per machine, and a program running as the reader can read slk's
Slack tokens in its data dir anyway; another user's program reaches only
loopback, and gets nothing without the token. The cookie lives in the
browser the same way, until it lapses or `--new-token` ends it; the app
has no control that drops it. Rejected: a token per
process (a new address at every start), which the page could not follow,
so it would lose its own reconnect after a restart.

Limits: slk gui does not keep itself up: where a service starts it again
(the reader's launchd job, which is not in this repo), the open page
comes back by itself, at the place slk gui had. Its Claude Code sessions
do not end when it stops: the claude host outlives it ("The Claude Code
session panel (P3)"). A conversation switch that lands after the page's chain
ended (one that waits on a timer) marks nothing in slk gui, where a
terminal slk would mark it. `slk gui`'s first open adds a browser tab on
every start; `--no-open` skips it. In the bridge, a spooled link that is
not slk's own page still goes to `open` in its argv (it is the message's
link, no secret), and a spool file is read whole, at any size; a file
that is not UTF-8 is dropped and the links after it still open.
