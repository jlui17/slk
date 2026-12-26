## One socket per workspace

Each slk keeps one Slack websocket per workspace, and Slack counts every
socket it still holds open against the user. When `StartWebSocket`'s read
loop ends on an error (Slack's close, a read deadline, a bad frame),
the loop closes its socket. Upstream's loop just returned, and the next
connect dropped the old `*websocket.Conn` for the garbage collector: Slack
still held the socket open, sometimes for minutes, and kept writing to it.
Measured on 21 slks (2026-11-02): up to 15 such sockets per slk.

`ConnectionManager.Run` dials again only after `WsDone`, which closes
after the read loop has ended, so closing in the loop is enough: when the
socket pointer is replaced, the old socket is already closed.
`TestReadLoopExitClosesSocket` holds the server end open and counts it.

When the user holds too many sockets, Slack accepts a new one, sends
`{"type":"error","error":{"msg":"Ratelimited","code":17}}` before any
`hello`, and closes it about 5 s later. Upstream's `Run` reset its backoff
to 1 s on every successful upgrade, so a rejected socket was redialed
every few seconds forever: 375 sockets in 212 s across 21 slks, and their
second workspace never stayed connected. Now:

- The backoff resets only after a socket that got `hello` and then
  stayed up for `healthySocketAge` (60 s, one read-deadline window).
  Anything shorter doubles the wait toward the 30 s cap, like a failed
  dial. A healthy socket that drops still redials within a second.
- Each wait is a random point in the upper half of the backoff, so slks
  that lost their sockets together don't redial together.
- A `retry_after` (seconds) on an error frame, top level or inside
  `error`, sets the shortest wait. The Ratelimited frames seen so far
  carry none.

Reconnect catch-up (`syncOnReconnect`) runs from `OnConnect`, which only
`hello` triggers, so a rejected socket never started one and nothing there
changed.

A quiet socket stays up because slk pings it. Slack's gateway sends
nothing on a quiet workspace, not even a websocket ping, and the read loop
gives a socket up after `wsReadTimeout` (60 s) without a frame. Measured
2026-11-02: a Scorecard socket got `hello` and three frames, then nothing
for 60 s, and ended on the deadline. Every slk gets the same last frame,
so all their sockets for a workspace reached the deadline in the same
instant and redialed together, and Slack answered that wave with
Ratelimited (`retry_after` 10). Now each socket runs `keepAlive`
(`keepalive_fork.go`): Slack's RTM ping, `{"type":"ping","id":N}`, every
15-25 s, a fresh random wait each time so slks whose sockets opened
together drift apart. Slack answers `{"type":"pong","reply_to":N}` within
about 30 ms; the pong extends the deadline like any frame, and the event
owner drops it before dispatch. The deadline is still the dead-socket
check: two pings fit in one window, so a socket ends only after 60 s with
no pong and no frame. With `SLK_DEBUG`, each ping logs the pongs so far,
and each socket's end logs its uptime, read error, and ping and pong
counts.

Rejected:

- **Close the previous socket when `StartWebSocket` replaces it.** `Run`
  only redials after `WsDone`, so the old socket is always closed by then;
  the close would guard a path no caller takes.
- **Reset the backoff on `hello` alone.** Slack can say hello and close
  seconds later; the uptime requirement keeps that from looping at 1 s.
- **Wait the full cap after any Ratelimited frame.** Exponential backoff
  reaches the cap within five rejections, and a slk whose rejection was a
  one-off reconnects sooner.
- **RFC 6455 control pings.** Slack's gateway answers them too (measured),
  but the official client runs in a browser or Electron, whose WebSocket
  API cannot send a control frame, and Slack's RTM docs give the JSON ping
  for keeping a socket alive. slk sends what the official client can send.
- **Ping only after a quiet spell.** A fixed schedule costs a busy socket
  about three small frames a minute, and keeps one code path.
- **A longer read deadline.** Quiet stretches on a small workspace run for
  minutes, and a longer deadline also leaves a dead socket unnoticed
  longer.

Backoff makes a rejected slk cheap; it doesn't get it connected. Each
slk still asks for one socket per workspace, and if Slack's limit sits
below the pane count, option B in "One slk per pane, measured and kept"
(one relay per role) is the fix.
