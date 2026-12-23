package ui

import (
	"fmt"
	"slices"
	"sort"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
)

// parityRow is one thing slk's terminal can do, done once by its keys
// and once by the page, each in its own identical App (parityApp).
// Adding a row: give it a plain name, the keys (key), the page's
// actions (page), the outcome the page's last action ends as, and the
// fields of slk's state the page leaves alone by design when they are
// not the default ones. The run compares every call slk made outside
// itself, in order, and every field of parityState.
type parityRow struct {
	name string
	// fail makes these outside calls fail, on both sides (parityOutside.fail).
	fail map[string]string
	// setup runs on both sides before acting.
	setup func(w *parityWorld)
	// key does it in slk's terminal; page does it on the page and
	// returns the id of the action whose outcome the row reads.
	key  func(w *parityWorld)
	page func(w *parityWorld) string
	// outcome is where the page's action ends: gui.Done, Pending,
	// Refused or Failed. A Refused or Failed outcome must carry a reason.
	outcome gui.OutcomeState
	// leaves is the fields the page leaves as they were where the key
	// changes them, on purpose; nil is parityLeaves. follows is fields
	// of parityLeaves the page moves as the key does, compared.
	leaves, follows []string
	// differs is the fields the two sides end with differently on
	// purpose, for the reason the row's comment gives. The table does
	// not compare them: the row's check holds what each side ends with
	// (TestParityRowsThatDifferSayHow).
	differs []string
	// toastOnly says the key tells its reason in a toast where the page
	// tells it under the message: the toast is not compared, and both
	// must say something.
	toastOnly bool
	// known is why the two sides differ where they should not: the row
	// passes while they differ and fails once they agree, so the gap
	// stays visible until it is fixed.
	known string
	// check is anything else the row asserts, on both sides.
	check func(t *testing.T, key, page *parityWorld)
}

// parityLeaves is what the page leaves alone by design (docs/fork.md,
// "The selection" and "slk checks each action against its own state"):
// slk's mode, focus and cursors, which only the terminal's keys move.
var parityLeaves = []string{fMode, fFocus, fChannelCursor, fThreadCursor, fSidebarCursor}

// TestPageDoesWhatTheKeyDoes holds the page to slk's terminal, one row per
// ability: the same calls reach Slack and the rest of the outside world
// in the same order with the same arguments, and slk is left in the same
// state, but for what the page leaves alone by design.
func TestPageDoesWhatTheKeyDoes(t *testing.T) {
	noToastTimers(t)
	for _, group := range parityTable() {
		t.Run(group.name, func(t *testing.T) {
			for _, r := range group.rows {
				t.Run(r.name, func(t *testing.T) { runParityRow(t, r) })
			}
		})
	}
}

type parityGroup struct {
	name string
	rows []parityRow
}

