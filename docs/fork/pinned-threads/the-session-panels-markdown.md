### The session panel's Markdown (rendered in Go)

The assistant's text in the session panel is Markdown: CommonMark with
GitHub's tables, strikethrough, task lists and bare links. slk renders
it to HTML in Go (`internal/markdownhtml`), so the page gets plain HTML
and runs no script for it. The page must work with WebAssembly turned
off (CLAUDE.md): some managed Chromes turn the JavaScript optimizer
off, and with it WebAssembly, which is why T3 Code's own chat (a
WebAssembly Markdown parser and highlighter) renders nothing there.

- **Parser and writer.** goldmark parses; the package's own walk writes
  every element and attribute, from a fixed set (no goldmark HTML
  renderer is registered). Raw HTML in the text is shown as text. A
  link's address must be `http:`, `https:` or `mailto:` with no control,
  space or bidi character, else the link is its text; every link opens
  in a new tab with `rel="noopener noreferrer"`, as a link in a Slack
  message does, and its `title` is its address. Nothing from the text
  becomes an `id`, `name`, `class` or `style`; headings get no anchors;
  an image is never loaded (its alt text and its address, as a link).
- **Code.** A fenced block's first info word, if it is one short word
  of `[A-Za-z0-9_+#.-]`, is its label, and picks a chroma lexer by name
  or alias (`internal/ui/syntax`). chroma's tokens become six classes
  (`hl-c` comment, `hl-k` keyword, `hl-s` string, `hl-n` number,
  `hl-f` function, `hl-o` operator); `session-markdown.css` colours
  them from the page's variables, so a theme file colours them too. A
  `diff` block's lines are marked by kind: `+` on the blue wash, `-` on
  the amber wash, each keeping its sign. A block scrolls sideways
  inside itself. In a table a short cell, a head cell too, keeps to one
  line, and a long one wraps between words: the renderer marks a cell
  that shows more than `longCell` characters `md-long`, and the
  stylesheet keeps such a cell from 184 px (about that many characters)
  to 384 px wide, a word wider than that breaking inside it, and
  balances its lines so no word stands alone on the last. A table
  still wider than the panel scrolls sideways inside itself: no text is
  cut, and the panel never scrolls sideways. Rejected: wrapping every
  cell as far as its words allow, as T3 Code does, which drew a table
  of nine columns with rows six lines high and mostly blank, and a
  two-word name on two lines beside a long cell.
- **Caps.** 1 MB of text (the rest is cut, and a line says so; the
  transcript keeps 20,000 characters an item anyway); quotes and lists
  nest as elements 12 deep, and a line opens at most 64 markers (the
  rest is text), so the parser's nesting is bounded too; 20,000 table
  cells in a text (goldmark fills a short row out to its table's width,
  so a wide head over many one-character lines would cost a billion
  cells: past the budget the table ends and its further lines are
  text); 256 KB of link addresses; chroma highlights 64 KB a block,
  256 KB a text and 100 ms a text, the rest is plain. Measured on 23
  hostile 1 MB inputs: each renders in under 0.6 s, the output under
  8x its size (`TestRender_Bounds`).
- **Streaming.** Each prefix of a text renders as well-formed HTML of
  the fixed set, and a top-level block that a later block follows
  renders as it does in the whole text (`TestRender_EveryPrefix`). Not
  held: a reference link (`[x]`) whose definition comes later turns
  into a link then, and a list stays one open block until something
  else follows it (an item can make it loose).
- **The reader's own prompt** is shown as typed: escaped, its line
  breaks kept, no Markdown.

Rejected: a Markdown library in the page's JavaScript (every string's
safety would move to the browser, and the page loads no third-party
script); a WebAssembly parser or highlighter (what fails in the managed
Chrome); a hand-written renderer (goldmark comes through the module
proxy the repo already uses); chroma's own HTML with inline styles (the
page's CSP is `style-src 'self'`, and its class names are its own, not
the page's).

Checks: `internal/markdownhtml`'s tests (each construct, the usual XSS
corpus, every prefix, the bounds); `session-markdown.mjs` (every
construct rendered from the fake claude's `write markdown`, hostile
marks as text, a link's click and the still rule on a new one, wide
blocks scroll inside, the transcript stays at its end); `tables.mjs`
(a table's lines, padding, row heights and the room around it, beside a
Slack message's table; at 1440 and 760 no cell's text is cut, a short
cell is on one line and no row of nine columns is over two lines);
`no-wasm.mjs` (the page in a Chrome with V8's `--jitless`, which leaves
no `WebAssembly`); a `static.mjs` row fails on any asset that names
WebAssembly.
