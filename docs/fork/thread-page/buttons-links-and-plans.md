## Buttons, links and plans on the page

Buttons, links and plans on the page (`internal/gui/press.go`,
`links.go`, `threadpage_press_fork.go`, `threadpage_links_fork.go`,
`press.js`, `links.js`, `plans.js`):

- **The buttons slk's terminal presses are buttons on the page**, and
  no others: an app's Block Kit buttons in the message's own actions
  blocks, and the legacy buttons of a message only the user can see.
  `gui.Buttons` mirrors `messages.ButtonActions`, which the renderer
  cannot import; `TestPageButtonsMatchTheTerminal` renders a set of
  messages and checks the page draws the terminal's buttons in its
  order, by its ids, with its confirmation words (`gui.ConfirmWords`
  mirrors `actionConfirmChoice`'s defaults). A menu, a section's button
  and a button in an attachment's card stay labels.
- **A press is an action naming the button as drawn**: the message, the
  button's place among the message's buttons, its block and action ids
  (a legacy button: no block, its id or else its name), and a digest of
  the message's buttons (`gui.ButtonsDrawn`). `pagePress` refuses unless
  all of them match a button slk holds for the message at that moment,
  so a press on a message the app edited since is refused, as the
  terminal closes its dialog when the buttons change. It then runs
  `buttonAction`, the step a click in the terminal runs
  (`pressButtonAt`), so Slack gets the same `blocks.actions` or
  `chat.attachmentAction` call and slk's terminal toasts as for a click
  (`TestPagePressMatchesAClickInTheTerminal`).
- **A confirmation is the page's own**: the design's notice under the
  buttons, with Slack's title, text and button words, the OK on Enter
  and the dismiss on Esc. The page's script sets `confirmed` on the
  press once the question was answered, and slk refuses a press of a
  button that asks first unless the request says so, so a script that
  skips the question gets nothing pressed. Nothing proves a person saw
  the question: `confirmed` is a flag in the request, and whoever can
  send the page's requests can set it. A delete carries no such flag:
  the page asks first (above), and slk deletes on any delete it is
  sent. slk never opens its dialog for a press from the page.
- **Where a press stands**: the button says "Sending" from the press's
  own event (before slk has heard of it) until slk has said Slack took
  the press and the app has answered by drawing the message again since
  he pressed (`slk.keyed` puts another element in its place, or it is
  gone), in either order. Before slk's word, a message drawn again ends
  nothing: the press stays on its way, with the word on its button
  where one with the same ids is drawn and on none where the buttons
  went, so slk's refusal or failure is still said under the message
  (the buttons going 30 ms after his Enter, then slk refusing the press
  for its old buttons, said nothing before). slk's `done` alone does
  not end it: Slack takes a
  press in a few hundred ms and the app's change of the message comes a
  second or so later, and for that second the button looked as if
  nothing had been pressed. What `done` ends is the wait on a second
  press: until slk says Slack took the first, the button takes none
  (`aria-disabled`); after that it keeps the word and the muted look and
  takes a press, as Slack's app does and as the page did (a new press of
  the message is the one the app answers next, and the older word goes
  with it). That holds for the pressed button and for its siblings, each
  a row of `button-answer.mjs`, so a change is a decision; whether the
  pressed button itself should take a second press while it says
  Sending is left to the branch that makes the page's one pending sign.
  A failure or refusal ends it with its reason under the message,
  whatever was drawn again meanwhile. With no change of the message 10 s after the press
  (`answerWithin`, the time slk takes a form as the answer to a press,
  `pageFormWithin`), the word comes off: silently once Slack took the
  press (the app answered some other way, or not at all, and Slack's own
  app says nothing either; a line under every such press would shift
  the messages under it), with a line under the message when slk said
  nothing at all, and not while slk still waits for Slack, which slk
  settles itself. An app that answers with a form opens it on the page
  (Apps on the page, below). `press.js` reads the outcomes part on
  every batch instead of `slk.track`. Not built: keeping every button
  of the message from a second press until the app's answer. Slack's
  app takes that press once it took the first, and an app that changes
  nothing on its message would keep its buttons back for the whole
  10 s.
