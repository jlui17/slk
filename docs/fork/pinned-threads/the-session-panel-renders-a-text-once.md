### The session panel renders a text once

The session part is drawn whole at every change, and each text in it is
Markdown: to show one more piece of a reply, a draw rendered the
Markdown of every text the panel shows, up to 200 of them. The store
now keeps the HTML of each text of its last draw, by the text
(`gui/sessiontexts.go`, `Store.sessionTexts`), and a draw renders a
text only when the last draw did not show it. While a reply comes that
is the one text that grows. Its whole line renders nothing when it says
the text as it came.

The rule is the one of "Render caches": a draw that takes texts from
the last draw is the full build of the same panel, byte for byte.
`TestSessionTexts_ADrawEqualsAFullBuild` draws a panel with every kind
of item through one store, step by step (a text grows, its whole line
takes its place or says another text, a text above changes, items leave
above the texts, two texts say the same, the session asks and stops,
another thread's session is drawn and then this one again), and
compares each draw with `renderSessionPanelLines` of the same panel, which
keeps nothing. With a key that drops part of the text it fails at
eleven of its steps.

What a text's HTML is made from, and where each is:

- **The text** is the key. A text whose whole line says something else
  is another key.
- **That it is still coming** is not in the kept HTML: it is the
  `data-coming` on the element around it.
- **The time its highlighting had** (`maxHighlightTime`, 100 ms for a
  text) is the one thing besides the text that changes the HTML, and it
  cannot be a key. `markdownhtml.RenderInTime` says when it ran out, and
  that render is drawn and not kept: every kept HTML is what its text
  alone gives, and the text is rendered again at the next draw
  (`TestSessionTexts_ARenderThatRanOutOfTimeIsNotKept`).
- **The theme** is not in it: the HTML names classes (`hl-k`, `md-code`)
  and the page's stylesheet colours them.
- **The width** is not in it: the browser wraps the text.
- **Emoji and names** are not in it: the text is claude's Markdown, not
  Slack's mrkdwn, and the renderer resolves neither.
- **The renderer's limits and chroma's lexers** are the build's. The
  kept HTML lives in the process and is never stored.

Size. It keeps the texts of the last draw and no other: a text leaves
at the first draw that does not show it (it left the panel's 200 items,
another thread is open, no session follows the thread;
`TestSessionTexts_ATextTheDrawDoesNotShowLeaves`). So it holds at most
the panel's 200 texts of at most 20,000 characters each, and no more
HTML than the part itself. Opening another thread and coming back
renders the texts again, as before.

Measured as in the section above (a real reply's 60 pieces in 3.1 s,
drawn at most once in 50 ms, on 200 shown items):

| | Before | After |
|---|---|---|
| A draw, tool calls and short texts | 19.7 ms | 0.9 ms |
| A draw, long Markdown texts | 188 ms | 1.2 ms |
| Share of the app's loop, tool calls and short texts | 14% | 1% |
| Share of the app's loop, long Markdown texts | 70% | 1% |
| The last piece shows after, tool calls and short texts | 51 ms | 35 ms |
| The last piece shows after, long Markdown texts | 394 ms | 36 ms |

Rejected:

- **Drawing less often instead.** A draw of long texts took 188 ms, and
  the app takes no key while it draws, however rarely that is.
- **Keeping texts until a size is reached** (the least recently drawn
  leaves). A text that comes is another text at every draw, so a reply
  of 20 kB drawn a hundred times would leave more than a megabyte of
  its own beginnings behind; keeping what the last draw showed needs no
  size and no order.
- **One kept set for the package**, which the draw could reach with no
  field on the item. Two stores would empty each other's, and a draw
  would depend on state no caller sees. The store keeps its own and
  gives each text its HTML before the draw (the `html` field of
  `SessionItem`).
- **Keeping a render that ran out of time.** It would be drawn part
  plain until its text left the panel, where another draw highlights it.

Limits. The text that comes is rendered whole at every draw, and that
grows with it: 0.7 ms at 1,000 characters, 3 ms at 5,000, 13 ms at the
20,000 a text is shown to, which at 20 draws a second is a quarter of
the loop for the last part of a text that long. Rendering only the
text's last block would end that and is not built. The first draw of a
session renders every text, as before.

Checks: `internal/gui`'s `TestSessionTexts_*` (the one render while a
text comes, the equality with a full build, what leaves, a render out
of time); `internal/markdownhtml`'s
`TestRenderInTime_SaysWhenTheHighlightingRanOutOfTime`.
