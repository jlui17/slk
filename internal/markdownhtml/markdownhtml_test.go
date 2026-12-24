package markdownhtml

import (
	"bytes"
	"fmt"
	"html"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/yuin/goldmark/text"
)

// allowed is every element the renderer writes and, for each, the
// attributes it may carry and the values each may take ("" any).
var allowed = map[string]map[string][]string{
	"p": {"class": {"md-raw", "md-cut", "md-item-p"}}, "h1": {}, "h2": {}, "h3": {}, "h4": {}, "h5": {}, "h6": {},
	"strong": {}, "em": {}, "del": {}, "code": {}, "pre": {}, "blockquote": {}, "ul": {}, "ol": {"start": {""}},
	"li": {"class": {"md-task"}}, "hr": {}, "br": {}, "table": {}, "thead": {}, "tbody": {}, "tr": {},
	"th": {"class": cellClasses}, "td": {"class": cellClasses},
	"div":    {"class": {"md-code", "md-table"}},
	"span":   {"class": {"md-lang", "md-img", "md-imgw", "md-box", "md-box md-done", "hl-c", "hl-k", "hl-s", "hl-n", "hl-f", "hl-o", "d-add", "d-del", "d-hunk", "d-meta", "d-ctx"}, "role": {"img"}, "aria-label": {"Done", "Not done"}},
	"a":      {"href": {""}, "target": {"_blank"}, "rel": {"noopener noreferrer"}, "title": {""}},
	"button": {"type": {"button"}, "class": {"md-copy"}, "title": {"Copy the code"}},
}

var cellClasses = []string{"md-r", "md-c", "md-long", "md-r md-long", "md-c md-long"}

var void = map[string]bool{"hr": true, "br": true}

var tagRE = regexp.MustCompile(`^<(/?)([a-z0-9]+)((?: [a-z-]+="[^"<>]*")*)>`)
var attrRE = regexp.MustCompile(` ([a-z-]+)="([^"<>]*)"`)

// wellFormed says what is wrong with out as the renderer's HTML: every
// "<" starts a tag of the allowed set, with only its attributes and
// values, tags balance, a link's address is one SafeURL takes, and no
// ">" or quote stands in text unescaped.
func wellFormed(out string) error {
	var stack []string
	for i := 0; i < len(out); {
		switch out[i] {
		case '>':
			return fmt.Errorf("a bare > at %d: %q", i, around(out, i))
		case '<':
		default:
			i++
			continue
		}
		m := tagRE.FindStringSubmatch(out[i:])
		if m == nil {
			return fmt.Errorf("not a tag at %d: %q", i, around(out, i))
		}
		name := m[2]
		attrs, ok := allowed[name]
		if !ok {
			return fmt.Errorf("element %s", name)
		}
		if m[1] == "/" {
			if m[3] != "" || len(stack) == 0 || stack[len(stack)-1] != name {
				return fmt.Errorf("</%s> closes %v at %d", name, stack, i)
			}
			stack = stack[:len(stack)-1]
		} else {
			for _, a := range attrRE.FindAllStringSubmatch(m[3], -1) {
				vals, ok := attrs[a[1]]
				if !ok {
					return fmt.Errorf("attribute %s on %s", a[1], name)
				}
				if vals[0] != "" && !contains(vals, a[2]) {
					return fmt.Errorf("%s=%q on %s", a[1], a[2], name)
				}
				if a[1] == "href" && !SafeURL(html.UnescapeString(a[2])) {
					return fmt.Errorf("href %q", a[2])
				}
				if a[1] == "start" && strings.Trim(a[2], "0123456789") != "" {
					return fmt.Errorf("start %q", a[2])
				}
			}
			if name == "a" && !strings.Contains(m[3], ` rel="noopener noreferrer"`) {
				return fmt.Errorf("a link with no rel: %s", m[0])
			}
			if !void[name] {
				stack = append(stack, name)
			}
		}
		i += len(m[0])
	}
	if len(stack) > 0 {
		return fmt.Errorf("left open: %v", stack)
	}
	return nil
}

func contains(xs []string, x string) bool {
	for _, v := range xs {
		if v == x {
			return true
		}
	}
	return false
}

func around(s string, i int) string {
	return s[max(0, i-30):min(len(s), i+30)]
}

// copyButton ends every code block.
const copyButton = `<button type="button" class="md-copy" title="Copy the code">Copy</button>`