func runParityRow(t *testing.T, r parityRow) {
	k := parityApp(t, &parityOutside{fail: r.fail})
	p := parityApp(t, &parityOutside{fail: r.fail})
	for _, w := range []*parityWorld{k, p} {
		if r.setup != nil {
			r.setup(w)
		}
		w.out.forget()
	}
	before := p.state()
	r.key(k)
	id := r.page(p)

	var diffs []string
	keyCalls, pageCalls := k.out.calls(), p.out.calls()
	if !slices.Equal(keyCalls, pageCalls) {
		diffs = append(diffs, fmt.Sprintf("outside calls:\n  key  %q\n  page %q", keyCalls, pageCalls))
	}
	ka, pa := settledAsync(k.out, p.out)
	if !slices.Equal(ka, pa) {
		diffs = append(diffs, fmt.Sprintf("outside calls from goroutines, as sets:\n  key  %q\n  page %q", ka, pa))
	}
	leaves := r.leaves
	if leaves == nil {
		leaves = slices.DeleteFunc(slices.Clone(parityLeaves), func(f string) bool { return slices.Contains(r.follows, f) })
	}
	if r.toastOnly {
		leaves = append(leaves, "toast")
	}
	ks, ps := k.state(), p.state()
	for _, f := range sortedKeys(ks) {
		switch {
		case slices.Contains(r.differs, f):
		case slices.Contains(leaves, f):
			if ps[f] != before[f] && !(f == "toast" && r.toastOnly) {
				diffs = append(diffs, fmt.Sprintf("%s: the page moved it from %q to %q; it leaves it alone", f, before[f], ps[f]))
			}
		case ks[f] != ps[f]:
			diffs = append(diffs, fmt.Sprintf("%s:\n  key  %q\n  page %q", f, ks[f], ps[f]))
		}
	}
	if r.toastOnly && ks["toast"] == "" {
		diffs = append(diffs, "the key said nothing: no toast")
	}

	want := r.outcome
	if want == "" {
		want = gui.Done
	}
	o := p.outcome(id)
	if o.State != want {
		diffs = append(diffs, fmt.Sprintf("the page's outcome is %s %q, want %s", o.State, o.Reason, want))
	}
	if (o.State == gui.Refused || o.State == gui.Failed) && o.Reason == "" {
		diffs = append(diffs, "the page's "+string(o.State)+" outcome gives no reason")
	}
	if r.check != nil {
		r.check(t, k, p)
	}

	t.Logf("calls: %q; from goroutines since the start: %q; page outcome %s %q", keyCalls, ka, o.State, o.Reason)
	switch {
	case r.known != "" && len(diffs) == 0:
		t.Errorf("the known difference is gone (%s): mark the row same", r.known)
	case r.known != "":
		t.Logf("KNOWN DIFFERENCE: %s\n%s", r.known, strings.Join(diffs, "\n"))
	case len(diffs) > 0:
		t.Errorf("the page differs from the key:\n%s", strings.Join(diffs, "\n"))
	}
}

