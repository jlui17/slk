package gui

import "testing"

// The search's part escapes the query and its terms, and is empty with
// no search.
func TestRenderSearchHereEscapes(t *testing.T) {
	got := renderSearchHere(SearchHereState{TeamID: "T1", ChannelID: "C1", Query: `"><img src=x>`, Terms: []string{`"><img`, "x>"}, Index: 1, Count: 3, MessageTS: "2.0"})
	want := `<div data-place="T1 C1/" data-query="&#34;&gt;&lt;img src=x&gt;" data-terms="&#34;&gt;&lt;img` + "\n" + `x&gt;" data-index="1" data-count="3" data-ts="2.0"></div>`
	if got != want {
		t.Errorf("got\n %s\nwant\n %s", got, want)
	}
	if renderSearchHere(SearchHereState{TeamID: "T1", ChannelID: "C1"}) != "" {
		t.Error("no search should render nothing")
	}
}
