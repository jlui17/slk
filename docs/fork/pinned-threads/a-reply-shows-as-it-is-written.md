### A reply shows as it is written (T3 Code's streaming text)

The panel showed each text of a reply only once the text was whole: a
long answer came all at once, after seconds of "Working". It now shows
a reply as claude writes it, as T3 Code's agent thread does.

**The host asks claude for the pieces.** Its fixed flags hold
`--include-partial-messages`, for a start and for a continue. Claude
then writes each block of a message twice: first in pieces, as
`stream_event` lines (`message_start`, the block's
`content_block_start`, a `content_block_delta` for every few characters
of text), then whole, as the `assistant` line it always wrote, and only
then the block's `content_block_stop`. The flag changes what claude
writes and nothing it may do: the permission mode, the permission
prompts and the settings are the words they were.

**The host keeps no piece.** A `stream_event` line goes to the slks
attached and gets no `n`: it is not in the session's last 2,000 events.
A slk that comes back is given every whole line and no piece. Kept,
the pieces of six long replies pushed 594 of the session's events out
of what a returning slk was given.

**The transcript grows one text** (`claudesession/partial.go`): the
text that is still coming, `Item.Coming`, is one item in one place from
its first piece to its whole line, which takes its place. A message he
sends meanwhile stands after it. What ends a coming text with no whole
line (its turn's end, the session's process gone, another text block
starting) keeps it as what was written of it. Pieces are the session's
own only: one that names an Agent call is not shown. A thought's pieces
get no item. After slk lost and regained its connection to the host the
open text stops growing, since pieces between may be missing, until its
whole line. When the host no longer had some of the lines since, that
whole line may be one of them, and when the host names another run the
text is the old run's: in both the text ends as what was written of it,
so the next text's whole line does not take its place. A coming text is never in the items slk keeps: after a
restart the host gives the whole line.

**The panel is drawn at most once in 50 ms while a text only grows**
(`ui/threadpage_sessioncoming_fork.go`). The piece that starts a text
draws at once; every later piece is in the transcript at once and
drawn with the others that came meanwhile. Anything else the session
does draws at once. The HTML marks the text (`<div class="sp-text"
data-coming="true">`), drawn as the Markdown of what has come so far.

Facts, from real sessions of Claude Code 2.1.357 through the host
(`testdata/real-partial.jsonl` has their lines in their order, with
invented text): pieces come about 19 a second and in bursts, up to ten
within 10 ms; an interrupt in the middle of a text still brings the
text's whole line, with exactly what was written, then the stops and a
result whose `terminal_reason` is `aborted_streaming`; a claude given
an option it does not know writes no line and exits with code 1 and
`error: unknown option '…'` on stderr, which the stopped card shows, so
a Claude Code from before the flag fails in the panel's words.

Measured and rejected: one draw for every piece. A draw of the panel
draws all 200 items it shows and took 20 ms on a transcript of tool
calls and short texts, 190 ms on one of long Markdown texts. At a real
reply's arrival times that was 38% of the app's loop on the first and
12 s of drawing for a reply of 3 s on the second; merged it is 22 draws
and 14%, and 13 draws and 70%. The fake writes 450 pieces at once: two
draws where there were 450.

Limits. A reply in pieces is about fifteen times the bytes of the same
reply whole. The host holds 1 MB for a client before a send to it waits
("slk takes its sessions up again"): a slk that stops reading holds the
others once about two and a half minutes of streaming replies wait for
it, for at most the 10 s after which the host drops it. Measured through a host
with the fake: a client that reads nothing took 8,121 bytes (18 pieces
of text) before the host waited on it with the socket's own 8 kB, and
1,048,460 bytes (3,248 pieces, seven long replies) with 1 MB. That is
macOS, where the host runs. Linux gives less than is asked: in the
behaviour tests' container the host held 510,842 bytes for such a
client, and 44,025 with nothing asked. A draw rendered every text's
Markdown again, which made a transcript of long texts slow to draw; the
next section ends that.
Not known: what claude writes when the API fails in the middle of a
message and it asks again. If it starts the message over in pieces, the
first try's text stays above the second's.

Checks: `tools/claude-host/test_host.py` (the whole argv, the fake's
pieces, the replay with no piece, a stuck and a slow client, a claude
that does not know the flag); `internal/claudesession`'s
`TestComing_*`; `internal/gui`'s
`TestRenderSessionPanel_ATextThatIsStillComing`; `internal/ui`'s
`TestSessionPanelOf_ATextThatIsStillComing` and
`TestClaudeEvent_ATextThatComesDrawsThePanelAtMostOnceAWhile`.
