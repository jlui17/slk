package gui

import (
	"fmt"
	"testing"
)

// The commands part carries names from Slack (a conversation's, a
// workspace's, a saved file's) only escaped, and the flags only when on.
func TestCommandsPartEscapesItsNames(t *testing.T) {
	got := renderCommands(Commands{
		TeamID: "T1", Workspace: `Tide "&" <Bikes>`,
		ChannelID: "C1", ChannelWhere: `in #<b>ops</b>`, Starred: true,
		ThreadChannelID: "C2", ThreadTS: "1.0", ThreadWhere: "in #kiosk",
		SavedID: "AB", SavedName: `slk-thread-"x".md`,
	})
	want := `<div data-workspace="Tide &#34;&amp;&#34; &lt;Bikes&gt;" data-saved="AB" data-saved-name="slk-thread-&#34;x&#34;.md">` +
		`<i data-col="channel" data-place="T1 C1/" data-where="in #&lt;b&gt;ops&lt;/b&gt;" data-starred="1"></i>` +
		`<i data-col="thread" data-place="T1 C2/1.0" data-where="in #kiosk"></i></div>`
	if got != want {
		t.Errorf("commands\n%s\nwant\n%s", got, want)
	}
	if got := renderCommands(Commands{TeamID: "T1", Workspace: "W"}); got != `<div data-workspace="W"></div>` {
		t.Errorf("with nothing open: %s", got)
	}
}

func TestHiddenPartEscapesItsNames(t *testing.T) {
	got := renderHidden(Hidden{TeamID: "T1", Rules: []HiddenRule{{Who: `<i>Ada</i>`, Where: "everywhere", Author: "U1"}}})
	want := `<div data-team="T1"><i data-author="U1" data-channel="" data-who="&lt;i&gt;Ada&lt;/i&gt;" data-where="everywhere"></i></div>`
	if got != want {
		t.Errorf("hidden\n%s\nwant\n%s", got, want)
	}
}

// The page is offered only the newest saved files, each under an id of
// its own.
func TestSavedFilesKeepTheNewest(t *testing.T) {
	s := NewStore()
	var ids []string
	for i := range savedKept + 2 {
		ids = append(ids, s.AddSaved(fmt.Sprintf("f%d.md", i), fmt.Sprintf("/x/f%d.md", i)))
	}
	if _, ok := s.saved.get(ids[1]); ok {
		t.Error("an old file is still offered")
	}
	if f, ok := s.saved.get(ids[len(ids)-1]); !ok || f.name != fmt.Sprintf("f%d.md", savedKept+1) {
		t.Errorf("the newest file is %+v, %v", f, ok)
	}
	if ids[0] == ids[1] || len(ids[0]) < 20 {
		t.Errorf("ids %q and %q", ids[0], ids[1])
	}
}
