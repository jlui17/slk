package gui

import (
	"net/http"
	"reflect"
	"testing"
)

// The page's edit actions arrive with the message they name and their
// own fields; a field of the wrong shape is refused.
func TestEditActionsAreQueued(t *testing.T) {
	_, srv := serveTest(t, nil)
	target := Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", MessageTS: "3.0"}
	const on = `"team":"T1","channel":"C1","thread":"1.0","message":"3.0"`
	for body, want := range map[string]Action{
		`{"type":"begin-edit","id":"b1",` + on + `}`:              {Type: ActionBeginEdit, ID: "b1", Target: target, Args: &BeginEdit{}},
		`{"type":"edit","id":"e1",` + on + `,"text":"new\ntext"}`: {Type: ActionEdit, ID: "e1", Target: target, Args: &Edit{Text: "new\ntext"}},
	} {
		if code, text := write(t, srv, body, nil); code != http.StatusAccepted {
			t.Fatalf("%s: %d %q", body, code, text)
		}
		if got := queued(srv); len(got) != 1 || !reflect.DeepEqual(got[0], want) {
			t.Errorf("%s: queued %+v, want %+v", body, got, want)
		}
	}
	if code, _ := write(t, srv, `{"type":"edit","id":"e2",`+on+`,"text":5}`, nil); code != http.StatusBadRequest {
		t.Errorf("an edit with a number for text: %d, want 400", code)
	}
}

// The edit part carries the message's text as text: markup in it stays
// text, and the line breaks and slk's invisible style edges are kept.
func TestEditSourceIsText(t *testing.T) {
	store, srv := serveTest(t, nil)
	store.SetEditSource(EditSource{ID: "b1", MessageTS: "3.0", Text: "un\ufeff*believ*\ufeffable\n<b>&amp;</b> \"x\""})
	_, body := get(t, srv.URL()+"part/edit")
	want := `<div data-id="b1" data-message="3.0">un` + "\ufeff*believ*\ufeff" + "able\n&lt;b&gt;&amp;amp;&lt;/b&gt; &#34;x&#34;</div>"
	if body != want {
		t.Errorf("edit part\n got  %q\n want %q", body, want)
	}
}
