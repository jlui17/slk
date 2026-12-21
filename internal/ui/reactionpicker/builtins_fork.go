package reactionpicker

import (
	"slices"
	"sync"

	"github.com/gammons/slk/internal/core"
)

// builtinEmoji is buildEmojiList's sorted built-ins, built once: the code
// map never changes, and sorting it took each New about a millisecond,
// which every App pays. Each Model gets its own copy.
var builtinEmoji = sync.OnceValue(func() []core.EmojiEntry {
	var m Model
	m.buildEmojiList()
	return m.allEmoji
})

func (m *Model) useBuiltinEmoji() { m.allEmoji = slices.Clone(builtinEmoji()) }
