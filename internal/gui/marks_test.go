package gui

import (
	"strings"
	"testing"
)

// Every string of a mark is escaped: its place, where, who and text.
func TestRenderMarksEscapesEveryString(t *testing.T) {
	bad := `"><img src=x onerror=alert(1)>`
	got := renderMarks(Marks{TeamID: "T1" + bad, JumpList: true, Listed: true, Error: bad,
		Rows:   []MarkRow{{Letter: "a" + bad, Where: "#" + bad, Author: bad, Excerpt: bad, Place: Target{TeamID: "T1", ChannelID: "C1" + bad, MessageTS: "1.0"}}},
		Landed: MarkLanding{N: 2, Target: Target{TeamID: "T1", ChannelID: "C2", ThreadTS: "1.0", MessageTS: "2.0"}}})
	if strings.Contains(got, "<img") || strings.Count(got, "<i ") != 1 {
		t.Errorf("a string got through unescaped: %s", got)
	}
	for _, want := range []string{`data-jump-list data-listed`, `data-landed="2" data-landed-at="T1 C2/1.0 2.0"`, `data-at="T1 C1&#34;&gt;&lt;img src=x onerror=alert(1)&gt;/ 1.0"`} {
		if !strings.Contains(got, want) {
			t.Errorf("lacks %s\n%s", want, got)
		}
	}
}
