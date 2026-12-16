package apphome

import (
	"fmt"
	"hash/fnv"

	"github.com/gammons/slk/internal/core/blocks"
)

// The Home as slk's web page draws it and presses it
// (internal/ui/threadpage_apphome_fork.go): the same view, stops and
// state as the terminal's Home tab, with no focus of its own.

// PageBlock is one block of the Home and the stops in it, in the order
// the terminal's focus visits them: a section's accessory, an actions
// block's elements.
type PageBlock struct {
	Block blocks.Block
	Stops []PageStop
}

// PageStop is one element a user can press, named by its block_id and
// action_id as the page sends them back.
type PageStop struct {
	BlockID, ActionID string
	// Type is the element's Block Kit type; Supported says slk can act on
	// it (a button, a select of plain options).
	Type      string
	Supported bool
	Label     string
	Style     string
	URL       string // a link button's
	Options   []PageOption
	// Chosen is the option a select shows, -1 for none; Placeholder is
	// what it shows then.
	Chosen      int
	Placeholder string
	Confirm     *Confirm
	// Drawn is a digest of the element as the app published it: what the
	// page draws of it and what a press sends (PageIntent).
	Drawn string
}

// PageOption is a select's option.
type PageOption struct{ Text, Value string }

// Version moves with every change to what the Home shows.
func (m *Model) Version() int { return m.version }

// Page is the Home's view id and blocks, nil when it has no view.
func (m *Model) Page() (string, []PageBlock) {
	if m.view == nil {
		return "", nil
	}
	out := make([]PageBlock, len(m.view.blocks))
	for i, b := range m.view.blocks {
		out[i].Block = b.parsed
	}
	for _, s := range m.stops {
		e := m.element(s)
		ps := PageStop{
			BlockID: m.view.blocks[s.block].id, ActionID: e.ActionID, Type: e.Type, Supported: e.supported(),
			Label: e.Text.String(), Style: e.Style, URL: e.URL, Chosen: -1, Placeholder: e.Placeholder.String(), Confirm: e.Confirm,
			Drawn: m.drawn(s, e),
		}
		if e.Type == "static_select" {
			ps.Chosen = m.chosenIndex(s, e)
			for _, o := range e.Options {
				ps.Options = append(ps.Options, PageOption{Text: o.Text.Text, Value: o.Value})
			}
		}
		out[s.block].Stops = append(out[s.block].Stops, ps)
	}
	return m.view.ID, out
}

// PageIntent is what Enter on the stop named (blockID, actionID) of view
// viewID gives in the terminal, without moving the terminal's focus: a
// button's click, or for a select the click of the option whose value is
// value. drawn is the stop's PageStop.Drawn as the page drew it: a stop
// the app redrew since is not pressed, as the terminal's question closes
// on a redraw. confirmed says the page asked a button's confirm question
// and was answered yes. A choice of what the select already shows is no
// click, as in the terminal. why says why slk will not act, else "".
func (m *Model) PageIntent(viewID, blockID, actionID, drawn, value string, confirmed bool) (in Intent, why string) {
	if m.view == nil || m.view.ID != viewID {
		return Intent{}, "The app's Home is not the one the page shows, so nothing was sent."
	}
	i := -1
	for j, s := range m.stops {
		if m.keyOf(s) == (stopKey{blockID, actionID}) {
			i = j
			break
		}
	}
	if i < 0 {
		return Intent{}, "That control is no longer on the app's Home, so nothing was sent."
	}
	s := m.stops[i]
	e := m.element(s)
	switch {
	case drawn != m.drawn(s, e) && e.Type == "static_select":
		return Intent{}, "The app changed that menu since the page showed it, so nothing was sent. Look at it again."
	case drawn != m.drawn(s, e):
		return Intent{}, "The app changed that button since the page showed it, so nothing was sent. Look at it again."
	case !e.supported():
		return Intent{}, "This control needs Slack."
	case e.Type == "static_select":
		k := -1
		for j, o := range e.Options {
			if o.Value == value {
				k = j
			}
		}
		if k < 0 {
			return Intent{}, "That choice is no longer in the menu, so nothing was sent."
		}
		if k == m.chosenIndex(s, e) {
			return Intent{}, ""
		}
		opt := e.optionsRaw[k]
		m.setValue(s, e, opt)
		m.dirty()
		return Intent{Kind: IntentClick, Action: m.action(s, e, opt), State: m.stateJSON()}, ""
	case value != "":
		return Intent{}, "A button has no choices, so nothing was sent."
	case e.Confirm != nil && !confirmed:
		return Intent{}, "This button asks first, and the page did not ask, so nothing was sent."
	}
	in = Intent{Kind: IntentClick, Action: m.action(s, e, nil), State: m.stateJSON()}
	if e.isLinkButton() {
		in.URL = e.URL
	}
	return in, ""
}

// drawn is PageStop.Drawn: a digest of the element's block_id and its
// JSON as the app published it, which holds its label, value, url, style,
// options and the words of its question.
func (m *Model) drawn(s stop, e *element) string {
	h := fnv.New64a()
	h.Write([]byte(m.view.blocks[s.block].id))
	h.Write([]byte{0})
	h.Write(e.raw)
	return fmt.Sprintf("%016x", h.Sum64())
}
