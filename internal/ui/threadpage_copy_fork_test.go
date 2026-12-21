package ui

import (
	"html"
	"regexp"
	"testing"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// pageCopiedOf is the text the outcome of the page's action id gives the
// page to put on the browser's clipboard, "" when it gives none.
func pageCopiedOf(t *testing.T, pageURL, id string) string {
	t.Helper()
	m := regexp.MustCompile(`<i data-id="` + id + `" data-state="[a-z]+" data-copied="([^"]*)">`).FindStringSubmatch(pageParts(t, pageURL, "outcomes"))
	if m == nil {
		return ""
	}
	return html.UnescapeString(m[1])
}

// slk gui has no terminal: slk's copy writes into nothing a browser can
// read (its program's output is io.Discard). So a copy the page asks for
// gives the page what slk copied, once slk copied it, and the page puts
// it on the browser's clipboard: the message's text, its link, the code
// block or URL, the huddle link.
func TestPageCopyGivesThePageWhatSlkCopied(t *testing.T) {
	for _, tc := range []struct {
		name, thread, ts string
		what             string
		piece            int
	}{
		{"text", "1.0", "3.0", gui.CopyText, 0},
		{"link", "1.0", "3.0", gui.CopyLink, 0},
		{"code block", "1.0", "2.0", gui.CopyPiece, 1},
		{"URL", "", "6.0", gui.CopyPiece, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app, w, pageURL := moreApp(t)
			pieces := ""
			if tc.what == gui.CopyPiece {
				m, _ := app.pageMessage(gui.Target{ThreadTS: tc.thread, MessageTS: tc.ts})
				pieces = piecesDigest(messages.Copyables(m))
			}
			msgs := pageAct(t, app, moreOn(gui.ActionCopy, "c1", tc.thread, tc.ts, &gui.Copy{What: tc.what, Piece: tc.piece, Pieces: pieces}))
			runBack(app, msgs)
			if len(w.copied) != 1 {
				t.Fatalf("slk copied %q, want one write", w.copied)
			}
			if got := pageCopiedOf(t, pageURL, "c1"); got != w.copied[0] {
				t.Errorf("the page is given %q to copy, slk copied %q", got, w.copied[0])
			}
		})
	}
	t.Run("huddle link", func(t *testing.T) {
		app, f, pageURL := headerApp(t)
		pageRun(t, app, onThread(gui.ActionCommand, "h1", "", command(gui.CommandHuddle)))
		if len(f.clipboard) != 1 {
			t.Fatalf("slk copied %q, want one write", f.clipboard)
		}
		if got := pageCopiedOf(t, pageURL, "h1"); got != f.clipboard[0] {
			t.Errorf("the page is given %q to copy, slk copied %q", got, f.clipboard[0])
		}
	})
	t.Run("a person's huddle link", func(t *testing.T) {
		app, f, pageURL := peoplePage(t)
		runOn(app, pageAct(t, app, profileAct("k1", "1.0", "")))
		runOn(app, pageAct(t, app, gui.Action{Type: gui.ActionCopyProfile, ID: "c1", Target: gui.Target{TeamID: "T1"}, Args: &gui.CopyProfile{User: "U1", What: gui.CopyHuddle}}))
		if len(f.copied) != 1 {
			t.Fatalf("slk copied %q, want one write", f.copied)
		}
		if got := pageCopiedOf(t, pageURL, "c1"); got != f.copied[0] {
			t.Errorf("the page is given %q to copy, slk copied %q", got, f.copied[0])
		}
	})
}
