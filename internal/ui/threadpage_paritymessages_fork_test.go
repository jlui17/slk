package ui

import (
	"html"
	"slices"
	"strings"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// The rows of TestPageDoesWhatTheKeyDoes for acting on one message, in
// the conversation's column or the thread's.

// onMsg is the page's target for message ts, in the thread or the
// conversation.
func onMsg(thread bool, ts string) gui.Target {
	if thread {
		return onThreadOf(ts)
	}
	return onChannelOf(ts)
}

// column names where a message is, in a row's name.
func column(thread bool) string {
	if thread {
		return "in the thread"
	}
	return "in the conversation"
}

// typeCommand runs a : command in slk's terminal.
func (w *parityWorld) typeCommand(name string) {
	w.key(keyPress(':'))
	w.typeText(name)
	w.key(kEnter)
}

// editSource is the text the page's edit box starts with: the edit part
// slk answers begin-edit with.
func (w *parityWorld) editSource(target gui.Target) string {
	w.t.Helper()
	w.act(gui.ActionBeginEdit, target, &gui.BeginEdit{})
	part := fetchPart(w.t, w.url, "edit")
	if !strings.Contains(part, `data-message="`+target.MessageTS+`"`) {
		w.t.Fatalf("slk served no edit of %s: %s", target.MessageTS, part)
	}
	return html.UnescapeString(part[strings.Index(part, ">")+1 : strings.LastIndex(part, "<")])
}

// messageRows is every row on one message.
func messageRows() []parityGroup {
	react := func(thread bool, ts, emoji string) parityRow {
		return parityRow{name: column(thread),
			key: func(w *parityWorld) {
				w.selectIn(thread, ts)
				w.key(keyPress('r'))
				w.typeText(emoji)
				w.key(kEnter)
			},
			page: func(w *parityWorld) string {
				w.act(gui.ActionEmojiList, onMsg(thread, ts), &struct{}{})
				return w.act(gui.ActionReact, onMsg(thread, ts), &gui.React{Emoji: emoji})
			}}
	}
	reactRows := []parityRow{react(false, "1.0", "tada"), react(true, "2.0", "tada")}
	refused := react(false, "1.0", "tada")
	refused.name, refused.fail, refused.outcome = "Slack refuses it", map[string]string{"reactions.add": "too_many_reactions"}, gui.Failed
	reactRows = append(reactRows, refused)
	reactRows = append(reactRows, parityRow{name: "a message only you see", toastOnly: true, outcome: gui.Refused,
		setup: func(w *parityWorld) {
			w.app.messagepane.SetMessages(append(w.app.messagepane.Messages(), mentionEphemeral("8.0")))
		},
		key: func(w *parityWorld) {
			w.selectIn(false, "8.0")
			w.key(keyPress('r'))
		},
		page: func(w *parityWorld) string {
			return w.act(gui.ActionReact, onChannelOf("8.0"), &gui.React{Emoji: "tada"})
		}})
	twice := react(false, "1.0", "tada")
	twice.name = "the same reaction sent twice"
	twice.page = func(w *parityWorld) string {
		id := w.act(gui.ActionReact, onChannelOf("1.0"), &gui.React{Emoji: "tada"})
		w.post(gui.ActionReact, id, onChannelOf("1.0"), &gui.React{Emoji: "tada"})
		return id
	}
	reactRows = append(reactRows, twice)

	// Taking back a reaction: R, then Enter on it, where the page's
	// reaction is a button.
	reacted := func(w *parityWorld) {
		ms := w.app.messagepane.Messages()
		ms[0].Reactions = []messages.ReactionItem{{Emoji: "eyes", UserIDs: []string{"U9", "U1"}, Count: 2, HasReacted: true}}
		w.app.messagepane.SetMessages(ms)
	}
	takeBack := []parityRow{{name: column(false), setup: reacted,
		key: func(w *parityWorld) {
			w.selectIn(false, "1.0")
			w.key(keyPress('R'), kEnter)
		},
		page: func(w *parityWorld) string {
			return w.act(gui.ActionReact, onChannelOf("1.0"), &gui.React{Emoji: "eyes"})
		}}}
	addOne := takeBack[0]
	addOne.name, addOne.setup = "someone else's reaction, added to", nil
	takeBack = append(takeBack, addOne)

	edit := func(thread bool, ts string, change func(string) string) parityRow {
		return parityRow{name: column(thread),
			key: func(w *parityWorld) {
				w.selectIn(thread, ts)
				w.key(keyPress('E'))
				box := &w.app.compose
				if thread {
					box = &w.app.threadCompose
				}
				box.SetValue(change(box.Value()))
				w.key(kEnter)
			},
			page: func(w *parityWorld) string {
				src := w.editSource(onMsg(thread, ts))
				return w.act(gui.ActionEdit, onMsg(thread, ts), &gui.Edit{Text: change(src)})
			}}
	}
	more := func(s string) string { return s + " today" }
	editRows := []parityRow{edit(false, "5.0", more), edit(true, "2.0", more)}
	for _, e := range []struct {
		name    string
		change  func(string) string
		fail    map[string]string
		outcome gui.OutcomeState
	}{
		{"saved unchanged", func(s string) string { return s }, nil, gui.Done},
		{"a mention, a channel, an emoji and a code block", func(string) string { return parityRich }, nil, gui.Done},
		{"only spaces and new lines", func(string) string { return "  \n " }, nil, gui.Refused},
		{"Slack refuses it", more, map[string]string{"chat.update": "edit_window_closed"}, gui.Failed},
	} {
		r := edit(true, "2.0", e.change)
		r.name, r.fail, r.outcome = e.name, e.fail, e.outcome
		if e.outcome == gui.Refused {
			// The key's edit stays open with the text in slk's box for
			// another try; the page's edit is its own, in place, and never
			// opens slk's (docs/fork.md, "Editing and deleting").
			r.toastOnly, r.leaves = true, append(slices.Clone(parityLeaves), "edit", "boxes")
		}
		if e.outcome == gui.Failed {
			// The same when Slack refuses the save: the key's edit stays
			// open with his text (edit_open_fork.go), and the page keeps
			// its own.
			r.leaves = append(slices.Clone(parityLeaves), "edit", "boxes")
		}
		editRows = append(editRows, r)
	}
	editRows = append(editRows, parityRow{name: "someone else's message", toastOnly: true, outcome: gui.Refused,
		key: func(w *parityWorld) {
			w.selectIn(false, "6.0")
			w.key(keyPress('E'))
		},
		page: func(w *parityWorld) string {
			return w.act(gui.ActionEdit, onChannelOf("6.0"), &gui.Edit{Text: "changed"})
		}})

	del := func(thread bool, ts string) parityRow {
		return parityRow{name: column(thread), outcome: gui.Pending,
			key: func(w *parityWorld) {
				w.selectIn(thread, ts)
				w.key(keyPress('D'), keyPress('y'))
			},
			page: func(w *parityWorld) string { return w.act(gui.ActionDelete, onMsg(thread, ts), &gui.Delete{}) }}
	}
	delRows := []parityRow{del(false, "5.0"), del(true, "2.0")}
	failed := del(true, "2.0")
	failed.name, failed.fail, failed.outcome = "Slack refuses it", map[string]string{"chat.delete": "cant_delete_message"}, gui.Failed
	delRows = append(delRows, failed)
	delRows = append(delRows, parityRow{name: "someone else's message", toastOnly: true, outcome: gui.Refused,
		key: func(w *parityWorld) {
			w.selectIn(false, "6.0")
			w.key(keyPress('D'))
		},
		page: func(w *parityWorld) string { return w.act(gui.ActionDelete, onChannelOf("6.0"), &gui.Delete{}) }})
	delTwice := del(false, "5.0")
	delTwice.name = "the same delete sent twice"
	delTwice.page = func(w *parityWorld) string {
		id := w.act(gui.ActionDelete, onChannelOf("5.0"), &gui.Delete{})
		w.post(gui.ActionDelete, id, onChannelOf("5.0"), &gui.Delete{})
		return id
	}
	delRows = append(delRows, delTwice)

	unread := func(thread bool, ts string) parityRow {
		return parityRow{name: column(thread),
			key: func(w *parityWorld) {
				w.selectIn(thread, ts)
				w.key(keyPress('U'))
			},
			page: func(w *parityWorld) string { return w.act(gui.ActionMarkUnread, onMsg(thread, ts), &gui.MarkUnread{}) }}
	}
	unreadRows := []parityRow{unread(false, "5.0"), unread(true, "3.0")}
	unreadFail := unread(false, "5.0")
	unreadFail.name, unreadFail.fail, unreadFail.outcome = "Slack refuses it", map[string]string{"mark unread": "not_in_channel"}, gui.Failed
	unreadRows = append(unreadRows, unreadFail)

	press := func(index int, keys ...tea.KeyMsg) parityRow {
		return parityRow{name: "a button",
			key: func(w *parityWorld) {
				w.selectIn(false, "7.0")
				w.key(keyPress('b'))
				w.key(keys...)
			},
			page: func(w *parityWorld) string {
				m, _ := w.app.pageMessage(onChannelOf("7.0"))
				b := gui.Buttons(m)[index]
				return w.act(gui.ActionPress, onChannelOf("7.0"), &gui.Press{Index: index, Block: b.Block, Action: b.Action,
					Drawn: gui.ButtonsDrawn(m), Confirmed: b.Confirm != nil})
			}}
	}
	pressRows := []parityRow{press(0, keyPress('1'))}
	asks := press(1, keyPress('2'), keyPress('2'))
	asks.name = "a button that asks first, answered OK"
	pressFail := press(0, keyPress('1'))
	pressFail.name, pressFail.fail, pressFail.outcome = "Slack refuses it", map[string]string{"press": "app_unavailable"}, gui.Failed
	pressRows = append(pressRows, asks, pressFail)

	copyRow := func(name string, thread bool, ts string, k tea.KeyMsg, what string) parityRow {
		return parityRow{name: name,
			key: func(w *parityWorld) {
				w.selectIn(thread, ts)
				w.key(k)
			},
			page: func(w *parityWorld) string {
				return w.act(gui.ActionCopy, onMsg(thread, ts), &gui.Copy{What: what})
			}}
	}
	copyRows := []parityRow{
		copyRow("the text, y", false, "6.0", keyPress('y'), gui.CopyText),
		copyRow("the text of a reply, y", true, "3.0", keyPress('y'), gui.CopyText),
		copyRow("the link, Y", false, "1.0", keyPress('Y'), gui.CopyLink),
		copyRow("the link of a reply, C", true, "3.0", keyPress('C'), gui.CopyLink),
		{name: "a code block, c",
			key: func(w *parityWorld) {
				w.selectIn(false, "1.0")
				w.key(keyPress('c'), kEnter)
			},
			page: func(w *parityWorld) string {
				w.act(gui.ActionMessageMore, onChannelOf("1.0"), &gui.MessageMore{})
				m, _ := w.app.pageMessage(onChannelOf("1.0"))
				return w.act(gui.ActionCopy, onChannelOf("1.0"), &gui.Copy{What: gui.CopyPiece, Piece: 0, Pieces: piecesDigest(messages.Copyables(m))})
			}},
	}
	noLink := copyRow("Slack gives no link", false, "1.0", keyPress('Y'), gui.CopyLink)
	noLink.fail, noLink.outcome = map[string]string{"chat.getPermalink": "channel_not_found"}, gui.Failed
	copyRows = append(copyRows, noLink)

	openIn := func(name string, thread bool, ts string, k tea.KeyMsg, url, in string) parityRow {
		return parityRow{name: name,
			key: func(w *parityWorld) {
				w.selectIn(thread, ts)
				w.key(k)
			},
			page: func(w *parityWorld) string {
				return w.act(gui.ActionOpenLinkIn, onMsg(thread, ts), &gui.OpenLinkIn{URL: url, In: in})
			}}
	}
	openInRows := []parityRow{
		openIn("a new herdr tab, O", false, "1.0", keyPress('O'), parityLaunchLink, gui.InHerdrTab),
		openIn("a herdr pane to the right, alt+o", true, "3.0", tea.KeyPressMsg{Code: 'o', Mod: tea.ModAlt}, parityReplyLink, gui.InHerdrPane),
	}
	herdrFails := openIn("herdr fails", false, "1.0", keyPress('O'), parityLaunchLink, gui.InHerdrTab)
	herdrFails.fail, herdrFails.outcome = map[string]string{"herdr": "no herdr"}, gui.Failed
	openInRows = append(openInRows, herdrFails)

	forward := func(thread bool, ts string) parityRow {
		return parityRow{name: column(thread), outcome: gui.Done,
			key: func(w *parityWorld) {
				w.selectIn(thread, ts)
				w.key(keyPress('F'))
				w.typeText("launch")
				w.key(kEnter)
			},
			page: func(w *parityWorld) string {
				w.act(gui.ActionForwardList, onMsg(thread, ts), &struct{}{})
				return w.act(gui.ActionForward, onMsg(thread, ts), &gui.ForwardTo{To: "C2"})
			}}
	}
	forwardRows := []parityRow{forward(false, "6.0"), forward(true, "3.0")}
	fwdFail := forward(false, "6.0")
	fwdFail.name, fwdFail.fail, fwdFail.outcome = "Slack refuses it", map[string]string{"chat.shareMessage": "restricted_action"}, gui.Failed
	forwardRows = append(forwardRows, fwdFail)

	preview := func(ts string) parityRow {
		return parityRow{name: "your message", outcome: gui.Done,
			key: func(w *parityWorld) {
				w.selectIn(false, ts)
				w.key(keyPress('x'), keyPress('y'))
			},
			page: func(w *parityWorld) string {
				return w.act(gui.ActionRemovePreview, onChannelOf(ts), &gui.RemovePreview{Preview: 1, URL: "https://example.com/post"})
			}}
	}
	previewRows := []parityRow{preview("5.0")}
	pvFail := preview("5.0")
	pvFail.name, pvFail.fail, pvFail.outcome = "Slack refuses it", map[string]string{"chat.deleteAttachment": "cant_update_message"}, gui.Failed
	pvOther := preview("6.0")
	pvOther.name, pvOther.outcome, pvOther.toastOnly = "someone else's message", gui.Refused, true
	pvOther.key = func(w *parityWorld) {
		w.selectIn(false, "6.0")
		w.key(keyPress('x'))
	}
	previewRows = append(previewRows, pvFail, pvOther)

	hide := func(name, ts string, choice rune, everywhere bool) parityRow {
		return parityRow{name: name,
			key: func(w *parityWorld) {
				w.selectIn(false, ts)
				w.typeCommand("suppress")
				w.key(keyPress(choice))
			},
			page: func(w *parityWorld) string {
				return w.act(gui.ActionHideAuthor, onChannelOf(ts), &gui.HideAuthor{Everywhere: everywhere})
			}}
	}
	// Hiding Nadia hides her reply under slk's thread cursor, on both
	// sides, so the cursor moves off it.
	hideRows := []parityRow{hide("only in this conversation", "6.0", '1', false), hide("everywhere", "6.0", '2', true)}
	for i := range hideRows {
		hideRows[i].follows = []string{fThreadCursor}
	}
	own := hide("your own message", "5.0", '1', false)
	own.outcome, own.toastOnly = gui.Refused, true
	hideRows = append(hideRows, own)

	return []parityGroup{
		{"React to a message", reactRows},
		{"Take back your reaction", takeBack},
		{"Edit your message", editRows},
		{"Delete your message", delRows},
		{"Mark unread from a message", unreadRows},
		{"Press a message's button", pressRows},
		{"Copy from a message", copyRows},
		{"Open a Slack link in herdr", openInRows},
		{"Forward a message", forwardRows},
		{"Remove a link preview from your message", previewRows},
		{"Hide an author's messages", hideRows},
	}
}
