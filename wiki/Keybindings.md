# Keybindings

| Key | Mode | Action |
|---|---|---|
| `j` / `k` | Normal | Move down/up in channel list or messages |
| `h` / `l` | Normal | Switch focus between panels; `h` from the sidebar focuses the workspace rail |
| `Tab` / `Shift+Tab` | Normal | Cycle focus |
| `Enter` | Normal (sidebar) | Open the selected channel, the Threads view, the Drafts view, or the Activity view (focus moves to the messages pane; `[sidebar] enter_keeps_focus = true` keeps it in the sidebar), or toggle a section header |
| `j` / `k`, `Enter` | Normal (workspace rail) | Move the rail cursor; switch to that workspace |
| `Space` | Normal (sidebar) | Toggle the selected section header (collapse/expand) |
| `Enter` | Normal (message) | Open thread |
| `i` | Normal | Enter insert mode |
| `Esc` | Insert / Command | Return to normal mode |
| `:` | Normal | Command prompt (`:ws`, `:marks`, `:sp`, … — see [[Commands]]) |
| `?` / `:help` | Normal | Show every keybinding and `:` command; `/` filters the list |
| `:version` | Normal | Show the running build's version and commit (`slk --version` also prints the build date) |
| `Tab` / `Shift+Tab` | Command | Complete the command name; press again to cycle through the matches, which the status bar lists beside the prompt |
| `Enter` | Insert | Send message (`[compose] stay_in_insert_after_send = true` keeps insert mode for the next one, except after sending an attachment, which returns to normal mode while it uploads) |
| `Ctrl+P`, `Ctrl+N`, `Ctrl+A`, … | Insert (empty composer) | With `[compose] stay_in_insert_after_send` on and no text, no attachment and no edit in progress, the app's Ctrl shortcuts leave insert mode and act as in normal mode; otherwise they edit the text as before. `Ctrl+W`, `Ctrl+H` and `Ctrl+K` always edit the text, so repeating them to delete never changes mode |
| `Shift+Enter` | Insert | Newline |
| `Ctrl+V` | Insert | Smart paste — image / file path / text (use `Ctrl+V`, not the terminal's `Ctrl+Shift+V`) |
| `Ctrl+U` | Insert | Delete to start of line (what kitty sends for `Cmd+Backspace`) |
| `Ctrl+E` | Insert | Move to end of line (what kitty sends for `Cmd+Right`) |
| `Ctrl+X` | Insert | Edit the draft in `$VISUAL` / `$EDITOR` (or `compose.editor`) |
| `Ctrl+X` | Normal | Show the currently selected message in `$VISUAL` / `$EDITOR` (or `compose.editor`), as the text it was sent with (`*bold*`, `- ` list items) |
| `Ctrl+O` | Insert (thread) | Toggle "also send to channel" for the next thread reply |
| `Ctrl+R` | Insert | Show / hide the draft preview: the draft as it will look once sent, above the box. Sending or leaving the box with `Esc` closes it |
| `Alt+Enter` | Insert (thread) | Send thread reply and broadcast to channel (one-shot) |
| `Ctrl+U` / `Ctrl+D` | Normal | Half-page up / down |
| `Up` | Insert | Previous line; on the first line, jump to start of message |
| `Down` | Insert | Next line; on the last line, jump to end of message |
| `gg` / `G` | Normal | Jump to top / bottom |
| `/` | Normal | Search in channel (vim-style; searches cached history of the current channel) |
| `/` | Normal (sidebar) | Filter the channel list by name as you type (case- and accent-insensitive); `Up`/`Down` or `Ctrl+p`/`Ctrl+n` move through the matches, `Enter` opens the highlighted one, `Esc` clears the filter |
| `n` / `N` | Normal | Next / previous search match (wraps) |
| `a` / `A` | Normal | Jump to next / previous unread channel (wraps) |
| `Z` | Normal | Jump to the previous channel with a mention badge: @-mentions and unread DMs (wraps). Jumping to the next one has no key, since `z` folds cards (below) |
| `Ctrl+h` / `Ctrl+l` | Normal | Navigate back / forward through visited channels, returning to the message you were reading when you left (`Ctrl+k` also works) |
| `Esc` | Normal (search active) | Clear active search |
| `m{a-z}` | Normal (message) | Set a session mark on the selected message — lost when slk exits |
| `m{A-Z}` | Normal (message) | Set a persistent mark — survives a restart |
| `m{letter}` | Normal (sidebar) | Mark the highlighted conversation (channel or DM) — jumping to it opens the conversation at its latest message |
| `'{letter}` / `` `{letter} `` | Normal | Jump to a mark: opens the channel, loads history if needed, opens the thread and selects the reply; a conversation mark opens at the latest message |
| `''` / ` `` ` | Normal | Back-jump to where you jumped from; press again to return |
| `p` / `B` | Normal | Open the conversation's pins and bookmarks in one dialog (`:pins` / `:bookmarks` too): `Enter` jumps to a pinned message (a thread reply opens its thread) or opens a bookmark's link, in slk when it points at this workspace |
| `:marks` | Normal | List every mark in the workspace with its channel and message preview |
| `:delmarks abc` | Normal | Delete marks by letter (`:delmarks a b c` works too) |
| `Backspace` | Marks overlay | Delete the selected mark |
| `Ctrl+f` | Any | Search workspace (Slack server-side; supports modifiers like `from:@user`, `in:#channel`, `before:YYYY-MM-DD`) |
| `Ctrl+b` | Any | Toggle sidebar |
| `Ctrl+g` | Normal | Toggle the workspace rail (with it hidden, the status bar shows the active workspace's initials) |
| `Ctrl+]` | Any | Close the thread panel (it never opens one: `Enter` on a message does) |
| `t` | Normal (thread open) | Zoom the thread over the whole message area (press again to restore) |
| `f` | Normal | Toggle fullscreen for the focused pane (channel list, messages or thread); while fullscreen, moving focus (`Tab`, `h`/`l`, `Enter`) shows the newly focused pane fullscreen, and closing a fullscreen thread yourself (`Esc`, `q`, `Ctrl+]`) returns to the panes. With the thread zoomed (`t`) as well, the thread fills the terminal |
| `Enter` | Normal (drafts) | Open the highlighted draft's channel or thread, with the draft in the composer |
| `d` | Normal (drafts) | Delete the highlighted draft (asks first) |
| `:drafts` | Normal | Open the same drafts list as a dialog |
| `Ctrl+a` | Normal | Toggle the Activity view (mentions, thread replies, reactions, DMs) |
| `:activity` | Normal | Open the Activity view |
| `u` | Normal (activity) | Toggle the Activity view's unread-only filter |
| `U` | Normal (activity) | Toggle the selected Activity item read/unread |
| `Ctrl+t` / `Ctrl+p` | Normal | Fuzzy channel finder |
| `P` | Normal | Open a pasted Slack message link: a one-line dialog. Paste with the terminal or `Ctrl+V`; Enter opens an archive permalink (including `?thread_ts=` and an Enterprise Grid alias), Esc cancels |
| `:ws` | Normal | Workspace picker (`[general] workspace_picker_vim_keys = true` opens it with `j`/`k` to move and `/` to filter) |
| `Ctrl+w s` / `:sp` | Normal | Split the focused window into two, one above the other |
| `Ctrl+w v` / `:vsp` | Normal | Split the focused window into two, side by side |
| `Ctrl+w h/j/k/l` | Normal | Focus the window in that direction |
| `Ctrl+w w` | Normal | Cycle through windows |
| `Ctrl+w q` / `:q` | Normal | Close the focused window (not the last one) |
| `Ctrl+w o` / `:only` (`:on`) | Normal | Close every other window |
| `1`–`9` | Normal | Jump to workspace N |
| `r` | Normal (message) | Open reaction picker (`↑`/`↓` or `Ctrl+n`/`Ctrl+p` to move) |
| `R` | Normal (message) | Quick-toggle existing reactions |
| `E` | Normal (message) | Edit your own message |
| `D` | Normal (message) | Delete your own message (with confirmation) |
| `x` | Normal (message) | Remove a link preview from your own message (with confirmation; a choice of previews when there are several) |
| `U` | Normal (message) | Mark selected message and everything newer as unread |
| `S` | Normal (thread) | Save thread to markdown file (`~/.local/share/slk/exports/` or `$XDG_DATA_HOME/slk/exports/`) |
| `y` | Normal (message) | Copy message text |
| `Y` / `C` | Normal (message) | Copy message permalink |
| `c` | Normal (message) | Copy a fenced code block or a link from the message. A block copies as the code only, without the fence or language tag; a link copies as the URL only, without its label. Several blocks or links open a picker that lists them in message order, the links of a table and of the other blocks below the body after those of the body; a link inside a block is not listed on its own. Clicking the `copy` label on a block's top border copies that block |
| `o` | Normal (message) | Open link in message (Slack permalinks for the active workspace navigate in-app; other links open in the browser; multiple links open a picker). The links of a table and of the other blocks below the body are offered after those of the body, then the links of cards (an attachment's pretext, title, text, fields and blocks, and a shared message's permalink). A picker row starts with the list item or the table row its link sits in, as `<item or first cell> · <link text>`: `7. @dana` for a linked message in the seventh item of a list, with names shown as in the message |
| `O` | Normal (message) | Open a Slack permalink from the message in a new herdr tab running a second slk; only slk-openable links are offered. With several, a picker opens: `Enter` opens the cursor row in a focused tab, or `Space` marks rows (`a` marks or clears the rows shown) and `Enter` opens every marked link in its own background tab, in list order (requires running inside herdr; otherwise behaves exactly like `o`) |
| `Alt+o` | Normal (message) | As `O`, but the second slk opens in a new herdr pane split to the right of slk's, in the same tab: `Enter` opens the cursor row in a focused pane, and every marked link opens in its own pane without moving focus off slk (requires running inside herdr; otherwise behaves exactly like `o`) |
| `W` | Normal | Show slk as its own web page in a new herdr pane split to the right of slk's, in proportional type and focused: slk's sidebar, the conversation of the focused messages pane, and the thread open in the thread pane. The page follows slk: a new message or reply, an edit, a delete or a reaction shows on it, and opening another conversation or thread switches it. A second `W` focuses that pane again, or reopens the page if its browser was quit; quitting slk closes the pane unless something else now runs in it. The pane runs `[herdr] browser_command` (default `terminal-browser open`). Outside herdr, a toast says why |
| `w` | Normal | Open slk's web page (the page `W` shows) in your own browser, at the same address and token, through the opener links use. Needs no herdr; each `w` opens one more tab. Alt+W and the close on quit work only for `W`'s pane |
| (layout) | Web page | With no thread open the conversation shows alone; with one, the thread sits beside it on a page 1280px wide or more and takes its place on a narrower one. Closing or opening a thread on the page closes or opens it in slk. When slk shows Threads, Activity or Drafts, the page shows that view row for row (Enter or a click opens a row; in Activity `U` marks read or unread and `u` shows unread only; in Drafts `d` asks, then deletes). An app's Home shows too: `j` / `k` move between its buttons and selects, Enter or a click presses (a button that asks first asks under its row), and `m` or its tabs switch between Home and Messages, as `m` does in slk. slk's search results get one line saying so |
| (list) | Web page | Threads, Drafts and Activity with the sidebar's counts, then slk's sidebar for the workspace slk shows: its sections and order, unread in bold with a dot, mention counts, presence, muted in grey, the open conversation marked. A click or Enter opens a row in slk as Enter in slk's sidebar does. A click on a section's name, or Enter or Space on it, folds it on the page only |
| `Ctrl+B` | Web page | Hide or show the list; in T3Slack's thread view, close or open the pinned sidebar (it opens at its default width) |
| `Ctrl+,` / `Ctrl+.`, `Ctrl+<` / `Ctrl+>`, `Ctrl+=` | T3Slack | Move the pinned sidebar's edge 32 px left / right (narrowest, then closed; a closed sidebar opens at its default width); move the Claude Code panel's edge 32 px left / right; both back to their default widths. Each edge also drags with the mouse, and a double click on it gives its default width back. The widths are kept for the next page |
| `,` | Web page | Settings, also the Settings row at the foot of T3Slack's pinned sidebar: one sheet of every setting slk has for the page, each a default until you change it. Its first row is the theme picker, a small picture of each theme: Built-in (System, Light, Dark and T3 Code's five), then Custom, the T3 Code theme files in slk's `page-themes` folder (their colours, and a picture their `css` hangs on the thread's reply box). `j` / `k` move (`h` / `l` too among the themes, `g g` and `G` to the ends), Enter, Space or a click chooses the theme or gives a row its next value at once, `r` resets a changed row to its default, `a` adds a theme from a `.json` file, `D` removes a custom theme after asking, Esc closes. A change is kept in slk's cache, so it holds for every page and every slk on it |
| `Ctrl+E` | Web page | Switch the page's look between T3Slack (the default) and slk's own; the same setting as Look in Settings, kept for the next page |
| (Inbox) | Web page | The list's first row opens the Inbox in place of the conversation: what waits for you (mentions, direct messages, agents that wait or finished), agents working, the rest that is new, and where you wrote today. `j` / `k`, `g g`, `G` move, Enter or a click opens the row in slk, `e` marks the selected row that waits done (only while it is on screen), Esc goes back; `a` / `A` open the next / previous unread conversation, as everywhere |
| `Ctrl+P` | Web page | Jump, the page's own channel finder in the order slk's `Ctrl+T` gives (also "Jump to…" at the top of the list, and `Ctrl+T` where the browser passes it): typing filters, the arrows or `Ctrl+N` / `Ctrl+P` move, Enter or a click opens the conversation in slk (joining a channel you are not in), Esc closes |
| `Ctrl+F` | Web page | Search messages as slk's `Ctrl+F` does, once per Enter, in place of the conversation: the arrows move, Enter or a click goes to the message in slk, Esc goes back. `Tab` in its field switches between all of Slack and the conversation |
| `/`, `n` / `N`, `Esc` | Web page | `/` in the list filters it by name as you type, as `/` in slk's sidebar; `/` with the keyboard in the conversation searches it, as `/` in slk's messages pane (in the thread it does nothing, as in slk). A bar under the header names the search and the match; `n` / `N` step to the older / newer match, wrapping, and `Esc` ends the search |
| `Ctrl+N`, `Ctrl+S` | Web page | New message: pick people, then open the direct message in slk; your status and presence: slk's `Ctrl+S` menu over the list (a click on the list's footer too; `Ctrl+S` works in a message box as well, unlike Insert mode, which takes it only with `stay_in_insert_after_send` on and an empty composer; and the cursor goes back to the box when the menu closes) |
| `Alt+W` | Web page | Show slk's terminal full size in herdr, over every layer and in every field |
| `p` / `B` | Web page | The conversation's pins and bookmarks in place of the conversation, as `p` / `B` open slk's dialog: `j` / `k` move, `Tab` switches list, Enter or `o` opens, `/` filters, `r` reads a failed list again, Esc or `q` closes |
| `m`, `'` / `` ` ``, `''` | Web page | Mark the selected message, or the list's conversation, with the letter typed next (the wait ends, marking nothing, if that message or conversation stops being selected or leaves the screen first); jump to a mark (the marks list, then a letter, where Backspace deletes); go back to where the last jump left |
| `h` / `l`, ← / → | Web page | Move the keyboard between the list, the conversation and the thread, as slk's `h` / `l` move between panes |
| `j` / `k`, `g g`, `G` | Web page | Move the page's own selected message (apart from slk's cursor), go to the first, the newest; a click selects. In the list they move its row |
| `a` / `A`, `Z` | Web page | Open the next / previous unread conversation, or the previous one with a mention, as the key does in slk |
| `Ctrl+H` / `Ctrl+L`, `Ctrl+A` | Web page | Go back / forward through the conversations slk visited; open or leave Activity |
| `P` | Web page | Open Jump for a pasted Slack message link; Enter opens it |
| `T` | T3Slack (pinned sidebar) | Thread groups. On a pinned thread: its group menu (the workspace's groups, New group…, Remove from group; also Add to group… in the row's ⋯). On a group's header: Rename…, Icon…, Ungroup… (asks first, `y` / `n`). Enter or a click on a header folds the group; a folded group shows the open thread's row and its loudest member's state. In the name field every key types; Enter saves, Esc cancels |
| Mouse drag | T3Slack (pinned sidebar) | Hold a row of the list, or a group's header, and move it: a line shows the slot between two rows, a group that would take the row has an outline, and letting go puts it there (the toast has Undo). `Esc` cancels. A row dropped by hand stays where you put it until you move it again or choose Put back in activity order in its ⋯; rows that need you stay on top. A finger scrolls and drags nothing |
| `n` | T3Slack | New thread: the picker, from anywhere outside a field and from the channel list (while the conversation's search is open, `n` is its next match). In it `j` / `k` move (in the preview, scroll), `h` / `l` move between its columns, `Enter` pins the thread under the cursor and opens it (or opens one pinned already), `f` pins it and stays (or unpins it), `/` searches, `Ctrl+P` jumps to a channel, `Esc` cancels |
| `e`, `w`, `f` | T3Slack (pinned sidebar, open thread) | On a pinned thread's row, or in the open pinned thread: settle or un-settle it; snooze it (a menu of times) or wake it; on a row unpin it, in the open thread pin or unpin it. In the Slack view `f` pins or unpins the selected message's thread (the message's Pin button too). In slk's terminal `w` and `f` do other things |
| `[` / `]` | T3Slack | The previous / next pinned thread, from the sidebar, the open thread or the Claude Code panel |
| `s` | T3Slack (pinned sidebar, open thread) | In the open pinned thread: follow it with Claude Code, or show or hide its panel (with `[claude_code]` unset the button only says to set it, and `s` does nothing). On a row: open the thread with its session |
| `u` | T3Slack | While the toast of a move (pin, unpin, settle, snooze, wake, a drag, a move in or out of a group) shows its Undo, take the move back; outside a field. Pressed as the toast changes, it undoes nothing and asks you to look and press again |
| `Esc` | T3Slack | In the thread view, move the keyboard from the thread to the sidebar, onto the open thread's row; from the sidebar, back to the thread. In the Slack view, from the conversation to the sidebar |
| `j` / `k`, `g g`, `G`, `Enter` | T3Slack (pinned sidebar) | Move between the rows; `Enter` opens a thread, or folds a shelf (Working, Snoozed, Settled) or a group |
| `r`, `a` | T3Slack (a row's ⋯ menu) | Rename…: a field over the thread's title (`Enter` saves, an empty field goes back to slk's title, `Esc` cancels); Auto rename, which asks slk's model for the title again (only with `tab_name_model` set). The menu's other items take the sidebar's keys: `w`, `e`, `T`, `f` |
| `j` / `k`, `i`, `o`, `y` / `n`, `x`, `X`, `s`, `c`, `Esc` | T3Slack (Claude Code panel) | Scroll; write to Claude Code (`Enter` too); open or fold the newest tool calls in view; allow / deny what it asks (here `n` is Deny, never New thread); interrupt its turn; stop the session; hide the panel, or start a new session; continue a stopped session where it stopped (its card shows Continue); back to the thread |
| `m`, `p`, `W`, `b` | T3Slack (Claude Code panel) | Open the menu of the session's model, effort and, for a model with fast mode, speed (lists in one menu: `←` / `→` or `h` / `l` move between them, `↑` / `↓` or `j` / `k` inside one, `Enter` chooses, `Esc` closes; a model chosen goes on to its effort), of its permission mode, of where it runs, of Claude in Chrome. None is a key of the pinned sidebar: there `e` settles and `w` snoozes |
| `Ctrl+O` | Web page | Open the form an app opened that waits (a toast says one is ready), wherever the cursor is |
| `1`–`9` | Web page | Switch workspace, with more than one; the workspace name at the top of the list opens a menu of them (a dot marks unread elsewhere) |
| `Enter` | Web page (conversation) | Open the selected message's thread (or click its replies line); `q`, `Ctrl+]`, ✕ or the back link closes the thread, and `t` (or the button before the header's ⋯) shows it full screen and back; in the t3 look the pinned sidebar stays at the left and the thread fills the rest |
| `i`, `Esc` | Web page | Put the cursor in the box of the column the keyboard is in; take it out. Each box is slk's own box for that thread or conversation: what is typed shows in both and is saved as slk's draft |
| `Enter`, `Shift+Enter`, `Alt+Enter` | Web page (box) | Send; new line; in the thread, send the reply to the channel too (or tick "Also send to #channel"). With Settings' "When writing a message, Enter" on "Starts a new line", `Enter` starts a new line in every message box (reply, channel, edit, Claude Code panel) and `Cmd+Enter` sends; `Cmd+Enter` and `Ctrl+Enter` send under either value, and `Alt+Enter` does what it did under either, alone or with `Cmd` or `Ctrl` |
| `@`, `#`, `:`, `/` | Web page (box) | Open slk's lists of people, channels and emoji (`:` with two letters); `/` in an empty box lists slash commands. ↑ / ↓ or `Ctrl+P` / `Ctrl+N` move, Enter or Tab picks, Esc closes. A slash command runs as from slk's box |
| `Ctrl+R` | Web page (box) | Show / hide the draft preview above the box, as slk's `Ctrl+R` in insert mode (also the box's eye button) |
| (files) | Web page (box) | Attach, paste or drop adds a file (10 at most, 10 MB each); Send names the files it sends. A typing line above each box says who is typing and what apps are doing |
| `r` | Web page (message) | React: a picker under the message, your most used emoji first (a click on a reaction adds yours or takes it off) |
| `E` / `D` | Web page (message) | Edit your message in place (Enter saves, Esc cancels) / delete it, after a question under it |
| `b` | Web page (message) | Put the keyboard on the message's buttons (Tab or the arrows move, Enter presses, Esc leaves); one Slack marks with a confirmation asks first. A button inside a collapsed container is skipped until the container is opened, as slk's `b` skips it |
| `M` | Web page (message) | The More menu; every key in it works on the selected message without it too |
| `z` | Web page (message) | Expand or collapse the message's long cards, plans and containers, as `z` does in slk: it opens them all when any is shut, and shuts them all otherwise. A click on the fold row under a card or on a plan's title does the same for the cards and plans; a click on a container's header opens or shuts that container alone, as in Slack. Every fold carries the same chevron, pointing right when shut and down when open. All keys lists `z` as "Expand or collapse folded parts" |
| `K` | Web page (message) | The author's profile card (a click on a name or an @mention too): `m` messages them, `e` / `c` copy the email / huddle link, `o` opens the profile in Slack, Esc, `q` or `K` closes |
| `.` | Web page (message) | Run one of the workspace's app shortcuts on the message; a form the app opens shows over the page, and only its Submit sends |
| `y`, `Y` / `C`, `c` | Web page (message) | Copy the text, the link, or a code block or URL, through slk's copy |
| `O` / `Alt+O` | Web page (message) | Open a Slack link of the message in a new herdr tab / pane, running a second slk |
| `L`, `U` | Web page (message) | Who reacted; mark the conversation or thread unread from this message |
| `F`, `x` | Web page (message) | Forward (pick where, then it asks first); remove a link preview from your own message (asks first) |
| `d`, `v`, `I` | Web page (message) | Download the file (with several, Tab moves and Enter downloads); view the images (a click on one too), where `h` / `l` or ← / → step, `d` downloads, Esc or `q` closes; load images slk holds back, after a question: `y` or Enter loads, `a` trusts their hosts this session |
| `:` | Web page | slk's command line, at the start of the key line: Tab completes (the names it matched show over the key line), Enter runs, Esc cancels. Commands the page has run there (`:marks`, `:pins`, `:help`, `:ws`, …); the rest go to slk. The header's ⋯ offers the column's commands (Star, Mark agent thread, Name the tab, Save the thread, Copy the huddle link, Hide an author, Hidden people, Marks, Pins, Bookmarks, Reload); a star on the conversation's header too |
| `H`, `S`, `Ctrl+R` | Web page | Copy the huddle link; save the thread as a file, which the page offers to download; reload connections (outside a box) |
| (links) | Web page | A click on a link to the workspace's conversations or messages moves slk there; a click on a `#channel` mention, or Enter on it, opens the channel in slk, and asks before it joins one you are not in. A click on a plan's title opens or folds its tasks |
| `?` | Web page | Every key of the page (Esc or `?` closes); the key line at the bottom names the keys that work now, as many as fit |
| (read marks) | Web page | Reading on the page counts as reading in slk: while the page is in view and you used it in the last minute, a message arriving at the newest is marked read a few seconds later. slk refuses what it cannot do (the message is gone, a read-only conversation, slk busy in the terminal), and the page says why |
| `/` | Link, copy and file picker | Filter the rows. While the filter is being typed every key is filter text (`q`, `a` and `Space` type characters): typed text keeps the rows that contain it, `Up`/`Down` or `Ctrl+p`/`Ctrl+n` move, `Enter` opens, `Tab` gives the keys back to the list with the filter kept (so `a` marks only the rows it shows), `Esc` clears the filter and a second `Esc` (or `q` outside the filter) closes the picker. Matching ignores case and accents. The filter reads a link's row name and link text, the channel of a Slack permalink, and the URL of a row that shows its URL; it does not read dates or message previews. A file row or a code-block row is filtered on its whole text. A picker with more rows than fit scrolls with the cursor and shows its position (`7–18 of 46`); under a filter the title counts the matches (`4 matches`, `1–14 of 15 matches`) |
| `z` | Normal (message) | Expand or collapse the message's long cards (a linked Slack message, a bot card) and a plan's tasks (a bot's checklist). A card with six or more lines of text (image rows do not count) starts collapsed to three, under a `▸ N more lines · z to expand` row; a plan starts collapsed to its header, a status mark and the title with a `▸` after it. A container (an app's titled group, drawn in a frame) that folds carries the same `▸` after its title and starts as the app asked, shut or open. `z` opens every card, plan and container of the selected message when any is shut and shuts them all otherwise, in the messages pane and the thread pane. Clicking a card's row, or a plan's header, toggles the cards and plans; clicking a container's header opens or shuts that container alone, as in Slack (a click on a link in the header opens the link). `b` answers the buttons the pane draws: one inside a shut container is left out until `z` opens it. Does nothing on a message with nothing that folds |
| `.` | Normal (message) | Run one of the workspace's app shortcuts on the message (an app's "message shortcut", such as an Annotate action): a menu lists them, and the form the app opens is filled in slk. In the form, `tab` / `shift+tab` move between fields, `Enter` adds a line in a multi-line field, `j` / `k` or the arrows and `Space` / `Enter` pick an option, `ctrl+s` submits and `esc` cancels. A form with parts slk can't draw (date pickers, buttons, multi-selects, ...) offers `o` to open the message in the browser instead |
| `Enter` | Normal (sidebar, on an app `▣`) | Open the app the way a channel opens: its Home tab when it has one (the blocks the app published, under a `Home   Messages` tab row), else its messages. An app you starred in Slack sits in Starred |
| `m` | Normal (app open) | Switch between the app's Home and Messages tabs; an app with only a Home tab shows no Messages tab, and `m` does nothing |
| `j` / `k` | App Home | Move between the parts you can press: a row with a button (the `▌` bar marks all its lines), and each button or menu of a row of controls. Past the first or last one they scroll |
| `Enter` | App Home | Press it, as a click does in Slack: a link button opens its link (a Slack permalink navigates in slk); any other button tells the app, after its confirm box if it has one (`Enter` confirms, `Esc` cancels), and a form the app opens in answer is filled as an app shortcut's form is (see `.`; `o` on one slk can't fill opens the app in the browser); a menu opens its options (`j` / `k` move, `Enter` chooses, `Esc` closes). A part slk can't use says it needs Slack |
| `o` / `O` | App Home | On a link button, open its link here / in a new herdr tab (outside herdr, in the browser). On any other button, press it, show `Waiting for <App>…` in its place, and open the one link the app's redraw adds, here / in a new herdr tab; with none after 10 s, `! <App> did not answer`, and with several, `! <App> added N links: pick one on the Home`. The other keys keep working while it waits |
| `PgUp` / `PgDn`, `Ctrl+u` / `Ctrl+d`, `g` / `G` | App Home | Scroll the Home a page / half a page up or down; `g` goes to the top and its first button, `G` to the end and its last |
| `Esc` | App Home | Close a menu or confirm box, or stop waiting for the app's redraw after `o` / `O`; else move to the sidebar |
| Click | App Home | A link in the text opens; a click on a row you can press moves there |
| `d` | Normal (message) | Download file attachment (multiple files open a picker) |
| `H` / `:huddle` | Normal | Copy the huddle link of the conversation on screen (channels, DMs, group DMs; the focused thread pane, or the highlighted Threads/Activity row, names the channel) |
| `F` | Normal (message / thread) | Forward selected message using the channel finder; Enter sends, Esc cancels |
| `v` | Normal (message) | Open full-screen image preview. An image Slack made no thumbnail for (SVG) is downloaded and opened in the system viewer instead |
| `I` | Normal (message) | Load images on the selected message that `image_loading` held back: shows the hosts it would contact, then `y` loads them, `a` trusts those hosts for the session |
| `Esc` / `q` | Preview | Close preview |
| `Enter` | Preview | Open in system image viewer |
| `h` / `←` | Preview | Previous image (when message has multiple) |
| `l` / `→` | Preview | Next image (when message has multiple) |
| Click | Any (on image) | Open full-screen preview |
| Click | Normal (on a link or a `[File]` row) | Open it on release, as `o` would: a `#channel` mention opens that conversation, a `[File]` row opens the file in Slack in the browser (`d` downloads it). A press on a link that drags selects text instead |
| Click | Normal (on an `@person` mention) | Open the person's profile card: name, display name and title, Active or Away, their local time, their status. In the card, `m` opens the DM with them, `o` opens their profile in the browser, `Esc`, `q` or a click outside closes it |
| `:agent` | Normal (thread open) | Mark the open thread as an agent thread, for one whose root neither mentions nor was written by a bot: slk takes the first bot mentioned in or writing the root, then the replies, and tracks the thread in the herdr sidebar and tab as it would a detected one, now and whenever the thread opens again. On a marked thread, removes the mark; the thread stays tracked until another agent thread opens |
| `:retitle` | Normal (thread open) | Re-derive the herdr tab label from the open thread, agent thread or not: `tab_name_model` reads the whole thread and judges the task id and names the work the thread is about (`tab_name_hints` steers the naming). It renames the tab even when something else set the current label; the automatic label never does. On a thread that isn't the tracked agent thread it only names the tab. The answer lands even after the thread is closed or another is opened; when `:retitle` runs again before an answer comes back, only the newest one lands |
| `Ctrl+r` / `:reload` | Normal | Reload: force every workspace's websocket to reconnect and catch up, and refetch the open thread panel (the Slack app's `Cmd+R` analog) |
| `Ctrl+y` | Any | Switch theme |
| `Alt+y` / `Alt+Shift+y` | Normal | Next / previous theme (wraps; saved per workspace) |
| `Ctrl+s` | Any | Set status (Active / Away / DND snooze / Working from home / On vacation / Set a status... / Clear status) |
| `Tab` | Set a status | Pick the status emoji; Enter in the picker returns to the dialog, Esc returns without one |
| `Up` / `Down`, `Ctrl+p` / `Ctrl+n` | Set a status | Choose when the status clears |
| `Enter` / `Esc` | Set a status | Set the status / cancel without changing it |
| `q` | Normal | Close the thread pane (does nothing when none is open) |
| `Q` | Normal | Quit (with confirmation) |
| `Ctrl+c` | Any | Quit (with confirmation) |
| `K` | Normal (message) | Show the selected message author's profile |
| `e` | Profile dialog | Copy the email shown in the dialog (or click its 📋) |
| `c` | Profile dialog | Copy the person's huddle link while they are in a huddle Slack named a channel for (or click the 📋 on the "In a huddle" row) |
| `K` / `Esc` / `q` | Profile dialog | Close |

For `:` commands and slash commands, see [[Commands]].

Custom keybinding overrides are on the roadmap — see [[Tradeoffs and Non-Goals|Tradeoffs-and-Non-Goals]].
