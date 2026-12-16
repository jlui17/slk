package ui

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/statusbar"
	"github.com/gammons/slk/internal/usernames"
)

// moreWorld is what a More menu test watches: what the fakes heard, as
// lines, and what slk's copy wrote to the clipboard.
type moreWorld struct {
	calls  []string
	copied []string
}

const (
	moreLaunch = "https://acme.slack.com/archives/C2/p1700000000000100"
	moreReply  = "https://acme.slack.com/archives/C2/p1700000000000200"
)

// moreApp is an App in team T1 (acme.slack.com), signed in as U1, showing
// #general (C1) with the thread C1/1.0 open beside it, and the page
// reading both, inside herdr. Its messages carry what the More menu
// offers:
//
//   - 1.0, Nadia's, in both columns: a code block, a link to #launches
//     (C2) that opens in slk, a link that does not, and a reaction.
//   - 5.0 in the channel and 2.0 in the thread, the reader's own: two
//     link previews, and a code block.
//   - 3.0 in the thread, Nadia's: a link to #launches.
//
// Permalinks, forwards, preview removals and herdr opens go to fakes
// that record them; joined conversations C2 and D2 are forward
// destinations, C3 is not joined.
func moreApp(t *testing.T) (*App, *moreWorld, string) {
	t.Helper()
	w := &moreWorld{}
	note := func(format string, args ...any) { w.calls = append(w.calls, fmt.Sprintf(format, args...)) }
	parent := messages.MessageItem{
		TS: "1.0", UserID: "U9", UserName: "Nadia", ReplyCount: 2,
		Text:      "totals are off, see ```fmt.Println(total)``` and <" + moreLaunch + "|the launch> or <https://example.com/doc|the doc>",
		Reactions: []messages.ReactionItem{{Emoji: "eyes", UserIDs: []string{"U1", "U9"}, Count: 3, HasReacted: true}},
	}
	previews := []blocks.LegacyAttachment{
		{ID: 1, FromURL: "https://example.com/post", Title: "The post"},
		{ID: 2, FromURL: "https://example.com/other"},
	}
	app := newTestApp(t, withSize(160, 40), withActiveTeam("T1"), withActiveChannel("C1"), withMessages(
		parent,
		messages.MessageItem{TS: "5.0", UserID: "U1", UserName: "Owen", Text: "shipped <https://example.com/post> ```make ship```", LegacyAttachments: previews},
		messages.MessageItem{TS: "6.0", UserID: "U9", UserName: "Nadia", Text: "thanks, see <https://example.com/post>"},
	))
	pane := installThreadPagePane(t, app)
	app.SetCurrentUserID("U1")
	app.workspaceDomains["T1"] = "acme"
	app.userNames = usernames.FromMap(map[string]string{"U1": "Owen", "U9": "Nadia"})
	app.setChannelLookupFuncForTest(func(id ids.ChannelID) (string, string, bool) {
		return map[ids.ChannelID]string{"C1": "general", "C2": "launches"}[id], "channel", id == "C1" || id == "C2"
	})
	showChannel(app, "general", "Receipts and refunds", "channel")
	app.threadPanel.SetThread(parent, []messages.MessageItem{
		{TS: "2.0", ThreadTS: "1.0", UserID: "U1", UserName: "Owen", Text: "shipped <https://example.com/post> ```make ship```", LegacyAttachments: previews},
		{TS: "3.0", ThreadTS: "1.0", UserID: "U9", UserName: "Nadia", Text: "see <" + moreReply + ">"},
	}, "C1", "1.0")
	app.threadVisible = true
	app.threadCompose.SetDraftContext("T1", "C1", "1.0")
	app.SetChannelFinderItems([]core.ChannelFinderItem{
		{ID: "C2", Name: "launches", Type: "channel", Joined: true},
		{ID: "D2", Name: "Nadia", Type: "dm", Joined: true},
		{ID: "C3", Name: "browse-only", Type: "channel"},
	})
	app.SetMessageService(core.NewMessageService(core.MessageServiceFuncs{
		Permalink: func(_ context.Context, ch ids.ChannelID, ts ids.MessageTS, thread ids.ThreadTS) (string, error) {
			note("permalink %s %s %s", ch, ts, thread)
			return "https://acme.slack.com/archives/" + string(ch) + "/p" + strings.ReplaceAll(string(ts), ".", ""), nil
		},
		Forward: func(_ context.Context, team string, ch ids.ChannelID, ts ids.MessageTS, thread ids.ThreadTS, dest ids.ChannelID) (core.ForwardResult, error) {
			note("forward %s %s %s %s to %s", team, ch, ts, thread, dest)
			return core.ForwardResult{TS: "20.0", Text: moreLaunch}, nil
		},
		RemoveAttachment: func(team string, ch ids.ChannelID, ts ids.MessageTS, id int) core.Msg {
			note("remove %s %s %s %d", team, ch, ts, id)
			return AttachmentRemovedMsg{ChannelID: string(ch), TS: string(ts)}
		},
	}))
	app.SetClipboardWriter(func(text string) tea.Cmd {
		return func() tea.Msg {
			w.copied = append(w.copied, text)
			return nil
		}
	})
	app.SetHerdrTabOpener(func(url, label string, focus bool) error {
		note("herdr tab %s %s %t", url, label, focus)
		return nil
	})
	app.SetHerdrPaneOpener(func(url, split string, focus bool) (string, error) {
		note("herdr pane %s %s %t", url, split, focus)
		return "w1:p2", nil
	})
	app.focusedPanel = PanelMessages
	pressKey(t, app, keyPress('W'))
	pageURL := pane.opens[0].url
	readThreadPage(t, app, pageURL)
	return app, w, pageURL
}

