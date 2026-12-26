## Folded messages

In a thread or a channel, messages of a kind the reader chose show as
one quiet line and open in place. A rule says which messages; it is made
from a message ("Fold messages like this…") and keeps applying to the
ones that come after. It exists for threads where an agent does work: a
review's updates are posted into the thread for the agent that writes
the code, the reader does not read them, and they bury the messages
written for him. Slack has no counterpart, and nothing of Slack's is
taken away: a rule changes how the page draws a message and nothing
else, and one key shows any folded message whole.

slk's side is the rule and its matcher, the store, the mark on each
matched row, the page's requests and the command line; the page's side
is the line, the dialog, the toast with Undo, the list of the rules that
fold in the conversation on screen, and all rules.

- **A rule** (`internal/foldrules/rule.go`, `Rule`) has a name, whether
  it is on, where it applies (one thread, one channel, or every channel
  of the workspace), its conditions, and what its line shows (the start
  of the message, or the words after its first sentence, for messages
  that all open with the same one). The conditions are: the sender's
  name starts with some words, or is exactly a name (case kept); it is
  from an app; it was sent from another channel (its last line reads
  "Sent by <name> in #channel"); the text starts with, or contains,
  some words (case ignored); the text matches a regular expression.
  Every condition given must hold. There is no "or": two kinds of
  message are two rules.
- **One check.** `Rule.Checked` is what every way in passes: the
  command line, the page's dialog, and a row read back from the cache. It refuses a rule with no condition (it would fold
  nothing or everything), one with both conditions on the sender's
  name, a name of more than 60 characters, words of more than 200, a
  regular expression of more than 200 or one that does not compile, and
  a name, words or a regular expression that is not plain text on one
  line: a line break, a tab, a control character, one that draws
  nothing, one that turns the order of the text around it. A rule is
  said back to the reader as a sentence, so none of those may reach it;
  a regular expression writes them as escapes (`\t`). `Decode` refuses
  a field it does not know and anything after the rule, and the rule
  in a request of the page's is read the same way (`pageFoldRule`,
  `internal/gui/foldpage.go`): with a field a rule does not have the
  request is answered 400 and nothing is kept, since a condition under
  a misspelt name would else be dropped and the rest of the rule fold
  more than was asked for. A workspace
  keeps at most 100 rules, which the table's one write holds
  (`PutFoldRule` counts and inserts in one statement), since the app
  and a pane are two slks on one cache.
- **One matcher, in Go** (`internal/foldrules/match.go`, `Set.Match`).
  slk decides which messages a rule matches, once, for the thread and
  the channel alike, and the page evaluates nothing. A workspace's
  rules are compiled when first needed and again after a change, not on
  every draw. When two rules match a message, the first in the reader's
  order names it (the order of `Book.Rules`, which the set is compiled
  in): the older one, until he moves a rule. A move is a change of the
  rules like any other: it makes another set, once.
- **What a pattern may cost** (`internal/foldrules/pattern.go`). The
  regular expression is Go's (RE2): its time is the message's length
  times the steps the pattern compiles to, and a counted repeat writes
  its steps out, so 199 bytes can be 188,003 steps, which took 34 s on
  one message of 40,000 characters. The check refuses a pattern of more
  than 300 steps (`MaxPatternSteps`). A step costs 3 to 7 ns a character
  when all are in play, so the dearest pattern taken costs about 80 ms on
  a message of 40,000 characters (`BenchmarkFolds_DearestPattern`); at
  500 steps it was 130 ms, at 1,000 270 ms. The patterns a reader writes
  came to 27 to 273 steps, and 200 letters to 202; `.{0,200}` between
  two words is 412 and refused. A kept rule over it is left out, as every
  row the check refuses is. The patterns of a workspace's rules, on or
  off, may come to 900 steps together (`MaxStepsTogether`): a save past
  it is refused, and rules past it that are in the store all the same are
  not matched. So the worst a workspace can hold, whatever its hundred
  rules, costs about a quarter of a second on a message of 40,000
  characters, once (see the next point); for a whole thread, see the
  limits. An
  ordinary pattern is 25 to 40 steps, so a workspace holds some 22 to 36
  of them. Words the text starts with or contains are under no such
  bound: they cost next to nothing.
- **What makes matching fast.** The page draws a conversation whole
  after any change in it, so the rules are asked about every row each
  time. A `foldrules.Set` remembers its answers (`remember.go`) by all an
  answer is worked out from: the message's place and sender, whether it
  mentions the reader, and its drawn body, as a 64-bit hash and a length.
  Nothing has to be forgotten by hand: an edit is another body, and a
  rule changed is another Set. It holds the last 4,096 answers and at
  most twice that. A message it has not seen is asked about in order of
  cost: the conditions on the sender, then the start of the text, words
  in it, and the pattern. Its text is read from the body in one pass, and
  put in lower case once for all rules. A pattern is run only on a text
  that holds the words every match of it needs (`needsOf`). A pattern is
  compiled once, whoever asks. The dialog has its rule counted at each
  key: slk holds the column it read last (`foldShownOnce`), and each of
  its messages keeps its text (`Placed`). The column is read again when
  what the draw of it goes by moves (the pane's content version, the day,
  the clock). Medians of 5 on 1,000 messages, 1.3 million
  characters:

  | What | Before | Now |
  |---|---|---|
  | The rules' part of a redraw, 1 rule | 9.3 ms | 0.27 ms |
  | The same, 100 rules of which 10 reach it | 28 ms | 0.50 ms |
  | The same after a rule changed | 26 ms | 6.9 ms |
  | 100 rules on the text, 20 of them patterns, messages of 2,000 characters, first time | 542 ms | 58 ms |
  | A key typed in the dialog, after its first count | 48 ms | 0.08 to 0.26 ms |
  | The whole draw, 100 rules (47 ms with none) | 75 ms | 49 ms |

  `tools/go.sh test -run xxx -bench Folds -benchmem ./internal/foldrules/
  ./internal/gui/ ./internal/cache/` measures them again.
- **What a rule reads of a message.** The sender's name is the one the
  message's row shows (`gui.FoldSender`): an app that names itself on
  each message ("Claude [reviewing PR 4127]") is read under that
  message's name, and "from an app" is the row's APP tag. The text is
  the drawn body as the reader reads it (`plainOfBody`,
  `internal/gui/foldrules.go`): no markup, a mention as its name, a
  link as its words. It covers a message written as text, as rich text
  and as blocks, so "Sent by … in #channel" is found whether it is the
  text's last line or a context block. The text is asked for only when
  a rule that reaches the message needs it.
- **A message that mentions the reader is never folded.** A mention is
  his name, @here, @channel, @everyone, or a usergroup he is in: the
  rule slk's terminal highlights a message by, seen as the renderer
  draws each mention (`noteMention`), so one in an attachment counts.
  The row is drawn whole and says which rule would have folded it.
