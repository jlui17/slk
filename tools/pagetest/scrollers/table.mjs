// Every scrolling element of the page: each rule of the stylesheets that
// lets a box scroll (overflow auto or scroll), by its file and selector,
// with the cells of still-scrollers.mjs that show his wheel alone there
// brings a control under his resting pointer that a click at once acts
// on, or why it needs none. static.mjs fails on a scrolling rule this
// table does not name, on a row no rule has, and on a script that makes a
// box scroll. A row with no cells whose reason is that no fixed or sticky
// box holds it names the boxes from it up to the page (above), by a
// selector each scripts and markup give them: static.mjs fails on a rule
// of the stylesheets that makes one of them fixed or sticky.
const MENU = "not covered until the seen fix: no fixed or sticky box holds it or anything above it (above), so a pin was never counted for its scroll and the pin fix changes nothing here; slk's own content never reaches past the window in it, and a control the measure saw has a record that his scroll moves as before, so no control with no record can be brought up in it today";
// PINNED is the pinned threads' scrollers (pinned.js, picker.js), joined
// onto the page after its cells were measured.
const PINNED = "NOT COVERED by a cell: the pinned threads' prototype brought it after the cells were measured; it holds controls (rows, buttons), which the page takes in as it takes in every scroller round a control it measures (scrollersHeld), but no still-scrollers scene shows his wheel there yet";
export const scrollers = [
  { css: 'allkeys.css', rule: '.allkeys .panel', none: 'the list of all keys: its rows are text, and its one control, the search field, is in the sticky line at its top, which no scroll of it moves (allkeys.mjs: his wheel on the field, then a click at once)' },
  { css: 'draftpreview.css', rule: '.dpreview', cells: ['dpreview'] },
  { css: 'edit.css', rule: '.editor textarea', none: 'a text field: it holds no control' },
  { css: 'foldall.css', rule: '.fa-list', none: "NOT COVERED by a cell: All rules holds controls (each rule's switch, Edit and Remove), which the page takes in as it takes in every scroller round a control it measures (scrollersHeld), but no still-scrollers scene shows his wheel there yet" },
  { css: 'foldlist.css', rule: '.fl-list', none: "NOT COVERED by a cell: the list of the rules that fold messages here scrolls only with more than seven rules; its rows are buttons, which the page takes in as it takes in every scroller round a control it measures (scrollersHeld), but no still-scrollers scene shows his wheel there yet" },
  { css: 'forms.css', rule: '.form-body', cells: ['form'] },
  { css: 'jump.css', rule: '.jump-rows', cells: ['jump', 'forward', 'marks-list', 'new-message'] },
  { css: 'list.css', rule: '#list', cells: ['list'] },
  // more.js appends the menu to its message's stream.
  { css: 'more.css', rule: '#more-menu', none: MENU, above: ['#more-menu', '.stream', '.col', '.frame', 'body'] },
  { css: 'page.css', rule: '.stream', cells: ['chan', 'thread'] },
  { css: 'page.css', rule: '.box textarea', none: 'a text field: it holds no control' },
  { css: 'picker.css', rule: '.pv-stream', none: PINNED },
  { css: 'pinned.css', rule: '.pn-list', none: PINNED },
  { css: 'pinned.css', rule: '.pn-shelf.open .pn-srows', none: PINNED },
  // A sidebar menu (pinned.js) scrolls only when it is taller than the
  // window.
  { css: 'pinned.css', rule: '.pn-menu', none: "NOT COVERED by a cell: a sidebar menu scrolls only when its items are taller than the window; it holds controls (its items), which the page takes in as it takes in every scroller round a control it measures (scrollersHeld), but no still-scrollers scene shows his wheel there yet" },
  // A thread's group menu scrolls its groups alone, between its label
  // and its last two items: 24 groups in a window 600 px tall.
  { css: 'pinned.css', rule: '.pn-menu[data-menu="groups"] > .pn-mlist', none: "NOT COVERED by a cell: a thread's group menu scrolls its groups only when they are taller than the window's room for them; it holds controls (the groups), which the page takes in as it takes in every scroller round a control it measures (scrollersHeld), but no still-scrollers scene shows his wheel there yet" },
  { css: 'people.css', rule: '.card-shade .jump-panel', cells: ['profile'] },
  { css: 'presence.css', rule: '.me-menu', cells: ['presence'] },
  // react.js appends the picker to its message's stream, or to the body
  // for a picker opened elsewhere (openFor).
  { css: 'react.css', rule: '#emoji-picker .found', none: MENU, above: ['.found', '#emoji-picker', '.stream', '.col', '.frame', 'body'] },
  // The Claude Code panel's transcript (session.js): slk's words, and the
  // links of the assistant's Markdown.
  { css: 'session.css', rule: '[data-look="t3"] #session .sp-scroll', none: 'NOT COVERED by a cell: the Claude Code panel\'s transcript holds the links of its Markdown (session-markdown.css), which the page takes in as it takes in every scroller round a control it measures (scrollersHeld), but no still-scrollers scene shows his wheel there yet' },
  // Its options menus (session.js, drawMenu), in a window with less room
  // over the options row than the menu has rows: the menu's one list, or
  // each list of the model's picker on its own.
  { css: 'session.css', rule: '[data-look="t3"] .sp-menu:not(.sp-cols), [data-look="t3"] .sp-menu .sp-mc:nth-of-type(-n+2), [data-look="t3"] .sp-menu .sp-modes', none: 'NOT COVERED by a cell: a list of an options menu of the Claude Code panel scrolls only in a window too short for the menu over its button; its rows are buttons, which the page takes in as it takes in every scroller round a control it measures (scrollersHeld), but no still-scrollers scene shows his wheel there yet' },
  // Its Markdown's code blocks and tables scroll sideways inside it.
  { css: 'session-markdown.css', rule: '[data-look="t3"] #session .sp-text .md-code pre', none: 'a code block in the Claude Code panel: text, it holds no control' },
  { css: 'session-markdown.css', rule: '[data-look="t3"] #session .sp-text .md-table', none: 'NOT COVERED by a cell: a table in the Claude Code panel scrolls sideways and may hold links, which the page takes in as it takes in every scroller round a control it measures (scrollersHeld), but no still-scrollers scene shows his wheel there yet' },
  // Settings' rows and theme tiles (settings.js).
  { css: 'settings.css', rule: '.st-body', none: 'NOT COVERED by a cell: Settings holds controls (tiles, buttons), which the page takes in as it takes in every scroller round a control it measures (scrollersHeld); settings.mjs shows his wheel there bring a tile under his resting pointer that a click at once chooses, but no still-scrollers scene does' },
  { css: 'shortcuts.css', rule: '.sc-list', cells: ['shortcuts'] },
];
