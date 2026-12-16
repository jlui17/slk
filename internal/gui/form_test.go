package gui

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// formOf is an invented app's form with one field of every kind slk
// draws, the text blocks a form may carry, and slk's values in two.
func formOf() Form {
	return Form{
		TeamID: "T1", ViewID: "V1", Gen: 7, AppName: "Fixit", Title: "Report a broken kiosk", Submit: "Send report", Close: "Cancel", Supported: true,
		Blocks: []FormBlock{
			{Type: "header", Text: &FormText{Text: "Tell us what happened"}, Field: -1},
			{Type: "section", Text: &FormText{Mrkdwn: true, Text: "*Kiosk 4* at the _Pier Nine_ station"}, Field: -1},
			{Type: "input", Field: 0},
			{Type: "input", Field: 1},
			{Type: "divider", Field: -1},
			{Type: "input", Field: 2},
			{Type: "input", Field: 3},
			{Type: "context", Context: []FormText{{Text: "We answer within a day."}}, Field: -1},
		},
		Fields: []FormField{
			{Block: "title", Action: "t", Kind: "plain_text_input", Label: "Short title", Placeholder: "What broke?"},
			{Block: "what", Action: "w", Kind: "plain_text_input", Label: "What happened", Multiline: true, Optional: true, Value: "The screen froze\nafter a refund"},
			{Block: "how", Action: "h", Kind: "radio_buttons", Label: "How bad is it?", Value: "mid",
				Options: []FormOption{{"Riders can still pay", "low"}, {"Some riders cannot pay", "mid"}, {"Nobody can pay", "high"}}},
			{Block: "where", Action: "s", Kind: "static_select", Label: "Station", Placeholder: "Pick a station",
				Options: []FormOption{{"Pier Nine", "p9"}, {"Harbor Loop", "hl"}, {"Tidewater", "tw"}}},
		},
	}
}

// The form part draws every field with what slk holds in it, its label
// and its kind, the app's words escaped, and Submit only for a form
// that has one.
func TestRenderForm(t *testing.T) {
	f := formOf()
	html, _ := renderForm(f)
	for _, want := range []string{
		`<div class="form" data-team="T1" data-view="V1" data-gen="7" data-app="Fixit">`,
		`<h2 class="form-title" id="form-title">Report a broken kiosk</h2>`,
		`<h3 class="fb">Tell us what happened</h3>`,
		`<strong>Kiosk 4</strong>`,
		`<div class="ff" data-block="title" data-action="t" data-kind="plain_text_input"><label class="ff-label" for="ff-0">Short title</label><input class="ff-in" type="text" id="ff-0" name="ff-0" value="" autocomplete="off" placeholder="What broke?">`,
		`<textarea class="ff-in" id="ff-1" name="ff-1" rows="4">The screen froze` + "\n" + `after a refund</textarea>`,
		`What happened <span class="opt">optional</span>`,
		`<input type="radio" name="ff-2" value="mid" data-i="1" checked>`,
		`<option value="">Pick a station</option><option value="p9">Pier Nine</option>`,
		`<button type="button" class="btn main form-submit">Send report</button>`,
	} {
		if !strings.Contains(html, want) {
			t.Errorf("form lacks %q:\n%s", want, html)
		}
	}
	f.Submit = ""
	if html, _ := renderForm(f); strings.Contains(html, "form-submit") {
		t.Errorf("a form with no Submit has one:\n%s", html)
	}
	f.Sending, f.Submit = true, "Send report"
	if html, _ := renderForm(f); !strings.Contains(html, `form-submit" aria-disabled="true">Send report <span class="busy">Sending</span>`) || !strings.Contains(html, `data-sending="1"`) {
		t.Errorf("a form being sent:\n%s", html)
	}
	if html, _ := renderForm(Form{}); html != "" {
		t.Errorf("no form draws %q", html)
	}
}

// A field's error and the form's error show beside the warning shape,
// and a form slk cannot draw says so and offers Slack.
func TestRenderForm_ErrorsAndTheFallback(t *testing.T) {
	f := formOf()
	f.Fields[0].Err = "Required"
	f.FooterErr = "view_not_found"
	html, _ := renderForm(f)
	for _, want := range []string{`aria-describedby="ff-0-err" aria-invalid="true"`, `<p class="ff-err" id="ff-0-err">` + warnMark + `<span>Required</span></p>`, `<p class="form-err" role="alert">` + warnMark + `<span>view_not_found</span></p>`} {
		if !strings.Contains(html, want) {
			t.Errorf("form lacks %q:\n%s", want, html)
		}
	}
	f = Form{TeamID: "T1", ViewID: "V2", AppName: "Fixit", Title: "Pick a day", Submit: "Save", Close: "Cancel"}
	html, _ = renderForm(f)
	if !strings.Contains(html, "This form needs Slack.") || !strings.Contains(html, "form-slack") || strings.Contains(html, "form-submit") || !strings.Contains(html, `data-needs-slack="1"`) {
		t.Errorf("a form slk cannot draw:\n%s", html)
	}
}

// The forms tools/pagetest/apps.mjs drives are what internal/gui renders:
// the check fails when they drift.
//
//	tools/go.sh test ./internal/gui -run TestFormFixtures -args -write-fixtures
func TestFormFixtures(t *testing.T) {
	dir := filepath.Join("..", "..", "tools", "pagetest", "fixture", "apps")
	errs := formOf()
	errs.Gen = 8
	errs.Fields[0].Err = "Required"
	errs.Fields[3].Err = "Pick the station the kiosk is at"
	needs := Form{TeamID: "T1", ViewID: "V2", Gen: 9, AppName: "Fixit", Title: "Pick a day", Submit: "Save", Close: "Cancel"}
	for name, f := range map[string]Form{"form.html": formOf(), "form-errors.html": errs, "form-needs-slack.html": needs} {
		html, _ := renderForm(f)
		path := filepath.Join(dir, name)
		if *writeFixtures {
			if err := os.MkdirAll(dir, 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(path, []byte(html), 0o644); err != nil {
				t.Fatal(err)
			}
			continue
		}
		got, err := os.ReadFile(path)
		if err != nil || string(got) != html {
			t.Errorf("%s is not what internal/gui renders (err %v); write it again with -write-fixtures", name, err)
		}
	}
}