// moreOn is an action of typ on message ts, in the thread (thread "1.0")
// or the channel (thread "").
func moreOn(typ, id, thread, ts string, args any) gui.Action {
	return gui.Action{Type: typ, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: thread, MessageTS: ts}, Args: args}
}

// runBack hands msgs back to app, and what each answers, to the end, as
// the program would, but leaves unrun the timer that clears a toast: it
// would only wait.
func runBack(app *App, msgs []tea.Msg) {
	for _, m := range msgs {
		_, cmd := app.Update(m)
		switch m.(type) {
		case ToastMsg, statusbar.CopiedMsg, statusbar.PermalinkCopiedMsg, statusbar.PermalinkCopyFailedMsg, AttachmentRemovedMsg:
			continue // what is left is the toast's clear tick
		}
		var next []tea.Msg
		for _, n := range drainCmds(cmd) {
			if _, ok := n.(threadPageReaderMsg); !ok {
				next = append(next, n)
			}
		}
		runBack(app, next)
	}
}

// keyBack sends key to app and hands what it answers back, to the end,
// as runBack does.
func keyBack(app *App, key tea.KeyMsg) {
	_, cmd := app.Update(key)
	runBack(app, drainCmds(cmd))
}

// keySelect puts slk's own cursor on ts, in the channel's pane (thread
// "") or the thread panel, with the focus there, as a key needs it.
func keySelect(t *testing.T, app *App, thread, ts string) {
	t.Helper()
	if thread == "" {
		app.focusedPanel = PanelMessages
		if !app.messagepane.SelectByTS(ts) {
			t.Fatalf("no message %s in the pane", ts)
		}
		return
	}
	app.focusedPanel = PanelThread
	i := slices.IndexFunc(app.threadPanel.Replies(), func(m messages.MessageItem) bool { return m.TS == ts })
	if i < 0 {
		t.Fatalf("no reply %s in the thread", ts)
	}
	app.threadPanel.SelectByIndex(i)
}

// The More part answers what c, O, alt+o, L and x would offer for the
// message: its code blocks and URLs in c's order with c's labels, the
// links that open in slk with where they go, who reacted as L lists it,
// and the previews of the reader's own message, every string escaped.
func TestPageMessageMoreAnswersWhatTheKeysOffer(t *testing.T) {
	app, w, pageURL := moreApp(t)
	before := terminalOf(app)
	runBack(app, pageAct(t, app, moreOn(gui.ActionMessageMore, "m1", "", "1.0", &gui.MessageMore{})))
	got := fetchPart(t, pageURL, "more")
	for _, want := range []string{
		`data-id="m1" data-message="1.0"`, `data-tab="true" data-pane="true" data-own="false"`,
		`<li data-kind="code" data-text="fmt.Println(total)" data-detail="1 line">code</li>`,
		`<li data-kind="link" data-text="` + moreLaunch + `" data-detail="">the launch</li>`,
		`<li data-kind="link" data-text="https://example.com/doc" data-detail="">the doc</li>`,
		`<ul class="links"><li data-url="` + moreLaunch + `">#launches</li></ul>`,
		`<li data-emoji="eyes" data-count="3"><i>Owen (you)</i><i>Nadia</i></li>`,
		`<ul class="previews"></ul>`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("more part lacks %s:\n%s", want, got)
		}
	}
	if o := pageOutcomeOf(t, pageURL, "m1"); o != "done " {
		t.Errorf("outcome %q, want done", o)
	}
	if len(w.calls) != 0 || len(w.copied) != 0 {
		t.Errorf("asking called %v and copied %v", w.calls, w.copied)
	}
	if after := terminalOf(app); after != before {
		t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
	}

	runBack(app, pageAct(t, app, moreOn(gui.ActionMessageMore, "m2", "1.0", "2.0", &gui.MessageMore{})))
	got = fetchPart(t, pageURL, "more")
	for _, want := range []string{
		`data-own="true"`,
		`<ul class="previews"><li data-preview="1" data-url="https://example.com/post">The post</li><li data-preview="2" data-url="https://example.com/other">https://example.com/other</li></ul>`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("more part of the reader's own reply lacks %s:\n%s", want, got)
		}
	}
}

