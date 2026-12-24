package messages

import "github.com/gammons/slk/internal/core/blocks"

// containerImageURLs adds the images of a container: its icon, then
// those of the blocks it holds.
func containerImageURLs(c blocks.ContainerBlock, add func(string)) {
	add(c.IconURL)
	blockImageURLs(c.Children, add)
}
