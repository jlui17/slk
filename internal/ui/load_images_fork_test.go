package ui

import (
	"testing"

	"github.com/gammons/slk/internal/core/blocks"
	imgpkg "github.com/gammons/slk/internal/image"
	"github.com/gammons/slk/internal/ui/imgrender"
	"github.com/gammons/slk/internal/ui/messages"
)

// I asks for an image held in a context block: the prompt names its
// host, and "a" trusts the host, where I said "No images waiting".
func TestLoadImagesAsksForAContextBlocksImage(t *testing.T) {
	const icon = "https://kiosk.example/icons/harbor.png"
	a, _ := previewApp(t, nil, messages.MessageItem{
		TS: "1.0", UserID: "U2", UserName: "Harbor CI", Text: "Tide table",
		Blocks: []blocks.Block{blocks.ContextBlock{Elements: []blocks.ContextElement{
			{ImageURL: icon, AltText: "Harbor CI"}, {Text: "Posted by Harbor CI"},
		}}},
	})
	p := imgpkg.NewLoadPolicy(imgpkg.LoadTrusted, nil)
	a.SetImageContext(imgrender.ImageContext{Policy: p})

	pressKeyAll(t, a, keyPress('I'))
	if a.mode != ModeConfirm || !dialogShows(a, "1 image from kiosk.example") {
		t.Fatalf("mode = %v, status %q; want the load prompt naming kiosk.example", a.mode, statusbarText(a))
	}
	pressKeyAll(t, a, keyPress('a'))
	if p.Decide(icon) != imgpkg.Load {
		t.Error("\"a\" did not trust kiosk.example for the session")
	}
}
