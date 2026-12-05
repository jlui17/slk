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
| `Ctrl+]` | Any | Toggle thread panel |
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
| `w` | Normal | Show the thread open in the thread pane as slk's own web page in a new herdr pane split to the right of slk's, in proportional type and focused. The page is read-only and follows slk: a new reply, an edit, a delete or a reaction shows on it, and opening another thread switches it. A second `w` focuses that pane again, or reopens the page if its browser was quit; quitting slk closes the pane unless something else now runs in it. The pane runs `[herdr] browser_command` (default `terminal-browser open`). With no thread open, or outside herdr, a toast says why |
| `/` | Link, copy and file picker | Filter the rows. While the filter is being typed every key is filter text (`q`, `a` and `Space` type characters): typed text keeps the rows that contain it, `Up`/`Down` or `Ctrl+p`/`Ctrl+n` move, `Enter` opens, `Tab` gives the keys back to the list with the filter kept (so `a` marks only the rows it shows), `Esc` clears the filter and a second `Esc` (or `q` outside the filter) closes the picker. Matching ignores case and accents. The filter reads a link's row name and link text, the channel of a Slack permalink, and the URL of a row that shows its URL; it does not read dates or message previews. A file row or a code-block row is filtered on its whole text. A picker with more rows than fit scrolls with the cursor and shows its position (`7–18 of 46`); under a filter the title counts the matches (`4 matches`, `1–14 of 15 matches`) |
| `z` | Normal (message) | Expand or collapse the message's long cards (a linked Slack message, a bot card) and a plan's tasks (a bot's checklist). A card with six or more lines of text (image rows do not count) starts collapsed to three, under a `▸ N more lines · z to expand` row; a plan starts collapsed to its header, a status mark and the title with a `▸` after it. `z` toggles every card and plan of the selected message, in the messages pane and the thread pane. Clicking that row, or a plan's header, toggles too. Does nothing on a message with no long card and no plan |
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
