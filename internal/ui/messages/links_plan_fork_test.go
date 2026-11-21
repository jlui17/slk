package messages

import (
	"reflect"
	"testing"

	"github.com/gammons/slk/internal/ui/messages/blockkit/blockkittest"
)

// The link picker finds the links a plan's tasks carry in their details,
// output and sources, and in a top-level task_card, in reading order.
func TestMessageLinks_PlanAndTaskCard(t *testing.T) {
	link := func(url, text string) string {
		return `{"type":"rich_text","elements":[{"type":"rich_text_section","elements":[{"type":"link","url":"` + url + `","text":"` + text + `"}]}]}`
	}
	msg := MessageItem{
		Text: "fallback text with <https://fallback.example>",
		Blocks: blockkittest.FromJSON(`[
			{"type":"plan","title":"P","tasks":[
				{"type":"task_card","task_id":"a","title":"A","status":"complete",
					"details":` + link("https://details.example", "details") + `,
					"output":` + link("https://output.example", "output") + `,
					"sources":[{"type":"url","url":"https://source.example","text":"Source"}]},
				{"type":"task_card","task_id":"b","title":"B"}]},
			{"type":"task_card","task_id":"c","title":"C","sources":[{"type":"url","url":"https://alone.example","text":"Alone"}]}]`),
	}
	want := []Link{
		{URL: "https://details.example", Label: "details"},
		{URL: "https://output.example", Label: "output"},
		{URL: "https://source.example", Label: "Source"},
		{URL: "https://alone.example", Label: "Alone"},
	}
	if got := MessageLinks(msg); !reflect.DeepEqual(got, want) {
		t.Errorf("MessageLinks:\n got %#v\nwant %#v", got, want)
	}
}
