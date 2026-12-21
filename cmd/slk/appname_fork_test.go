package main

import (
	"bytes"
	"io"
	"os"
	"strings"
	"testing"
)

// helpText is what printHelp prints.
func helpText(t *testing.T) string {
	t.Helper()
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	was := os.Stdout
	os.Stdout = w
	printHelp()
	os.Stdout = was
	w.Close()
	out, _ := io.ReadAll(r)
	return string(out)
}

// helpLine is the line of slk --help that starts with cmd.
func helpLine(help, cmd string) string {
	for _, l := range strings.Split(help, "\n") {
		if strings.HasPrefix(strings.TrimSpace(l), cmd) {
			return l
		}
	}
	return ""
}

// Where the reader meets the app slk gui serves, it is called T3Slack:
// slk gui --help and slk --help's line for it.
func TestHelp_NamesT3Slack(t *testing.T) {
	var b bytes.Buffer
	guiUsage(&b)
	if !strings.Contains(b.String(), "T3Slack") {
		t.Errorf("slk gui --help does not name T3Slack:\n%s", b.String())
	}
	if l := helpLine(helpText(t), "slk gui "); !strings.Contains(l, "T3Slack") {
		t.Errorf("slk --help's slk gui line is %q; want T3Slack named", l)
	}
}

// slk --help's line for slk herdr says it pins threads too, as slk
// herdr help's "pin open threads" does.
func TestHelp_SlkHerdrSaysItPinsThreads(t *testing.T) {
	if !strings.Contains(herdrUsage, "pin open threads") {
		t.Fatal("slk herdr no longer has pin open threads; fix this test")
	}
	if l := helpLine(helpText(t), "slk herdr "); !strings.Contains(l, "pin") {
		t.Errorf("slk --help's slk herdr line is %q; want it to say it pins threads", l)
	}
}