// The pieces the page lists are the rows c's picker lists for the same
// message, in its order.
func TestPageMessageMoreMatchesTheCPicker(t *testing.T) {
	app, _, pageURL := moreApp(t)
	runBack(app, pageAct(t, app, moreOn(gui.ActionMessageMore, "m1", "", "1.0", &gui.MessageMore{})))
	page := fetchPart(t, pageURL, "more")

	keySelect(t, app, "", "1.0")
	pressKey(t, app, keyPress('c'))
	if app.mode != ModeLinkPicker {
		t.Fatalf("c opened mode %v, want the picker", app.mode)
	}
	for _, it := range app.linkPicker.Items() {
		label, text := it.Label, it.URL
		if it.URL == "" { // a code block's row
			text = it.Display
		}
		if !strings.Contains(page, fmt.Sprintf(`data-text="%s" data-detail="%s">%s</li>`, text, it.Detail, label)) {
			t.Errorf("c offers %q (%q, %q), the page does not:\n%s", label, text, it.Detail, page)
		}
	}
	if n := strings.Count(page, `<li data-kind=`); n != len(app.linkPicker.Items()) {
		t.Errorf("the page lists %d pieces, c lists %d", n, len(app.linkPicker.Items()))
	}
}

// A copy from the page writes what the key writes for the same message,
// through slk's own copy, and says done only once slk ran the write.
func TestPageCopyMatchesTheKeys(t *testing.T) {
	for _, tc := range []struct {
		name, thread, ts string
		key              rune
		what             string
		piece            int
	}{
		{"text, in the channel", "", "6.0", 'y', gui.CopyText, 0},
		{"text, a reply", "1.0", "3.0", 'y', gui.CopyText, 0},
		{"link, in the channel", "", "1.0", 'Y', gui.CopyLink, 0},
		{"link, a reply", "1.0", "3.0", 'Y', gui.CopyLink, 0},
		{"link, C", "", "6.0", 'C', gui.CopyLink, 0},
		{"one piece, in the channel", "", "6.0", 0, gui.CopyPiece, 0},
		{"code block of a reply", "1.0", "2.0", 'c', gui.CopyPiece, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			keyApp, keyWorld, _ := moreApp(t)
			if tc.key != 0 {
				keySelect(t, keyApp, tc.thread, tc.ts)
				keyBack(keyApp, keyPress(tc.key))
				if keyApp.mode == ModeLinkPicker { // c with several pieces: the picker's row
					keyApp.linkPicker.HandleKey("down")
					keyBack(keyApp, keyCode(tea.KeyEnter))
				}
			}

			app, w, pageURL := moreApp(t)
			pieces := ""
			if tc.what == gui.CopyPiece {
				m, _ := app.pageMessage(gui.Target{ThreadTS: tc.thread, MessageTS: tc.ts})
				pieces = piecesDigest(messages.Copyables(m))
			}
			before := terminalOf(app)
			msgs := pageAct(t, app, moreOn(gui.ActionCopy, "c1", tc.thread, tc.ts, &gui.Copy{What: tc.what, Piece: tc.piece, Pieces: pieces}))
			if o := pageOutcomeOf(t, pageURL, "c1"); o != "pending " {
				t.Errorf("outcome before slk ran the copy %q, want pending", o)
			}
			runBack(app, msgs)
			if o := pageOutcomeOf(t, pageURL, "c1"); o != "done " {
				t.Errorf("outcome %q, want done", o)
			}
			if len(w.copied) != 1 {
				t.Fatalf("copied %q, want one write", w.copied)
			}
			if tc.key != 0 && !slices.Equal(w.copied, keyWorld.copied) {
				t.Errorf("the page copied %q, the key %q", w.copied, keyWorld.copied)
			}
			if tc.key != 0 && !slices.Equal(w.calls, keyWorld.calls) {
				t.Errorf("the page asked %q, the key %q", w.calls, keyWorld.calls)
			}
			if tc.what == gui.CopyPiece && tc.key == 0 && w.copied[0] != "https://example.com/post" {
				t.Errorf("copied %q, want the message's one URL", w.copied)
			}
			if after := terminalOf(app); after != before {
				t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
			}
		})
	}
}

