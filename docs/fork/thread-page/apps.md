## Apps on the page

Apps on the page (`internal/gui/form.go`, `threadpage_forms_fork.go`,
`appshortcuts/page_fork.go`, `forms.js`):

- **An app's form opens on the page** when the app answers something
  the page did: a press of a message's button, a slash command, a
  message shortcut, a press on an app's Home. A form the terminal asked
  for stays in the terminal. The page's form is slk's own form model
  (`appshortcuts.Form`), so it holds the same fields, checks and state
  as the terminal's `.` form; the page draws the same field kinds
  (one-line and several-line text, radio buttons, a static select) and
  a form with anything else says "This form needs Slack" with Open in
  Slack (`form-open-in-slack`), as the terminal's does.
- **Which form is the page's**: a run the page asked for (a shortcut)
  by the client token its form echoes, as the terminal's run; a press or
  a slash command, whose call makes its own token, by its window: a
  form arriving within 10 s of the page's last ask whose token was made
  from 1 s before the ask to 2 s after it (`pageFormTokenLag`: the
  call goes out as the ask's command runs), or that carries none, and
  that no one else claimed (`pageFormAsked`, taken where the terminal
  would have toasted that it cannot show it). The Slack app makes the
  same kind of token, so a form opened there in those 3 s could still
  open on the page, if Slack sends its view_opened to slk too, which
  was not checked; passing the press's own token from the Slack call
  back to the page would close that, at a few lines in upstream files.
- **One state, two views**: slk holds the form; the page holds what is
  typed in it until Submit, across every update of the form part, in
  the page's memory only: nothing typed in a form goes to the browser's
  storage, and a reload starts the form empty (a half-written form is
  lost; that is the price of keeping answers out of the browser). Submit (`form-submit`) names the team,
  the view and the Gen the page drew it at, and carries every field as
  shown. slk refuses a form no longer open or replaced, a Gen that moved
  (the app updated it since the page drew it, so values for fields the
  page did not show are never sent), a field set that differs from the
  form's or a choice the form does not offer, and a form being sent.
  Then the terminal form's own checks run (`ctrl+s`), and slk submits
  the form's state through the same `views.submit` as the terminal
  (`TestPageFormSubmitMatchesCtrlSInTheTerminal`). The app's errors
  show under their fields, and the outcome says "The app did not take
  the form. Look under its fields." only then; words for a field the
  form does not hold show under the form ("Look under the form."). A
  refusal that names no field is Slack's: its code shows under the
  form, as in the terminal's, and the outcome is "Slack did not take
  the form (code)."
  (`TestPageFormSubmit_TheSentenceSaysWhereTheRefusalShows`). The form
  closes when Slack took it. Cancel
  and Esc close it in Slack too (`form-close`, `views.close`), as Esc in
  the terminal.
- **Only Submit submits**: a click on it, or Enter or Space on it. Enter
  in a one-line field does nothing, as in the terminal's form; in a box
  of several lines it is a new line. The panel is a layer over
  everything: Tab stays in it, and a key while the keyboard is outside
  it goes back to where it was in the form. While a button of the form
  has the cursor the key line names what Enter does there, first ("↵
  Send report", "↵ Open in Slack"), as a question's line does; on
  Cancel, where Enter and Esc do the same, it says so once ("Tab Next
  field, ↵ Esc Cancel"). Before, the line read "Tab Next field, Esc
  Cancel" on Submit too, and nothing said Enter sent the form there.
- **Message shortcuts** (`shortcut-list`, `shortcut-run`,
  `threadpage_shortcuts_fork.go`, `shortcuts.js`): `.` on a message, or
  Message shortcuts in its More menu, opens a panel listing the
  workspace's message shortcuts with their apps, from the list the
  terminal's `.` loads once per workspace (whichever asks first loads
  it). A pick names the shortcut by app and action id; slk finds it in
  that list and runs it through `.`'s call (`apps.actions.run`, a fresh
  client token, the 10 s wait), so the form it opens is claimed by its
  token and opens on the page
  (`TestPageShortcutRunMatchesTheDotKey`). The panel says "Waiting for
  <app>…" until then, and a failure or a run with no form says what the
  terminal's toast says. Esc closes the panel; a form that comes after
  still opens, as in Slack.
- **An app's Home** (`apphome-tab`, `apphome-press`,
  `threadpage_apphome_fork.go`, `apphome/page_fork.go`,
  `views-apphome.js`): while slk shows an app DM's Home tab, the page
  shows it in the channel column as a view (a `pageViews` row), its
  blocks drawn as a message's, each button or select a row `j` and `k`
  move between, with the Home and Messages tabs under the header (over
  the DM's messages, the `apptabs` part). A tab click, or `m` with the
  keyboard in the channel column, is slk's `m` (`showHomeTab`,
  `showMessagesTab`), refused while the terminal is busy or its Home
  question is open; there `m` sets no mark, as in slk. A press names the Home's view id and
  the control's block and action ids; `Model.PageIntent` finds that
  stop by its exact ids and builds Enter's intent on it without moving
  the terminal's focus, and slk sends it through `appHomeClickCmd`
  (`TestPageAppHomePressMatchesEnterInTheTerminal`). A button with a
  confirm asks under its row in the app's words, and slk refuses one
  the page did not ask. A select's arrows move its choice on the page
  and Enter sends it; the same choice again sends nothing, as in the
  terminal. A link button opens through `openAppHomeLink`, as Enter.
  A form the app opens in answer opens on the page (`homeClick.page`,
  the one hook in `openHomeModal`). A rich text list in a Home is
  spaced as in a message: the list rules of `page.css` name the Home's
  block beside the message's body, so there is one set, and
  `home-lists.mjs` measures the same list in both
  (`fixture/home-lists`).
- **Cost**: the form and shortcuts parts render only when their counters
  move; nothing loads before a page asks. The Home renders when the
  Home model's version moves, while slk shows it. A cursor move with a
  page reading costs 0.77 µs on the thread and 0.85 µs on the channel,
  against 0.75 and 0.84 µs before these feeders
  (`BenchmarkThreadPageCursorMove`, `BenchmarkChannelPageCursorMove`).

Rejected for apps:

- **The press's "answer it there" note**: the form now opens on the
  page.
- **Matching a press's form by its client token**: `blocks.actions`
  and `chat.command` make their own token, which the page never sees;
  passing the page's token through would change upstream's calls.
- **The Home's `o` and `O`** (press, then open the link the app's
  redraw adds): the page has no second link-opening path to wait on;
  Enter on a link button opens its link.
- **Matching a Home control by its action id alone**, as the terminal's
  focus does across a redraw with new block ids: the page then refuses,
  and shows the redraw.
- **Sending each keystroke to slk's form**: the terminal's form and the
  page's would fight over one cursor, and a key lost in flight would
  lose text. The page sends the values once, at Submit, against the
  Gen it drew.
