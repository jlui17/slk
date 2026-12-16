package ui

import (
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
)

// The rows of TestPageDoesWhatTheKeyDoes for what a box does besides
// sending a message (a slash command, typing), and for the commands in
// the page's headers: the star, the thread's and the conversation's
// commands, and the list of hidden authors.

// commandRows is every row for a command.
func commandRows() []parityGroup {
	// slash runs text from a box: the Enter key in slk's box, and the
	// page's box written then sent, as a message is.
	slash := func(name string, thread bool, text string) parityRow {
		target := theChannel
		if thread {
			target = theThread
		}
		return parityRow{name: name,
			key: func(w *parityWorld) {
				w.writeIn(thread, text)
				w.key(kEnter)
			},
			page: func(w *parityWorld) string {
				w.write(target, text)
				if thread {
					return w.act(gui.ActionReply, target, &gui.Reply{Text: text})
				}
				return w.act(gui.ActionSend, target, &gui.ChannelMessage{Text: text})
			}}
	}
	slashFail := slash("a Slack app's command that Slack refuses", false, "/deploy now")
	slashFail.fail, slashFail.outcome = map[string]string{"chat.command": "dispatch_failed"}, gui.Failed
	slashes := []parityRow{
		slash("a Slack app's command, from the conversation's box", false, "/deploy now"),
		slash("a Slack app's command, from the thread's box", true, "/deploy now"),
		slash("slk's own command, /away", true, "/away"),
		slashFail,
	}

	// Typing tells Slack the user is typing: each key in slk's box, and
	// the page's box writing what was typed into slk's. Only these rows
	// turn typing on: the other rows put the key's text in slk's box at
	// once, where the page's box writes it as typed.
	typingOn := func(w *parityWorld) { w.app.typing.SetEnabled(true) }
	typing := []parityRow{
		{name: "in the conversation's box", setup: typingOn,
			key: func(w *parityWorld) {
				w.writeIn(false, "")
				w.typeText("on it")
			},
			page: func(w *parityWorld) string {
				w.write(theChannel, "on it")
				return ""
			}, outcome: "none"},
		{name: "in the thread's box", setup: typingOn,
			key: func(w *parityWorld) {
				w.writeIn(true, "")
				w.typeText("on it")
			},
			page: func(w *parityWorld) string {
				w.write(theThread, "on it")
				return ""
			}, outcome: "none"},
	}

	// star is /star or /unstar in the conversation's box against the
	// page's star in its header; the terminal's header click calls the
	// same setStarredChannel.
	star := func(name string, starred bool) parityRow {
		cmd := "/star"
		if !starred {
			cmd = "/unstar"
		}
		r := slash(name, false, cmd)
		r.page = func(w *parityWorld) string { return w.act(gui.ActionStar, theChannel, &gui.Star{Starred: starred}) }
		return r
	}
	starFail := star("Slack refuses it", true)
	starFail.fail, starFail.outcome = map[string]string{"stars": "not_allowed"}, gui.Failed
	unstar := star("take the star off", false)
	unstar.setup = func(w *parityWorld) { w.drain(w.app.setStarredChannel("C1", true)) }
	stars := []parityRow{star("star the conversation", true), unstar, starFail}

	command := func(name string, target gui.Target) func(w *parityWorld) string {
		return func(w *parityWorld) string { return w.act(gui.ActionCommand, target, &gui.Command{Name: name}) }
	}
	inThread := func(keys ...tea.KeyMsg) func(w *parityWorld) {
		return func(w *parityWorld) {
			w.app.focusedPanel = PanelThread
			w.key(keys...)
		}
	}
	saveFail := parityRow{name: "save the thread to a file, which fails", fail: map[string]string{"save thread": "disk full"},
		key: inThread(keyPress('S')), page: command(gui.CommandSave, theThread), outcome: gui.Failed, toastOnly: true}
	commands := []parityRow{
		{name: "save the thread to a file, S", key: inThread(keyPress('S')), page: command(gui.CommandSave, theThread)},
		saveFail,
		{name: "a huddle in the conversation, H", key: func(w *parityWorld) { w.key(keyPress('H')) },
			page: command(gui.CommandHuddle, theChannel)},
		{name: "a huddle from the thread, H", key: inThread(keyPress('H')), page: command(gui.CommandHuddle, theThread)},
		{name: "reload connections, ctrl+r", key: func(w *parityWorld) { w.key(keyMod('r', tea.ModCtrl)) },
			page: command(gui.CommandReload, theTeam)},
	}

	// The hidden-authors list: :suppressed, then d on the rule, then Esc,
	// against the page's Show again on it.
	hidden := func(w *parityWorld) {
		w.selectIn(false, "6.0")
		w.typeCommand("suppress")
		w.key(keyPress('1'))
	}
	unhideKey := func(w *parityWorld) {
		w.typeCommand("suppressed")
		w.key(keyPress('d'), kEsc)
	}
	unhidePage := func(w *parityWorld) string {
		return w.act(gui.ActionUnhide, theTeam, &gui.Unhide{Author: "U9", Channel: "C1"})
	}
	// The terminal's list says why on its own line, not in a toast, and
	// keeps the rule; the page's outcome says it.
	var listSaid string
	unhide := []parityRow{
		{name: "show a hidden author again", setup: hidden, key: unhideKey, page: unhidePage, follows: []string{fThreadCursor}},
		{name: "slk cannot write the change", setup: hidden, fail: map[string]string{"config unhide": "read-only file system"},
			key: func(w *parityWorld) {
				w.typeCommand("suppressed")
				w.key(keyPress('d'))
				listSaid = screenText(w.app)
				w.key(kEsc)
			},
			page: unhidePage, outcome: gui.Failed,
			check: func(t *testing.T, _, _ *parityWorld) {
				if !strings.Contains(listSaid, "Could not remove the rule") {
					t.Errorf("the terminal's list said nothing:\n%s", listSaid)
				}
			}},
	}

	return []parityGroup{
		{"Run a slash command from a box", slashes},
		{"Tell Slack you are typing", typing},
		{"Star the conversation", stars},
		{"Thread and conversation commands", commands},
		{"Show a hidden author again", unhide},
	}
}