// slk's copy runs before the page hears it is done: the write and the
// word that it ran go out as a tea.Sequence, which bubbletea runs in
// order, where a tea.Batch would run them at once.
func TestPageCopySaysDoneOnlyAfterTheWrite(t *testing.T) {
	app, w, _ := moreApp(t)
	cmd, out := app.pageCopy(moreOn(gui.ActionCopy, "c1", "", "6.0", &gui.Copy{What: gui.CopyText}))
	if out.State != gui.Pending || cmd == nil {
		t.Fatalf("outcome %+v, cmd %v; want Pending with a command", out, cmd != nil)
	}
	msg := cmd()
	_, batch := msg.(tea.BatchMsg)
	cmds, list := cmdListOf(msg)
	if batch || !list || len(cmds) != 2 {
		t.Fatalf("the copy's command gives %T, want a tea.Sequence of the write and the word it ran", msg)
	}
	drainCmds(cmds[0])
	if len(w.copied) != 1 {
		t.Errorf("the first step wrote %q, want the message's text", w.copied)
	}
	if got := drainCmds(cmds[1]); len(got) != 1 || got[0] != (pageCopiedMsg{key: copiedKey("c1")}) {
		t.Errorf("the second step gives %v, want pageCopiedMsg", got)
	}
}

// A copy slk cannot do is refused or fails with why, and nothing is
// written.
func TestPageCopyRefuses(t *testing.T) {
	for _, tc := range []struct {
		name  string
		setup func(*App)
		act   gui.Action
		want  string
	}{
		{"no text", func(app *App) {
			app.messagepane.SetMessages(append(app.messagepane.Messages(), messages.MessageItem{TS: "7.0", UserID: "U9", UserName: "Nadia"}))
		}, moreOn(gui.ActionCopy, "c1", "", "7.0", &gui.Copy{What: gui.CopyText}), "refused This message has no text to copy."},
		{"pieces changed", nil, moreOn(gui.ActionCopy, "c1", "", "1.0", &gui.Copy{What: gui.CopyPiece, Piece: 0, Pieces: "stale"}),
			"refused This message changed since the menu opened, so nothing was copied. Open it again."},
		{"a piece past the end", nil, func() gui.Action {
			return moreOn(gui.ActionCopy, "c1", "", "6.0", &gui.Copy{What: gui.CopyPiece, Piece: 5, Pieces: piecesDigest(nil)})
		}(), "refused This message changed since the menu opened, so nothing was copied. Open it again."},
		{"a message slk is sending", func(app *App) {
			app.messagepane.SetMessages(append(app.messagepane.Messages(), messages.MessageItem{TS: "local:1", UserID: "U1", Text: "on its way"}))
		}, moreOn(gui.ActionCopy, "c1", "", "local:1", &gui.Copy{What: gui.CopyText}), "refused This message is still being sent. Copy it once it shows its time."},
		{"another workspace", nil, func() gui.Action {
			a := moreOn(gui.ActionCopy, "c1", "", "6.0", &gui.Copy{What: gui.CopyText})
			a.TeamID = "T2"
			return a
		}(), "refused slk has switched to another workspace, so nothing was sent."},
		{"a thread slk closed", nil, moreOn(gui.ActionCopy, "c1", "9.0", "2.0", &gui.Copy{What: gui.CopyText}), "refused This thread is no longer open in slk, so nothing was sent."},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app, w, pageURL := moreApp(t)
			if tc.setup != nil {
				tc.setup(app)
			}
			runBack(app, pageAct(t, app, tc.act))
			if len(w.copied) != 0 || len(w.calls) != 0 {
				t.Errorf("a refused copy wrote %q and called %q", w.copied, w.calls)
			}
			if o := pageOutcomeOf(t, pageURL, "c1"); o != tc.want {
				t.Errorf("outcome %q, want %q", o, tc.want)
			}
		})
	}
	t.Run("Slack gives no link", func(t *testing.T) {
		app, w, pageURL := moreApp(t)
		app.SetMessageService(core.NewMessageService(core.MessageServiceFuncs{
			Permalink: func(context.Context, ids.ChannelID, ids.MessageTS, ids.ThreadTS) (string, error) {
				return "", errors.New("channel_not_found")
			},
		}))
		runBack(app, pageAct(t, app, moreOn(gui.ActionCopy, "c1", "", "6.0", &gui.Copy{What: gui.CopyLink})))
		if len(w.copied) != 0 {
			t.Errorf("wrote %q", w.copied)
		}
		if o := pageOutcomeOf(t, pageURL, "c1"); o != "failed Slack gave no link for this message (channel_not_found)." {
			t.Errorf("outcome %q", o)
		}
	})
}

