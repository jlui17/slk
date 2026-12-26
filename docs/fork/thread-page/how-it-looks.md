## How the page looks

How it looks (`internal/gui/assets/page.css`):

- One text column, 560px at most, with each message's clock time in a
  column of its own at its left and the author's name over the body: no
  avatars and no rules between messages. The header says "#channel",
  "Thread from <author>" and the reply count. A divider names each day, the thread's
  first message's too, so a time is only ever a clock time. The clock
  follows `timestamp_format` as the terminal's margin does: a 24-hour
  format shows "14:07" with no AM or PM.
- A run of messages by one author shows the name and AM or PM once. The
  page groups by `core.Continues`, the rule the terminal's panes group
  by (the same author, the same day, under five minutes apart); as in
  the thread pane, the parent and the first reply never form a run.
- Two looks, named by the root's `data-look` (`look-t3.js`). **t3**,
  the default (`look-t3.css`, `look-t3-inbox.css`), is drawn after T3
  Code's design: the system's face (San Francisco on a Mac) for words
  and its monospace for code, T3's palette, radii and row sizes, a name
  and its time on one line over the body, and light and dark: it
  follows the system's setting until Settings picks another theme: a
  built-in one or a theme file ("Theme files for the thread page").
  **slk** is the page's first look, `page.css` and the feature files
  alone: Avenir Next for every word and Menlo for code, through the
  `--body-face`, `--label-face` and `--code-face` properties, dark
  unless a theme colours it. Ctrl+E switches looks, as the Look row of
  Settings does. Both choices are settings slk keeps (`page.look`,
  `page.theme`: "Settings", below) and writes on the root as it serves
  the page, so the first paint has them, on any port and in a browser
  that keeps nothing. (They were cookies once: the browser keeps
  localStorage per port and slk's page server takes a free port each
  time slk starts.) Every t3 rule sits under
  `[data-look="t3"]` and changes no markup, so the slk look is what it
  was. `look-t3.css` draws the page's frame, messages and box; the
  parts added after it have t3 files of their own, by where they sit:
  `look-t3-panels.css` what opens over the page (shades, menus, panels,
  the image viewer, every question), `look-t3-list.css` the channel
  list's own controls (New message, the Direct messages' order, the
  filter, status and presence), `look-t3-column.css` what sits in a
  column (pins and bookmarks, search in the conversation, full screen,
  an App Home, the fold, the draft preview, files in a box),
  `look-t3-keyline.css` the command line and toasts, and
  `look-t3-inbox.css` the Inbox and the agents strip. One shape per
  kind: a menu is a 12px card of 32px rows with the keyboard's row
  filled, a panel is Jump's 16px card, a question is a notice with the
  amber edge and its one main answer blue. The `look-t3-*` files load
  before `look-t3.css` (the page loads its files in name order), so a
  rule in them that must win over `look-t3.css` names its element more
  closely. In both looks bold is brighter and heavier than body text,
  and every text is 4.5:1 or more against what is under it in t3's
  light and dark (`look-t3.mjs`, `look-t3-inbox.mjs` measure each in
  the browser, and `PAGE_TEST_CONTRAST=1` measures every text in every
  t3 screenshot a check takes). `tools/page-test.sh` runs every check
  in the default look; `PAGE_TEST_LOOK=slk` and `PAGE_TEST_THEME=dark`
  run them in the other look or theme, and a check whose sizes are a
  look's own expects each look's. Known in the slk look and left as it
  is: a toast in the key line clips the tails of g, p and y (its box is
  as tall as its type); the t3 look gives it room.
- Colours: blue against amber. A mention is a filled blue chip, a link
  is underlined blue, and the reader's own reaction is amber with the
  word "you".
- Not drawn: a diff's added and removed lines and a code block's file
  path (Slack's code blocks carry neither, and the page guesses
  neither), a mention of the reader, and an attached file's kind (slk's
  attachments carry its size, not its type).
