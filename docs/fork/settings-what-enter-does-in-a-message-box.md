## Settings: what Enter does in a message box

"When writing a message, Enter" (`page.compose_enter`; `enterkey.js`)
is the Slack app's preference of the same words, and T3 Code's "Send
shortcut": **Sends the message** (the default, what the page always
did) or **Starts a new line**. It holds in every box a message is
written in: the thread's reply box, the channel's message box, the box
a message is edited in, the Claude Code panel's box. A one-line field
(search, Jump, a title, the command line) is not one. The terminal's
keys do not change.

| Key | Sends the message | Starts a new line |
|---|---|---|
| Enter | sends | a new line, and never sends |
| Shift+Enter | a new line | a new line |
| ⌘ Enter, Ctrl+Enter | sends | sends |
| Alt+Enter, alone or with ⌘ or Ctrl | as before: from the reply box, sends to the channel too; from the channel's box, sends | the same |

- **One place decides.** Each box asks `slk.enterKey.sends(e)` whether a
  key sends, and takes its key cap and its hints from the same script,
  so no box differs from another and no hint names a key that does
  something else: Send's and Save's caps, the title of the panel's
  button (a shape with no cap) and the line in its box's foot that
  says what the key denies, the key line, All keys (which lists every
  key that sends). The key line's word is the button's: Send, Save,
  and in the panel's box Queue while a turn runs and Deny with a
  question open. The card of a session's question names no key; the
  Deny button's title and that line do. A refusal that says to press
  the key again names the key that sends (`slk.enterKey.word()`): the
  send guard's "Not sent: … Press ⌘+Enter again to send.", the panel's
  refusals, and the note about an Enter pressed too early after a row
  of the list of actions, when the key pressed was one that sends from
  a message box.
- **What is sent does not change.** The key only decides whether the
  box's own send runs: the same action, place and text.
- **Enter keeps its earlier meanings.** With a list open (a name, a
  channel, an emoji, a command) every Enter chooses its row, Ctrl+Enter
  too, so none passes the list to send the box. While the list is open
  the cap on the box's button is dimmed, at its width, since Enter does
  not send there; All keys words that Enter "Choose, in an open list",
  beside the Enter of a box with no list. A held Enter starts a
  line with each repeat once its first press started one; a held
  ⌘ Enter sends once. An Enter that starts a line is typing, as
  Shift+Enter is: the keys typed on after slk closed the box do nothing
  ("Keys typed on after his box closed").
- **The page knows the value before it has read its settings.** The
  setting names a root attribute (`PageAttr`, `data-compose-enter`), so
  slk writes the value on the root element as it serves the page, and
  a box reads it there: without it an Enter in the first moment after
  a reload would send a message the reader meant to go on writing.
- **When slk cannot say what Enter does, Enter does not send.** When
  the cache does not answer, a setting reads as what a reset gives,
  which here is "sends": someone who chose "Starts a new line" would
  send a message with the Enter he meant a line by. The setting names
  the value it has then (`OnFailedRead` in the registry: "newline"), on
  both sides: slk serves the page with it (`withSettings`), and the
  page takes it from an answer that says `failed` (`settings.js`,
  `refresh`), whatever its root held, since he may have chosen "Starts
  a new line" in another tab or another slk. The caps name the key
  that sends, no message goes out by surprise, and a read slk can make
  puts back what he chose. The outcome of a save carries no row the
  cache did not give (`PageSettingJSON`), so a read that fails right
  after a save does not show a reset's value over the one saved.
- **A change takes hold at once.** The value is read from the root as
  the key is pressed. `enterkey.js` watches the attribute and draws
  the caps and the key line again when it changes, and touches no
  box's text; `settings.js` knows nothing of it.

Rejected: T3 Code's third value (⌘ Enter only for a message of several
lines), which Slack does not have and nobody asked for; a key cap drawn
by the stylesheet from the root's attribute (it cannot go stale, but
the key would be in no element's text, for a reader of the page or a
check).

Checked by `tools/pagetest/enter-key.mjs` (each key in each box under
each value, and under "Starts a new line" a plain Enter in every state
a send could come from: a list open, an empty box, "Also send to"
ticked, a file waiting, a send on its way (a reply that shows at once,
and a reply with a file, which keeps the box read-only until slk
answers: no key sends a second time), a held key,
a session working, a question open, a stopped session his message
starts anew or continues, a session's start on its way, before the
settings are read, after a read slk could not make, under either
value the page showed), the box
contract's row `enter` (`tools/pagetest/box-contract.mjs`: both values
in every box of its table, so a box the page gains is held to the
setting too), `TestIndexCarriesEveryPageSetting` (the root holds
the value as slk serves the page),
`TestIndexSaysEnterStartsALineWhenTheCacheDidNotAnswer` and
`TestASavesOutcomeCarriesNoRowTheCacheDidNotGive`; the refusals'
words by `send-box-retargeted.mjs` and `palette.mjs`, and the Enter
that is typing by `box-closed-while-typing.mjs`.
