package gui

import (
	"encoding/json"
	"fmt"
	"hash/fnv"
	"strings"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/linkscheme"
)

// ActionPress presses a button on a message, as slk's b key and a click
// on the button in the terminal do.
const ActionPress = "press"

// Press is a press's own fields: the button, as the page drew it. slk
// presses only a button that still matches all of them.
type Press struct {
	// Index is the button's place among the message's buttons slk can
	// press (Buttons).
	Index int `json:"index"`
	// Block and Action name the button: a Block Kit button's block_id
	// and action_id; for a legacy button, "" and its id, or its name
	// when Slack sent no id.
	Block  string `json:"block"`
	Action string `json:"action"`
	// Drawn is ButtonsDrawn of the message as the page drew it.
	Drawn string `json:"drawn"`
	// Confirmed says the page showed the button's confirmation and the
	// user accepted it.
	Confirmed bool `json:"confirmed"`
}

// Button is a button slk can press on a message: a Block Kit button in
// one of an app's message's own actions blocks, in a container or not,
// or a legacy button on a message only the user can see. It mirrors
// internal/ui/messages.ButtonActions, which slk presses them through; a
// test there holds the two together.
type Button struct {
	Block, Action string
	Label         string
	// URL makes the button a link.
	URL     string
	Primary bool
	Confirm *blocks.ActionConfirm
}

// Buttons is m's buttons slk can press, in order.
func Buttons(m core.MessageItem) []Button {
	var out []Button
	if m.Ephemeral {
		for _, att := range m.LegacyAttachments {
			for _, act := range att.Actions {
				if act.Type == "button" {
					out = append(out, Button{Action: legacyActionID(act), Label: act.Text, URL: act.URL, Primary: act.Style == "primary", Confirm: act.Confirm})
				}
			}
		}
		return out
	}
	if m.BotID == "" {
		return nil
	}
	for _, b := range blocks.All(m.Blocks) {
		if v, ok := b.(blocks.ActionsBlock); ok {
			for _, e := range v.Elements {
				if e.Kind == "button" {
					out = append(out, Button{Block: v.BlockID, Action: e.ActionID, Label: e.Label, URL: e.URL, Primary: e.Style == "primary", Confirm: e.Confirm})
				}
			}
		}
	}
	return out
}

// legacyActionID names a legacy button: its id, or its name when Slack
// sent no id (slack-go does not decode one from history).
func legacyActionID(act blocks.LegacyAction) string {
	if act.ID != "" {
		return act.ID
	}
	return act.Name
}

// ButtonsDrawn is a short digest of everything slk sends or shows for
// m's buttons: a press that names an older one is refused, as the
// terminal closes its dialog when an edit changes the buttons.
func ButtonsDrawn(m core.MessageItem) string {
	var src []any
	if m.Ephemeral {
		for _, att := range m.LegacyAttachments {
			src = append(src, att.ID, att.CallbackID, att.Actions)
		}
	} else {
		for _, b := range blocks.All(m.Blocks) {
			if v, ok := b.(blocks.ActionsBlock); ok {
				src = append(src, v)
			}
		}
	}
	if len(src) == 0 {
		return ""
	}
	raw, _ := json.Marshal(src)
	h := fnv.New64a()
	h.Write(raw)
	return fmt.Sprintf("%016x", h.Sum64())
}

// pressing is the buttons of the message being rendered that slk can
// press, handed out in the order the renderer meets them.
type pressing struct {
	buttons []Button
	drawn   string
	next    int
	legacy  bool // legacy buttons, which slk presses only on an ephemeral
}

// pressingOf is m's pressing, nil when m has no button slk can press.
func pressingOf(m core.MessageItem) *pressing {
	bs := Buttons(m)
	if len(bs) == 0 {
		return nil
	}
	return &pressing{buttons: bs, drawn: ButtonsDrawn(m), legacy: m.Ephemeral}
}

// actionsRow is an actions block. On a message whose own blocks are
// rendering (r.marking), its buttons are the ones slk can press:
// they draw as buttons the page presses; anything else draws as today,
// a label.
func (r *renderer) actionsRow(v blocks.ActionsBlock) string {
	var b strings.Builder
	b.WriteString(`<div class="buttons">`)
	for _, e := range v.Elements {
		if r.marking && r.press != nil && !r.press.legacy && e.Kind == "button" {
			b.WriteString(r.pressButton())
		} else {
			b.WriteString(button(r.plainText(e.Label)))
		}
	}
	b.WriteString(`</div>`)
	return b.String()
}

// legacyRow is a legacy attachment's buttons, pressable on a message
// only the user can see.
func (r *renderer) legacyRow(la blocks.LegacyAttachment) string {
	var b strings.Builder
	b.WriteString(`<div class="buttons">`)
	for _, a := range la.Actions {
		if r.press != nil && r.press.legacy && a.Type == "button" {
			b.WriteString(r.pressButton())
		} else {
			b.WriteString(button(r.plainText(a.Text)))
		}
	}
	b.WriteString(`</div>`)
	return b.String()
}

// pressButton is the next pressable button, with what the page sends to
// press it, the link it opens instead, and, when Slack asks first, the
// confirmation in Slack's words.
func (r *renderer) pressButton() string {
	p := r.press
	bt := p.buttons[p.next]
	if bt.URL != "" && !linkscheme.HasPrefix(bt.URL) {
		// A link the page does not open (link): slk's terminal asks
		// before it hands one to the system.
		p.next++
		return button(r.plainText(bt.Label))
	}
	class := "btn press"
	if bt.Primary {
		class += " main"
	}
	attrs := fmt.Sprintf(` data-index="%d" data-block="%s" data-action="%s" data-drawn="%s"`, p.next, esc(bt.Block), esc(bt.Action), esc(p.drawn))
	p.next++
	if bt.URL != "" {
		attrs += ` data-url="` + esc(bt.URL) + `"`
	}
	if c := bt.Confirm; c != nil {
		title, dismiss, ok := ConfirmWords(*c)
		attrs += fmt.Sprintf(` data-confirm-title="%s" data-confirm-text="%s" data-confirm-ok="%s" data-confirm-dismiss="%s"`, esc(title), esc(c.Text), esc(ok), esc(dismiss))
	}
	return `<button type="button" class="` + class + `"` + attrs + `>` + r.plainText(bt.Label) + `</button>`
}

// ConfirmWords is a confirmation's title and its two buttons' words,
// with the words slk's terminal puts in place of any Slack left out.
func ConfirmWords(c blocks.ActionConfirm) (title, dismiss, ok string) {
	title, dismiss, ok = c.Title, c.DismissText, c.OKText
	if title == "" {
		title = "Are you sure?"
	}
	if dismiss == "" {
		dismiss = "Cancel"
	}
	if ok == "" {
		ok = "Okay"
	}
	return title, dismiss, ok
}