func TestRender_EachConstruct(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{"# One", "<h1>One</h1>"},
		{"### Three", "<h3>Three</h3>"},
		{"###### Six", "<h6>Six</h6>"},
		{"Setext\n===", "<h1>Setext</h1>"},
		{"one\ntwo", "<p>one\ntwo</p>"},
		{"one  \ntwo", "<p>one<br>two</p>"},
		{"one\\\ntwo", "<p>one<br>two</p>"},
		{"a **bold** b", "<strong>bold</strong>"},
		{"a __bold__ b", "<strong>bold</strong>"},
		{"a *it* b", "<em>it</em>"},
		{"a _it_ b", "<em>it</em>"},
		{"a ~~gone~~ b", "<del>gone</del>"},
		{"a `x < y` b", "<code>x &lt; y</code>"},
		{"```\nplain <b>\n```", `<div class="md-code"><pre><code>plain &lt;b&gt;</code></pre>` + copyButton + `</div>`},
		{"```go\nx := 1\n```", `<div class="md-code"><span class="md-lang">go</span><pre><code>x <span class="hl-o">:=</span> <span class="hl-n">1</span></code></pre>` + copyButton + `</div>`},
		{"```nosuchlanguage\nx := 1\n```", `<span class="md-lang">nosuchlanguage</span><pre><code>x := 1</code></pre>`},
		{"    indented\n    code", `<div class="md-code"><pre><code>indented
code</code></pre>` + copyButton + `</div>`},
		{"```py\n# note\ns = 'a'\n```", `<span class="hl-c"># note</span>`},
		{"```py\ns = 'a'\n```", `<span class="hl-s">'a'</span>`},
		{"```diff\n@@ -1 +1 @@\n-old\n+new\n ctx\n```", `<span class="d-hunk">@@ -1 +1 @@</span><span class="d-del">-old</span><span class="d-add">+new</span><span class="d-ctx"> ctx</span>`},
		{"> quoted", "<blockquote><p>quoted</p></blockquote>"},
		{"- a\n- b", "<ul><li>a</li><li>b</li></ul>"},
		{"1. a\n2. b", "<ol><li>a</li><li>b</li></ol>"},
		{"3. a\n4. b", `<ol start="3"><li>a</li><li>b</li></ol>`},
		{"- a\n  - b\n    - c", "<ul><li>a\n<ul><li>b\n<ul><li>c</li></ul></li></ul></li></ul>"},
		{"- a\n\n- b", `<ul><li><p class="md-item-p">a</p></li><li><p class="md-item-p">b</p></li></ul>`},
		{"- a\n\n  > q", `<li><p class="md-item-p">a</p><blockquote><p>q</p></blockquote></li>`},
		{"- [ ] todo\n- [x] done", `<ul><li class="md-task"><span class="md-box" role="img" aria-label="Not done"></span>todo</li><li class="md-task"><span class="md-box md-done" role="img" aria-label="Done"></span>done</li></ul>`},
		{"[site](https://example.com/a?b=1&c=2)", `<a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer" title="https://example.com/a?b=1&amp;c=2">site</a>`},
		{"<https://example.com>", `<a href="https://example.com" target="_blank" rel="noopener noreferrer" title="https://example.com">https://example.com</a>`},
		{"see https://example.com/x.", `<a href="https://example.com/x" target="_blank" rel="noopener noreferrer" title="https://example.com/x">https://example.com/x</a>.`},
		{"see www.example.com", `<a href="http://www.example.com"`},
		{"mail a@example.com", `<a href="mailto:a@example.com" target="_blank" rel="noopener noreferrer" title="mailto:a@example.com">a@example.com</a>`},
		{"| a | b | c |\n|:--|:-:|--:|\n| 1 | 2 | 3 |", `<div class="md-table"><table><thead><tr><th>a</th><th class="md-c">b</th><th class="md-r">c</th></tr></thead><tbody><tr><td>1</td><td class="md-c">2</td><td class="md-r">3</td></tr></tbody></table></div>`},
		{"---", "<hr>"},
		{"![a cat](https://example.com/cat.png)", `<span class="md-img"><span class="md-imgw">Image</span> a cat · <a href="https://example.com/cat.png" target="_blank" rel="noopener noreferrer" title="https://example.com/cat.png">https://example.com/cat.png</a></span>`},
		{"![local](cat.png)", `<span class="md-img"><span class="md-imgw">Image</span> local · cat.png</span>`},
		{"[![a](https://e.com/i.png)](https://e.com)", `<a href="https://e.com" target="_blank" rel="noopener noreferrer" title="https://e.com"><span class="md-img"><span class="md-imgw">Image</span> a · https://e.com/i.png</span></a>`},
		{"a &amp; b &lt; c", "<p>a &amp; b &lt; c</p>"},
		{`\*not\*`, "<p>*not*</p>"},
	} {
		got := Render(c.in)
		if !strings.Contains(got, c.want) {
			t.Errorf("%q:\n got %s\nwant %s", c.in, got, c.want)
		}
		if err := wellFormed(got); err != nil {
			t.Errorf("%q: %v\n%s", c.in, err, got)
		}
	}
}

