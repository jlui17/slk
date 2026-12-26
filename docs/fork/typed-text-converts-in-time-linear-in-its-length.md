## Typed text converts in time linear in its length

`mrkdwn.Convert` turns what the user typed into the rich_text block
Slack receives. It runs inside `App.Update` on every send (the
placeholder, `convertForPlaceholder`) and in the compose preview, so
its time is time the terminal neither draws nor reads a key. Upstream's
parser backtracks: a style marker that never closes is given up and its
text parsed again, and each style opened inside it is parsed again for
every way the markers before it could open. "~_*" sixteen times (48
characters) took over three minutes and froze slk for as long. Its
scans for user names, hosts, link text and `<...>` tokens started at
every word and ran to the end of the run, and its merges copied a
line's text, or every line before, once per element: quadratic in a
long run or in many lines.

The fix keeps upstream's grammar and adds a memo for one parse
(`parseMemo`, `parser_fork.go`): each token is lexed once; a styled run
is parsed once per position, marker and preceding token kind, and
hands back its elements for any style around it (styles only add);
a run inside a run is kept as a reference and expanded once by the
outermost run, since nesting is as deep as the text is long; each
memoized repetition is walked once, and one that reaches a position
already walked takes its end; a host with no dot or no TLD fails before
the path is parsed. `Convert` merges elements with linear rewrites of
upstream's merges (`util_fork.go`); blockkit's drawing paths still call
upstream's `Merge`. Nothing a parse returns changes:

- `TestMemoChangesNoConversion` converts every string literal in the
  tests of the packages that convert text, every text of up to five
  characters over the style markers, every text of up to four over the
  characters of URLs and mentions, and 3,000 random texts, with the
  memo and without: 77,179 texts, all equal.
- `TestLinearMergesMatchUpstream` compares the linear merges with
  upstream's on 100,000 random element runs.
- Measured once against a copy of `main`'s package, not kept:
  891,547 texts (the test literals; every text of up to six characters
  over the style markers, `>`, a space, a newline and a letter; every
  text of up to five over 14 URL and mention characters; 7,000 random
  texts of up to 40 pieces), all equal.

Measured (`TestConvertTakesTimeLinearInTheText`, `tools/go.sh` on a
Mac): "~_*" x16 from over three minutes to 0.3 ms; the 46-character
mixed openers from 1.1 s to under 2 ms; 40 KB of "~_*", "~a_",
"a *b _c ~d " or "a." from not finishing in 10 s to 170-430 ms; 40 KB
of "*a* b\n" from 4.3 s to under 300 ms; 40 KB of prose from 550 ms
to under 90 ms. Slack truncates a message's text at 40,000 characters.

Rejected:

- **A hand-written parser in place of upstream's.** It could convert
  40 KB in milliseconds, as the thread page's renderer does
  (`internal/gui/mrkdwn.go`), where with the memo upstream's parser
  combinators still build parsers on each call: about 2 µs a character
  for prose and 11 for the worst text measured. But it would have to
  reproduce every rule of upstream's grammar, quirks included, and
  upstream's fixes to that grammar would stop reaching slk.
- **Running the conversion off the update loop, or under a deadline.**
  The send would still wait minutes, or go out converted differently
  from what the user typed.

Limits: a parse without a memo (`TypesAsBareUrl`) takes upstream's own
steps, which is fine for one URL. The memo holds about 100 bytes a
character, and its maps, for the length of one conversion.
