### Dividers the reader drags

In the t3 look the pinned sidebar's right edge (from 900 px) and the
edge between the open thread and the Claude Code panel (while they sit
side by side, from 1100 px) are dividers: `resize.js`, `resize.css`,
checked by `tools/pagetest/resize.mjs`. The numbers are T3 Code's where
slk's layout allows (its `threadSidebarWidth.ts`, `sidebar.tsx`,
`usePreviewPanelInlineSize.ts`):

- The sidebar is 256 px by default, from 208 px to the window less
  640 px (T3 Code's minimum, and the room it keeps for the thread).
  Dragged under a quarter of the minimum (52 px) it fades while held and
  closes on release, as T3 Code's snaps shut. Closed, a 32 px rail at
  the left holds one Open button; it, `Ctrl+B` in the thread view
  (T3 Code's Mod+B, and the view where the channel list `Ctrl+B` hides
  does not show) and `Ctrl+.` anywhere open it at the default width:
  closing forgets the width (T3 Code reopens at the stored width; the
  reader asked for the default). Under 900 px the narrow layout's 200 px
  stands and no divider shows; closed is closed at every width. The
  open sidebar has a Close button at the right of its top row, at the
  height of the rail's Open button (slk draws it in the pinned part,
  `resize.js` acts on it): the mouse's way to close it at every width,
  also under 900 px. Its tooltip names `Ctrl+B` in the thread view.
- The panel keeps today's share (44% of the column, half from 1500 px)
  until dragged; then it keeps a width in px, as T3 Code's right panel
  does, from 360 px (T3 Code's minimum; the composer row needs less) to
  the column less 420 px (the thread's messages keep about 380 px of
  text). A window resize keeps the sidebar's px and a dragged panel's px.
- A double click on a divider gives its default back (T3 Code's rail
  does the same). The keys move an edge 32 px a press (a held key acts
  once on the page): `Ctrl+,` / `Ctrl+.` the sidebar's, the narrowest
  then closed; `Ctrl+<` / `Ctrl+>` the panel's; `Ctrl+=` both defaults.
  Ctrl keys pass the sidebar's and the panel's own key handlers, where
  every plain key means something. The dividers are `role="separator"`
  with their values, and take no focus: the page keeps the cursor out of
  its chrome.

The widths, and whether the sidebar is closed, are three cookies
(`slk.page.pinned-width`, `slk.page.pinned-closed`,
`slk.page.session-width`), as the look and the theme are kept: per host,
so a page served under another host name starts from the defaults once.
A kept width that no longer fits the window is clamped by the CSS where
it is applied (`clamp()` against `100vw`), and comes back in a wider
window. The script runs before slk's first parts, so neither the
sidebar nor the panel shows at any width but the kept one.

A drag writes one custom property, on the sidebar or the panel itself
(on the root it restyled the whole page each frame), once an animation
frame, and stores on release. The divider holds the pointer
(`setPointerCapture`): nothing under it is hovered or pressed, the
release's click lands on the divider, a press on it moves no focus and
selects no text, and the page shows the resize cursor. Esc puts the
width back; a release outside the window ends it; a release the page
never got ends it at the next move with no button down. The dividers
are placed by CSS anchor positioning on the edge they move, so they
follow it in every view and width with no script; a browser without it
shows none. The still rule is unchanged: what a drag moved is new to a
press for the still time after its last frame, and the Open button,
new under the pointer that closed the sidebar, refuses a click until
it has been still. Closing moves the keyboard out of the sidebar, as
Esc there does, and a closed sidebar has no rows the keys reach. The
open thread's snooze menu needs no open sidebar: the header's Snooze,
or `w`, opens it under that button for the thread's row whether the
row shows or not (the sidebar closed, full screen, a folded shelf).
Before, it was refused with "Open it first: Ctrl+B" while the key line
went on offering `w Snooze`.

`slk.onWidths` lists functions run after each change of a width or of
the sidebar's being closed (every frame of a drag), for a part placed
over the columns and for the key line, whose start is the sidebar's
edge: its hints are fitted again for the room it has, as on a resize of
the window (they were not, and the last hint stayed cut at the line's
end until the line was next drawn).

Rejected: the widths in localStorage (per port, and slk's port changes);
the divider's position kept by script (anchor positioning needs none);
a focusable divider with arrow keys (the page keeps the cursor out of
chrome; the Ctrl keys reach it from anywhere); the panel's divider below
1100 px, where the panel sits under the thread (a second, horizontal
drag nobody asked for); the Slack view's inner edges (the channel list's,
the thread panel's), left for now.
