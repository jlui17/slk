## Actions and their targets

Actions and their targets (`threadpage_actions_fork.go`, `internal/gui/actions.go`):

- **One table on each side.** `actionArgs` in `internal/gui` is the
  allowlist of action types and the shape of their arguments;
  `pageActions` in `internal/ui` has a row for each with what slk does
  (`do`), how a Pending outcome ends (`settle`), and where its target
  may be (`targets`): the thread slk's panel shows (`threadTargets`, the
  default: reply, close-thread), the conversation slk shows, with no
  thread (`channelTargets`: send, open-thread, older), either
  (`threadOrChannelTargets`: every action on a message), any
  conversation in the active workspace's sidebar (`conversationTargets`:
  open-conversation), the active workspace (`workspaceTargets`: Jump,
  search results and the views, whose `do` checks the conversation or
  view it names), or any box (`draftTargets`: a draft and a box's
  completion lists go to that box wherever slk is).
- **One target check.** `reducePageAction` runs `refusePageTarget`
  before `do`, for every action, the quiet ones too: the workspace must
  be the active one, a thread target the thread slk's panel shows, a
  conversation target the one slk's focused messages pane shows (and not
  a view slk shows in its place), and a named message must be in that
  pane. Each action then makes its own checks in `do`: the reader's own
  message for an edit, a button slk holds for a press, and so on. A look
  report is not in the table: `reducePageAction` hands it to `pageLook`
  first.
- **One message lookup.** `pageMessage` finds a message where its
  target says the page shows it: the thread panel's parent or replies
  for a thread target, the focused messages pane for a conversation
  target. Every action on a message goes through it, so each works the
  same in both columns (`TestPageMessageActionsWorkInBothColumns`) and
  refuses a message that is no longer in its column ("That message is
  no longer in the conversation, so nothing was sent.",
  `TestPageMessageActionsRefuseAMessageNotInTheirColumn`).
- **One wording for a busy terminal** (`pageTerminalBusy`). Opening a
  conversation or a link to Slack, or opening or closing a thread, is
  refused while slk is busy in the terminal: "slk is uploading a file.
  Try again when it finishes.", "slk is editing a message. Finish or
  cancel the edit there first.", "slk has a prompt or picker open. Close
  it there first.", and
  "slk is writing a message in the terminal. Send it or press Esc there
  first." (for a thread, only while the writing is in slk's thread box,
  whose text would move to another thread's draft).
