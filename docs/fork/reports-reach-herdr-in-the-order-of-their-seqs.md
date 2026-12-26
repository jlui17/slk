## Reports reach herdr in the order of their seqs

herdr checks a report's seq per `source`: the seq must rise with each
report from a source, and herdr ignores a report whose seq is not above
the last one it accepted from that source, answering ok. slk reports as
one source, `slk`, in `pane.report_agent`, `pane.report_agent_session`,
`pane.report_metadata` and `pane.release_agent`. So every such request a
slk sends carries a seq higher than the one before it, in the order herdr
receives them (`internal/herdr/client.go`, `send`).

- **One outbox.** A request that carries a seq is queued under the lock
  its seq was drawn under, and one goroutine sends the queue a request at
  a time, each after the reply to the one before. The UI never waits on
  the socket. The token `NameTab` writes takes its turn there too, and
  `NameTab` waits for its answer. Before, each report went out from a
  goroutine of its own: opening an agent's thread sent the row (seq a),
  the session with the place (a later seq), then the row's metadata
  (a+1), and herdr dropped the metadata, the row's name and title. A
  token write that overtook a report cost that report the same way.
- **The place before the row.** Every `pane.report_agent` carries the
  resume command of the place herdr was last told, so opening a thread
  tells herdr the place first (`setThreadPanel`): the row that holds the
  pane carries the thread's link (the slk row, or the tracked agent's
  session), and then, when the thread is an agent's, so does its first
  row. The other way round, that row carried the command of the place
  before the thread opened.
- **A pane herdr did not know.** A slk relaunched in a moved pane starts
  with its launch id, which herdr no longer knows, and its first row
  leaves under it. When the focus watcher finds the pane by a fallback
  (the saved id, or the terminal id), the row, its command and its title
  go again under the id found (`locate`). A move herdr announces sends
  nothing again: herdr answers to the old id until it restarts.
- **Quit.** The release waits behind no more than the one request on the
  wire: what has not left yet is dropped, since the release carries the
  highest seq and takes the row the others were about. Close waits for
  the release's answer, up to a second. Once the quit has begun, a pane
  found by a fallback sends no row again. Before the drop, four reports
  queued behind a herdr that took 300 ms to answer each kept the release
  past that second, and herdr kept the row and its command.
- **Limit.** A herdr that accepts a connection and does not answer holds
  each queued request for 500 ms, so the reports behind it arrive late,
  oldest first, once it answers; before, each timed out on its own. A
  herdr that refuses connections fails each at once.

Rejected:

- **A seq drawn as the request goes on the wire, with each report still
  sent from its own goroutine.** The seqs rise, but a session can reach
  herdr before the row of the agent it names.
- **Holding the first reports until the watcher has found the pane.** No
  report would name the launch id, but every request would have to be
  built as it is sent, and a watcher that cannot reach herdr at the start
  would hold them.
- **Sending the row again on every connect of the watcher.** The first
  row usually leaves before the watcher subscribes, so every start would
  send it twice.
- **Handing the client the command without a report before an agent
  thread's row, and the session after it as before.** herdr would
  receive the same requests as before with the link in the first row,
  for a second hook from the UI that only this call needs.