// A table cell that shows more than longCell characters is marked
// md-long, a head cell as a body cell, beside its column's alignment.
// What counts is what the reader sees: a link's address, the marks of
// bold and code, and an entity's spelling are not characters of the cell.
func TestRender_LongCellIsMarked(t *testing.T) {
	short := strings.Repeat("a", longCell)
	long := short + "a"
	for _, c := range []struct{ name, cell, want string }{
		{"as many characters as a short cell may show", short, "<td>"},
		{"one more", long, `<td class="md-long">`},
		{"words", "the nightly batch over every dock", `<td class="md-long">`},
		{"a link's address is not counted", "[" + short + "](https://example.com/an-address-longer-than-a-cell)", "<td>"},
		{"a link's text is", "[" + long + "](https://example.com)", `<td class="md-long">`},
		{"bold and code marks are not counted", "**" + short[:20] + "**`" + short[:10] + "`", "<td>"},
		{"an entity is one character", short[:29] + "&amp;", "<td>"},
		{"an escaped pipe is one character", short[:29] + `\|`, "<td>"},
		{"a letter of several bytes is one character", strings.Repeat("é", longCell), "<td>"},
	} {
		got := Render("| h |\n|---|\n| " + c.cell + " |")
		if !strings.Contains(got, "<tbody><tr>"+c.want) {
			t.Errorf("%s: the cell is not %s in %s", c.name, c.want, got)
		}
	}
	got := Render("| " + long + " | " + short + " | " + long + " |\n|---|--:|:-:|\n| a | " + long + " | b |")
	want := `<thead><tr><th class="md-long">` + long + `</th><th class="md-r">` + short + `</th><th class="md-c md-long">` + long + `</th></tr></thead>` +
		`<tbody><tr><td>a</td><td class="md-r md-long">` + long + `</td><td class="md-c">b</td></tr></tbody>`
	if !strings.Contains(got, want) {
		t.Errorf("head and aligned cells:\n got %s\nwant %s", got, want)
	}
}

