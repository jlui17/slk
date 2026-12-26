### A session starts with a first message

A session started only as a follow: `start-session` asked Slack for the
thread's link, put it in `[claude_code]`'s `first_message` and started
Claude Code with that. A session the reader starts with words of his
own had no way in, and every part of a session (its panel, its options,
Continue) asked for the follow prompt to be set.

- **One function starts a session.** `startSession(id, k, first, opts)`
  in `internal/ui/threadpage_session_fork.go` takes the thread's key,
  the first prompt and the options, and holds everything a start does
  after its first prompt is known: the checks made again at that moment
  (the workspace, the pin, no session running, the options still the
  ones the press named, the worktree's name), the transcript with the
  prompt as its first item, and the claude host's `start`. It names no
  option: it passes `opts` through as it got them. A follow is the
  caller that asks Slack for the link first (`followLinked`) and hands
  it the follow prompt; nothing a follow does changed.
- **`start-session` takes `text`.** `gui.SessionStart` is `{shown,
  text}`. With a `text` the session starts with it, trimmed, as its
  first prompt, in the same turn of slk's loop: no Slack call is made
  and the thread is not held as starting. It keeps what a follow
  checks: `shown` is what the options row showed, the thread is pinned,
  no session runs on it and no follow waits for Slack's link. One over
  the prompt's limit (`maxPrompt` runes, the limit of a later prompt)
  is refused as a later prompt is. `text` is the one thing a page sends
  that reaches what runs, and it reaches it as a later prompt does: as
  the words Claude Code reads, never as a word of the command.
- **No text and an empty text differ.** A start with no `text`, or a
  null one, is a follow. A `text` that is there and empty, or only white
  space, is refused ("There is nothing to send.") and starts nothing:
  the page sends the box's words as `text`, and an empty box must never
  start a follow by accident. So `Text` is a `*string`.
- **slk trims as the claude host does.** The host refuses a prompt that
  is empty after Python's `str.strip`, which takes the separators
  U+001C to U+001F that Go's `strings.TrimSpace` leaves. A prompt of
  only those passed slk's check, was drawn as sent, and came back
  refused, leaving a stopped session where a first message was. A first
  message, a later prompt and the message that wakes a session are
  trimmed by `trimPrompt`, which takes both sets.
- **Two questions, where there was one.** `sessionConfigured`: slk can
  run a session (a claude host, a folder, a command). It is what the
  panel, the options' read, Continue and a start with `text` ask.
  `followConfigured`: also a `first_message` that holds `{link}`. Only
  a start with no `text` and the header's Follow control ask it; a
  start with no `text` that fails it alone is refused with "Set
  first_message in [claude_code] of config.toml, with {link} in it, to
  follow threads." `config.ClaudeCode.Configured` is the first
  question. A config that has `first_message` behaves as before.
- **The panel says whether a follow can start.** `gui.SessionPanel` has
  `CanFollow`: `followConfigured` and the thread has a Slack thread
  (`pinned.Key.HasSlack`).

Rejected: a second action beside `start-session`, which would be two
gates, two refusal lists and two places the options are checked for one
process starting; a start with `text` that also asks Slack for the
link, a network call a session with no thread to read does not need;
and keeping one gate, under which a plain session needed a prompt it
never sends.

**Limits.** `start-session` still takes only a thread with a Slack
thread (`pinnedSlackTargets`): the change that opens a thread with no
Slack thread lifts that. The page sends `text` and draws `CanFollow`
since "A session starts on his first message", below.

Tests: `internal/ui/threadpage_sessionstart_fork_test.go`
(`TestStartSession_WithAFirstMessage*`,
`TestStartSession_NoTextOrANullOneIsAFollow`,
`TestStartSession_ATextOfAnotherTypeIsNoRequest`,
`TestSessionPanel_SaysWhetherAFollowCanStart`,
`TestContinueSession_NeedsNoFollowPrompt`,
`TestContinueSession_AForgedTextReachesNothing`), `TestClaudeCodeConfigured`
in `internal/config` and `TestSessionConfig` in `cmd/slk`.
