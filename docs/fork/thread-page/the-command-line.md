## slk's `:` line

slk's `:` line (`threadpage_cmdline_fork.go`, `internal/gui/cmdline.go`, `cmdline.js`):

- **`:` opens a field at the start of the key line**, where slk's
  prompt is, in a column or in the list. Tab completes a command's name
  as slk's prompt does: the names that start with what is typed, sorted
  (`matchingCommands`), Tab again for the next, Shift+Tab for the one
  before; a line with a space completes nothing. Tab leaves out the
  names the page refuses every time (slk's windows: `compact`, `on`,
  `only`, `q`, `sp`, `vsp`), which typed by hand still get slk's
  reason. The names matched
  show in a box over the key line from the field, wrapping onto more
  rows, so every one shows whole at any width (in the key line itself
  they were cut, at 760 and at 1440 alike); a click on a listed name
  takes it, the cursor still in the field. Enter runs the line, Esc or Backspace on an empty
  line cancels, and the line closes when the cursor leaves it.
- **slk decides every command** (`pageCommandRules`, one row per name
  in slk's `commands`; a test fails when a name has none). The
  `command-line` part gives the page each name and its decision, fed
  once a page reads. What each does from the page:

  | Command | From the page |
  |---|---|
  | `version` | runs: `cmdVersion`, its toast the outcome's words |
  | `ws` | the workspace menu (said when slk has one workspace) |
  | `activity`, `drafts` | the view, as its row in the list opens it |
  | `help` | All keys, as `?` |
  | `huddle`, `reload`, `suppress`, `suppressed` | the ⋯ menu's item of the keyboard's column, with its own refusal |
  | `agent`, `retitle` | the thread's ⋯ menu item, from either column, as slk's act on the open thread from any pane ("Open a thread first." with none) |
  | `sp`, `vsp`, `q`, `only`, `on` | refused: slk's windows are the terminal's |
  | `compact` | refused: it changes the terminal's look |
  | `marks`, `pins`, `bookmarks` | the page's marks list and pins view, as the ⋯ menu's Marks…, `p` and `B` open them |
  | `delmarks` | runs: `cmdDelMarks`, its toast the refusal's words |

  A line the page does not route goes to slk as `command-line`, on the
  workspace slk shows (`workspaceTargets`); slk refuses a name it does
  not have in its prompt's words ("Unknown command: frob."), naming at
  most 32 characters of it with control characters escaped
  (`shownCommandName`; the terminal's prompt shows the name as typed,
  but only what one can type there). `:version`
  moves nothing, so no busy terminal refuses it. What slk says once it
  ran shows in a toast, a refusal in the key line, amber with "!"
  (`slk.toast`, "Confirmations are toasts" below).