// The usual Markdown XSS corpus, and the page's own rules: nothing in the
// text becomes markup the renderer did not mean.
func TestRender_HostileTextIsText(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{"<script>alert(1)</script>", `<p class="md-raw">&lt;script&gt;alert(1)&lt;/script&gt;</p>`},
		{"hi <script>alert(1)</script>", "<p>hi &lt;script&gt;alert(1)&lt;/script&gt;</p>"},
		{`<img src=x onerror="alert(1)">`, `&lt;img src=x onerror=&quot;alert(1)&quot;&gt;`},
		{`a <img src=x onerror=alert(1)> b`, `a &lt;img src=x onerror=alert(1)&gt; b`},
		{"[x](javascript:alert(1))", "<p>x</p>"},
		{"[x](JaVaScRiPt:alert(1))", "<p>x</p>"},
		{"[x](  javascript:alert(1))", "<p>x</p>"},
		{"[x](&#106;avascript:alert(1))", "<p>x</p>"},
		{"[x](&#x6A;avascript:alert(1))", "<p>x</p>"},
		{"[x](java&#x09;script:alert(1))", "<p>x</p>"},
		{"[x](javascript&colon;alert(1))", "<p>x</p>"},
		{"[x](data:text/html;base64,PHNjcmlwdD4=)", "<p>x</p>"},
		{"[x](file:///etc/passwd)", "<p>x</p>"},
		{"[x](vbscript:msgbox)", "<p>x</p>"},
		{"[x](/relative/path)", "<p>x</p>"},
		{"[x](//evil.example)", "<p>x</p>"},
		{"[x](https://exa\u202emple.com)", "<p>x</p>"},
		{"[x](<https://exa\u0007mple.com>)", "<p>x</p>"},
		{"[x](<https://exa mple.com>)", "<p>x</p>"},
		{"[x](https:)", "<p>x</p>"},
		{"[x]: javascript:alert(1)\n\n[x]", "<p>x</p>"},
		{`<a href="javascript:alert(1)">x</a>`, `&lt;a href=&quot;javascript:alert(1)&quot;&gt;x&lt;/a&gt;`},
		{`<a href="https://e.com">x</a>`, `&lt;a href=&quot;https://e.com&quot;&gt;x&lt;/a&gt;`},
		{"<javascript:alert(1)>", "<p>javascript:alert(1)</p>"},
		{"<file:///etc/passwd>", "<p>file:///etc/passwd</p>"},
		{"<data:text/html,x>", "<p>data:text/html,x</p>"},
		{"<ftp://e.com/x>", "<p>ftp://e.com/x</p>"},
		{`[x](https://e.com "a" onmouseover="alert(1)")`, `title="https://e.com"`},
		{`[x](https://e.com "\"><script>alert(1)</script>")`, `<a href="https://e.com" target="_blank" rel="noopener noreferrer" title="https://e.com">x</a>`},
		{"[x](https://e.com/\"onmouseover=\"alert(1))", `href="https://e.com/%22onmouseover=%22alert(1)"`},
		{"```\"><script>alert(1)</script>\nx\n```", `<div class="md-code"><pre><code>x</code></pre>` + copyButton + `</div>`},
		{"```go\" onload=\"x\nx\n```", `<div class="md-code"><pre><code>x</code></pre>` + copyButton + `</div>`},
		{"```" + strings.Repeat("a", 40) + "\nx\n```", `<div class="md-code"><pre><code>x</code></pre>` + copyButton + `</div>`},
		{"<!-- a comment -->", `<p class="md-raw">&lt;!-- a comment --&gt;</p>`},
		{"a <!-- c --> b", "a &lt;!-- c --&gt; b"},
		{"<![CDATA[<script>x</script>]]>", "&lt;![CDATA[&lt;script&gt;x&lt;/script&gt;]]&gt;"},
		{"<?php echo 1; ?>", "&lt;?php echo 1; ?&gt;"},
		{"<style>body{display:none}</style>", "&lt;style&gt;body{display:none}&lt;/style&gt;"},
		{"<iframe src=https://e.com>", "&lt;iframe src=https://e.com&gt;"},
		{"<div id=x class=y style=z>t</div>", "&lt;div id=x class=y style=z&gt;t&lt;/div&gt;"},
		{"# Heading {#custom-id}", "<h1>Heading {#custom-id}</h1>"},
		{"text <b", "<p>text &lt;b</p>"},
		{"text <a href=\"https://e.com", "<p>text &lt;a href=&quot;https://e.com</p>"},
		{"![x](javascript:alert(1))", `<span class="md-img"><span class="md-imgw">Image</span> x · javascript:alert(1)</span>`},
		{"![x\" onerror=\"alert(1)](https://e.com/i.png)", `Image</span> x&quot; onerror=&quot;alert(1) · `},
	} {
		got := Render(c.in)
		if !strings.Contains(got, c.want) {
			t.Errorf("%q:\n got %s\nwant %s", c.in, got, c.want)
		}
		if err := wellFormed(got); err != nil {
			t.Errorf("%q: %v\n%s", c.in, err, got)
		}
		for _, bad := range []string{"<script", "<img", "<iframe", "<style", "<input", "<div id", `href="javascript`, `href="data`} {
			if strings.Contains(strings.ToLower(got), bad) {
				t.Errorf("%q gave %q: %s", c.in, bad, got)
			}
		}
	}
}

func TestSafeURL(t *testing.T) {
	for in, want := range map[string]bool{
		"https://example.com": true, "HTTP://EXAMPLE.COM/x": true, "mailto:a@b.c": true,
		"javascript:alert(1)": false, " https://e.com": false, "https://e.com/\x00": false, "https://e.com/\u2066x": false,
		"https://": false, "http:": false, "ftp://e.com": false, "data:,x": false, "/x": false, "": false, "https://e.com/\u0085": false,
	} {
		if SafeURL(in) != want {
			t.Errorf("SafeURL(%q) = %v", in, !want)
		}
	}
}

