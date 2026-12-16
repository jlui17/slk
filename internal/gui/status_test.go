package gui

import "testing"

// A status mark carries its words as its label, escaped: they are a
// person's own status text. No glyph, no mark.
func TestStatusMarkEscapesItsWords(t *testing.T) {
	got := statusMark(PersonStatus{Glyph: "🌴", Words: `back <b>"soon"</b>`})
	want := `<span class="pstatus" role="img" title="back &lt;b&gt;&#34;soon&#34;&lt;/b&gt;" aria-label="back &lt;b&gt;&#34;soon&#34;&lt;/b&gt;">🌴</span>`
	if got != want {
		t.Errorf("mark\n%s\nwant\n%s", got, want)
	}
	if got := statusMark(PersonStatus{Words: "In a meeting"}); got != "" {
		t.Errorf("a status with no glyph drew %q", got)
	}
}
