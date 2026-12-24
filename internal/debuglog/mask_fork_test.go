package debuglog

import (
	"errors"
	"log"
	"os"
	"strings"
	"testing"
)

// A Slack token or cookie in a line of the debug log, whichever logger
// wrote it, is masked whole; the rest of the line, a path of the machine
// too, is written as it came. Invented values only.
func TestDebugLogMasksASlackToken(t *testing.T) {
	t.Chdir(t.TempDir())
	t.Setenv("SLK_DEBUG", "1")
	enabled.Store(false)
	f, err := Init()
	if err != nil || f == nil {
		t.Fatalf("Init: %v, %v", f, err)
	}
	defer f.Close()
	defer log.SetOutput(os.Stderr)

	failed := errors.New(`Get "https://example.com/?token=xoxc-12-AbCdEf&channel=C0GENERAL": refused for d=xoxd-AbC%2FdEf%2Bghi%3D%3D; open /home/kiosk/slk/state.db`)
	General("send: %v", failed)
	log.Printf("mark read: %v", failed)

	b, err := os.ReadFile("slk-debug.log")
	if err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(strings.TrimSpace(string(b)), "\n")
	if len(lines) != 2 {
		t.Fatalf("%d lines, want 2:\n%s", len(lines), b)
	}
	const safe = `Get "https://example.com/?token=(a Slack token)&channel=C0GENERAL": refused for d=(a Slack token); open /home/kiosk/slk/state.db`
	for i, want := range []string{"[general] send: " + safe, "mark read: " + safe} {
		if !strings.HasSuffix(lines[i], want) {
			t.Errorf("line %d:\n got  %s\n want it to end %s", i, lines[i], want)
		}
	}
}