// everyConstruct is a reply with each construct the panel draws.
const everyConstruct = "# Release notes\n\nThe build **passes** now, with *one* change and ~~no~~ `make check` run.\nA second line.\n\n## What changed\n\n- Read the [design doc](https://example.com/design)\n- [x] Fixed the cache\n- [ ] Write the docs\n  1. First the summary\n  2. Then the table\n\n> A quote from the thread,\n> on two lines.\n\n| File | Lines | State |\n|:--|--:|:-:|\n| cache.go | 120 | done |\n| page.js | 8 | open |\n\n```go\n// Hit says whether key is cached.\nfunc (c *Cache) Hit(key string) bool {\n\treturn c.m[key] != nil && len(key) > 3\n}\n```\n\n```diff\n@@ -1,2 +1,2 @@\n-old line\n+new line\n context\n```\n\n---\n\n![The chart](https://example.com/chart.png) and <https://example.com/run/42>.\n"

// A reply arrives in pieces: every prefix renders well formed, and a
// top-level block that a later block follows renders as it does in the
// whole text (see Render's doc for what is not held).
func TestRender_EveryPrefix(t *testing.T) {
	docs := []string{everyConstruct,
		"Para one with **bold and `code` then\n\n```py\nunclosed = 'fence'\n",
		"| a | b |\n|---|---|\n| 1 | 2 |\n\n- item cut in the mid",
		"> quote\n>> deeper\n\n1) one\n2) two\n\n<div>raw</div>\n\nend",
	}
	for _, doc := range docs {
		final := blocks(doc)
		runes := []rune(doc)
		for n := 0; n <= len(runes); n++ {
			p := string(runes[:n])
			out := Render(p)
			if err := wellFormed(out); err != nil {
				t.Fatalf("prefix %q: %v\n%s", p, err, out)
			}
			got := blocks(p)
			for i := 0; i+1 < len(got); i++ {
				if i >= len(final) || got[i] != final[i] {
					t.Fatalf("prefix %q: block %d is\n%s\nnot as in the whole text\n%s", p, i, got[i], final[min(i, len(final)-1)])
				}
			}
		}
	}
}

// blocks is the HTML of each top-level block of src.
func blocks(src string) []string {
	doc := md.Parser().Parse(text.NewReader([]byte(src)))
	var out []string
	for c := doc.FirstChild(); c != nil; c = c.NextSibling() {
		var b bytes.Buffer
		(&walk{started: time.Now()}).render(&b, []byte(src), c)
		out = append(out, b.String())
	}
	return out
}

