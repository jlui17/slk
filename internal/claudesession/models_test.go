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

// The rows read as the models Claude Code listed; Default says which it
// means; an alias the list does not name, or names with an id of another
// shape, reads as the alias alone, with no version.
func TestModelList_LabelsOfTheAliases(t *testing.T) {
	for alias, want := range map[string]string{"default": "Default · Fable 5.2", "opus": "Opus 5.6", "sonnet": "Sonnet 5.5", "haiku": "Haiku 5.5", "fable": "Fable 5.2"} {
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
