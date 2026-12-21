package ui

import (
	"slices"
	"sync"

	"github.com/gammons/slk/internal/emoji"
)

// builtinEmojiEntries is emoji.BuildEntries(nil), sorted once: the code map
// never changes, and NewApp seeds both compose boxes with it. Each caller
// gets its own copy.
func builtinEmojiEntries() []emoji.EmojiEntry { return slices.Clone(builtinEmojiSorted()) }

var builtinEmojiSorted = sync.OnceValue(func() []emoji.EmojiEntry { return emoji.BuildEntries(nil) })
