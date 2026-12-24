package messages

import (
	"slices"
	"testing"

	"github.com/gammons/slk/internal/core/blocks"
)

// A context block's images are the message's images: each image element
// is among the URLs the panes may fetch, in the message's blocks and in
// a legacy attachment's and in a container's, which is what I and the
// page's Load images allow.
func TestContextBlockImagesAreTheMessagesImages(t *testing.T) {
	msg := MessageItem{
		TS: "1.0",
		Blocks: []blocks.Block{
			blocks.ContextBlock{Elements: []blocks.ContextElement{
				{ImageURL: "https://kiosk.example/icons/harbor.png", AltText: "Harbor CI"},
				{Text: "Posted by Harbor CI"},
				{ImageURL: "https://kiosk.example/icons/pier.png", AltText: "Pier 9"},
			}},
			blocks.ContainerBlock{Title: "Tide table", Children: []blocks.Block{
				blocks.ContextBlock{Elements: []blocks.ContextElement{{ImageURL: "https://kiosk.example/icons/buoy.png", AltText: "Buoy"}}},
			}},
		},
		LegacyAttachments: []blocks.LegacyAttachment{{Blocks: []blocks.Block{
			blocks.ContextBlock{Elements: []blocks.ContextElement{{ImageURL: "https://kiosk.example/icons/dock.png", AltText: "Dock"}}},
		}}},
	}
	got := ImageURLs(msg)
	want := []string{"https://kiosk.example/icons/harbor.png", "https://kiosk.example/icons/pier.png", "https://kiosk.example/icons/buoy.png", "https://kiosk.example/icons/dock.png"}
	if !slices.Equal(got, want) {
		t.Errorf("ImageURLs = %q, want %q", got, want)
	}
}
