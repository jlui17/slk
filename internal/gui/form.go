package gui

import (
	"fmt"
	"strings"
)

// A form is a modal an app opened for something the page did: a
// button pressed on a message or on an app's Home, a message shortcut,
// a slash command. The page shows it as a panel over everything, and its
// Submit, Cancel and "Open in Slack" are actions slk runs through the
// code of the terminal's form (internal/ui/appshortcuts). slk holds the
// form; the page holds what is typed into it until Submit, which sends
// every field as the page shows it.

// ActionFormSubmit submits the page's form with what its fields show, as
// ctrl+s does in the terminal's form. Only the form's own Submit button
// sends it.
const ActionFormSubmit = "form-submit"

// ActionFormClose closes the page's form, and in Slack, as Esc does in
// the terminal's form.
const ActionFormClose = "form-close"

// ActionFormOpenInSlack closes a form slk cannot draw and opens where it
// came from in the browser, as o does in the terminal's form.
const ActionFormOpenInSlack = "form-open-in-slack"

// FormSubmit is a submit's own fields: the form as the page drew it (its
// view and the Gen it was drawn at) and every field's value.
type FormSubmit struct {
	View   string      `json:"view"`
	Gen    uint64      `json:"gen"`
	Values []FormValue `json:"values"`
}

// FormValue is one field's value: the text typed, or the chosen option's
// value ("" for none).
type FormValue struct {
	Block  string `json:"block"`
	Action string `json:"action"`
	Value  string `json:"value"`
}

// FormClose names the form a close or an "Open in Slack" acts on.
type FormClose struct {
	View string `json:"view"`
}

// Form is the form the page shows; the zero Form means none, and its
// part is empty.
type Form struct {
	TeamID string
	ViewID string
	// Gen moves with every change slk makes to the form: an app's
	// update, an error, a submit sent. A submit names the Gen it was
	// drawn at, and slk refuses one drawn before a change.
	Gen     uint64
	AppName string
	Title   string
	// Submit is the submit button's label, "" for a form with none;
	// Close the close button's.
	Submit, Close string
	// Supported is false for a form with a part slk cannot draw, which
	// the page offers to open in Slack instead.
	Supported bool
	Sending   bool
	FooterErr string
	Blocks    []FormBlock
	Fields    []FormField
	// The lookups a section's mrkdwn is drawn with, as Thread has them.
	UserNames, ChannelNames, UserGroups, EmojiCustoms map[string]string
}

// FormText is a Block Kit text object.
type FormText struct {
	Mrkdwn bool
	Text   string
}

// FormBlock is one block of the form. Field is the index in Form.Fields
// of an input block's field, -1 for another block.
type FormBlock struct {
	Type    string // header, section, context, divider or input
	Text    *FormText
	Fields  []FormText
	Context []FormText
	Field   int
}

// FormField is one input.
type FormField struct {
	Block, Action string
	Kind          string // plain_text_input, radio_buttons or static_select
	Label         string
	Placeholder   string
	Optional      bool
	Multiline     bool
	// Value is what slk holds: the text, or the chosen option's value.
	Value   string
	Options []FormOption
	// Err is why the form's checks or the app refused the field.
	Err string
}

// FormOption is one choice of a field.
type FormOption struct {
	Text, Value string
}

const partForm = "form"

// SetForm renders f into the form part and keeps it when it differs
// from the one held.
func (s *Store) SetForm(f Form) {
	emptied := s.since()
	s.keep(emptied, s.render(partForm, "the app's form", func() (string, map[string]imageRef) { return renderForm(f) }))
}

// warnMark is the shape beside an error: a triangle with a stop.
const warnMark = `<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5 14 13H2z"/><path d="M8 6.6v2.9M8 11.3h.01"/></svg>`

// renderForm is the form part: the panel's title, its blocks and fields
// with what slk holds in them, the error Slack gave, and its buttons.
// Every string came from the app and is escaped.
func renderForm(f Form) (string, map[string]imageRef) {
	if f.ViewID == "" {
		return "", nil
	}
	r := &renderer{t: Thread{
		TeamID: f.TeamID, UserNames: f.UserNames, ChannelNames: f.ChannelNames, UserGroups: f.UserGroups, EmojiCustoms: f.EmojiCustoms,
	}, images: map[string]imageRef{}}
	var b strings.Builder
	attrs := ""
	if f.Sending {
		attrs += ` data-sending="1"`
	}
	if !f.Supported {
		attrs += ` data-needs-slack="1"`
	}
	fmt.Fprintf(&b, `<div class="form" data-team="%s" data-view="%s" data-gen="%d" data-app="%s"%s>`, esc(f.TeamID), esc(f.ViewID), f.Gen, esc(f.AppName), attrs)
	title := f.Title
	if title == "" {
		title = f.AppName
	}
	b.WriteString(`<header class="form-head"><h2 class="form-title" id="form-title">` + r.plainText(title) + `</h2>`)
	if f.AppName != "" && f.AppName != title {
		b.WriteString(`<span class="form-app">` + esc(f.AppName) + `</span>`)
	}
	b.WriteString(`</header><div class="form-body">`)
	if !f.Supported {
		b.WriteString(`<p class="form-needs"><b>This form needs Slack.</b> It has parts slk can't show. Open it in Slack to fill it in there.</p>`)
	} else {
		for i, bl := range f.Blocks {
			b.WriteString(r.formBlock(f, i, bl))
		}
	}
	b.WriteString(`</div>`)
	if f.FooterErr != "" {
		b.WriteString(`<p class="form-err" role="alert">` + warnMark + `<span>` + esc(f.FooterErr) + `</span></p>`)
	}
	b.WriteString(`<div class="form-do">`)
	fmt.Fprintf(&b, `<button type="button" class="btn form-cancel">%s <kbd>Esc</kbd></button>`, esc(f.Close))
	switch {
	case !f.Supported:
		b.WriteString(`<button type="button" class="btn main form-slack">Open in Slack</button>`)
	case f.Sending:
		fmt.Fprintf(&b, `<button type="button" class="btn main form-submit" aria-disabled="true">%s <span class="busy">Sending</span></button>`, esc(f.Submit))
	case f.Submit != "":
		fmt.Fprintf(&b, `<button type="button" class="btn main form-submit">%s</button>`, esc(f.Submit))
	}
	b.WriteString(`</div></div>`)
	return b.String(), r.images
}

