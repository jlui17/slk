## Limits of the page, and what was rejected for it

Rejected for the page itself:

- **A native app**: Santa SIGKILLs locally built binaries.
- **Herdr.app**: Santa blocks it, and it has no web pane.
- **Slack's web client in terminal-browser**: it works, but slk cannot
  see which thread it shows, so the tab title and agent row would drift
  from it.
- **A separate GUI program**: a second websocket per workspace, and the
  integrations would have to move out of the thread panel they start
  from.
- **terminal-browser's patched presenter mode**: it lags and glitches
  under herdr 0.9.5.
- **A full-window browser pane**: it passes herdr's 30 MiB image cap and
  the middle of the pane goes dark. The split keeps the pane at about
  half the window.

Limits:

- **Reading counts only after input.** A page left on screen with no
  key, click or mouse for a minute stops counting, and a look starts
  only at the reader's first input after `w`; what arrived meanwhile is
  marked at that input. A message arriving where slk's terminal layout does not
  draw it (full screen, stacked panes) is not marked even when the page
  shows it.
- **"new replies" has no count**, and the last-reply time shows only
  for threads in the Threads view (once it has loaded) and the open
  thread: slk keeps no more than that.
- **The page's selection is its own**: Enter opens the thread of the
  page's selected message, not of slk's cursor.
- **Jump and search differ from the terminal in small ways.** Jump's
  field takes a space, which the terminal's finder cannot type. A
  search result's line says "in a thread" for a reply but gives no
  reply count, because slk's results carry none. Each matched word is
  marked on its own, as slk's highlighter marks it, rather than the
  whole phrase.
- **No "threads you follow" column** beside the Threads view on a wide
  page, and no slk's terminal search results in the channel column: the
  column says slk shows them.
- **A draft being deleted is greyed** only until the view draws again;
  the row stays until slk drops it.
- **Slack's "Save for later" is not on the page**, nor in slk: the
  page's save is slk's `S`, a Markdown file.
- **A group's size is counted from its name**, which slk writes as the
  others' names joined with ", " (`slackfmt.FormatMPDMName`); a name with
  ", " in it counts one too many.
- **Do not disturb ending** shows at the sidebar's next change, as in the
  terminal, which draws it from its own cache.
- **The list's fold lasts until a reload.**
- **An echo that never comes leaves "Deleting"** on the message until
  the page reloads. The terminal then shows the message too.
- **A deleted first message** is told on the page only for the thread;
  in the channel the message goes as any delete does.
- **The emoji picker** shows 400 emoji at most for a search, with no
  categories and no skin-tone choice; who reacted is in the More menu
  (`L`). It opens under its message and scrolls the messages to show
  itself; it never opens above.
- **Not on the page**: a menu and a Block Kit button on an ephemeral
  (slk's terminal does not press one either).
- **A link to a Slack profile in message text opens in a new tab**;
  the terminal shows its card. A mention and an author's name open the
  page's card. A usergroup mention opens nothing.
- **Ctrl+N is the browser's on Linux and Windows Chrome** (a new
  window); there the list header's pencil opens New message.
- **Files: a failed batch is kept whole.** When Slack refuses a
  batch part-way, every file stays in the box, as in the terminal, so a
  second send uploads again the ones that went. A box takes 10 files at
  most, the Slack app's limit; the terminal's box has none.
- **slk's mode stays as it is** when the page sends files; the
  terminal's Enter with files leaves insert mode.
- **Forward sends no note.** slk's forward sends an empty `text`, the
  recorded `chat.shareMessage` call has none to copy, and nothing shows
  which field Slack would take one in, so the page offers none.
- **The pins view reads its lists when it opens**, and `r` reads a
  failed one again; a pin made while it is open shows at the next open.
- **A match slk's own `n` or `N` moves to** shows in the bar, but the
  page selects only the matches its own search and steps land on.
