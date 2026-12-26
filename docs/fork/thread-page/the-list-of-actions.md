## Actions, one list of what can run

Actions, one list of what can run (`palette.js`, `palette.css`,
`slk.runnable` in `page.js`, `tools/pagetest/palette.mjs`):

- **Ctrl+K opens every action in one list to type into**, as T3 Code's
  command palette does on its mod+K: a panel over the page with a field
  and, before anything is typed, every row under its part's name. Typed
  text narrows it to one flat list, each row naming its part. The arrows
  or Ctrl+N / Ctrl+P move, Enter or a click runs the row, Esc or Ctrl+K
  closes with the keyboard where it was (Ctrl+K with Caps Lock on too:
  the letter then comes as "K"). A row ends with its key, so the
  list also teaches the keys. When it holds more rows than it shows, the
  last row in view is cut at its middle (`fit`), in both looks: a list
  that ended flush with a row read as the whole list.
- **Typed text finds and ranks as T3 Code's list of commands does**
  (`match` in `palette.js`, after its `paletteSearch.ts`). Every word
  typed must begin a word of the label or of the part's name: a whole
  word counts 1, the start of a word 0.7 to 0.9 by its share of the
  word. In the label only, words typed together count 0.6 ("copylink"),
  and one slip of the hand 0.45 ("setle"), which is tried only when no
  row matched at a word start. The part's name counts 0.6 of that. A
  word like "the" or "to" may be missing. Rows come by class (the whole
  label, a word start, a looser match), whole words before starts of
  words, then by the mean over the words typed; rows that answer equally
  keep their order. Nothing matches inside a word: T3 Code has no such
  tier for a command, since inside a command's name it reads as junk
  ("se" finding "Close thread"). With nothing found the panel says so on
  one centred line, and in the T3 look the keyboard's row has T3 Code's
  1px ring inside its fill.
