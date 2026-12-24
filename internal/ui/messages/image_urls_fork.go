package messages

import "github.com/gammons/slk/internal/core/blocks"

// containerImageURLs adds the images of a container: its icon, then
// those of the blocks it holds.
func containerImageURLs(c blocks.ContainerBlock, add func(string)) {
	add(c.IconURL)
	blockImageURLs(c.Children, add)
}

// contextImageURLs adds the images of a context block: each image
// element's URL, in the block's order.
func contextImageURLs(c blocks.ContextBlock, add func(string)) {
	for _, e := range c.Elements {
		add(e.ImageURL)
	}
}
