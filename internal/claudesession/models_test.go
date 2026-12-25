package claudesession

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// listed is a list as Claude Code gives it today on the Anthropic API.
var listed = ModelList{
	"default": {ID: "claude-fable-5-2"}, "opus": {ID: "claude-opus-5-6"}, "sonnet": {ID: "claude-sonnet-5-5"},
	"haiku": {ID: "claude-haiku-5-5"}, "fable": {ID: "claude-fable-5-2"},
}

// A model's name is made from its id's family and version, and only
// from an id of that shape.
func TestModelName(t *testing.T) {
	for id, want := range map[string]string{
		"claude-opus-5-6":                                "Opus 5.6",
		"claude-fable-5-2":                               "Fable 5.2",
		"claude-opus-5":                                  "Opus 5",
		"claude-haiku-4-5-20251001":                      "Haiku 4.5",
		"claude-opus-4-20250514":                         "Opus 4",
		"claude-opus-4-8[1m]":                            "Opus 4.8",
		"claude-sonnet-10-12":                            "Sonnet 10.12",
		"fake-opus":                                      "",
		"claude-3-5-sonnet-20241022":                     "",
		"claude-opus-5-6-preview":                        "",
		"us.anthropic.claude-opus-4-6-v1":                "",
		"claude-opus-5-6 --dangerously-skip-permissions": "",
		"claude-<b>-5":                                   "",
		"claude-opus-5-6\n":                              "",
		"":                                               "",
	} {
		if got := ModelName(id); got != want {
			t.Errorf("ModelName(%q) = %q, want %q", id, got, want)
		}
	}
}

// The rows read as the models Claude Code listed; Default reads as the
// model it runs, which is no name of its own; an alias the list does not
// name, or names with an id of another shape, reads as the alias alone,
// with no version.
func TestModelList_LabelsOfTheAliases(t *testing.T) {
	for alias, want := range map[string]string{"default": "Fable 5.2", "opus": "Opus 5.6", "sonnet": "Sonnet 5.5", "haiku": "Haiku 5.5", "fable": "Fable 5.2"} {
		if got := listed.Label(alias); got != want {
			t.Errorf("%s reads %q, want %q", alias, got, want)
		}
	}
	for _, c := range Models {
		if got := (ModelList)(nil).Label(c.Name); got != c.Label {
			t.Errorf("with no list %s reads %q, want %q", c.Name, got, c.Label)
		}
		if got := (ModelList{c.Name: {ID: "codex-2.gpt-6"}}).Label(c.Name); got != c.Label {
			t.Errorf("with an id of another shape %s reads %q, want %q", c.Name, got, c.Label)
		}
	}
	// An alias pointed at another family (ANTHROPIC_DEFAULT_OPUS_MODEL) says both.
	if got := (ModelList{"opus": {ID: "claude-sonnet-5"}}).Label("opus"); got != "Opus · Sonnet 5" {
		t.Errorf("opus pointed at Sonnet 5 reads %q", got)
	}
}

// What a session said it runs on reads as that model's name; an id of
// another shape reads as it is; anything that is not letters, digits,
// dots and dashes has no label, so the row keeps the thread's choice.
func TestModelList_LabelsOfWhatASessionSaid(t *testing.T) {
	for said, want := range map[string]string{
		"claude-opus-5-6":                          "Opus 5.6",
		"claude-opus-4-8[1m]":                      "Opus 4.8",
		"fake-sonnet":                              "fake-sonnet",
		"us.anthropic.claude-opus-4-6-v1":          "us.anthropic.claude-opus-4-6-v1",
		"<img src=x onerror=alert(1)>":             "",
		"opus --permission-mode bypassPermissions": "",
		"claude opus":                              "",
		strings.Repeat("x", 81):                    "",
		"-opus":                                    "",
	} {
		if got := listed.Label(said); got != want {
			t.Errorf("%q reads %q, want %q", said, got, want)
		}
	}
}

// Checked keeps an alias slk offers with an id the panel may show.
func TestModelList_Checked(t *testing.T) {
	got := ModelList{
		"opus": {ID: "claude-opus-5-6"}, "default": {ID: "fake-model"}, "sonnet": {ID: "<b>"}, "haiku": {ID: ""},
		"fable": {ID: "claude fable"}, "gpt": {ID: "claude-opus-5-6"}, "bypassPermissions": {ID: "x"},
	}.Checked()
	if len(got) != 2 || got["opus"].ID != "claude-opus-5-6" || got["default"].ID != "fake-model" {
		t.Errorf("Checked kept %v", got)
	}
}