- **"Ctrl+K Actions" and "? All keys" end the key line in every part,
  at every width.** The part's own hints give way to the two from the
  last one backward, each whole (`slk.keyline`). While the list is open
  it has the keys, so the line starts with its name, "Actions", as it
  starts with a part's from 900 px ("One mark for the part that has the
  keys"), and names its keys and nothing else: Move, Run and Close, and
  Close alone while nothing matches (no row to move over or to run),
  without the two buttons (`?` is a letter in its field, and Ctrl+K
  closes). Its layer has that mode (`slk.layer`'s `mode`, as All keys'
  has), so the line is the list's whichever part the keyboard was in:
  the channel list and the New thread picker have modes of their own,
  whose hints stayed on the line over the open list, where a click ran
  them under it. While a field has the cursor the line does not offer
  "Ctrl+K Actions": the key does nothing there, and in a text box on a
  Mac it is the system's "delete to the end of the line". Nor does it
  on an edit's Save and Cancel, where no page key acts, nor over a
  layer (a menu, a form, All keys), where every key is the layer's: the
  room is the layer's own hints', which a narrow line otherwise dropped
  for an offer that did nothing (a form's "Tab Next field", the marks
  list's "↵ Jump" at 760 px). Where the line offers it the key does it:
  the Pins and Bookmarks view and search with the cursor out of its
  field take every key of the conversation they cover, and let Ctrl+K
  by as they let `?`, Ctrl+T and Ctrl+P (in Pins it was the view's `k`
  and moved a row up). And a line with no room for its first
  hint whole beside the offer has the hint: at 520 px the offer cut
  "j k Move" to its first letters, so there "? All keys" ends the line
  alone (`no-offer`, set where the line is fitted).
- **A row's words are a short name of what it does**: a verb first,
  five words at most, no colon or semicolon. They are the `label` its
  script registers, so All keys says the same; the key line may say it
  shorter (`hint`).
- **A row that needs one more answer from the reader before it acts
  ends in "…"**, and no other row does, as in Slack ("Delete
  message…"): it opens a menu or a picker to choose from (the emoji
  picker, the snooze times, a thread's groups, Forward's and Jump's
  pickers, the picker of New thread, the status menu, the themes of
  Settings), asks a
  question (Delete message…, Load images…, Delete draft…, Remove a
  link preview…, which asks which preview or whether) or waits for a
  letter (Set a mark…, Jump to a mark…). Not a view, a card or a field
  to type in. The "…" is in the `label`, so All keys has it too, and
  the key line's `hint` stays without ("r React", "D Delete"). `c`, `O`
  and Alt+O open a menu only for a message that has several code blocks
  or links, which the page learns from slk after the key, and `L` opens
  a list to read: their rows have none. `palette.mjs` runs every row of the thread view and holds each
  to what it opened.
- **A key that goes between two states names what Enter does now**:
  "Hide the sidebar" while it shows and "Show the sidebar" while it is
  hidden (Ctrl+B in the thread view; where Ctrl+B acts on the channel
  list, in the Slack view and in the slk look, "Hide the channel list"
  and "Show the channel list": a part has one name, and two parts do
  not share one), "Open Activity" or "Leave Activity" (Ctrl+A),
  "Expand folded parts" or "Collapse folded parts" (`z`), "Switch to the slk
  look" or "Switch to the T3 look" (Ctrl+E), "Show the app's Home tab" or
  "Show the app's Messages tab" (`m` in an app's conversation and in its
  Home), as the rows that follow the
  state by their label already do (Show or Hide Claude Code session,
  Show or Fold background work, Settle or Un-settle, Snooze… or Wake,
  full screen). All keys keeps "Show or hide the sidebar": a list of keys
  names the key, not the moment, and names it for the part it acts on
  where the sheet is opened ("Show or hide the channel list" in the
  Slack view; a getter in a key's `help` stays one). There a key with two things to do has
  one line of the form "A or B", with no comma and with "…" on what
  asks first ("Settle or un-settle", "Snooze… or wake", "Pin or unpin",
  "Show or hide the Claude Code session", "Group a thread… or open a
  group's menu…"), and the sidebar's `e`, `w`, `f` and `s` share the
  line of the thread's keys of the same letters (`threadstate.js`
  registers it; `pinned.js` and the message's Pin button add none).
  `palette.mjs` holds that no line repeats its first word or has ", "
  before "or". Where the list's words differ from the
  `label` so, the script gives them as `inActions`, a text or a function
  that gives one, which only `slk.runnable()` reads. The same field
  spells out a key line hint that is too short alone ("Hide" in the
  Claude Code panel is "Hide Claude Code session", or "Hide Claude Code"
  before a session) and adds the "…" to a
  mode's hint ("Group…", "Snooze…" in the sidebar, whose All keys words
  are its own).
- **One thing done to one thing is one row.** The thread's Settle,
  Snooze, Unpin and session keys and the sidebar's keys on the open
  thread's row do the same to the same thread, and so do `s` in the
  thread and `s` in the Claude Code panel, which both hide the panel.
  Each says what it does to what (`same`), and of the rows that say the
  same `slk.runnable()` keeps the one of the part the keyboard is in,
  else the one of the column that shows the thing: "Hide Claude Code
  session" is under Claude Code with the keyboard there and under Thread
  otherwise. The sidebar's `s` opens a thread with its panel showing:
  on the open thread's row that is the thread's `s` while the panel is
  hidden, and what Enter does (Open) while it shows. When the sidebar's
  keys are on another thread its rows act on
  that one and stay, and the part is named with it: "Sidebar · " and the
  thread's title, which a place too narrow for it ends at a word's end
  with "…" (`cut` in `palette.js`; the element's title keeps it whole).
- **It lists what the reader can do with what the page shows now.** The
  part the keyboard is in comes first, then every other part that shows,
  left to right (the pinned sidebar, the channel list, the conversation,
  the thread or the picker's preview, the Claude Code panel:
  `slk.columns.places()`), then Everywhere: the keys with Ctrl or Alt,
  which no part keeps from the page, and what registers
  `at: 'everywhere'` (New thread, the command line, All keys, the walks
  between conversations). A part that does not show has no rows, and
  neither has an action with nothing selected to act on: the same
  `applies` that keeps it off the key line keeps it off the list. A
  key that would do nothing now has no row either (a `slk.key`'s
  `applies`, which only the list reads): Reload connections before slk
  named a conversation's commands, Narrow the sidebar while it is
  hidden, Widen and Narrow the Claude Code panel while the panel does
  not show, Save thread as a file with the keyboard in a conversation,
  where `S` only says to open a thread. Ctrl+. on a hidden sidebar shows it, so its row there is
  "Show the sidebar", the one row with Ctrl+B's in the thread view and
  a row beside Ctrl+B's "Hide the channel list" in the Slack view. A
  form that waits for Ctrl+O is a row while it waits ("Open the form").
  A part's rows are headed with the name the key line starts with while
  the keyboard is there (`slk.partName` in `haskeys.js`: "Sidebar",
  "Channels", the conversation's title, "Thread"), so a part has one
  name on the page; the channel list's ends with the conversation its
  keyboard is on when that is not the open one ("Channels · kiosk-ops"),
  as the sidebar's does with its thread.
- **A row shows a key only where pressing it runs the row.** The
  sidebar, the Claude Code panel, the New thread picker's preview and
  the Inbox take the plain keys ahead of the page and leave it a few
  (`slk.letsThrough`: each gives the list its own key handler reads,
  while the keyboard is in it): with the keyboard in one of them a row
  of Everywhere keeps its key only if it has Ctrl or Alt or the part
  leaves it to the page (`n` in the sidebar and the preview, `a` in the
  Inbox; in the panel `n` is Deny). Threads, Activity and Drafts take
  their own keys only (`views.js`), so the page's plain keys run there
  and their rows keep them.
- **A row of another part moves the keyboard there first**, by
  `go` of `slk.columns`, the way `h` and `l` move it, and then runs on what
  is selected there. The list closes, the page is asked again what can
  run, the keyboard moves, the page is asked once more there, and the
  row found runs: never the function the list held from when it opened.
  A click runs a row as Enter does, and the keyboard stays where the row
  put it: the sidebar and the Claude Code panel give the keyboard up at
  a click elsewhere on the page, and a click in the list is none
  (`.palette-shade` in their `closest`).
- **A row does all its key does.** A row runs the key's own function,
  so what a part's key handler did ahead of the page for that key was
  not done from the list: Ctrl+B pressed in the channel list hid it and
  moved the keyboard out, its row only hid it. Hiding the list and
  leaving it are now both in the key's function (`page.js`), and the
  channel list's handler lets the key by.
- **A row runs only on what it was drawn for.** The row found again
  must be in a part of the same name (the sidebar's and the channel
  list's names say what their rows act on), have the same label, and
  say the same of what it does to what (`same`: the sidebar's rows name
  their thread, the channel list's Open its conversation, the panel's
  Allow and Deny the request they answer). With the keyboard outside
  the sidebar its rows are for the row the keyboard would land on, and
  slk can draw another thread there under the open list; the session
  can ask for something else. The channel list's are for the row its
  keyboard would land on as well, also before it was ever on one
  (`landing` in `list.js`, the open conversation's row): named for no
  row then, Open was drawn for one thing and found for another once the
  keyboard was there, and never ran. A row that is no longer offered, or is
  offered for something else, runs nothing, the keyboard stays where it
  was (the check comes before the move), and a note says so.
- **A question's Enter waits until the question was looked at**
  (`ask.js`, for every question, opened from the list or by its key).
  "Delete message…" and "Delete draft…" open their question with the
  cursor on the answer that acts, so Enter pressed twice deleted. Enter
  or Space on an answer's button now answers only once the button has
  been still for the still time (`slk.keyStill`), as the Claude Code
  panel's keys do; before that the question stays and a note says to
  look and press again. An answer's letter and Esc are not held: the
  reader names the answer with them.
- **Enter pressed twice runs the row and nothing in what it opened.**
  What a row opens takes Enter too: the emoji picker reacts with the
  first emoji, the snooze and status menus choose their first row, the
  picker of New thread pins its first thread, and a message box sends
  the draft that waited in it. So an Enter within the still time
  (`clickStill`, 400 ms) of the Enter or click that ran a row does
  nothing, and a note names the row and says to look and press Enter
  again. It is one rule in `page.js`, a listener ahead of every layer
  and field beside the one that drops a held key's repeats, since what
  a row opens is any script's; `run` in `palette.js` tells it the row
  and the time of its event (`slk.rowRan`); the Claude Code panel holds
  its own keys for the same time after one of its menus closed. Space,
  letters and Esc are not held. The checks' reader waits the time out before its next
  Enter (`slk.enterWaits`, `key` in `lib.mjs`).
- **It has no list of its own.** `slk.runnable()` reads what the key
  line and All keys are drawn from: the hints of the mode that has the
  part, those with a `run`; where no mode has the messages, the actions
  (`slk.action`) that apply to the selected message and the page's plain
  keys (`slk.key` with a label); and `slk.more(fn)`, where a script
  registers what has no key of its own (the items of a header's ⋯ menu,
  a sidebar row's "…" menu, Settled's "Show more", Threads, Drafts and
  the Inbox, the workspace menu, the notice's Undo, Reload the page
  while slk is up as another build than the page's). A hint whose word
  on the line is short of an action's name says the name in
  `inActions`: the panel's `o` is "Open" on the line and "Open the
  tool calls", "Open the tool call", "Open the background end" or
  "Open the message slk sent" in the list.
  So an action registered for the key line is in the list with no
  second step. It gives plain rows (`label`, `keys`, `run`, and `id`,
  the name of an `slk.action`, empty for the rest) under each part's
  place and name, and the list reads nothing else, so where the rows
  come from can change without the list changing. `static.mjs` holds
  the registry to it: a key-line hint
  has a `run` unless its keys only move or type, or it is on the named
  list `labelOnlyForNow` (the Claude Code panel's options, whose keys
  the line names together, "m p Model, mode": each option's menu is a
  row of its own from `slk.more`, "Choose the permission mode…", and an
  option that is set while a session runs has none, nor has any while
  slk is connecting to the session, when no menu opens; the hints of
  fields and menus, where the list does not open; and Enter or Space
  on a message box's button that has the cursor, which the list takes
  the cursor from before it reads its rows); no `slk.key` is registered with a function
  that does nothing; `palette.js` reads `slk.runnable()` and none of
  the registry's lists.
- **Another part is asked by supposing the keyboard there.**
  `slk.supposeKeys(place, fn)` runs fn with `slk.col` and each side
  part's "the keyboard is here" (`slk.keyboardIn`: the sidebar's, the
  channel list's, the preview's, the panel's) answering for that place,
  and nothing on the page moved. Every mode's `active()` and every
  action's `applies` is built on those, so the rows of a part are the
  ones the key line shows once the keyboard is there, by the same code.
  The sidebar's rows are for the row the keyboard would come in on (the
  open thread's).
- **What it leaves out.** A row whose keys only move the keyboard (`j`,
  `k`, `h`, `l`, the arrows, Tab, Esc): choosing any row of a part
  moves the keyboard there, and Esc only ever leaves. In a part, a row
  that is under Everywhere. Its own key. What a control offers only
  while it has the cursor (Press, on a message's button after `b`): the
  list's field takes the cursor, so the control gives it up before the
  rows are asked for, and the list is the page's as with no button
  focused.
- **It is a layer of Jump's kind** (`slk.layer`, rank `panel`,
  `slk.keepField`, `slk.rows`), drawn with Jump's panel and row classes
  under a shade of its own (`.palette-shade`: Jump's shade stays Jump's
  alone, which a script that looks for it relies on).
  A press outside closes it (`outsidePress`). Its Enter acts on the
  ground parts as they are when he presses it: slk showing another
  thread under the open list says nothing, and Enter acts on that
  thread. The still rule is each action's own (the panel's Allow
  refuses a card that just changed, from the list as from `y`). The
  generated layer walks cover it through `layers/setup.mjs`, and the
  walk of slk's moves through its field's row in `holdwalk/table.mjs`,
  beside Jump's.
- **The sidebar and the Claude Code panel keep the keyboard under a
  layer's field.** Both left on any cursor going into a field, so Jump
  or this list, closed with Esc, left the keyboard in neither. They now
  follow the channel list's rule: a field a layer has takes nothing,
  until the reader's request from it may move slk's place.
- **slk's `:` commands are not a group of their own.** slk tells the
  page each command's name and whether the page runs it, slk runs it or
  it is refused (the `command-line` part), not what it does. The
  thirteen the page runs are page actions and are listed as those; the
  two slk runs (`version`, `delmarks`) are behind the row "slk's command
  line".

Rejected for the list of actions:

- **The command line as the palette.** `:` is slk's prompt on the page:
  names typed whole, Tab completing in slk's order, the line sent to
  slk. Six of its twenty-one names are refused on the page, none belongs
  to a part, and a list that ranks as one types would make `:` behave
  unlike slk's.
- **A list of actions written in `palette.js`.** It would drift from
  the keys the first time a key is added.
- **Only the actions of the part the keyboard is in.** The reader sees
  the Claude Code panel asking and would have to move there before the
  list offered Allow.
- **Running the function the list held when it opened.** The page can
  change under the open list; asking again after the keyboard moved
  runs what the key would run then.
- **A mark on each registration saying it only moves.** The keys say
  it.
- **Opening over an open layer.** While a layer is open every key is
  the layer's and no key of the page's own acts (`slk.layer`); a menu
  closes on any key it does not use. Ctrl+K is a page key, so over a
  layer it does what any other page key does, and the layer's own
  actions are on its key line.
- **Opening from a field.** A field's keys are the field's, for every
  page key. T3 Code opens its palette from its composer; here Esc
  leaves the field first.
- **Cmd+K.** The page leaves every key with Meta to the browser, and
  writes T3 Code's mod keys as Ctrl.
- **"Ctrl+K Actions" giving way before a hint does.** Built first: the
  button is as wide as a hint, and the hint is of the selected thing.
  But the pointer to the list was gone exactly where the line was
  fullest, which is where the reader has the most to look for. The line
  now drops its last hint (`b Respond` on a message with buttons, `D
  Delete` on the reader's own), and the list has it.
- **Finding the typed text anywhere in a label.** Built first as the
  last tier. T3 Code keeps it for thread titles and has none for
  commands; "se" found "Close thread" and "Unsettle".
- **Both rows of a thing, each under its part.** Settle twice in one
  list reads as two different things to choose between.
- **Longer labels that explain.** "Show or hide the list; in the thread
  view, the pinned sidebar" was a sentence of documentation in a list
  of names; the list is read a row at a glance.
