package slackclient

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/slackbody"
)

// refusalWithNoBody finds, in the client's source, an error made of a
// method and Slack's code with no body after it: a format that ends in
// ": %s" and is filled from an answer's Error field.
var refusalWithNoBody = regexp.MustCompile(`fmt\.Errorf\("([^"]*: %s)", [A-Za-z]+\.Error\)`)

// Every refusal the client writes with no body, as "method: code", gives
// Slack's code alone through slackbody.Code, which the page's sentences
// are made with (slackSaid in internal/ui). The calls are found in the
// client's own source, so one written later that slackbody does not
// know fails here.
func TestARefusalWrittenWithNoBodyGivesSlacksCode(t *testing.T) {
	files, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatal(err)
	}
	found := 0
	for _, file := range files {
		if strings.HasSuffix(file, "_test.go") {
			continue
		}
		src, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		for _, m := range refusalWithNoBody.FindAllStringSubmatch(string(src), -1) {
			found++
			text := strings.Replace(m[1], "%s", "kiosk_closed", 1)
			if got := slackbody.Code(text); got != "kiosk_closed" {
				t.Errorf("%s writes a refusal as %q, of which slackbody.Code gives %q, want Slack's code alone. Add its method to slackbody.", file, text, got)
			}
		}
	}
	// chat.shareMessage, client.appCommands, users.customStatus.list,
	// subteams.info and client.shouldReload, as this was written.
	if found < 5 {
		t.Errorf("found %d refusals written with no body in the client's source, want the 5 known at least: the search no longer reads the source as it is written", found)
	}
}

// refusalType finds, in the client's source, an error type whose text is
// a method and the Code Slack gave.
var refusalType = regexp.MustCompile(`func \(e \*(\w+)\) Error\(\) string \{ return [^}]*e\.Code[^}]*\}`)

// The client's own error types for a refusal write it as "method: code"
// too and wrap nothing, so the page's sentence is made of that text.
// slackbody.Code gives Slack's code alone for each type, built as the
// client builds it; a type written later is found in the source and
// fails here until it is added.
func TestATypedRefusalGivesSlacksCode(t *testing.T) {
	typed := map[string][]error{
		"CommandRejectedError":    {&CommandRejectedError{Code: "kiosk_closed"}},
		"AttachmentRejectedError": {&AttachmentRejectedError{Code: "kiosk_closed"}},
		"DraftRejectedError": {
			&DraftRejectedError{Method: "drafts.list", Code: "kiosk_closed"},
			&DraftRejectedError{Method: "drafts.create", Code: "kiosk_closed"},
			&DraftRejectedError{Method: "drafts.update", Code: "kiosk_closed"},
			&DraftRejectedError{Method: "drafts.delete", Code: "kiosk_closed"},
		},
	}
	for name, errs := range typed {
		for _, err := range errs {
			if got := slackbody.Code(err.Error()); got != "kiosk_closed" {
				t.Errorf("%s says %q, of which slackbody.Code gives %q, want Slack's code alone", name, err, got)
			}
		}
	}
	files, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatal(err)
	}
	found := 0
	for _, file := range files {
		if strings.HasSuffix(file, "_test.go") {
			continue
		}
		src, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		for _, m := range refusalType.FindAllStringSubmatch(string(src), -1) {
			found++
			if typed[m[1]] == nil {
				t.Errorf("%s has %s, an error type that writes a method and Slack's code, which this test does not build. Add it here and its method to slackbody.", file, m[1])
			}
		}
	}
	if found != len(typed) {
		t.Errorf("found %d such types in the client's source, want the %d built here: the search no longer reads the source as it is written", found, len(typed))
	}
}