// Opening a link in herdr from the page opens what O and alt+o open for
// the same message: the same link, in a new tab named for its
// conversation or a new pane, with herdr's focus moving there.
func TestPageOpenLinkInMatchesTheKeys(t *testing.T) {
	for _, tc := range []struct {
		name, thread, ts string
		key              tea.KeyMsg
		in               string
		url              string
	}{
		{"a tab, from the channel", "", "1.0", keyPress('O'), gui.InHerdrTab, moreLaunch},
		{"a pane, from a reply", "1.0", "3.0", tea.KeyPressMsg{Code: 'o', Mod: tea.ModAlt}, gui.InHerdrPane, moreReply},
	} {
		t.Run(tc.name, func(t *testing.T) {
			keyApp, keyWorld, _ := moreApp(t)
			keySelect(t, keyApp, tc.thread, tc.ts)
			keyBack(keyApp, tc.key)

			app, w, pageURL := moreApp(t)
			before := terminalOf(app)
			runBack(app, pageAct(t, app, moreOn(gui.ActionOpenLinkIn, "o1", tc.thread, tc.ts, &gui.OpenLinkIn{URL: tc.url, In: tc.in})))
			if len(w.calls) != 1 || !slices.Equal(w.calls, keyWorld.calls) {
				t.Errorf("the page opened %q, the key %q", w.calls, keyWorld.calls)
			}
			if o := pageOutcomeOf(t, pageURL, "o1"); o != "done " {
				t.Errorf("outcome %q, want done", o)
			}
			if after := terminalOf(app); after != before {
				t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
			}
		})
	}
}

// An open slk cannot do is refused and opens nothing; a herdr that fails
// says so on the page and in the terminal.
func TestPageOpenLinkInRefuses(t *testing.T) {
	for _, tc := range []struct {
		name  string
		setup func(*App)
		args  gui.OpenLinkIn
		want  string
	}{
		{"a link that does not open in slk", nil, gui.OpenLinkIn{URL: "https://example.com/doc", In: gui.InHerdrTab},
			"refused That link is not one slk opens from this message, so nothing was opened."},
		{"a link not in the message", nil, gui.OpenLinkIn{URL: moreReply, In: gui.InHerdrTab},
			"refused That link is not one slk opens from this message, so nothing was opened."},
		{"outside herdr", func(app *App) { app.SetHerdrTabOpener(nil) }, gui.OpenLinkIn{URL: moreLaunch, In: gui.InHerdrTab},
			"refused slk is not running inside herdr, so it cannot open a herdr tab."},
		{"somewhere else", nil, gui.OpenLinkIn{URL: moreLaunch, In: "window"}, "refused slk opens a link in a herdr tab or a herdr pane, nothing else."},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app, w, pageURL := moreApp(t)
			if tc.setup != nil {
				tc.setup(app)
			}
			args := tc.args
			runBack(app, pageAct(t, app, moreOn(gui.ActionOpenLinkIn, "o1", "", "1.0", &args)))
			if len(w.calls) != 0 {
				t.Errorf("a refused open called %q", w.calls)
			}
			if o := pageOutcomeOf(t, pageURL, "o1"); o != tc.want {
				t.Errorf("outcome %q, want %q", o, tc.want)
			}
		})
	}
	t.Run("herdr fails", func(t *testing.T) {
		app, _, pageURL := moreApp(t)
		app.SetHerdrTabOpener(func(string, string, bool) error { return errors.New("no herdr") })
		runBack(app, pageAct(t, app, moreOn(gui.ActionOpenLinkIn, "o1", "", "1.0", &gui.OpenLinkIn{URL: moreLaunch, In: gui.InHerdrTab})))
		if o := pageOutcomeOf(t, pageURL, "o1"); o != "failed herdr did not open the tab." {
			t.Errorf("outcome %q", o)
		}
		if toast := app.statusbar.Toast(); toast != "Failed to open herdr tab" {
			t.Errorf("the terminal toasts %q, want the key's toast", toast)
		}
	})
}

// forwardState is what a forward leaves: what Slack was asked, the
// stand-in in the destination's panes, and the toast.
type forwardState struct {
	calls string
	toast string
}