- **The app's answer to his own press leaves his keys on the message
  he pressed in** (W9, `pressAnswered`, under "The reader's choice
  names slk's place counter" above).
- **`b`** puts the keyboard on the selected message's buttons: Tab or
  the arrows move between them, Enter presses, Esc leaves, and any
  other key leaves them and does what it does.
- **A button that is a link** opens like a link on the page (below),
  after its confirmation; slk refuses a press of one. A link button
  whose target the page would not draw as a link stays a label.
- **Links to Slack.** A plain click on a link to a conversation or a
  message (`slackurl.ParseChannel`, `slackurl.Parse`) on one of the
  active workspace's subdomains, which the `links` part names, is an
  `open-link` action; slk hands `reduceLinks` the same `OpenLinkMsg` a
  click in the terminal sends (`openPressedLink`), in the step that
  checks the terminal is not busy, which moves slk there, or opens the
  browser for a conversation slk does not know, and the page follows
  slk. slk's focus stays where it was, as for the page's other opens:
  the move is `threadPage.linkNav` while it lands, and the conversation
  switch it sends carries `KeepFocus`; only a focus in a thread the
  move closed goes to the messages pane. Any other link, and a click
  with a modifier, opens in a new tab as before.
- **Long cards and plans fold on the page as in the terminal**
  (`plans.js`): a plan starts folded to its title with a chevron, and a
  card whose text runs to 6 lines or more (images not counted) shows its
  first 3, up to its first image, with a fold row under it ("4 more
  lines · z to expand", the chevron before it). The chevron is one mark
  for every fold of the page, drawn by one rule at the head of
  `plans.css`: the sidebar group's stroke chevron at 14 px, in the
  colour of the words beside it at 70%, full under the pointer, pointing
  right when shut and down when open. `z` on the selected message, a click on a
  plan's title or on a fold row opens or folds every card and plan of
  that message at once, and the click selects the message, as the
  terminal's z and its clicks do. The two numbers are blockkit's
  (`PageCardFold`; `TestPageCardFoldIsTheTerminals` holds the script to
  them). The page counts lines as its own column wraps them, so a card
  can fold on the page and not in a narrow terminal, or the other way.
  The fold is the page's own and starts folded on every page load; slk
  is told nothing.
- **A container block is a titled group in a frame, and one that folds
  opens in place** (`container.go`, `plans.js`, `plans.css`). Go draws
  the header (the icon at 32 px, the title, the subtitle under it), a
  line under it where the app asked for the divider, and what the
  container holds through `r.blocks`, so a link, a mention and a button
  inside it are the ones outside it (a button keeps its own block and
  action ids and its place among the message's buttons: `Buttons` reads
  `blocks.All`). The classes are the renderer's words, never the
  block's. Width is Slack's: 320, 480 and 640 px for narrow, standard
  and wide, the message's for full, and never wider than the message.
  A container that folds carries the page's fold chevron after its
  title, and its header shades under the pointer. Its frame is the
  stronger line inside the selected message, whose tint is near the
  quiet line in the light theme.
  What a shut one holds is in the page and hidden, so the fold needs
  nothing from slk and shows in the press's own frame. A click on the
  header turns that container alone, as in Slack; `z` on the selected
  message opens every fold when any is shut and shuts them all
  otherwise, as the terminal's does, and the key line says which
  (`z Expand`, `z Collapse`). What he chose is kept by the message's
  element id and the container's place among those that fold
  (`turned`), and goes back on the message each time slk draws it
  again, so a reaction arriving shuts nothing he opened; a container he
  never turned shows as the app asked. A fold opens downward: the
  header pressed, or the message `z` is on, stays where it stood in the
  window (`held`), in a stream at its newest message too, where the
  page would otherwise stay at the end and carry the header up, and on
  a message that reaches past the stream's edge, which the click's
  selection would otherwise scroll into view under the pointer. `z`
  that shuts a container whose header he had scrolled wholly past brings
  the message back into view; with the header in view it moves nothing,
  so `z` and `z` again leave a stream at its end where it was. Only a message's own container folds
  (`r.marking`): one in an app's Home or in a legacy attachment's card
  is drawn open, as in the terminal. `b`, Tab and the arrows skip a
  button inside a shut container, which is not on the page to go to. A
  link or a mention in a header takes its own click and turns no fold. `containers.mjs` holds
  all of it on `fixture/containers`.

Rejected for containers:

- **The block's id as the fold's name.** Slack has an app give a block
  a new `block_id` at each update of its message, so a fold he opened
  in a report still being written would shut at every update. The
  container's place among the message's containers survives that.
- **`<details>` for the fold.** The browser would open it with no
  script, but slk draws a changed message again whole, shut as the app
  asked: the open state has to be kept outside the element and put back
  either way, and the click would also need the same care with the
  scroll.
- **z turning only the container the keyboard is on.** The keyboard is
  on a message, not on a part of one; the page's and the terminal's
  folds already turn by message, and the pointer is there for one
  container.
- **Leaving the scroll to the page's place keeper.** At the stream's
  end it keeps the end, so an opened container pushed its own header
  up and out of view under the pointer.

Rejected for buttons and links:

- **`pressButtonAt` itself.** For a button that asks first it opens
  slk's dialog in the terminal; the page asks on its own and runs the
  step after the dialog.
- **The page deciding alone which links slk opens.** It cannot tell
  whether slk knows the conversation; slk decides, and for one it does
  not know it opens the browser as from the terminal.