// Hostile sizes and depths render in bounded time and size.
func TestRender_Bounds(t *testing.T) {
	mb := MaxInput
	cases := map[string]string{
		"10k nested quotes":        strings.Repeat(">", 10000) + " deep",
		"1 MB of >":                strings.Repeat(">", mb),
		"1 MB of nested lists":     strings.Repeat("- ", mb/2),
		"1 MB of ordered lists":    strings.Repeat("1. ", mb/3),
		"quote and list mixed":     strings.Repeat("> - ", mb/4),
		"indented lists":           nestedList(700),
		"1 MB of [":                strings.Repeat("[", mb),
		"1 MB of emphasis":         strings.Repeat("*a _b ", mb/6),
		"1 MB of backticks":        strings.Repeat("`a ``", mb/5),
		"1 MB of <":                strings.Repeat("<a ", mb/3),
		"1 MB of comments":         strings.Repeat("<!-- ", mb/5),
		"1 MB of links":            strings.Repeat("[a](https://e.com) ", mb/19),
		"1 MB of bare links":       strings.Repeat("www.e.com ", mb/10),
		"wide table padding":       "|" + strings.Repeat("a|", 2000) + "\n|" + strings.Repeat("-|", 2000) + "\n" + strings.Repeat("x\n", (mb-8000)/2),
		"many tables":              strings.Repeat("|"+strings.Repeat("a|", 30)+"\n|"+strings.Repeat("-|", 30)+"\n"+strings.Repeat("x\n", 30)+"\n", mb/250),
		"reference amplification":  "[r]: https://example.com/" + strings.Repeat("a", 1000) + "\n\n" + strings.Repeat("[r] ", mb/4),
		"1 MB code block":          "```go\n" + strings.Repeat("x := \"a\" // c\n", mb/16) + "```",
		"many code blocks":         strings.Repeat("```js\nvar a = 1;\n```\n", mb/24),
		"1 MB diff":                "```diff\n" + strings.Repeat("+a\n-b\n", mb/6) + "```",
		"over 1 MB":                strings.Repeat("word ", mb/4),
		"entities":                 strings.Repeat("&quot;", mb/6),
		"html block lines":         "<div>\n" + strings.Repeat("\"<>\n", mb/4),
		"unclosed fence of quotes": "```\n" + strings.Repeat("\"", mb),
	}
	for name, in := range cases {
		t.Run(name, func(t *testing.T) { bounded(t, name, in) })
	}
	if out := Render(strings.Repeat(">", 10000) + " deep"); strings.Count(out, "<blockquote>") != maxDepth {
		t.Errorf("10k quotes drew %d quotes", strings.Count(out, "<blockquote>"))
	}
	if out := Render(strings.Repeat("a ", mb)); !strings.HasSuffix(out, `<p class="md-cut">The rest of this text, past 1 MB, is not shown.</p>`) {
		t.Error("a text over 1 MB does not say it was cut")
	}
	big := "|" + strings.Repeat("a|", 100) + "\n|" + strings.Repeat("-|", 100) + "\n" + strings.Repeat("x\n", 1000)
	if out := Render(big); strings.Count(out, "<td>") > maxCells || !strings.Contains(out, "</table></div><p>x\nx\n") {
		t.Errorf("a table of 100,000 cells drew %d cells, and its other rows as text: %v", strings.Count(out, "<td>"), strings.Contains(out, "</table></div><p>x\nx\n"))
	}
}

func bounded(t *testing.T, name, in string) {
	start := time.Now()
	out := Render(in)
	took := time.Since(start)
	if took > 3*time.Second {
		t.Errorf("%s: took %v", name, took)
	}
	if len(out) > 8*len(in)+64<<10 || len(out) > 16<<20 {
		t.Errorf("%s: %d bytes out of %d", name, len(out), len(in))
	}
	if err := wellFormed(out); err != nil {
		t.Errorf("%s: %v", name, err)
	}
	t.Logf("%s: %d bytes in, %d out, %v", name, len(in), len(out), took.Round(time.Millisecond))
}

func nestedList(depth int) string {
	var b strings.Builder
	for i := range depth {
		b.WriteString(strings.Repeat("  ", i) + "- x\n")
	}
	return b.String()
}

// Only part of a long block is highlighted; all of it is shown.
func TestRender_HighlightIsCapped(t *testing.T) {
	code := strings.Repeat("x := 1\n", maxHighlight/7+1000)
	out := Render("```go\n" + code + "```")
	if strings.Count(out, `<span class="hl-o">:=</span>`) > maxHighlight/7+1 {
		t.Errorf("highlighted %d lines", strings.Count(out, `class="hl-o"`))
	}
	if strings.Count(out, ":=") != strings.Count(code, ":=") {
		t.Error("lines past the cap are not shown")
	}
}

// A render says whether the highlighting had its time. One that had is
// what the text alone gives, so it can be kept for the text; one that
// ran out shows all the code, plain from where the time ended, and says
// so: the same text may render with more of it highlighted another time.
func TestRenderInTime_SaysWhenTheHighlightingRanOutOfTime(t *testing.T) {
	src := "Before.\n\n```go\nx := 1\n```\n\n```diff\n+a\n```"
	out, inTime := RenderInTime(src)
	if !inTime || out != Render(src) || !strings.Contains(out, `<span class="hl-o">:=</span>`) {
		t.Errorf("in time %t, want true and Render's HTML with the code highlighted:\n%s", inTime, out)
	}
	late, inTime := renderSince(src, time.Now().Add(-time.Second))
	if inTime || strings.Contains(late, `class="hl-`) || !strings.Contains(late, "x := 1") {
		t.Errorf("a render that began a second ago: in time %t, want false and the code plain:\n%s", inTime, late)
	}
	// A text with nothing to highlight has no time to run out of.
	if _, inTime := renderSince("No code here.", time.Now().Add(-time.Second)); !inTime {
		t.Error("a text with no code says it ran out of time")
	}
}
