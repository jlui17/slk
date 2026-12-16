package appshortcuts

import (
	"encoding/json"
	"fmt"
	"strings"
)

// PageForm is a form as slk's web page draws it: the view's blocks and
// each input with what slk holds for it.
type PageForm struct {
	ViewID     string
	Title      string
	SubmitText string
	CloseText  string
	// Supported is false for a form with a part the terminal cannot
	// draw: the page then shows the terminal's "needs Slack" fallback.
	Supported bool
	Sending   bool
	FooterErr string
	Blocks    []PageBlock
}

// PageBlock is one block of the form, in the view's order. Field is the
// input's index in Fields for an input block, -1 for any other.
type PageBlock struct {
	Type   string // header, section, context, divider or input
	Text   *Text
	Fields []Text
	// Context is a context block's text elements; images are left out,
	// as the terminal leaves them out.
	Context []Text
	Field   int
}

// PageField is one input of the form.
type PageField struct {
	BlockID, ActionID string
	Kind              string // plain_text_input, radio_buttons or static_select
	Label             string
	Placeholder       string
	Optional          bool
	Multiline         bool
	MinLength         int
	MaxLength         int
	// Value is the text of a text input, or the value of the chosen
	// option, "" for none.
	Value   string
	Options []Option
	Err     string
}

// Page is f as the page draws it, with its inputs in PageForm order.
func (f *Form) Page() (PageForm, []PageField) {
	pf := PageForm{
		ViewID: f.view.ID, Title: f.view.Title, SubmitText: f.view.SubmitText, CloseText: f.view.CloseText,
		Supported: f.supported, Sending: f.sending, FooterErr: f.footerErr,
	}
	if !f.supported {
		return pf, nil
	}
	fields := make([]PageField, len(f.fields))
	for i, fl := range f.fields {
		el := fl.block.Element
		pfl := PageField{
			BlockID: fl.block.BlockID, ActionID: el.ActionID, Kind: fl.kind(), Optional: fl.block.Optional,
			Multiline: el.Multiline, MinLength: el.MinLength, MaxLength: el.MaxLength, Options: fl.options, Err: fl.err,
		}
		if fl.block.Label != nil {
			pfl.Label = fl.block.Label.Text
		}
		if el.Placeholder != nil {
			pfl.Placeholder = el.Placeholder.Text
		}
		if fl.kind() == "plain_text_input" {
			pfl.Value = fl.input.Value()
		} else if fl.chosen >= 0 {
			pfl.Value = fl.options[fl.chosen].Value
		}
		fields[i] = pfl
	}
	field := 0
	for _, b := range f.view.Blocks {
		pb := PageBlock{Type: b.Type, Text: b.Text, Fields: b.Fields, Field: -1}
		switch b.Type {
		case "input":
			pb.Field = field
			field++
		case "context":
			for _, e := range b.Elements {
				var text string
				if json.Unmarshal(e.Text, &text) == nil && text != "" {
					pb.Context = append(pb.Context, Text{Type: e.Type, Text: text})
				}
			}
		}
		pf.Blocks = append(pf.Blocks, pb)
	}
	return pf, fields
}

// PageValue is what the page's form holds in one input.
type PageValue struct {
	BlockID, ActionID string
	Value             string
}

// SetPageValues puts what the page's form shows into f's inputs, as
// typing and choosing in the terminal would: a text input takes the
// text as it is, and a choice must be one of its input's options ("" for
// none). Every input the page names must be one of f's, and every one of
// f's must be named once, so slk never sends a value the page did not
// show. On an error f is unchanged.
func (f *Form) SetPageValues(values []PageValue) error {
	if !f.supported {
		return fmt.Errorf("this form needs Slack")
	}
	type id struct{ block, action string }
	byID := make(map[id]string, len(values))
	for _, v := range values {
		k := id{v.BlockID, v.ActionID}
		if _, dup := byID[k]; dup {
			return fmt.Errorf("the page named one field twice")
		}
		byID[k] = v.Value
	}
	if len(byID) != len(f.fields) {
		return fmt.Errorf("the page's fields are not the form's")
	}
	chosen := make([]int, len(f.fields))
	for i, fl := range f.fields {
		v, ok := byID[id{fl.block.BlockID, fl.block.Element.ActionID}]
		if !ok {
			return fmt.Errorf("the page's fields are not the form's")
		}
		chosen[i] = -1
		if fl.kind() == "plain_text_input" || v == "" {
			continue
		}
		for j, o := range fl.options {
			if o.Value == v {
				chosen[i] = j
			}
		}
		if chosen[i] < 0 {
			return fmt.Errorf("%q is not a choice of the form's", v)
		}
	}
	for i, fl := range f.fields {
		v := byID[id{fl.block.BlockID, fl.block.Element.ActionID}]
		if fl.kind() == "plain_text_input" {
			if !fl.block.Element.Multiline {
				v = oneLine.Replace(v) // as a paste into the terminal's field
			}
			fl.input.SetValue(v)
		} else {
			fl.chosen = chosen[i]
			fl.cursor = max(chosen[i], 0)
		}
	}
	return nil
}

var oneLine = strings.NewReplacer("\r\n", " ", "\r", " ", "\n", " ")

// Validate runs the checks the terminal's ctrl+s runs before a submit,
// and puts each failure under its field.
func (f *Form) Validate() bool { return f.supported && f.validate() }

// Sending reports whether a submit waits for Slack's answer.
func (f *Form) Sending() bool { return f.sending }

// SubmitText is the label of the form's submit button, "" for a form
// with none.
func (f *Form) SubmitText() string { return f.view.SubmitText }

// Title is the form's title.
func (f *Form) Title() string { return f.view.Title }