func sortedKeys(s parityState) []string {
	keys := make([]string, 0, len(s))
	for k := range s {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

// Keys.
var (
	kEnter = tea.KeyPressMsg{Code: tea.KeyEnter}
	kEsc   = tea.KeyPressMsg{Code: tea.KeyEscape}
)

// writeIn is the terminal's way to put text in a box: focus the panel,
// insert mode, the text in the box as typed.
func (w *parityWorld) writeIn(thread bool, text string) {
	a := w.app
	if thread {
		a.focusedPanel = PanelThread
		a.SetMode(ModeInsert)
		a.threadCompose.Focus()
		a.threadCompose.SetValue(text)
		return
	}
	a.focusedPanel = PanelMessages
	a.SetMode(ModeInsert)
	a.compose.Focus()
	a.compose.SetValue(text)
}

// selectIn puts slk's own cursor on ts, in the thread panel or the
// channel's pane, with the focus there, as a key on a message needs it.
func (w *parityWorld) selectIn(thread bool, ts string) {
	w.t.Helper()
	if thread {
		keySelect(w.t, w.app, "1.0", ts)
		return
	}
	keySelect(w.t, w.app, "", ts)
}

// parityRich is a message with a mention, a channel link, an emoji and a
// code block: the same text must reach Slack from both boxes.
const parityRich = "@Priya see #launches :tada:\n```go build ./...```"

// sendRows are the edges of one way to send text: the box's text sent,
// rich text, an empty and a blank box, Slack refusing it, and the same
// send twice.
func sendRows(thread bool) []parityRow {
	target := theChannel
	if thread {
		target = theThread
	}
	send := func(w *parityWorld, text string, broadcast bool) string {
		w.write(target, text)
		if thread {
			return w.act(gui.ActionReply, target, &gui.Reply{Text: text, Broadcast: broadcast})
		}
		return w.act(gui.ActionSend, target, &gui.ChannelMessage{Text: text})
	}
	keyed := func(text string) func(w *parityWorld) {
		return func(w *parityWorld) {
			w.writeIn(thread, text)
			w.key(kEnter)
		}
	}
	paged := func(text string) func(w *parityWorld) string {
		return func(w *parityWorld) string { return send(w, text, false) }
	}
	// A send selects the new message in the panel it went to, the page's
	// as the key's (docs/fork.md, "a page send ... selects the new reply").
	follows := []string{fChannelCursor}
	if thread {
		follows = []string{fThreadCursor}
	}
	rows := []parityRow{
		{name: "plain text", key: keyed("on it"), page: paged("on it"), outcome: gui.Done, follows: follows},
		{name: "a mention, a channel, an emoji and a code block", key: keyed(parityRich), page: paged(parityRich), follows: follows},
		{name: "an empty box", key: keyed(""), page: paged(""), outcome: gui.Refused},
		{name: "only spaces and new lines", key: keyed("  \n  "), page: paged("  \n  "), follows: follows},
		// The text of a refused send comes back in the box it was typed
		// in. slk puts it back in its own box for the key and marks
		// Slack's draft of the conversation as not known
		// (putBackUnsent); the page puts it back in the page's box
		// (box.js, settle) and writes it from there into slk's as typing
		// does, which this table does not run. So slk's box and its
		// draft state differ here, and the row's check says how.
		{name: "Slack refuses it", fail: map[string]string{"chat.postMessage": "channel_not_found"},
			key: keyed("on it"), page: paged("on it"), outcome: gui.Failed, follows: follows, differs: []string{"boxes", "drafts"},
			check: func(t *testing.T, key, page *parityWorld) {
				box := func(w *parityWorld) string {
					if thread {
						return w.app.threadCompose.Value()
					}
					return w.app.compose.Value()
				}
				if k, p := box(key), box(page); k != "on it" || p != "" {
					t.Errorf("after the send was refused the key's box holds %q and the page's side of slk's box %q, want the text back for the key (%q) and nothing for the page, which writes it back itself", k, p, "on it")
				}
				// The drafts differ in one thing: for the key slk holds
				// Slack's draft of the conversation as not known, so its
				// next tick saves the text it put back; for the page it
				// holds none, having put nothing back.
				from := core.DraftKey{TeamID: "T1", ChannelID: "C1"}
				if thread {
					from.ThreadTS = "1.0"
				}
				if at, held := key.app.drafts.synced[from]; !held || at != draftAtSlackUnknown {
					t.Errorf("after the key's send was refused slk holds Slack's draft of the conversation as %q (held: %v), want not known, so the text put back is saved", at, held)
				}
				if at, held := page.app.drafts.synced[from]; held {
					t.Errorf("after the page's send was refused slk holds Slack's draft of the conversation as %q, want none: slk put nothing back", at)
				}
				k, p := key.state()["drafts"], page.state()["drafts"]
				if asPage := strings.Replace(k, "synced true", "synced false", 1); asPage != p {
					t.Errorf("the drafts differ in more than whether slk holds Slack's draft of the conversation:\n  key:  %s\n  page: %s", k, p)
				}
			}},
		// The page sends an action again under its id when slk's answer
		// to it was lost; slk takes it once, as one Enter.
		{name: "the same send twice", key: keyed("on it"), page: func(w *parityWorld) string {
			id := send(w, "on it", false)
			typ, args := gui.ActionSend, any(&gui.ChannelMessage{Text: "on it"})
			if thread {
				typ, args = gui.ActionReply, &gui.Reply{Text: "on it"}
			}
			w.post(typ, id, target, args)
			return id
		}, follows: follows},
	}
	if thread {
		rows = append(rows, parityRow{name: "also sent to the channel", key: func(w *parityWorld) {
			w.writeIn(true, "on it")
			w.key(tea.KeyPressMsg{Code: tea.KeyEnter, Mod: tea.ModAlt})
		}, page: func(w *parityWorld) string { return send(w, "on it", true) }, follows: []string{fThreadCursor, fChannelCursor}})
	}
	return rows
}

// A field a row takes out of the comparison is held by the row's own
// check, so no field is compared by nothing.
func TestParityRowsThatDifferSayHow(t *testing.T) {
	for _, group := range parityTable() {
		for _, r := range group.rows {
			if len(r.differs) > 0 && r.check == nil {
				t.Errorf("%s / %s: the row says %v differ between the key and the page, and has no check that says how. Give it one that holds what each side ends with.", group.name, r.name, r.differs)
			}
		}
	}
}

func parityTable() []parityGroup {
	groups := []parityGroup{
		{"Reply in a thread", sendRows(true)},
		{"Send a message in a conversation", sendRows(false)},
	}
	groups = append(groups, messageRows()...)
	groups = append(groups, commandRows()...)
	groups = append(groups, hiddenPaneRows()...)
	groups = append(groups, homeRedrawRows()...)
	return append(groups, moveRows()...)
}
