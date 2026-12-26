## An edit keeps a mid-word style

The Slack app can style part of a word ("un**believ**able"), but
upstream's converter, like Slack's own mrkdwn, opens a style only at
the start of the text or after a character that is not part of a word,
and closes one only before such a character. So editing a message that
holds one (`E`) and saving it unchanged sent the markers back as text:
`un*believ*able`.

The edit box's seed (`messages.EditBoxSource`, through
`blockkit.MarkStyleEdges`) writes an invisible character, `StyleEdge`,
between a style marker and a word character it touches:
"un<edge>*believ*<edge>able". The lexer reads `StyleEdge` as
punctuation, so the marker beside it opens or closes, and `Convert`
drops every `StyleEdge` from the block it built, so none reaches Slack.
Only the edit box gets them; drawing, copying and new messages do not.
The draft's `$EDITOR` round trip strips them on the way out and puts
back each one whose neighbours came back side by side
(`RestoreStyleEdges`).

The character is U+FEFF (zero width no-break space). Before the merge
the fork kept bold, strike and code mid-word across an edit, through its
CommonMark seed (`un**believ**able`), and lost italic (goldmark's `_`
needs a word boundary), measured on the pre-merge tree; so this restores
three styles and adds the fourth.

Rejected:

- **U+200B (zero width space).** People type it on purpose, inside a
  name or a link, to keep it from pinging or unfurling, so the
  converter must leave it alone, as upstream does. Dropping it only next
  to a marker was tried: a U+200B left behind after the user deleted a
  marker then reached Slack, and a typed `x <U+200B>*b*` turned bold.
- **U+2063 (invisible separator) and U+2060 (word joiner).**
  go-runewidth v0.0.24 counts each as one cell, and the bubbles v2.1.0
  textarea uses it for the cursor line and for wrapping, so the up arrow
  lands one cell left for each edge on the line: measured at column 12
  instead of 14 (`internal/ui/compose/style_edge_cursor_fork_test.go`).
  U+FEFF and U+200B are zero width on every path.
- **Accepting the loss**, as upstream does: an edit would silently
  rewrite what the author wrote.

Limits: typing between an edge and its marker, or deleting one marker of
a pair, sends the markers as typed; a style typed mid-word by hand
follows Slack's rule; a terminal selection of the edit box copies the
edges. Not yet checked live: that no terminal draws U+FEFF in the edit
box as a visible glyph.