- **Ctrl+H, Ctrl+L, Ctrl+A, Ctrl+] and the box's Ctrl+R were checked in
  headless Chrome only.** Whether terminal-browser hands those keys to
  the page, and whether its Chrome reloads on Ctrl+R before the page
  can keep it, was not measured.
- **A toast slk says more than 10 s after the page's action** (a slow
  answer from Slack) stays in the terminal (`pageCauseLasts`).
- **A workspace switch can land on a busy terminal.** The page's switch
  is refused while the terminal is busy, but that is checked when the
  page asks: cmd/slk's `router.Set` has switched before slk's reducer
  sees the answer, so the reducer cannot hold it back. Text started in
  the terminal in that moment goes to its conversation's draft, and the
  switch leaves insert mode and cancels an edit or a prompt, as the
  terminal's own switch does. A join from Jump or a mention that lands
  while the terminal is busy joins but does not switch: the channel
  joins the sidebar, and the page says slk did not open it.
- **A `#channel` mention outside the columns does nothing**: in the
  page's search results and slk's views it is drawn as in a message.
- **A link to a workspace slk is not signed in to** goes where slk's
  Open Slack link dialog sends it: slk's browser opener.
- **The lists differ from the design spec**: emoji come as slk's list
  (five rows, ↑ and ↓), not a grid; mentions show slk's seven rows, not
  six; no presence shapes beside people.
- **A command Slack answers with an app's form** opens it on the page,
  as a button's form does.
- **The "Also send to" tick is the page's own**, kept per thread until
  a reload; slk's box has its own.
- **slk keeps where the last 16 boxes' page writes stand.** A page that
  comes back to a box past that has its next write there not applied
  once, and writes it again; nothing typed is lost.
- **A send and a new letter in one write gap bring the old text
  back.** If slk's box sends and types again within about 300 ms while
  a page edit in the middle of the sent text is on its way, the box is
  not empty, so the merge keeps both texts: `ship it` sent, then `x`
  typed, against the page's `ship that`, leaves `x` with `ship that`
  under it (pinned in `TestMergeText`). Nothing is sent.
- **A failed reply is not kept as a message.** slk removes the
  placeholder of a post Slack refused, so the page puts the text back
  in the box with the reason, where the design spec shows a "Not sent"
  message with Try again, Edit and Discard.
- **A shell with a suspended or background job looks bare.**
  `pane.process_info` lists only the foreground process group, and
  measured in herdr a shell holding a `^Z`-suspended `sleep` and a
  `sleep &` reported only the shell, the same as an idle one. If the
  user does that in the page's pane after quitting the browser, `w` or
  a quit closes the pane and its jobs.
- **After a herdr restart** the browser pane comes back as a bare shell;
  slk does not reopen it, or follow it when it moves. A crash leaves it
  open.
- **The page lives as long as its slk.** A new slk has a new port and
  token, so its `w` opens a new pane.
- **OrbStack or a native slk only.** Other docker hosts give the Mac no
  name for the container.
- Legacy attachment bars are one neutral colour.
- **Quotes differ from the terminal's.** The page draws them as Slack
  does: one level, with the rest of the line as text (`>> nested`
  quotes `> nested`, and `> > nested` quotes `> nested` too), `>quoted`
  with no space as a quote, and `>>>` quoting the rest of the message.
  The terminal quotes only `> ` with a space, nests `> > nested`, and
  draws `>quoted`, `>> nested` and `>>>` as text.
- **Day dividers are worded as Slack words them**: "Today",
  "Yesterday", then "Thursday, November 19th", with the year only for
  another year. The terminal writes its own form: a weekday alone
  within the week, then "Thursday, November 19, 2026".
- **A `context_actions` block draws nothing on the page**, where the
  terminal draws `[unsupported block: context_actions]`: it holds only
  feedback controls, which the page cannot press. Every
  other block the page cannot draw keeps its "open in Slack" line.