// A forward from the page asks Slack what F, then Enter on the same
// conversation in slk's finder, asks, and leaves the same toast, with
// slk's mode, focus and boxes as they were.
func TestPageForwardMatchesTheFKey(t *testing.T) {
	for _, tc := range []struct{ name, thread, ts string }{
		{"a message in the channel", "", "6.0"},
		{"a reply", "1.0", "3.0"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			keyApp, keyWorld, _ := moreApp(t)
			keySelect(t, keyApp, tc.thread, tc.ts)
			pressKey(t, keyApp, keyPress('F'))
			for _, r := range "launch" {
				pressKey(t, keyApp, keyPress(r))
			}
			keyBack(keyApp, keyCode(tea.KeyEnter))

			app, w, pageURL := moreApp(t)
			app.compose.SetValue("half a thought")
			before := terminalOf(app)
			msgs := pageAct(t, app, moreOn(gui.ActionForward, "f1", tc.thread, tc.ts, &gui.ForwardTo{To: "C2"}))
			if o := pageOutcomeOf(t, pageURL, "f1"); o != "pending " {
				t.Errorf("outcome before Slack answered %q, want pending", o)
			}
			runBack(app, msgs)
			key := forwardState{strings.Join(keyWorld.calls, "; "), keyApp.statusbar.Toast()}
			page := forwardState{strings.Join(w.calls, "; "), app.statusbar.Toast()}
			if key.calls == "" || page != key {
				t.Errorf("the page left %+v, F left %+v", page, key)
			}
			if o := pageOutcomeOf(t, pageURL, "f1"); o != "done " {
				t.Errorf("outcome %q, want done", o)
			}
			if after := terminalOf(app); after != before {
				t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
			}
			if app.pendingForward != nil {
				t.Errorf("the page's forward left slk's own forward %+v", app.pendingForward)
			}
		})
	}
}

// A forward goes only where F's finder offers: a conversation the user is
// not in, or one slk does not know, is refused and nothing is sent. A
// forward Slack refuses says why.
func TestPageForwardRefuses(t *testing.T) {
	for _, tc := range []struct{ name, to, want string }{
		{"not joined", "C3", "refused slk cannot forward to that conversation, so nothing was forwarded."},
		{"unknown", "C404", "refused slk cannot forward to that conversation, so nothing was forwarded."},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app, w, pageURL := moreApp(t)
			runBack(app, pageAct(t, app, moreOn(gui.ActionForward, "f1", "", "6.0", &gui.ForwardTo{To: tc.to})))
			if len(w.calls) != 0 {
				t.Errorf("a refused forward called %q", w.calls)
			}
			if o := pageOutcomeOf(t, pageURL, "f1"); o != tc.want {
				t.Errorf("outcome %q, want %q", o, tc.want)
			}
		})
	}
	t.Run("Slack refuses", func(t *testing.T) {
		app, _, pageURL := moreApp(t)
		app.SetMessageService(core.NewMessageService(core.MessageServiceFuncs{
			Forward: func(context.Context, string, ids.ChannelID, ids.MessageTS, ids.ThreadTS, ids.ChannelID) (core.ForwardResult, error) {
				return core.ForwardResult{}, errors.New("restricted_action")
			},
		}))
		runBack(app, pageAct(t, app, moreOn(gui.ActionForward, "f1", "", "6.0", &gui.ForwardTo{To: "C2"})))
		if o := pageOutcomeOf(t, pageURL, "f1"); o != "failed Slack did not forward it (restricted_action)." {
			t.Errorf("outcome %q", o)
		}
		if toast := app.statusbar.Toast(); toast != "Failed to forward message: restricted_action" {
			t.Errorf("the terminal toasts %q, want the key's toast", toast)
		}
	})
}

// The same message forwarded to the same conversation again before Slack
// answered the first is refused, so Slack posts it once, from either
// column; another conversation, or the same once Slack answered, is not.
func TestPageForwardOncePerDestinationWhileSlackAnswers(t *testing.T) {
	app, w, pageURL := moreApp(t)
	first := pageAct(t, app, moreOn(gui.ActionForward, "f1", "", "6.0", &gui.ForwardTo{To: "C2"}))
	runBack(app, pageAct(t, app, moreOn(gui.ActionForward, "f2", "", "6.0", &gui.ForwardTo{To: "C2"})))
	if o := pageOutcomeOf(t, pageURL, "f2"); o != "refused "+sameChangeWaits || len(w.calls) != 1 {
		t.Errorf("the second forward: outcome %q, Slack asked %q", o, w.calls)
	}
	// The same message from the other column is another action, but the
	// same forward.
	parent := pageAct(t, app, moreOn(gui.ActionForward, "p1", "", "1.0", &gui.ForwardTo{To: "C2"}))
	runBack(app, pageAct(t, app, moreOn(gui.ActionForward, "p2", "1.0", "1.0", &gui.ForwardTo{To: "C2"})))
	if o := pageOutcomeOf(t, pageURL, "p2"); o != "refused slk is still forwarding this message there. Forward it again once that one is done." || len(w.calls) != 2 {
		t.Errorf("the parent forwarded again from the thread: outcome %q, Slack asked %q", o, w.calls)
	}
	runBack(app, parent)
	other := pageAct(t, app, moreOn(gui.ActionForward, "f3", "", "6.0", &gui.ForwardTo{To: "D2"}))
	if o := pageOutcomeOf(t, pageURL, "f3"); o != "pending " || len(w.calls) != 3 {
		t.Errorf("a forward to another conversation: outcome %q, Slack asked %q", o, w.calls)
	}
	runBack(app, append(first, other...))
	runBack(app, pageAct(t, app, moreOn(gui.ActionForward, "f4", "", "6.0", &gui.ForwardTo{To: "C2"})))
	if o := pageOutcomeOf(t, pageURL, "f4"); o != "done " || len(w.calls) != 4 {
		t.Errorf("the forward once Slack answered: outcome %q, Slack asked %q", o, w.calls)
	}
	for _, id := range []string{"f1", "f3"} {
		if o := pageOutcomeOf(t, pageURL, id); o != "done " {
			t.Errorf("%s: outcome %q, want done", id, o)
		}
	}
}