// The host's pattern for a model's id is Go's.
func TestModelIDPatternAgrees(t *testing.T) {
	b, err := os.ReadFile(filepath.Join("..", "..", "tools", "claude-host", "host.py"))
	if err != nil {
		t.Fatal(err)
	}
	m := regexp.MustCompile(`MODEL_ID_RE = re\.compile\(r"([^"]+)"\)`).FindSubmatch(b)
	if m == nil || "^"+string(m[1])+"$" != modelID.String() {
		t.Errorf("host.py's %q, Go's %q", m, modelID.String())
	}
}

// Fast mode is offered for an alias Claude Code listed with it, and for
// no other: not for one the list does not name, and not with no list.
func TestModelList_OffersFast(t *testing.T) {
	l := ModelList{"fable": {ID: "claude-fable-5-2", Fast: true}, "opus": {ID: "claude-opus-5-6"}, "gpt": {ID: "claude-opus-5-6", Fast: true}}.Checked()
	for alias, want := range map[string]bool{"fable": true, "opus": false, "sonnet": false, "gpt": false, "": false, "claude-fable-5-2": false} {
		if got := l.OffersFast(alias); got != want {
			t.Errorf("%q offers fast mode: %v, want %v", alias, got, want)
		}
	}
	if (ModelList)(nil).OffersFast("fable") {
		t.Error("with no list fable offers fast mode")
	}
}

// One row per model. Default's is the row of the alias whose model it
// runs, and sends "default"; a row of its own, by the model's name, when
// that model is none of the aliases'; the word alone when it is not known.
func TestModelList_Rows(t *testing.T) {
	said := func(rows []ModelRow) string {
		var out []string
		for _, r := range rows {
			s := r.Name + "=" + r.Label
			if r.Default {
				s += " (Default)"
			}
			if r.Also != "" {
				s += " also " + r.Also
			}
			out = append(out, s)
		}
		return strings.Join(out, ", ")
	}
	for name, c := range map[string]struct {
		l    ModelList
		want string
	}{
		"Default runs an alias's model":   {listed, "opus=Opus 5.6, sonnet=Sonnet 5.5, haiku=Haiku 5.5, default=Fable 5.2 (Default) also fable"},
		"Default runs a model of its own": {ModelList{"default": {ID: "claude-opus-5-5"}, "opus": {ID: "claude-opus-5-6"}}, "default=Opus 5.5 (Default), opus=Opus 5.6, sonnet=Sonnet, haiku=Haiku, fable=Fable"},
		"the first alias of two":          {ModelList{"default": {ID: "claude-opus-5-6"}, "opus": {ID: "claude-opus-5-6"}, "fable": {ID: "claude-opus-5-6"}}, "default=Opus 5.6 (Default) also opus, sonnet=Sonnet, haiku=Haiku, fable=Fable · Opus 5.6"},
		"an id of another shape":          {ModelList{"default": {ID: "codex-2.gpt-6"}, "opus": {ID: "claude-opus-5-6"}}, "default=Default, opus=Opus 5.6, sonnet=Sonnet, haiku=Haiku, fable=Fable"},
		"no list":                         {nil, "default=Default, opus=Opus, sonnet=Sonnet, haiku=Haiku, fable=Fable"},
	} {
		if got := said(c.l.Rows()); got != c.want {
			t.Errorf("%s:\n got  %s\n want %s", name, got, c.want)
		}
	}
}

// The level a model runs at with none named is the one the host said of
// its alias, or of the alias whose model a session said it runs on; only
// a level slk offers is one, and "default" is none.
func TestModelList_EffortOf(t *testing.T) {
	l := ModelList{"default": {ID: "claude-fable-5-2", Effort: "high"}, "opus": {ID: "claude-opus-5-6", Effort: "medium"}, "sonnet": {ID: "claude-sonnet-5-5"},
		"haiku": {ID: "claude-haiku-5-5", Effort: "default"}, "fable": {ID: "claude-fable-5-2", Effort: "<b>max</b>"}}.Checked()
	for model, want := range map[string]string{
		"default": "high", "opus": "medium", "sonnet": "", "haiku": "", "fable": "",
		"claude-opus-5-6": "medium", "claude-opus-5-6[1m]": "medium", "claude-fable-5-2": "high", "claude-opus-5-5": "", "": "",
	} {
		if got := l.EffortOf(model); got != want {
			t.Errorf("EffortOf(%q) = %q, want %q", model, got, want)
		}
	}
	if got := (ModelList)(nil).EffortOf("opus"); got != "" {
		t.Errorf("with no list: %q", got)
	}
}