- **An action carries what the page drew.** The page shows what slk
  held when it drew, and slk may have changed it before the action
  arrives. An action that acts on something drawn carries enough of it
  for slk to see the change, and slk refuses it with a sentence when it
  no longer matches, as the terminal's Enter cannot press what its
  redraw replaced:

  | Action | Carries | slk compares |
  |---|---|---|
  | press (a message's button) | `drawn`: `gui.ButtonsDrawn` of the message | the message's buttons now |
  | apphome-press | `drawn`: block id and the control's JSON, hashed (`apphome.Model.drawn`) | the control at that block and action id now |
  | pins-open | index and key of the row (a pin's ts, a bookmark's link) | the row at that index |
  | delete-mark | the place the mark held | the mark's place now |
  | form-submit | the form's version (`gen`) and its fields | the form slk holds |
  | presence | kind, label, minutes of the row | the rows slk's menu offers now |
  | open-direct-message | ids and slk's names for them | slk's names now; an id slk has no user for is refused |
  | profile, copy-profile | the person and the message | the person wrote or is named in it |

  Actions that name a conversation, a letter or a query (open-conversation,
  jump-to-mark, search-step, set-status) act on what slk holds under
  that name now, as the terminal's key does. A page question asked
  about a drawn control ends when slk redraws it in other words: the
  control carries `data-drawn`, and `ask.js` ends the question when it
  changes (`TestPageAppHomePress_CarriesWhatThePageDrew`, the Home
  redraw rows of `TestPageDoesWhatTheKeyDoes`, `apps.mjs`).
- **A switch checks the busy rule where it lands.** An action that
  switches conversation in a later message (a link, a bookmark, a
  walk, a direct message Slack opened, a slash command's switch) hands
  the switch to `landPageSwitch` (`threadpage_switchlands_fork.go`),
  which checks `pageTerminalBusy` again: if the terminal started
  writing meanwhile, slk stays, drops the link's pending navigation, and
  says "slk did not switch to #x. slk is writing a message in the
  terminal. ..." in the action's outcome or a toast
  (`TestPageSwitchLandingChecksTheBusyRuleAgain`). A workspace switch is
  the exception: slk's client has moved to the other workspace before
  the switch lands, so slk lands it and the conversation it opens there
  (`landingWithWorkspace`), as the terminal's switch does. A refusal
  reaches the page while the action's answers count as its own
  (`pageCauseLasts`, 10 s); after that only the terminal says it.
- **The same change once.** An action identical to one still Pending
  (same type, target and arguments, `pageChange`) is refused in
  `reducePageAction` before `do` runs: "slk already sent that and is
  waiting for the answer, so it was not sent again." So a held key, a
  double click or a request sent twice calls Slack once, for every row
  of `pageActions` (`TestEveryPageActionMakesTheSameChangeOnce` walks
  the table; `TestPageSameChangeOnce` posts a press, a confirmed press,
  a delete, an edit, a herdr tab, a join and a Jump twice through HTTP,
  and `TestPageShortcutRunOnce` a shortcut run). An action is Pending
  only until Slack answers it, so the same action after the answer
  goes; mark unread and star are Pending until Slack answers too, so a
  second one while the first waits is refused.
  Four rows are marked `again`, where the second is what the reader
  meant: reply and send (the same text twice; their boxes already
  refuse a send whose text changed), attach (a file twice), and react,
  which toggles: posted twice it adds the reaction and takes it off,
  as the terminal's key does pressed twice, so refusing the second
  would make the page differ from the key. Presence names its own
  change, with the minutes only for Snooze custom, the one row that
  reads them. Forward and remove-preview keep their own checks, which
  also catch the same message from the other column.
  Slack's failure toast for a status change does not say which change
  failed, so slk lays a failure at a change only once it can tell: when
  no more of the page's changes are pending than failures came
  (`blameStatusFailures`, `TestPageStatusFailureIsLaidAtTheChangeThatFailed`).
  A failure of the terminal's own change while one of the page's is
  pending can still be laid at the page's.
- **A failed write's sentence says Slack's own words.** The sentence
  names what was being done itself ("Slack did not take the reply
  (channel_not_found)."), so the reason in it is `slackSaid(err)`: the
  last error of the failure's chain, which is Slack's code when Slack
  answered and the cause (a timeout, no network) when it did not. The
  client's error puts its own words for what it was doing before that
  ("sending reply: channel_not_found"), and the page said them too.
  This holds for a message, a reply, an edit, a delete, a reaction,
  files, a press, a form, a forward, a star, a mark as unread, a mark
  in Activity, a draft's delete, a join, an opened conversation and a
  link Slack was asked for (`TestPageSaysSlacksOwnWordsOfAFailedWrite`
  and its `_ThroughThePage`). A send's and an edit's sentence is plain
  words for the codes `pageFailure` has them for ("A reply shows at
  once"). A failed send carries its error beside
  its text for this (`MessageSendFailedMsg.Err`,
  `TestAFailedSendCarriesItsError`, against the client itself). The
  terminal's toasts are upstream's and keep the client's words ("Send
  failed: sending reply: channel_not_found"); so does a sentence the
  page takes from a toast's text, which is the one for a status change
  ("Slack did not change your status (setting custom status: …).").
  Some of the client's calls check Slack's answer themselves
  (`parseOKResponse` and the calls written like it) and make the
  refusal one text with nothing to unwrap: the method, Slack's code and
  the answer's body, for the debug log ("blocks.actions: kiosk_closed
  (body={…})"). Of that text `slackSaid` says Slack's code alone
  (`slackbody.Code`), and `pageSafeText` cuts the body from any other
  sentence that reaches the page (`slackbody.Strip`): the body can hold
  what Slack echoed back of the request. The cut is made where the
  page's sentence is made, on the text, because the client's errors are
  upstream's and stay as they are for the log and the terminal; a test
  against the client itself holds that each such call's refusal gives
  its code and nothing of its body
  (`TestARefusalGivesSlacksCodeWithoutItsBody`). A few calls write the
  refusal with no body, the method then the code ("forwarding message:
  chat.shareMessage: restricted_action"); `slackbody.Code` gives the
  code alone for those too, by the methods the client writes that way,
  named one by one. No shape of text is taken for a refusal, because a
  cause that is none holds colons as well ("lookup slack.com: no such
  host"). The client's own error types for a refusal
  (`DraftRejectedError`, `CommandRejectedError`,
  `AttachmentRejectedError`) write the same text and wrap nothing, and
  are named there too ("Slack did not delete the draft:
  draft_has_conflict"). `TestARefusalWrittenWithNoBodyGivesSlacksCode`
  and `TestATypedRefusalGivesSlacksCode` read those calls and types in
  the client's source, so one written later that `slackbody` does not
  name fails there; the page's package may not name the client's types
  (`boundary_test.go`), so the text is where it reads them. Rejected: a typed
  error at each of the client's calls, which changes a dozen of
  upstream's lines and still leaves the body in the text a toast
  carries.
- **No path or token in what slk says.** An outcome's reason and a toast
  kept for the page pass through `pageSafeText`, which puts "(a file on
  this machine)" for a path of two parts or more and "(a Slack token)"
  for a token, whatever error slk passes on; a failure slk words itself
  says the os error's cause only (`couldNot`: "slk could not hide Pilot
  (permission denied)."). Slack's ids stay: the page's data holds them
  already (`TestPageSaysNoPathOrToken`). An error a part shows in its
  own words passes through it too: the pins dialog, the search's
  answer, the profile card, a form's footer and the pinned sidebar's
  status line (`TestPagePartsSayNoPathOrToken`).
  A token is masked whole (`slacktoken.Mask`,
  `TestMaskCoversATokenWhole`): its prefix (`xox` and a letter, or
  `xapp`), wherever it starts, then every letter, digit, `-`, `_`, `/`,
  `+`, `=`, backslash and percent escape that follows. The `d` cookie
  is base64, raw, as a URL carries it or as JSON text does (`\/`,
  `\u002b`), and a mask that stopped at the first character other than
  a letter, digit or dash left most of one on the page. The same mask, and only it, is on the terminal's toast
  (`SetToast`, `TestToastMasksASlackToken`) and on every line of the
  debug log (`writeTokensMasked`, `TestDebugLogMasksASlackToken`):
  both are on the machine their paths name, so paths stay. What the
  terminal shows of an error outside a toast is not masked: a dialog
  that says an error in its own words (search, the profile card, pins
  and bookmarks, a form's footer), and what `slk` prints before its
  screen opens.
- **On the page**, `slk.message(el)` reads a message element into
  `{id, ts, own, place, col, ...}`, `slk.target(msg)` builds its target
  from the column it is in, and `slk.find(msg)` finds it again after a
  swap. A thread's parent can show in both columns (`c-<ts>` in the
  channel, `m-<ts>` in the thread), so a script keeps that object, not a
  ts, and listens on every column (`.stream-in`).