// fetchForward is the forward picker's answer for q.
func fetchForward(t *testing.T, pageURL, q string) string {
	t.Helper()
	resp, err := http.Get(pageURL + "forward?q=" + url.QueryEscape(q))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	return string(body)
}

// The forward picker lists what F's finder lists for a forward, ranked by
// it, and only once the page asked.
func TestPageForwardListIsTheFinders(t *testing.T) {
	app, _, pageURL := moreApp(t)
	if got := fetchPart(t, pageURL, "forward"); strings.Contains(got, "data-gen") {
		t.Errorf("the forward part holds %q before the page asked", got)
	}
	runBack(app, pageAct(t, app, moreOn(gui.ActionForwardList, "l1", "", "6.0", &struct{}{})))
	got := fetchForward(t, pageURL, "")
	for _, want := range []string{`"id":"C2"`, `"name":"#launches"`, `"id":"D2"`, `"name":"Nadia"`} {
		if !strings.Contains(got, want) {
			t.Errorf("the list lacks %s: %s", want, got)
		}
	}
	if strings.Contains(got, `"id":"C3"`) {
		t.Errorf("the list offers a conversation the user is not in: %s", got)
	}
	if got := fetchForward(t, pageURL, "lau"); !strings.Contains(got, `"id":"C2"`) || strings.Contains(got, `"id":"D2"`) {
		t.Errorf("a search for lau answered %s", got)
	}
}

// Removing a preview from the page asks Slack what x, answered yes, asks
// for the same preview, and stays pending until Slack answers.
func TestPageRemovePreviewMatchesTheXKey(t *testing.T) {
	for _, tc := range []struct {
		name, thread, ts string
	}{
		{"in the channel", "", "5.0"},
		{"a reply", "1.0", "2.0"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			keyApp, keyWorld, _ := moreApp(t)
			keySelect(t, keyApp, tc.thread, tc.ts)
			pressKey(t, keyApp, keyPress('x'))
			keyBack(keyApp, keyPress('2')) // the second preview's button

			app, w, pageURL := moreApp(t)
			before := terminalOf(app)
			msgs := pageAct(t, app, moreOn(gui.ActionRemovePreview, "x1", tc.thread, tc.ts, &gui.RemovePreview{Preview: 2, URL: "https://example.com/other"}))
			if o := pageOutcomeOf(t, pageURL, "x1"); o != "pending " {
				t.Errorf("outcome before Slack answered %q, want pending", o)
			}
			runBack(app, msgs)
			if len(w.calls) != 1 || !slices.Equal(w.calls, keyWorld.calls) {
				t.Errorf("the page asked %q, x asked %q", w.calls, keyWorld.calls)
			}
			if o := pageOutcomeOf(t, pageURL, "x1"); o != "done " {
				t.Errorf("outcome %q, want done", o)
			}
			if after := terminalOf(app); after != before {
				t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
			}
		})
	}
}

