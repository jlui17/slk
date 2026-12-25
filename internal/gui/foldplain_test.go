package gui

import (
	"html"
	"math/rand"
	"strings"
	"testing"
)

// referencePlain is plainOfBody written the plain way: the whole text
// first, then its lines, then each line's words.
func referencePlain(body string) string {
	body = strings.ReplaceAll(body, editedMarkHTML, "")
	var b strings.Builder
	for body != "" {
		i := strings.IndexByte(body, '<')
		if i < 0 {
			i = len(body)
		}
		b.WriteString(html.UnescapeString(body[:i]))
		if body = body[i:]; body == "" {
			break
		}
		j := strings.IndexByte(body, '>')
		if j < 0 {
			break
		}
		tag := body[:j+1]
		body = body[j+1:]
		name := strings.TrimPrefix(strings.Trim(tag, "<>"), "/")
		if i := strings.IndexAny(name, " /"); i >= 0 {
			name = name[:i]
		}
		switch {
		case tag == `<span class="l">`, lineBreakTags[name]:
			b.WriteByte('\n')
		case name == "img":
			if m := altAttr.FindStringSubmatch(tag); m != nil {
				b.WriteString(html.UnescapeString(m[1]))
			}
		}
	}
	var lines []string
	for _, line := range strings.Split(b.String(), "\n") {
		if line = strings.Join(strings.Fields(line), " "); line != "" {
			lines = append(lines, line)
		}
	}
	return strings.Join(lines, "\n")
}

// The text the rules read of a drawn body is the plain reading of it:
// for every message of the corpus, and for bodies made of any of the
// renderer's pieces in any order.
func TestPlainOfBody_IsThePlainReading(t *testing.T) {
	thread, _ := foldCorpus()
	_, bodies := foldBenchBodies(thread)
	pieces := []string{"Berth 4", " ", "\n", "\t", "&lt;b&gt;", "&amp;", "&#39;", "\u00a0", "&nbsp;", "\u2003", "é·", "日本語", "<p>", "</p>", "<br>", "<br/>", "<em>", "</em>", "<li>", "</li>", `<span class="l">`, `<span class="mention">`, "</span>",
		`<img class="emoji" src="x" alt=":tide:">`, `<img src="x" alt="a &amp; b">`, `<img src="x">`, `<img alt="cut>`, `<a href="https://tidewater.invalid/a?b=1&amp;c=2" class="bare-url">`, "</a>", "<hr>", "<pre>", "</pre>", "<h2>", "</h2>", editedMarkHTML, "x", "", "<", ">", "<p", "</div>"}
	rnd := rand.New(rand.NewSource(9))
	for range 20000 {
		var b strings.Builder
		for range rnd.Intn(14) {
			b.WriteString(pieces[rnd.Intn(len(pieces))])
		}
		bodies = append(bodies, b.String())
	}
	for _, body := range bodies {
		if got, want := plainOfBody(body), referencePlain(body); got != want {
			t.Fatalf("the text of %q is\n%q, want\n%q", body, got, want)
		}
	}
}