// formBlock is one block of f: text as the terminal's form draws it
// (images left out), or a field.
func (r *renderer) formBlock(f Form, i int, bl FormBlock) string {
	text := func(t FormText) string {
		if t.Mrkdwn {
			return r.mrkdwn(t.Text)
		}
		return `<p>` + r.plainText(t.Text) + `</p>`
	}
	var b strings.Builder
	switch bl.Type {
	case "header":
		if bl.Text != nil {
			b.WriteString(`<h3 class="fb">` + r.plainText(bl.Text.Text) + `</h3>`)
		}
	case "section":
		b.WriteString(`<div class="fb bk">`)
		if bl.Text != nil {
			b.WriteString(text(*bl.Text))
		}
		if len(bl.Fields) > 0 {
			b.WriteString(`<div class="fields">`)
			for _, t := range bl.Fields {
				b.WriteString(`<div>` + text(t) + `</div>`)
			}
			b.WriteString(`</div>`)
		}
		b.WriteString(`</div>`)
	case "context":
		b.WriteString(`<div class="fb context">`)
		for _, t := range bl.Context {
			b.WriteString(`<div>` + text(t) + `</div>`)
		}
		b.WriteString(`</div>`)
	case "divider":
		b.WriteString(`<hr class="fb">`)
	case "input":
		if bl.Field >= 0 && bl.Field < len(f.Fields) {
			b.WriteString(r.formField(bl.Field, f.Fields[bl.Field]))
		}
	}
	return b.String()
}

// formField is one input: its label, its control holding slk's value,
// and the reason it was refused. The control's name is the field's
// place, which the page's script reads; the block and action ids ride
// on the field.
func (r *renderer) formField(n int, fl FormField) string {
	var b strings.Builder
	id := fmt.Sprintf("ff-%d", n)
	errID := ""
	if fl.Err != "" {
		errID = ` aria-describedby="` + id + `-err" aria-invalid="true"`
	}
	fmt.Fprintf(&b, `<div class="ff" data-block="%s" data-action="%s" data-kind="%s">`, esc(fl.Block), esc(fl.Action), esc(fl.Kind))
	optional := ""
	if fl.Optional {
		optional = ` <span class="opt">optional</span>`
	}
	label := esc(fl.Label)
	switch fl.Kind {
	case "radio_buttons":
		fmt.Fprintf(&b, `<p class="ff-label" id="%s-label">%s%s</p>`, id, label, optional)
		fmt.Fprintf(&b, `<div class="ff-radios" role="radiogroup" aria-labelledby="%s-label"%s>`, id, errID)
		for j, o := range fl.Options {
			checked := ""
			if fl.Value != "" && o.Value == fl.Value {
				checked = " checked"
			}
			fmt.Fprintf(&b, `<label class="ff-radio"><input type="radio" name="%s" value="%s" data-i="%d"%s><span>%s</span></label>`, id, esc(o.Value), j, checked, r.plainText(o.Text))
		}
		b.WriteString(`</div>`)
	case "static_select":
		fmt.Fprintf(&b, `<label class="ff-label" for="%s">%s%s</label>`, id, label, optional)
		fmt.Fprintf(&b, `<select class="ff-in" id="%s" name="%s"%s>`, id, id, errID)
		none := fl.Placeholder
		if none == "" {
			none = "Choose an option"
		}
		fmt.Fprintf(&b, `<option value="">%s</option>`, esc(none))
		for _, o := range fl.Options {
			selected := ""
			if fl.Value != "" && o.Value == fl.Value {
				selected = " selected"
			}
			fmt.Fprintf(&b, `<option value="%s"%s>%s</option>`, esc(o.Value), selected, esc(o.Text))
		}
		b.WriteString(`</select>`)
	default: // plain_text_input
		fmt.Fprintf(&b, `<label class="ff-label" for="%s">%s%s</label>`, id, label, optional)
		placeholder := ""
		if fl.Placeholder != "" {
			placeholder = ` placeholder="` + esc(fl.Placeholder) + `"`
		}
		if fl.Multiline {
			fmt.Fprintf(&b, `<textarea class="ff-in" id="%s" name="%s" rows="4"%s%s>%s</textarea>`, id, id, placeholder, errID, esc(fl.Value))
		} else {
			fmt.Fprintf(&b, `<input class="ff-in" type="text" id="%s" name="%s" value="%s" autocomplete="off"%s%s>`, id, id, esc(fl.Value), placeholder, errID)
		}
	}
	if fl.Err != "" {
		fmt.Fprintf(&b, `<p class="ff-err" id="%s-err">%s<span>%s</span></p>`, id, warnMark, esc(fl.Err))
	}
	b.WriteString(`</div>`)
	return b.String()
}
