## Where the fork diverges in place: internal/slack

- `internal/slack/events.go` — `OnView` on `EventHandler` in place of
  upstream's `OnViewOpened` and `OnViewUpdated`: `view_opened` and
  `view_updated` go to `dispatchViewEvent` (`appactions_fork.go`), which
  carries the raw view and its `view_id`, and a `view_updated` with
  `"view": null` is fetched with `views.get` by `(*rtmEventHandler).OnView`
  (`rtm_handler_fork.go`) on the event goroutine, so a fetched view
  cannot land after a later inline one. The UI opens a modal only when an
  app shortcut or the App Home asked for it, and says it can't show any
  other (`unshownViewToast` in `appshortcuts.go`), where upstream draws
  every modal read-only. Upstream's handlers, its `View` decoding and
  dialog are kept but unreachable (listed below). A `message_changed` on
  an ephemeral goes to `dispatchChangedEphemeral` (`events_fork.go`),
  where upstream drops it (`TestDispatchEphemeralMessageChanged_IsDropped`
  deleted).
- `internal/slack/view.go` — `GetView`'s body is `GetViewRaw`, which
  returns the view object as Slack sent it, and `GetView` wraps it with
  upstream's `parseView`: the fork's UI parses the view itself
  (`ui.AppViewMsg` carries raw JSON).
- `internal/slack/client.go` — boot-path calls made cancellable in
  place: SlackAPI's `AuthTest`/`GetConversationsForUser` swapped for
  their `Context` variants, `GetUnreadCounts` takes a ctx, and the
  inline 429 retry sleeps route through `rateLimitWait`
  (ratelimit_fork.go); `SlackAPI` gains
  `GetConversationHistoryContext` and `GetConversationRepliesContext`,
  so the fork's single-message reads (`GetMessageAt`, `GetReplyAt`,
  `PinCount`) honor their timeout: the API client has none, and
  `GetReplyAt` runs on the event goroutine for `on_thread_reply`, where a
  hung response stopped the workspace's dispatch and its redial; plus
  WebSocket conn-pointer locking under `wsMu` and the test-injectable
  `wsDialer` field; and
  `StartWebSocket`'s read loop closes its socket
  when it ends, and records the socket's hello, `retry_after` and read
  error in `wsOutcome` (`websocket_fork.go`); the read deadline comes from
  `wsReadTimeout`, the read loop runs `keepAlive`, and the event owner
  drops Slack's pongs before dispatch (`keepalive_fork.go`; "One socket
  per workspace"). The fork's pong and outcome hooks run in the read
  loop ahead of upstream's `wsEventGate` and `botIcons.recordFrame`.
- `internal/slack/client.go`, `link_chips.go`, `drafts.go` (+
  `client_test.go`, `link_chips_test.go` call sites), `cmd/slk/main.go`,
  `drafts.go` (+ `drafts_test.go`), `internal/ui/reducer_send.go`,
  `reducer_threads.go` — a message slk
  sends draws from the rich_text block it sent, which is the block Slack
  stores: `SendMessage`, `SendReply`, `postMessage`, `sendWithChips`
  and upstream's `SendDraft` also return the block posted (the
  chip-applied one when chips went out), `cmd/slk/drafts.go`'s
  `draftSender` and `sendWithDraft` pass it on, the sent copy in
  `main.go`'s `Send` and `SendReply` (both through `sendWithDraft`)
  carries it
  (`blockkit.ParseSent`, `sent_fork.go`), and the placeholders take the
  block from the same conversion (`convertForPlaceholder`,
  `selfsent_blocks_fork.go`, whose text is upstream's
  `RichTextToMrkdwn` of that block, the same text `postMessage` sends).
  Upstream draws its own messages from the
  mrkdwn fallback until a reload, and that text differs from the blocks:
  paragraphs gain blank rows, a nested bullet draws `•` where Slack draws
  `◦`, and a paragraph after a nested list runs onto its last item. Taking
  Slack's copy from the WS echo instead was rejected: the self-send dedup
  drops the echo on purpose, and Slack does not always echo a thread reply
  slk posted.
- `internal/slack/auth.go` — atomic token save.
- `internal/slack/connection.go` — reconnect/backoff rework in `Run`:
  the backoff resets only after a socket that proved healthy, and waits
  are jittered and floored at Slack's `retry_after` ("One socket per
  workspace").
- `internal/slack/mrkdwn/lexer.go`, `convert.go`, `internal/ui/app.go`
  — the lexer counts `StyleEdge` (U+FEFF, `style_edge_fork.go`) as
  punctuation, `Convert` drops every one from the block it built
  (`dropStyleEdges`), and `beginEditOfSelected` seeds the edit box from
  `messages.EditBoxSource` in place of `EditSource`. See "An edit keeps
  a mid-word style".
- `internal/slack/mrkdwn/parser.go`, `lexer.go` — hooks that make
  `Convert` take time linear in the text: `mdState.memo`, set in
  `parseBlock`; `styledWith` wrapped in `memoStyled`; `tilRightDelim`
  hands a memoized parse to `tilRightDelimLoop`; the `Some` and `Many`
  that scan user names, hosts, URL parts, link text and `<...>` tokens
  are `memoSome` / `memoMany`; `bareLinkURL` stops at
  `bareHostMayLink`; `section` and `block` merge with
  `mergeSectionElementsLinear` and `mergeLinear` (`util_fork.go`) where
  upstream calls `mergeSectionElements` and `Merge`; the lexer is
  wrapped in `memoLexer`; `punct`, `punctS`, `word` and `anyWord` return
  cached parsers (`lexer_fork.go`). A new `Some` or `Many` that upstream
  adds over a run of tokens is a quadratic scan again until it is
  wrapped too, and a change upstream makes to its merges must be made
  to the linear ones (`TestLinearMergesMatchUpstream` fails until it
  is). See "Typed text converts in time linear in its length".
- `internal/slack/client.go` — `GetReplies` returns its pages through
  `inThreadOrder` (`client_fork.go`): each message once, oldest first.
  Slack sends a thread longer than one page (1000 replies) newest page
  first, each page led by the parent, and upstream joins the pages as
  they arrive, so such a thread opened with its newest replies above a
  second parent and its bottom row on the oldest page's last reply.
  Upstreaming candidate.
