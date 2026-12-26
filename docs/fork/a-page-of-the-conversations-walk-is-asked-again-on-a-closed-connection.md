## A page of the conversations walk is asked again on a closed connection

A server or a proxy closes a kept-alive connection that has idled. A
request written on it as it closes gets no answer: Go's `net/http` then
sends a GET again on a new connection and fails a POST (`EOF`,
`connection reset by peer`), since the server may have acted on it.
Slack's reads are POSTs, so the boot's users.conversations walk failed
on such a page, and the list stayed client.userBoot's subset until the
next start (`connect.go` logs "users.conversations failed (…); falling
back").

Each page of the walk is now made under `slackhttp.Idempotent(ctx)`
(`internal/slackhttp/idempotent_fork.go`). `BrowserTransport` gives such
a request an `Idempotency-Key` header with no value, which is how
`net/http` is told a POST may be sent again, and which is not sent: the
request on the wire is the one it was. `net/http` sends it again only
where it would a GET: the connection had been used before, and no part
of an answer came.

Why:

- **Measured in the behavior tests' world**, whose fake Slack (Node)
  closes a connection idle for 6 s: with each page answered 6 s late,
  the second page crosses that close, and 17 of 160 boots lost the walk
  after its first page. With the change, 0 of 80.
- **It is what the Slack app does.** Chrome sends any request again when
  a reused connection gives no answer (`ShouldResendRequest` in its
  `http_network_transaction.cc`), whatever its method.
- **It is rare with Slack itself**, which speaks HTTP/2: the walk rides
  one connection, which is not idle while a page is out. The case needs
  HTTP/1.1 between slk and Slack (a proxy that speaks it) and a page
  that takes as long as that proxy lets a connection idle.

Rejected:

- **Asking the page again in `GetChannels` on any error**: it cannot
  tell a closed kept-alive connection from a server that is down, and
  would ask a second time where `net/http` and Chrome do not.
- **Marking every request**: a message sent twice is worse than one
  that failed. A read is marked where it is made.
