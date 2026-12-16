package gui

import "testing"

// The live part names each line's column by its place and escapes the
// line, which carries an app's own status text.
func TestLivePartEscapesItsLines(t *testing.T) {
	store, srv := serveTest(t, nil)
	store.SetLive(Live{TeamID: "T1", ChannelID: "C1", Channel: `<b>Ada</b> is typing...`, ThreadChannelID: "C1", ThreadTS: "1.0", Thread: `Atlas is "on it" & <i>`})
	_, body := get(t, srv.URL()+"part/live")
	want := `<div class="live"><p data-place="T1 C1/">&lt;b&gt;Ada&lt;/b&gt; is typing...</p><p data-place="T1 C1/1.0">Atlas is &#34;on it&#34; &amp; &lt;i&gt;</p></div>`
	if body != want {
		t.Errorf("live part\n%s\nwant\n%s", body, want)
	}
}