// A removal x would not make is refused with x's reason and asks Slack
// nothing; one Slack refuses says why.
func TestPageRemovePreviewRefuses(t *testing.T) {
	for _, tc := range []struct {
		name  string
		setup func(*App)
		act   gui.Action
		want  string
	}{
		{"someone else's message", nil, moreOn(gui.ActionRemovePreview, "x1", "", "1.0", &gui.RemovePreview{Preview: 1, URL: "https://example.com/post"}),
			"refused You can only remove previews from your own messages."},
		{"a preview that changed", nil, moreOn(gui.ActionRemovePreview, "x1", "", "5.0", &gui.RemovePreview{Preview: 1, URL: "https://example.com/other"}),
			"refused That preview changed, so nothing was removed. Open the menu again."},
		{"a removal in flight", func(app *App) {
			m, _ := app.pageMessage(gui.Target{MessageTS: "5.0"})
			app.startPreviewRemoval("C1", "5.0", messages.RemovablePreviews(m)[0], messages.RemovablePreviews(m))
		}, moreOn(gui.ActionRemovePreview, "x1", "", "5.0", &gui.RemovePreview{Preview: 2, URL: "https://example.com/other"}),
			"refused Removing preview… Wait for it before you remove another."},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app, w, pageURL := moreApp(t)
			if tc.setup != nil {
				tc.setup(app)
			}
			runBack(app, pageAct(t, app, tc.act))
			if len(w.calls) != 0 {
				t.Errorf("a refused removal called %q", w.calls)
			}
			if o := pageOutcomeOf(t, pageURL, "x1"); o != tc.want {
				t.Errorf("outcome %q, want %q", o, tc.want)
			}
		})
	}
	t.Run("Slack refuses", func(t *testing.T) {
		app, _, pageURL := moreApp(t)
		app.setAttachmentRemoverForTest(func(string, ids.ChannelID, ids.MessageTS, int) core.Msg {
			return AttachmentRemovedMsg{ChannelID: "C1", TS: "5.0", Err: &core.AttachmentRefusedError{Reason: "cant_delete_attachment"}}
		})
		runBack(app, pageAct(t, app, moreOn(gui.ActionRemovePreview, "x1", "", "5.0", &gui.RemovePreview{Preview: 1, URL: "https://example.com/post"})))
		if o := pageOutcomeOf(t, pageURL, "x1"); o != "failed Slack did not remove the preview (cant_delete_attachment)." {
			t.Errorf("outcome %q", o)
		}
	})
}

// None of the menu's actions undoes anything in the terminal, so none is
// refused while slk is writing there, and each leaves its text, mode and
// focus alone.
func TestPageMoreActionsWorkWhileTheTerminalWrites(t *testing.T) {
	for _, act := range []gui.Action{
		moreOn(gui.ActionMessageMore, "a1", "1.0", "3.0", &gui.MessageMore{}),
		moreOn(gui.ActionCopy, "a1", "1.0", "3.0", &gui.Copy{What: gui.CopyText}),
		moreOn(gui.ActionOpenLinkIn, "a1", "1.0", "3.0", &gui.OpenLinkIn{URL: moreReply, In: gui.InHerdrTab}),
		moreOn(gui.ActionForward, "a1", "1.0", "3.0", &gui.ForwardTo{To: "C2"}),
		moreOn(gui.ActionRemovePreview, "a1", "1.0", "2.0", &gui.RemovePreview{Preview: 1, URL: "https://example.com/post"}),
	} {
		t.Run(act.Type, func(t *testing.T) {
			app, _, pageURL := moreApp(t)
			app.focusedPanel = PanelThread
			app.SetMode(ModeInsert)
			app.threadCompose.SetValue("half a reply")
			before := terminalOf(app)
			runBack(app, pageAct(t, app, act))
			if o := pageOutcomeOf(t, pageURL, "a1"); o != "done " {
				t.Errorf("outcome %q, want done", o)
			}
			if after := terminalOf(app); after != before {
				t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
			}
		})
	}
}

// Each of the menu's actions works on a message in either column and is
// refused, calling nothing, for a message that is not in the column it
// names.
func TestPageMoreActionsKeepToTheirColumns(t *testing.T) {
	type column struct{ thread, here, elsewhere string }
	for _, c := range []column{{"1.0", "2.0", "5.0"}, {"", "5.0", "2.0"}} {
		for _, args := range []any{
			&gui.MessageMore{},
			&gui.Copy{What: gui.CopyText},
			&gui.ForwardTo{To: "C2"},
			&gui.RemovePreview{Preview: 1, URL: "https://example.com/post"},
		} {
			typ := map[string]string{
				"*gui.MessageMore": gui.ActionMessageMore, "*gui.Copy": gui.ActionCopy,
				"*gui.ForwardTo": gui.ActionForward, "*gui.RemovePreview": gui.ActionRemovePreview,
			}[fmt.Sprintf("%T", args)]
			where := map[string]string{"1.0": "thread", "": "conversation"}[c.thread]
			t.Run(where+"/"+typ, func(t *testing.T) {
				app, w, pageURL := moreApp(t)
				runBack(app, pageAct(t, app, moreOn(typ, "a1", c.thread, c.here, args)))
				if o := pageOutcomeOf(t, pageURL, "a1"); o != "done " {
					t.Errorf("outcome %q, want done", o)
				}
				app, w, pageURL = moreApp(t)
				msgs := pageAct(t, app, moreOn(typ, "a1", c.thread, c.elsewhere, args))
				if len(w.calls) != 0 || len(w.copied) != 0 || len(msgs) != 0 {
					t.Errorf("a refused action called %q, copied %q and sent %v", w.calls, w.copied, msgs)
				}
				want := "refused That message is no longer in the " + where + ", so nothing was sent."
				if o := pageOutcomeOf(t, pageURL, "a1"); o != want {
					t.Errorf("outcome %q, want %q", o, want)
				}
			})
		}
	}
}
