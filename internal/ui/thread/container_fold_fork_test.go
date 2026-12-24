package thread

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/messages/blockkit/blockkittest"
)

func reportThread() *Model {
	m := New()
	parent := messages.MessageItem{TS: "1.0", UserName: "alice", Text: "parent"}
	replies := []messages.MessageItem{{TS: "1.001", UserName: "Harbor CI", BotID: "B1", Text: "Kiosk report", Blocks: blockkittest.ContainerReport()}}
	m.SetThread(parent, replies, "C1", "1.0")
	return m
}

func rowOf(t *testing.T, plain, needle string) int {
	t.Helper()
	for y, l := range strings.Split(plain, "\n") {
		if strings.Contains(l, needle) {
			return y
		}
	}
	t.Fatalf("%q not in view:\n%s", needle, plain)
	return -1
}

// In a reply, z opens every container that folds and z again shuts them.
func TestContainersInAReplyStartShutAndZTurnsThemAll(t *testing.T) {
	m := reportThread() // the newest reply is selected
	if plain := plainView(m, 60); !strings.Contains(plain, "Shipped: 4 kiosk fixes ▸") || strings.Contains(plain, "Receipt printer retry") || strings.Contains(plain, "Kiosk report") {
		t.Fatalf("the report must start as three shut folds, with no fallback text:\n%s", plain)
	}
	if !m.ToggleAttachmentFold() {
		t.Fatal("z = false on a reply whose folds are containers")
	}
	if plain := plainView(m, 60); !strings.Contains(plain, "Receipt printer retry") || !strings.Contains(plain, "Pier 9 power") || strings.Contains(plain, "▸") {
		t.Errorf("z must open all three:\n%s", plain)
	}
	m.ToggleAttachmentFold()
	if plain := plainView(m, 60); strings.Contains(plain, "Receipt printer retry") || strings.Contains(plain, "▾") {
		t.Errorf("a second z must shut them:\n%s", plain)
	}
}

// A click on one container's header in a reply turns that one alone.
func TestClickOnAContainerHeaderInAReplyTurnsItAlone(t *testing.T) {
	m := reportThread()
	plain := plainView(m, 60)
	if !m.ToggleAttachmentFoldAt(rowOf(t, plain, "Blocked: 2 questions")) {
		t.Fatalf("a click on the header did not turn it:\n%s", plain)
	}
	plain = plainView(m, 60)
	if !strings.Contains(plain, "Pier 9 power") || strings.Contains(plain, "Receipt printer retry") || strings.Contains(plain, "Rental receipts by email") {
		t.Fatalf("the click must open the third fold alone:\n%s", plain)
	}
	if m.ToggleAttachmentFoldAt(rowOf(t, plain, "Pier 9 power")) {
		t.Error("a click on a row inside the container must not turn it")
	}
}

// A click on a container's header turns the fold of the message that
// was clicked, whatever message the selection is on: here the thread's
// parent, with a reply selected that has a fold of its own.
func TestClickOnAContainerHeaderTurnsTheClickedMessagesFold(t *testing.T) {
	m := New()
	parent := messages.MessageItem{TS: "1.0", UserName: "Harbor CI", BotID: "B1", Text: "Kiosk report", Blocks: blockkittest.ContainerReport()}
	replies := []messages.MessageItem{{TS: "1.001", UserName: "Harbor CI", BotID: "B1", Text: "Pier 9 kiosk move",
		Blocks: blockkittest.ContainerWithButton("U7", "https://kiosk.example/runbook")}}
	m.SetThread(parent, replies, "C1", "1.0")
	m.selected = 0
	plain := plainView(m, 60)
	if !strings.Contains(plain, "Unbolt the kiosk") || strings.Contains(plain, "Pier 9 power") {
		t.Fatalf("the reply's container starts open and the parent's shut:\n%s", plain)
	}
	if !m.ToggleAttachmentFoldAt(rowOf(t, plain, "Blocked: 2 questions")) {
		t.Fatalf("a click on the parent's third header did not turn it:\n%s", plain)
	}
	plain = plainView(m, 60)
	if !strings.Contains(plain, "Pier 9 power") || !strings.Contains(plain, "Unbolt the kiosk") {
		t.Errorf("the click must open the parent's third fold and leave the reply's open:\n%s", plain)
	}
}
