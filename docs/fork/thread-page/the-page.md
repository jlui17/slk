## The thread page: slk as a web page of its own

The page's T3 Code look, the pinned sidebar beside the open thread, is
called T3Slack. Its mark, a pixel spool of thread with a face, is one
file, `internal/gui/assets/t3slack.svg`, and that file is its source: a
16 x 16 sprite, one path per colour, each pixel a 1 x 1 square. The page
names it as the tab's icon in both looks (index.html), so Chrome asks
for it under the token path and no longer asks for `/favicon.ico` at the
address's root. The sidebar's top draws the same file inline (mark.go),
then the name and the workspace; inline rather than an `<img>`, so no
request lands late and moves the rows under it. It shows at 16 px, a
whole number of device pixels per sprite pixel at 1x and 2x, so it
stays crisp.

`W` in normal mode shows slk as a web page of its own, in a
terminal-browser pane split beside slk (`w` opens the same page in the
reader's own browser, the road the reader uses; see below), so messages read in proportional
type: slk's channel list, the conversation in its messages pane, and the
thread open in its thread panel. The page follows slk: a new message, an
edit, a delete or a reaction updates it, and moving slk to another
conversation or thread switches it. From the page one can open a
conversation or a thread, reply and send, and act on any message it
shows: react, edit, delete, press a button, open a link, mark unread.
Each action runs slk's own path for it, and slk keeps running in its own
pane. Reading on the page counts as reading in slk.
