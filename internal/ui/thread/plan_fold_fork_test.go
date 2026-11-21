package thread

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/messages/blockkit/blockkittest"
)

func planThread() *Model {
	m := New()
	plan := blockkittest.FromJSON(`[{"type":"plan","title":"Redoing the review of the annotation under the new skill version (1 of 2 done)","tasks":[
		{"type":"task_card","task_id":"t1","title":"Loaded the skill again","status":"complete"},
		{"type":"task_card","task_id":"t2","title":"Fresh blind verdict","status":"in_progress"}]}]`)
	parent := messages.MessageItem{TS: "1.0", UserName: "alice", Text: "parent"}
	replies := []messages.MessageItem{{TS: "1.001", UserName: "bot", Text: "Redoing the review", Blocks: plan}}
	m.SetThread(parent, replies, "C1", "1.0")
	return m
}

func TestPlanInAReplyStartsCollapsedAndZTogglesIt(t *testing.T) {
	m := planThread() // the newest reply is selected
	if plain := plainView(m, 30); !strings.Contains(plain, "▸") || strings.Contains(plain, "Loaded the skill") {
		t.Fatalf("a plan never toggled must show its header only:\n%s", plain)
	}
	if !m.ToggleAttachmentFold() {
		t.Fatal("z = false on a reply whose only fold is a plan")
	}
	if plain := plainView(m, 30); !strings.Contains(plain, "▾") || !strings.Contains(plain, "● Loaded the skill again") || !strings.Contains(plain, "◐ Fresh blind verdict") {
		t.Errorf("z must open the plan:\n%s", plain)
	}
	m.ToggleAttachmentFold()
	if plain := plainView(m, 30); strings.Contains(plain, "Loaded the skill") {
		t.Errorf("second z must collapse:\n%s", plain)
	}
}

func TestClickOnAPlanHeaderInAReplyToggles(t *testing.T) {
	m := planThread()
	row := func(plain, needle string) int {
		for y, l := range strings.Split(plain, "\n") {
			if strings.Contains(l, needle) {
				return y
			}
		}
		t.Fatalf("%q not in view:\n%s", needle, plain)
		return -1
	}
	plain := plainView(m, 30)
	if !m.ToggleAttachmentFoldAt(row(plain, "Redoing the review of")) {
		t.Fatalf("a click on the header did not toggle:\n%s", plain)
	}
	plain = plainView(m, 30)
	if !strings.Contains(plain, "Loaded the skill again") {
		t.Fatalf("the click did not expand:\n%s", plain)
	}
	if m.ToggleAttachmentFoldAt(row(plain, "Fresh blind verdict")) {
		t.Error("a click on a task row must not toggle")
	}
}

func TestEditedPlanInAReplyKeepsItsFold(t *testing.T) {
	m := planThread()
	plainView(m, 30)
	m.ToggleAttachmentFold()
	edited := messages.MessageItem{TS: "1.001", Text: "Redoing the review", Blocks: blockkittest.FromJSON(`[{"type":"plan","title":"Done","tasks":[
		{"type":"task_card","task_id":"t1","title":"Loaded the skill again","status":"complete"},
		{"type":"task_card","task_id":"t2","title":"Fresh blind verdict","status":"complete"}]}]`)}
	if !m.UpdateMessageInPlace(edited) {
		t.Fatal("reply not found")
	}
	if plain := plainView(m, 30); !strings.Contains(plain, "● Fresh blind verdict") || !strings.Contains(plain, "▾") {
		t.Errorf("an edit must keep the plan open and draw the new marks:\n%s", plain)
	}
}
