## slk's toasts

slk's toasts (`threadpage_toasts_fork.go`, `internal/gui/toasts.go`, `toasts.js`):

- **What slk says because of the page reaches the page.** A toast slk
  sets in its status bar while it takes a page's action, or a message
  that action's commands answered with, shows as a toast in the window's
  corner for 4 s ("Confirmations are toasts" below). slk's toasts carry
  no kind, so a failure among them ("Couldn't set star") shows there
  too, and they keep the 4 s the key line gave them. In the slk look
  they show at the right of the key line, as the page's other words do:
  one line, the newest only, with the info mark, gone after 4 s, cut at
  a word's end when the line is narrower than its words (its title
  keeps them whole). A word in the key line takes room from the hints,
  so the key line is drawn again when one shows and when it goes: a
  hint it leaves no room for goes whole, never part-way, and is back
  when the word is gone (`tools/pagetest/toasts.mjs`). The rule is the
  key line's at every width: a hint is whole or gone, and a key never
  stays without its label (`tools/pagetest/session.mjs` holds it at
  1100 px with the keyboard in the Claude Code panel).
  "Marked unread" from the page's mark unread arrives a step after
  Slack's answer settled the outcome, so the rule follows answers, not
  steps.
- **How slk knows a step is the page's.** `reducePageAction` hands the
  action's command back wrapped (`causedBy`): what it answers with
  arrives as a `pageCausedMsg`, which `reduceThreadPage` unwraps and
  takes through `App.update` as any message, wrapping what that answers
  with in turn. The chain ends at bubbletea's own messages (a sequence,
  exec) and after 10 s (`pageCauseLasts`), so a loop an action starts
  (reload's connections) stops counting. The 10 s are asked when a
  command is handed on and again when it answers
  (`TestALateAnswerIsNoOnes`): an answer Slack kept back past them is
  slk's own move, its commit names no one and its toast stays in the
  terminal, though its command went out in time. Asked only at the
  handing on, the first late answer still counted: the page opened a
  conversation, Slack answered `conversations.history` 10.5 s later,
  and the commit that showed the messages named the request. The
  terminal's chain ends the same way. A step whose message is a key,
  a click or anything from Slack is the terminal's, and its toast stays
  in the terminal.
- **Never twice.** No toast reaches the page for an action that was
  refused or failed (its reason shows where the user acted), for one
  whose outcome already says slk's toast (the commands' `toastOf`), or
  for the actions whose script shows what they did (`pageSaysDone`:
  reply, send, copy, open in herdr, forward, remove preview, save, the
  profile card's copy, a search step's "Search wrapped"). slk
  keeps the last 4 with an id each, and the page shows only ids it has
  not seen; the first toasts part a page reads only fills that set, so
  a reload says nothing again. An id is slk's process and the toast's
  number (`data-id="<process>-3"`): every slk counts from 1, and with
  the number alone a page left open over a restart took the new slk's
  first toasts for ones it had shown and said none of them.
- **Cost**: `notePageToast` compares the status bar's toast counter on
  every step while the page's server runs and returns when it has not
  moved; the toasts part renders only when a toast is kept.

Rejected for toasts:

- **The same step only**: missed "Marked unread" and every toast that
  answers Slack (a history load, a join), which come a step or more
  after the action.
- **Every toast while the page is open**: the terminal's own toasts
  would show on the page too.
- **A pill over the columns**: it covers a header or the box; the key
  line is where slk's status bar is.