- **The row says it.** A matched message's `<article>` carries
  `data-fold-rule` (the rule's id), `data-fold-name`, `data-fold-key`
  (what differs in its sender's name from the rule's other messages:
  "PR 4127"), and `data-fold-line` (the words of its line), or
  `data-fold-kept="mention"` in place of the line. The line is the
  message's own words (`foldrules.Line`): the "Sent by <name> in
  #channel" an app ends a message with when it posts it from another
  channel is no part of it, unless the text is that line alone. A
  matched row never
  continues the run of the message before it, and neither does the row
  after a folded one: each draws its sender's name, since a line and
  the message under it are read apart. A message still being sent is
  not matched. With no rule that reaches a conversation, every row of
  it is byte for byte what it was. A row that the first rule which is
  off and reaches it would fold carries `data-fold-would`, that rule's
  id, and is otherwise as with no rule (`Set.Would`): the page counts
  those to say "would fold 2" of a rule that is off, and never for a
  message that mentions the reader. The rules that are off are compiled
  under a step budget of their own, so they take nothing from the ones
  that fold.
- **Only the drawing changes.** The rules are read by the renderer, and
  by the count the command line prints, and nowhere else: unread marks,
  counts, a thread's status, search, notifications and everything slk
  tells Slack are as they were.
- **The store.** The rules are in the cache database, in a table of
  their own (`fold_rules`, `internal/cache/foldrules_fork.go`): one row
  a rule, the rule as JSON, by workspace. `foldrules.Book` checks a
  rule before it writes it and again when it reads it, so a row that is
  no rule slk takes is left out, not obeyed. A write answers the rule
  as it was and as it is (`Change`), which is all an Undo needs: a rule
  that was removed is saved again with its id and its time, and is back
  in its place in the list. A new rule's time is after every kept
  rule's, so the list is in the order the rules were made. A read of
  the rules that fails is not kept: that draw shows every message
  whole, the next one reads again, and the error is logged once.
- **The reader's order.** The rules of a workspace stand in one order,
  the reader's: the order they were made in until he moves one, and a
  new rule last. Each row has a place (`place`, a column beside the
  rule, 0 for a rule no move has placed), and the rules are read by
  place, the unplaced after the placed, by the time made
  (`ORDER BY place = 0, place, created_at, id`). A cache from before
  the column gets it with every place 0, which is the order made, so
  the migration writes no row. A move (`Book.Move`: a rule, and the
  rule it then stands right before, none for last) writes the places 1
  to n of the workspace's rules in one transaction
  (`PlaceFoldRules`), which first takes the place from every rule of the
  workspace: a rule the move does not name, one another slk made or
  placed after this one read the rules, then has none and reads last.
  So two slks on one cache read one order, and two that move rules at
  once leave no two rules in one place. The place is not in the
  rule's JSON: `Decode` refuses a field it does not know, so an slk
  from before the place would leave such a rule out. A move names two
  rules and never a number, so one made against rules the page has not
  heard are changed still says what the reader saw: the rule goes
  before the rule he dropped it on, or the move is refused where
  either is gone ("The rule to put it before is gone, so nothing was
  moved."). A move to where the rule stands writes nothing and is no
  change to take back. `Change.Before` is the rule a moved or removed
  rule stood before, which is what its Undo puts it back before
  (`Book.Undo`); where that rule is gone since, it goes last. A
  removed rule that is kept again and whose place cannot be written
  is back after the rules he placed, and the Undo says so ("The rule
  is back, but not where it stood: slk could not save its place.")
  where a plain failure would say nothing changed.
  `t3slack fold-rules` prints the rules in this order, and a rule made
  from a shell goes last.
- **A rule is for the workspace of its request.** The workspace is
  taken once, when the request comes, and carried to the write
  (`saveFoldRule`, `setFoldRuleOn` and `foldRules` take it as an
  argument). A fold from a shell reads its thread from Slack in
  between: when slk shows another workspace by the time the read
  returns, the request is refused and says so, since the names, the
  reader and his groups the count reads would be the other
  workspace's. The page names the workspace each write is for: the
  dialog's save the one the dialog was opened in, a change to a listed
  rule the one the list was drawn for, never the one slk shows at the
  press. slk refuses a write for a workspace it no longer shows ("slk
  has switched to another workspace, so nothing was done."), and the
  dialog keeps its fields. A save from the page is also checked
  against that workspace (`refusePageFoldRule`): its channel is a
  conversation slk knows there (one it has a name for, the one it
  shows, the open thread's), and an edit is of a rule the workspace
  has. A rule with an id that is not kept is put back as it is by
  `Book.Save`, which is the Undo's way and not the page's: an edit of
  one workspace's rule would be copied into another under its id. An
  edit that leaves a rule in its conversation is not asked about the
  conversation, which the reader may have left since.
- **From a shell.** `t3slack fold` makes a rule in the running app, so
  an agent can make one ("t3slack: the app from a shell" has the way
  in). `--like` takes the conditions from the link's message as the
  dialog does (`foldrules.Like`): the sender's name up to the first
  number in it, and that it is from an app. It works on any name Slack
  shows: a name is cut before the first character a rule's words may
  not hold (an emoji's variation selector or joiner, a space that is
  not " "), and the rule says what the name starts with, so it still
  matches the message. The command prints the rule in words
  (`foldrules.Sentence`) and what it matches, counted over what the
  renderer would mark (`gui.FoldMessages`): every message of the
  link's thread, its first included, without one still being sent and
  one only the reader sees. The thread is read from Slack whenever the
  cache does not hold all of it (no first message, fewer replies than
  the first message's count, or the linked message missing), and the
  line says over how many messages it counted. `--dry-run` prints the
  same and keeps nothing. `ui.CLIFoldRequest` is the check the command runs before it
  sends and slk runs again when it takes the request. The page is told
  of every change with a toast, and the thread and the channel it shows
  are drawn again at once.
- **The line** (`assets/foldrules.js`). A folded message is one line: a
  chevron, its sender, the words of its line, its time. Folded messages
  of one rule with no other message and no day between them are a run:
  one line with the rule's name, how many they are, what differs in
  their senders' names ("PR 4127, PR 4131") and from when to when. The
  thread's New line does not end a run; the run under it says how many
  of its messages are new. A run opens to its messages' lines, each of
  those to its message. `z` and the chevron open and close; `V`, or the
  button beside the count in the column's header ("10 folded · Show"),
  shows every folded message of the conversation whole and folds them
  again. The row under the cursor stays where it is in the window
  through each of those, in a stream at its end too, which follows its
  end no longer; so does the cursor's row when the rules change what
  folds (a rule turned off in More, its Undo), where a stream at its
  end would else stay at its end and leave the message he acted on out
  of view (`held`, and the mark's `apply`: each has the page's keeper
  note the rows' new places first, so the keeper's next pass moves
  nothing). A run's line is a row the selection stops on and no message,
  so no key of a message acts on several; a message folded away in a
  run is no stop. What is open is the page's own: slk is told nothing
  of it, it stays through a redraw, and a reload folds everything
  again. A matched message that mentions the reader shows whole with a
  note under its sender that names the rule.
- **The key line on a folded row.** On a folded message, on one opened
  from its line and on a run's line, `z` is the row's main key: its
  hint comes right after Move, and `V` comes before New thread. Both
  are hints the line never drops (`stays`), so at 760 wide the line
  reads "Move, z Expand, React, V Show folded". With all shown, `V`
  keeps that place on a message a rule folds. Everywhere else `V` has
  its order's place, after the keys of a message.
- **The count in the header.** Two parts in one outline. The count
  ("10 folded") is a button that opens the list of the rules that fold
  here; the word beside it ("Show", "Fold") shows every folded message
  whole, and folds them again once none is folded. With one rule's
  messages shown from the list and the rest folded the count says both
  ("5 folded · 10 shown") and the word is still "Show": one press shows
  the rest ("15 folded messages shown", the count's part filled).
  Where only rules that are off would fold something the count stays,
  as "0 folded" with no word beside it, so the list where such a rule
  is turned on again is one press away; a conversation no rule matches
  has no count. Its right edge stands the header's gap before the
  header's own controls at every width, and the word is one width for
  both words, so it is where the pointer left it and a second press
  lands on it: the count takes the change in width, leftward. Where the
  header is too narrow for its title beside the count, the reply count
  goes first, whole, and then the shown count reads "10 shown" (`fit`).
  The header is fitted once every mark has drawn it, since the thread's
  Pin and the full-screen button go back in after the count and take
  room, and only when what it holds or its width changed: a fit reads
  the layout, and a redraw that changes nothing in the header reads
  none.
- **The bar on a folded row.** A folded message's bar is More alone, in
  the line, the shape of a run's More. Opened, its bar stands on its
  top right corner as every message's does, but inside its sender's row
  and no taller than that row: the row above it is a line that reaches
  the column's right edge, which the page's usual place, half above the
  message, would lie over, and the page's rule (`placeBar`) then put it
  over the message's last line.
- **More.** On a folded message the More menu first says which rule
  folded it, as slk's sentence, and lists Expand, Show all folded
  messages, Edit rule… and Turn this rule off over the message's own
  rows. `M` on a run's line, or its More button, lists the rule's rows
  alone and asks slk nothing: a run is several messages. A message no
  rule matches offers "Fold messages like this…", there and in the list
  of actions. Every message's More, and a run's, has "Folded in this
  thread…" (in a channel's column, "in this channel"), which opens the
  list of the rules that fold there: the way to it where the header has
  no count. In the list of actions that row is "List rules that fold
  here…", and "Open all Folded messages rules" opens all rules: a row
  there starts with its verb and has five words at most.
- **The dialog asks slk** (`assets/folddialog.js`,
  `internal/gui/foldpage.go`). The page keeps no rule and matches none.
  Opened from a message it sends `fold-rule-preview` with `like`, and
  slk answers with the rule that message gives (`FoldShown.Like`: what
  `--like` gives, for the channel, named by the sender's words; the
  line shows the words after the first sentence when the first two
  messages it folds open with the same three words) and words it offers
  for "The text starts with", left unticked: the first words of the
  text's first line as the text has them, six at most, up to the first
  with a number, and cut before the first character a rule's words may
  not hold, so ticking them gives a rule slk takes and the message
  matches (`likeTextStarts`). Its fields wait for that
  answer, since where a name is cut is decided in Go alone. After that
  it sends the rule as it stands at every tick, and 150 ms after the
  last letter, and slk counts it over the column the dialog was opened
  in (`FoldShown.Count`, the kept column above): "Matches 11 of 19
  messages in this thread. 1 of them mentions you and stays whole. Each
  shows like this:" and a message's line as it will look. In a
  channel's column it says "of the 40 messages loaded in this channel",
  which is what slk can count, and for a thread slk holds part of
  (fewer replies than its first message counts) "of the 3 messages
  loaded in this thread". The answer is one part
  (`fold-rule-preview`) that carries the number of its ask; the page
  takes the one with its last number and drops the rest, as the draft's
  preview does. A rule slk would refuse is said there in slk's words
  and its field is marked, before the save, and Save cannot be pressed
  while that reason stands. Save is dimmed and takes no hover whenever
  it cannot be pressed: while the fields wait for slk, while a save is
  on its way, with no condition, with a rule slk would refuse, and with
  no name. A rule that lacks only its name says so at once, without
  waiting for Enter: the Name field is marked and "The rule needs a
  name.", the words slk refuses such a rule in, stands beside it, on
  the field's own row, so it comes and goes and moves nothing. A rule
  with no condition yet says nothing of its name. Such a rule is not
  sent: Enter and a press on the dimmed Save go to the name, and the
  key line offers no "↵ Save rule" until it has one. The box the count
  stands in keeps its height, so Save does not move as the count
  changes. slk's answer moves nothing either: the dialog's first frame,
  its fields waiting, has the layout of the filled one. The line under
  the title ("Filled in from …") has its room before slk words it, the
  channel's choice of Where is named from the first frame as the
  column's header names it (the same words slk sends), and every choice
  is as wide as its words in bold whether it is chosen or not, so the
  choice slk's rule brings, or he presses, moves no other. Where the rule applies is
  three choices for every rule and opens on the channel; a choice names
  the place the dialog was opened over, and for a rule being changed
  the choice it already has keeps the rule's own channel and thread.
  Until slk answers, the choices name the place itself (its channel,
  and its thread when the dialog was opened over one), so the channel's
  choice is drawn as one he can press from the first frame. Before, the choices had
  no channel and no thread until the answer came, and the chosen
  channel stood dimmed, as a choice that names nothing, for as long as
  slk took (`foldrules.mjs`; the layer walk reads the dialog in that
  frame). A choice that names nothing (no thread is open) is off, dim,
  and says why to the pointer.
  A channel's name may be 80 characters: its choice is cut with an
  ellipsis and says the whole name to the pointer, and the three stay
  on one line inside the dialog.
  Enter saves from any field. One thing holds it back: slk's
  filled-in rule coming into the fields, which he did not do. An Enter
  within 400 ms of that (the Enter that opened the dialog, pressed
  again) saves nothing and a note says slk just filled in the rule.
  What he does himself holds nothing back, nor what it brings: the
  count answering his typing, a part he opened, slk's reason going as
  he types in the marked field. Rejected: holding Enter until Save had
  stood still for the still time, as a press on a button is held: his
  own typing moves Save (the reason goes, the count wraps), and then
  an Enter straight after a word was refused. A click on Save is not
  held back by the fill: it is aimed at Save, where Enter may be the
  key that opened the dialog, and the page's press rule already drops a
  press on a control that came under the pointer or moved within the
  still time.
- **A change and its Undo** (`internal/ui/threadpage_foldpage_fork.go`).
  The page's writes are `save-fold-rule`, `set-fold-rule-on`,
  `remove-fold-rule`, `move-fold-rule` and `undo-fold-rule`. Each names its workspace and
  no place: a rule is not of the conversation slk shows, so slk's place
  moving does not refuse it. A write's outcome says what it did in
  slk's words ("Review updates saved · 10 folded", counted over the
  column it was sent from) and carries the number of the change; a
  refusal carries the field. The numbers go up from one drawn at random
  when slk starts (`firstFoldChange`), so an Undo the page still shows
  from before a restart names no change of the slk that runs now. slk keeps the changes the page made,
  each as it was and as it is (`Change`), the newest last and 16 at
  most (`pageFoldRules.undo`, in the App's memory and nowhere else).
  `undo-fold-rule` takes back the newest, when the request names its
  number, and no other; its outcome then says the change before it
  again, with that one's number, so after two rules removed two Undos
  bring both back, the second removed first. The changes kept are
  dropped by a restart of slk, by any write to the rules of this slk
  that is not the page's own next change (one from a shell), and by a
  change in another workspace; so an Undo never takes back a change the
  reader did not see. A change that changes nothing (a rule turned the
  way it stands) is done, says what stands and carries no number: it is
  none to take back, and the changes kept stay. A save's outcome
  names the rule it kept, which is where a list puts its cursor. The
  page says a change in a toast in the corner, where the pinned
  sidebar's Undo shows, for 5 s, with Undo (`u`); while one of the two
  lists below is open, that list says it in its own head, and hands the
  Undo to the toast as it closes. Remove asks no question: the Undo is
  the way back. Undo is of the last change slk made: an answer that
  changed nothing (a refusal, a rule that stood that way already) is
  said, and the Undo that shows stays, for the change it names (its
  title says which, where the words beside it are a later answer's).
  A turn or a removal of a rule slk no longer keeps is refused for
  the field `id`, in a sentence that names the id; no row shows an id,
  so a list says the rule by the name its row still has ("Wind holds
  is already gone."), and slk's sentence only where it has no name.
  A rule whose change slk has not answered takes no other from a list:
  a second press on it would be refused or do nothing at slk, and its
  answer would stand over the first's. The Undo control carries the
  number of its change (`data-change`), so the Undo of another change
  is another control to the page's still rule (`slk.identity`): `u`
  pressed twice, or a double press, takes back one change. After an
  Undo the row of each rule it changed back is ringed for a second
  (`.fm-back`, put on and taken off with no motion), and the cursor
  stays where it is. The Undo of a move changes the order alone and
  rings no row.
- **The rules part.** slk sends the workspace's rules as a part
  (`fold-rules`), in the reader's order: each with its sentence, what it
  matches in a few words (`foldrules.Short`: "sender is “Deploy
  notices” · from an app"), the name of its channel, the title of its
  thread where slk has one (a pinned thread's), and how far it reaches
  in words (`foldrules.Reach`: "every channel", "#dock-scheduler",
  "this thread" for the thread on screen, "the thread “Planner
  database: nightly…”" for another, cut at a word). The page words
  none of that itself. What slk says of a rule turned off or on ends
  with the same reach ("Review updates is off in #dock-scheduler"), and
  the dialog says of a rule that does not reach the column behind it
  "This rule is for #crane-ops, so it folds nothing in this thread."
  where its count would stand.
- **The rules here** (`assets/foldlist.js`). A press on the count opens
  a menu under it that lists, in one list and in the reader's order,
  the rules which fold in that conversation and those that are off and
  would: a box, the rule's name, how many messages it folds there and
  how far it reaches. Two kinds of change are in it, and each row keeps
  them apart. The box is the rule, wherever it reaches: checked, the
  rule is on; empty, it is off, and its row reads "Off · would fold 10"
  in quieter letters. A press on the row or its box, or Enter, turns
  the rule off or on, and says how far that goes before the press (its
  title, the key line: "↵ Turn off in #dock-scheduler") and after it
  (the list's head, with Undo). Enter is then the same act here as in
  all rules. The row's button "Show here" (or `o`) shows that rule's
  messages whole in this conversation, and "Fold here" folds them
  again; it lasts as `V` does, is the page's own, and tells slk
  nothing. A rule that is on and shown here keeps its checked box and
  reads "10 shown": the box says only whether the rule is on, and the
  count's word says what this conversation shows. A rule that is off
  has no such button, and its room is kept. A rule turned off or on
  stays in its place: only a move changes the order, so a second press
  in the same spot is on the same rule. `K` and `J` move the cursor's
  rule up and down among his rules (with Shift, the arrows do), and so
  does a drag of its row by its words; see "Moving a rule" below.
  A message that arrives changes the numbers where
  they are. `e` or "Edit rule" opens the dialog, which comes back to
  the list with the cursor on that rule; `n` or "New rule…" opens it
  empty; "All rules…" opens all rules. Remove is only there. The list
  has no key of its own (`Z` is slk's "previous channel with
  mentions"); any key it has no use for closes it and does nothing
  else, as in More. It is one width, 604 px, in every window that
  has the room (620 px), and every row keeps the room of its two
  buttons, so a row's words are cut the same with the cursor on it
  and off it. What gives
  way in a row, in this order: the count never is cut; the name is cut
  first, at 49% of the row; the reach is then whole, or cut inside its
  channel's name, or left out with its dot where not even "rule for #"
  and twelve letters of the channel fit, and the name then has the
  room (the key line and the button's title still say the reach
  whole). A cut is written by the page, the ellipsis right after the
  last letter that fits and never after a space (`slk.foldrules.cut`);
  the line in the head that says a change cuts the rule's name the
  same way and keeps what was done, where, and Undo whole. With no
  count in the header the list hangs where the list under a count
  hangs. The cursor's row has the page's own mark, as More's and
  Settings' have (haskeys.css). Show and fold change the row and the
  count on the press; off and on, and a move, change them when slk
  answers. Enter
  on "All rules…" tells the page it ran a row (`slk.rowRan`), so an
  Enter typed with it does nothing in all rules, which opens with its
  cursor on a rule Enter turns off; Settings' row does the same, and
  so does More's "Folded in this thread…", whose list opens with its
  cursor on a rule Enter turns off or on. A row run with no event
  has no time to tell, and `slk.rowRan` then records nothing. More
  than seven rules scroll under the heading, the next row
  half in view, and "New rule…" and "All rules…" stay below them.
- **All rules** (`assets/foldall.js`). One dialog lists every rule of
  the workspace, one line a rule, in one list in the reader's order,
  the order the list of the rules here shows its own in. A row is the
  name, what the rule matches (its title is slk's sentence), where it
  reaches (every channel, its channel, or its channel and its thread:
  the thread's title, or the day it started where slk has no title),
  Off and On, and on the cursor's row Edit and Remove. Enter or `o`
  turns the cursor's rule off or on, `e` edits it, `D` removes it with
  no question, `n` makes one, a new rule standing last, `K` and `J`
  move it up and down as in the list of the rules here, `/` goes to
  the field that finds a rule by its name, sender, words, channel or
  thread. What a change did is said in the dialog's head with Undo
  (`u`), a line that takes no room from the rules, so the switch he
  pressed is where it was for his next press. While the field has the
  keys it has a blue edge, no row is lit, the key line offers only what
  works there (Enter to the list, Esc to clear, and from an empty field
  Esc to the list), and the key marks of Close, New rule and Undo are
  hidden with their room kept, since Esc, `n` and `u` do something else
  there. The mouse never takes the keys from the field: the row under
  it shows Edit and Remove for a press. Otherwise one row is lit and
  has buttons, the cursor's, which `Enter`, `o`, `e` and `D` act on:
  the cursor follows the mouse, and a pointer that has not moved since
  the page loaded lights nothing. Tab reaches New rule and Close
  with nothing found too. The dialog opens in the lists' place and
  comes back to the one it was opened from, its way out named for it
  ("Back to all rules", "Back to the list") and "Discard changes" as
  soon as a field differs from the rule as kept. A list says again
  then what it said before, with its Undo. A rule that Undo brings back
  stands where it stood and the cursor stays on the rule it is on:
  nothing slk sends moves the cursor to another rule (page.js,
  `slk.may`). A rule he takes away himself (D, a press on Remove, or an
  Undo that takes a new rule back) takes the cursor to the row that
  takes its place, and an Undo that brings a rule back to an empty list
  puts the cursor on it. A rule slk takes away with no act of his (the
  command line, another page) leaves the cursor on no row until his
  next move, and Enter does nothing, as in every list that redraws
  (`slk.rows`, `rows.mjs`): before, the cursor went to the rule that
  took its place, and Enter turned that rule off. A press on the head's
  Undo leaves the keys in the list; they went to the find field, where
  the next `u` typed a letter.
- **Moving a rule** (`assets/foldrules.js`, `moveRule`, `dragRules`;
  `assets/dragrows.js`). Both lists move a rule the same two ways, and
  each move is one `move-fold-rule`, said in the list's head ("Deploy
  notices moved") with Undo. By keys: `K` up and `J` down, and with
  Shift the up and down arrows; the cursor stays on the rule moved, the
  row moves when slk answers, and at the first or the last row the key
  does nothing and sends nothing. The pinned sidebar, whose rows are
  dragged too, has no key that moves a row, so these are the lists'
  own; no other key of the two lists was taken (`K` is the person's
  card only in a thread's keys). By the mouse: a row is held by its
  words (a press on one of its buttons is that button's; in the list
  of the rules here the words are the row's own button, so a press
  that moves less than 6 px is still that press and turns the rule),
  and the drag is the sidebar's: `slk.dragRows` (`dragrows.js`) is the part every list he
  drags rows of shares, taken out of `pinneddrag.js`, which is now one
  of its three users. It owns the press that becomes a drag, the lifted
  row, the chip with its name, the line where it would land, the
  closed hand and the no-drop pointer, the scroll at the list's edges,
  Esc and every other way a drag ends, the click after it that is
  swallowed, and "The list changed. Drag again." when the rows change
  under a held row. Their styles are `dragrows.css`, under no look's
  name: the lists of rules are dragged in the slk look too, where the
  line and the chip, the body's own children, had no style, stood under
  the page and made it taller. A list says only which rows are dragged, where a
  drop may go and what a drop does. A slot beside the row held has no
  line and its release sends nothing. A list that shows some of the
  rules (the rules here; all rules while the field's words find some)
  moves a rule past the rows he sees it pass and no rule more
  (`moveBefore`): going up it stands before the row it then stands
  over, and going down before the rule that follows, among all the
  rules, the row it then stands under.
- **Settings** (`assets/settings.js`) has one row under Folded
  messages: how many rules there are and how many are on, and "All
  rules…", which opens all rules in Settings' place. All rules closes
  to the page.
- **Search.** All of Slack's results are drawn as they were. A search
  in the conversation that stops on a folded message opens it, and the
  run's line it is in.

What holds each rule:

| Rule | Check |
|---|---|
| A rule matches a message exactly when each of its conditions holds, over 20,000 made-up rules and messages; a condition added never matches more; a rule that is off or out of its place matches nothing | `TestProperty_ARuleMatchesExactlyWhenEachOfItsConditionsHolds`, `TestProperty_AddingAConditionNeverMatchesMore`, `TestProperty_OffOrOutOfPlaceNeverMatches` |
| A checked rule stays as it is through a second check and through JSON | `TestProperty_ACheckedRuleStaysAsItIs` |
| A pattern that costs too much is refused, one a reader writes is not, and a kept rule with such a pattern is left out | `TestChecked_APatternThatIsTooCostlyIsRefused`, `TestChecked_TakesThePatternsAReaderWrites`, `TestBook_AKeptRuleThatIsTooCostlyIsLeftOut` |
| The patterns of a workspace's rules have a bound together | `TestBook_ThePatternsOfAWorkspaceHaveABoundTogether` |
| The dialog's count and a dry run say what the save would refuse, in its words, and write nothing (`foldrules.Book.Check`) | `TestBook_CheckSaysWhatSaveWould`, `TestFoldRules_ARefusalOfTheSaveIsSaidBeforeIt` |
| What a rule may not be is refused, and a refused pattern is not repeated back | `TestChecked_RefusesWhatARuleMayNotBe`, `TestChecked_APatternsRefusalDoesNotRepeatThePattern` |
| With no rule that reaches, every row is byte for byte as it was before Folded messages (kept files of that output, `tools/pagetest/fixture/foldrules/unfolded-*.html`) | `TestFolds_WithNoRuleThatReachesEveryRowIsAsItWas` |
| A matched row says its rule, its line and its key, escaped | `TestFolds_AMatchedRowSaysItsRuleItsLineAndItsKey`, `TestFolds_TheAttributesAreEscaped` |
| A message that mentions the reader is kept whole | `TestMatch_AMessageThatMentionsTheReaderIsKeptWhole`, `TestFolds_AMatchedMessageThatMentionsTheReaderIsKeptWhole` |
| A matched row and the row after a folded one name their sender | `TestFolds_AMatchedRowAndTheRowAfterAFoldedOneNameTheirSender` |
| "Sent from another channel" is read from the drawn body, a context block included | `TestSentFromAnotherChannel`, `TestFolds_SentFromAnotherChannelIsReadFromTheDrawnBody` |
| An app's message is read under the name of that message, and as from an app | `TestMatch_AnAppsNameOfTheMessageIsTheSender`, `TestFoldRules_AnAppsMessageIsReadUnderItsOwnName` |
| The matcher, its count and its line answer as ones written the plain way, over 20,000 made-up sets of rules | `TestProperty_TheMatcherAnswersAsThePlainOne`, `TestProperty_TheCountIsThePlainOnes`, `TestProperty_TheLineIsThePlainOnes` |
| The text read of a drawn body is the plain reading of it | `TestPlainOfBody_IsThePlainReading` |
| A message drawn again is not read again until something its answer rests on is another, and what is remembered is bounded | `TestMatch_AMessageAskedAboutAgainIsNotReadAgain`, `TestMatch_WhatIsRememberedIsBounded` |
| A count over the same messages reads each once, and the dialog's column is read again once a message, an edit or the reader's usergroups move it | `TestCountOf_ReadsAMessageOnceForAllCounts`, `TestFoldShown_IsReadOnceUntilTheColumnMoves` |
| The words a pattern needs, and that a pattern is compiled once | `TestCompilePattern_TheWordsAPatternNeeds`, `TestCompilePattern_RemembersAPatternAndNoMoreThanItsBound` |
| The text is read only when a rule needs it, and once | `TestMatch_ReadsTheTextOnlyWhenARuleNeedsItAndOnce` |
| The count is of what the renderer marks | `TestFoldMessages_CountWhatTheRendererMarks` |
| The rules are there after a restart, by workspace, in the order made | `TestFoldRules_KeptPerWorkspaceAcrossARestart`, `TestFoldRules_AreThereAfterARestart`, `TestBook_RulesMadeInOneMillisecondKeepTheOrderMade` |
| A cache from before the place keeps the order made; the reader's order is kept through a restart, a new rule last; two slks on one cache read one order, and two that move at once leave no two rules in one place | `TestFoldRules_ACacheFromBeforeThePlaceKeepsTheOrderMade`, `TestFoldRules_TheReadersOrderIsKept`, `TestFoldRules_TwoSlksReadOneOrder`, `TestFoldRules_TwoSlksMovingAtOnceLeaveNoTwoRulesInOnePlace` |
| A move puts a rule before another or last; one to where it stands writes nothing, and one that names a rule not kept is refused; an Undo puts a moved or a removed rule back where it stood, and says so where the rule is back and its place could not be written | `TestBook_AMovePutsARuleBeforeAnotherOrLast`, `TestBook_AMoveToWhereTheRuleIsWritesNothingAndOneToNowhereIsRefused`, `TestBook_UndoPutsARuleBackWhereItStood`, `TestBook_UndoOfARemoveWritesNoPlaceWhereNoneWasGiven`, `TestBook_UndoOfARemoveThatCannotPlaceTheRuleSaysItIsBack` |
| The first rule in his order names the fold | `TestBook_TheFirstRuleInHisOrderNamesTheFold` |
| The page moves a rule and its Undo puts it back; `t3slack fold-rules` lists the rules in his order, one made from a shell last | `TestPageFoldRules_AMoveGivesARuleItsPlaceAndUndoPutsItBack`, `TestCLIFoldRules_ListsTheRulesInHisOrderAndANewOneLast` |
| A removed rule is put back where it was | `TestBook_ARemovedRuleIsPutBackWhereItWas` |
| A row that is no rule is left out | `TestBook_ARowThatIsNoRuleIsLeftOut` |
| A rule made or turned from a shell has the thread the page shows drawn again | `TestCLIFold_TheThreadThePageShowsIsDrawnAgain` |
| A rule is kept for the workspace of its request, and a fold whose read returns to another workspace makes none | `TestSaveFoldRule_KeepsTheRuleForTheWorkspaceNamed`, `TestCLIFold_AWorkspaceSwitchedDuringTheReadMakesNoRule` |
| A thread the cache holds part of is read from Slack before it is counted | `TestCLIFold_AThreadTheCacheHoldsPartOfIsReadFromSlack` |
| `--like` gives a rule that matches its message whatever the sender's name | `TestLike_MatchesTheMessageItCameFrom`, `TestCLIFold_LikeTakesAnySendersName` |
| A workspace takes no rule beyond the most, also when another slk wrote since the rules were read | `TestFoldRules_AWorkspaceTakesNoRuleBeyondTheMost`, `TestBook_TheLimitHoldsAgainstAWriteItDidNotRead` |
| A group the reader is in is a mention, in the rows and in the count | `TestPageFolds_AGroupOfTheReaderKeepsTheRowWhole`, `TestCLIFold_AGroupOfTheReaderIsAMention` |
| A message only the reader sees is neither matched nor counted | `TestFolds_AMessageOnlyTheReaderSeesIsNotMatched`, `TestFoldMessages_CountWhatTheRendererMarks` |
| The dialog's rule from a message, and its count and line, are what the renderer marks | `TestFoldLike_FillsTheRuleInFromTheMessage`, `TestFoldShown_CountsAndShowsTheLine`, `TestFoldShownChannel_PlacesEachMessageInItsThread`, `TestPageFoldPreview_FillsTheRuleInFromTheMessageAndCountsIt` |
| What the count says, for a thread, a channel, a rule that matches nothing and one that mentions the reader | `TestFoldCountSays` |
| The page saves, turns, removes and undoes a rule; a refused save keeps nothing; a later write ends the Undo; a turn or a removal of a rule slk no longer keeps is refused for the field `id` | `TestPageFoldRules_SaveTurnRemoveAndUndoEach`, `TestPageFoldRules_ARefusedSaveKeepsNothing`, `TestPageFoldRules_ALaterWriteEndsTheUndo`, `TestPageFoldRules_AChangeToARuleSlkNoLongerKeepsIsRefusedForItsID` |
| The changes an Undo walks back through: a write between two of the page's ends the older; 16 at most; one workspace's | `TestPageFoldRules_AWriteBetweenTwoChangesEndsTheOlderUndo`, `TestPageFoldRules_UndoGoesBackSixteenChanges`, `TestPageFoldRules_AnUndoOffersNothingOfAnotherWorkspace` |
| What a rule that is off would fold is remembered by the message's source, as a match is | `TestWould_RemembersItsAnswerByTheSource`, `BenchmarkFolds_RowsAgainOneTextRule` |
| Two rules removed are brought back by two Undos, the second removed first, and nothing else of the store has changed | `TestPageFoldRules_UndoTakesBackTwoRemovalsInOrder` |
| A rule says how far it reaches, in the rules part and in what slk says of it turned off | `TestReach`, `TestShort`, `TestPageFoldRules_ARuleSaysHowFarItReaches` |
| A row a rule that is off would fold names that rule and is otherwise as with no rule; never a message that mentions the reader | `TestWould_NamesTheFirstRuleThatIsOffAndWouldFoldTheMessage`, `TestFolds_ARowARuleThatIsOffWouldFoldNamesItAndIsOtherwiseAsItWas` |
| A write for the workspace slk left is refused; a rule from the page is kept only for a conversation of its workspace, and an edit only of a rule that workspace has | `TestPageFoldRules_AWriteForTheWorkspaceSlkLeftIsRefused`, `TestPageFoldRules_ARuleIsKeptOnlyForAConversationOfItsWorkspace`, the switch rows of `tools/pagetest/foldrules.mjs` |
| An Undo is of the workspace its change was made in, and its number is none of an earlier slk's | `TestPageFoldRules_AnUndoNamedForAnotherWorkspaceTakesNothingBack`, `TestPageFoldRules_UndoNumbersDoNotRepeatAcrossARestart` |
| A rule from the page with a field a rule does not have is not read | `TestFoldRuleActions_ARuleWithAnUnknownFieldIsNotRead` |
| A thread slk holds part of is counted as the messages loaded | `TestFoldShownThread_AThreadHeldInPartSaysSo`, `TestFoldCountSays` |
| The words offered for "The text starts with" are words a rule takes that the message starts with | `TestFoldLike_OffersOnlyWordsTheMessageStartsWithAndARuleTakes` |
| A rule's name and sentence, and a message's sender and words, reach the rules part and the dialog's answer as text | `TestFoldParts_NamesAndMessagesAreText` |
| The page's rows, parts and answers are the ones slk draws (`tools/pagetest/fixture/foldrules/`, `fixture/foldlist/`) | `TestFoldRulesFixtures`, `TestFoldPageFixtures`, `TestFoldListFixtures`, `TestFoldListStory_ThreeRulesFoldAndOneWould` |
| The line, the run, `z`, `V` and the header; More on a line, a run and a message kept whole; the dialog's fill, count, refusal and save; the toast and `u`; a rule turned, removed, edited and made in all rules; a search that stops on a folded message | `tools/pagetest/foldrules.mjs` |
| The count's list: what a press on the count opens and where; one list with no heading, each row a checkbox, a rule that is off in its place among those that are on; Enter, a press on the row and one on its box turn the rule and say how far that reaches, the row stays in its place and a second press lands on the same rule; "Show here" and `o` show and fold here and tell slk nothing; `K`, `J` and Shift with the arrows move a rule, the first and the last do not, a slow slk, the order after the list opens again and the page loads again, a move slk refuses, the Undo of a move; a drag lifts a row, shows the line and the chip, drops with one move and turns nothing, a slot beside the row, Esc, a press on a button; two Undos; "0 folded"; a thread with no count; nine rules; long names at 1440 and 760, each cut written right after a letter, a reach that keeps twelve letters of its channel or goes; a message that arrives; the dialog's way back; the cursor's mark and the key line's name; a second press on a rule slk has not answered; `u` pressed twice; Enter pressed twice on "All rules…"; a press outside and Show at 760; a name that holds markup; Enter typed twice on the rule dialog's Save, and after a press on it; Shift with an arrow held; a rule carried out of the rows in view; a drag in the slk look | `tools/pagetest/foldlist.mjs` |
| All rules: one list in his order with no heading, where each rule reaches on its row; a new rule last; `K`, `J` and Shift with the arrows move a rule, also among the rules the field finds; the Undo of a move, a slow slk, two moves slk refuses, the order after it opens again and the page loads again; a drag of a row; Enter typed twice on the rule dialog's Save, and Shift with an arrow held; the field, who has the keys, nothing found, Tab to New rule and Close; off and on; remove twice and Undo twice; Edit, "Discard changes", a rule of another channel, a new rule; the row in Settings, and Enter pressed twice on it; no rules; one lit row under a pointer at rest and under one that moved, and the keys act on it; the row an Undo brought back, ringed, and no row after the Undo of a move; a press twice before slk answers, a refusal that keeps the Undo, an answer after the dialog closed; the toast's Undo as the control of one change; a long name in the head's line at 760; a name that holds markup; a press on the head's Undo | `tools/pagetest/foldall.mjs` |
| Each list keeps the keyboard on its rule through slk's rules drawn again, in another order and with a rule added; a rule slk takes away leaves the keyboard on no row, and Enter does nothing | `tools/pagetest/rows.mjs` (`fold-all`, `fold-list`) |
| A click outside the count's list closes it and does nothing else, a second click on the count closes it, and Esc does | `tools/pagetest/menus-outside.mjs` (`fold-list`) |
| A line ends before the "Sent by" line that ends its message | `TestLine`, `TestProperty_TheLineIsThePlainOnes` |
| The cursor's row keeps its height in the window through `z`, `V` and a rule turned off or back on, in a thread at its end too; the key line's order on a folded row at 1440, 1100 and 760 wide; the header's count keeps its button's place and its gap before Pin, is filled while all show, and gives the title room; More's one shape and an opened message's bar; Save dimmed whenever it cannot be pressed, and off until the rule has a name, which the note beside the Name field asks for at once; slk's rule coming into the dialog moves no field, no choice and not Save; a rule's switch in all rules stands where it stood after its own press and after Undo; a channel name of 80 characters in the dialog | `tools/pagetest/foldrules.mjs` |

Rejected:

- **The list of the rules here in two groups, on and "Turned off".** It
  was built so: a rule turned off went under a heading the next time
  the list opened. With a box on every row the heading says nothing the
  box does not, and a rule changed its row between two opens.
- **The rules by name.** An order by name needs no store and no move,
  and was the reader's first word; his second was an order of his own.
  It also has no say in which rule names a message two rules match.
- **All rules in groups by where each rule reaches.** A drag across
  two groups would have to change a rule's reach or be refused, and the
  list of the rules here would show an order all rules cannot show.
  The reach is a column of the row instead, and the field still finds a
  rule by its channel.
- **A place between two neighbours' places (a fraction, or a time as
  the pinned sidebar's `place_at`).** The sidebar's place shares a
  scale with activity, which rules have none of. A hundred rules at
  most are written 1 to n in one transaction, and no place ever needs
  splitting.
- **A move that names a place in numbers.** The page's list may be
  older than slk's rules: the third place is another rule's after a
  rule was removed from a shell. Two ids say what he saw.
- **Keys of the sidebar's for a move.** The sidebar moves a row by the
  mouse only, so there were none to take. `K` and `J` are the `k` and
  `j` that move the cursor, with Shift, and Shift with an arrow is the
  same for the arrows.
- **A second drag written for the lists.** The sidebar's drag was one
  script that knew its rows; its general part is now `dragrows.js`,
  and `sidebar-drag.mjs` holds the sidebar's as before.
- **A rule held by a handle at its row's edge.** One more control a
  row, and the sidebar's rows have none.
- **A corner toast for a change made in a list.** A toast never stands
  where a layer does (toasts.js hides one whose box meets an open
  layer's), and both lists reach the corner, so the toast and its Undo
  would be hidden for as long as the list is open. The list says the
  change in its own head, where Settings said it before, and the toast
  takes the Undo when the list closes.
- **The cursor on the rule an Undo brings back.** The rule comes back in
  slk's answer, after the key. The page moves the cursor on an answer
  only with the token of the request it answers, which a part registers
  and `tools/pagetest/late.mjs` walks (`slk.late`); without one the
  cursor would move under a reader who went on. The cursor stays on its
  rule, and the rule brought back stands where it stood.
- **A letter for the count's list.** `Z` is slk's "previous channel with
  mentions". The list opens by a press on the count, from More and from
  the list of actions.
- **Matching in the page's JavaScript.** The rules would go to the page
  and be evaluated there for each row. The regular expression would be
  JavaScript's, which backtracks: a pattern can take time exponential
  in a message. The command line's count would need a second matcher in
  Go that has to agree with the page's. And the page would hold a list
  of rules to keep in step with slk's.
- **Reading the message's source text.** Slack's text of a message has
  markup in it (a mention as an id, a link as its address), which words
  the reader typed from what he sees would not match; a message written
  in blocks has its words in the blocks; and a footer in a context
  block is in no text at all. The drawn body is what he reads.
- **The rules as one value of a settings store.** A list of rules under
  one key means every change writes the whole list and the check of a
  value becomes the check of a list. A table has a row a rule, and its
  check is the rule's.
- **A removed rule kept as a row marked deleted, for the Undo.** Every
  read would have to leave such rows out, and something would have to
  purge them. The Undo saves the rule again as it was; nothing stays
  behind when there is none.
- **`t3slack fold add|list|off|on`, verbs under one command.** A
  command of the table has one class and one help; verbs would need a
  class each and a second level of help. Four rows do it with what the
  table has.
- **A remove from the shell.** See "Classes" in the section before.
- **A request of its own for the rule a message gives.** The dialog
  would ask twice as it opens, for the rule and for its count, and two
  answers could come in either order. One ask gets both, in the part
  the count comes in.
- **The count as a request's outcome.** An outcome is kept until its
  request is settled and listed with every other; a count is asked at
  each key and only the last matters. A part with the ask's number is
  what the draft's preview uses for the same.
- **The Undo in the key line.** The key line says a refusal and a word
  for 4 s and has no control in it. Every confirmation of the page is a
  toast in the corner, and the pinned sidebar's Undo is one, with `u`.
- **An Undo of any one change, out of its order.** An Undo of an older
  change while a newer one stands could put back a rule over a newer
  edit of it. slk takes back the newest change only, then the one
  before it, and drops them all at a write that is not the page's own
  next change.
- **Settings left open under the dialog.** Two panels of one rank, one
  over the other, with the keys in the upper: every rule on layers would
  need the pair. The dialog takes Settings' place and gives it back.
- **A cut of the text a pattern reads, as the bound on its cost.** A
  pattern that ends in `$`, or whose words stand past the cut, would miss
  a message without a word. A save that is refused says why.
- **An index of the rules by channel.** 100 rules for other channels cost
  1,000 rows 0.33 ms, and 0.02 ms with it, of a draw of 47 ms.
- **Drawing nothing again when the changed rule reaches neither column.**
  It would save one draw for a press on a rule for another channel, and
  need a version of the rules for each channel.
- **Reading the whole thread from Slack for the dialog's count, as a
  fold from a shell does.** The count is asked at every tick and 150 ms
  after every letter; a read of Slack for each is what the kept column
  is there to avoid. The count says "loaded" instead.
- **The Undo's number beside slk's process id, or counted from the
  time.** The page would hold and send a pair for a comparison only slk
  makes; and two slks started in one millisecond would count alike. A
  random start needs nothing of the page.

Limits: the rules' first draw of a very large thread can hold slk for
seconds. The worst the check allows (patterns of 900 steps together, all
in play at every character) took 7.8 s on a thread of 1,000 messages and
1.3 million characters (`BenchmarkFolds_DearestPattern/conversation`),
once after slk starts and once after each change of a rule; a draw after
that asks about new messages alone, of the rules that are on and of
those that are off: what a rule that is off would fold is remembered as
a match is (`Set.Would`). Before that, one rule on the text turned off
cost each draw of 1,000 messages 6.5 ms and 3.2 MB where the same rule
turned on cost 0.34 ms and 25 KB; it now costs 0.35 ms and 25 KB
(`BenchmarkFolds_RowsAgainOneTextRule`). The rules that are off have a
bound of steps of their own, so the first draw with both kinds at
their bound takes up to twice as long. The rules are the reader's own and
Slack holds no copy. slk
never makes its cache database again from Slack, so rules are gone when
that file is deleted, as the pinned threads and the settings changed on
the page are. What is open on the page is not kept: a reload folds
every matched message again. The dialog counts the messages slk holds
for the column, which in a channel is what is loaded. It takes a thread
as whole when slk holds as many replies as the first message counts: a
first message from the cache whose count is older than the thread makes
it say "in this thread" over fewer messages than Slack has, until slk
reads the thread again. After slk switches workspace, an Undo the page
still shows is refused, as it must be, but once the new workspace's
rules have reached the page the refusal reads "There is nothing to
undo: the rules have changed since.", though no rule changed: the
change was the other workspace's. The slk look
draws no toasts, so there a change is said in the key line, without
Undo. slk compiles a
workspace's rules when it first needs them and after its own writes, so
a second `slk gui` on the same cache sees another's rule after a
restart. A fold's link must be in the workspace T3Slack shows. The
count is of the link's thread alone, also for a rule that applies to a
channel or to every channel. A dry run may read the link's thread from
Slack, which writes its messages to the cache and nothing else. `--like`
takes the sender's name and "from an app" from the message and no
condition on its text. The reader's own message that the page draws
before slk has it may continue the run of a folded message above it
until slk has it. A value that starts with `-` is given as
`--text-starts=<words>`.
