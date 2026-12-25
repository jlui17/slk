// Every place a script of the page sets where an element is (its left,
// top, right or bottom) outside slk.placeLayer (target.js), which is the
// one routine that puts a layer on screen: by its file and the element
// it sets (sets, the words before .style). static.mjs fails on such a
// line this table does not name, and on a row no line has.
//
//   none   why it places no layer
//   known  a layer that still places itself: what it is, and what its
//          fold into slk.placeLayer waits for. When the fold is done the
//          row has no line left, and static.mjs says to take it out.
const WAITS = (...branches) => `; its fold into slk.placeLayer({ beside }) waits for ${branches.join(', ')}, which change${branches.length > 1 ? '' : 's'} this file`;
export const placers = [
  { file: 'toasts.js', sets: 'stack.style', none: "the stack of toasts (a confirmation's card, the notice of a pinned move): no layer, it takes no key and stands in the window's top right corner, under the heads and clear of a message's bar" },
  { file: 'pending.js', sets: 'a.style', none: "the pending sign's turning arc, laid on the middle of what it takes the place of inside the pressed thing (a glyph, a time, a label): part of the thing, no layer" },
  { file: 'pinneddrag.js', sets: 'line.style', none: "a drag's line where the row would land: it follows the pointer" },
  { file: 'pinneddrag.js', sets: 'chip.style', none: "a drag's chip: it follows the pointer" },
  { file: 'pinnedtitle.js', sets: 'box.style', none: "the field that renames a pinned thread lies on the title it renames, in the row's own box: it takes no side of a control" },
  { file: 'richview.js', sets: 'copy.style', none: "a slanted word's leaned copy, laid on the letters it copies inside the drawing of a box's text: part of the text, no layer" },
  { file: 'richview.js', sets: 'base.style', none: "an empty inline block that reads where a row's baseline is, in a row made to be measured and taken away: it sets no place" },
  { file: 'cmdline.js', sets: 'cands.style', known: "the command line's list, over the key line" + WAITS('command-palette', 'ux-fix-views-search') },
  { file: 'complete.js', sets: 'pop.style', known: "a box's completion list, over the box or under it" + WAITS('enter-key-setting', 'menu-dismiss', 'ux-fix-box') },
  { file: 'header.js', sets: 'menu.el.style', known: "a head's commands menu, under its button" + WAITS('command-palette') },
  { file: 'pinned.js', sets: 'el.style', known: "a pinned row's menu, under what opened it or over it (placePinnedMenu)" + WAITS('command-palette', 'enter-key-setting', 'menu-dismiss', 'settings-themes', 'ux-sidebar-2') },
  { file: 'presence.js', sets: 'menu.style', known: 'the presence menu, over the control at the foot of the list' + WAITS('command-palette') },
  { file: 'workspaces.js', sets: 'menu.style', known: "the workspaces menu, under the workspace's name" + WAITS('command-palette', 'ux-fix-list') },
];
