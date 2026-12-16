package emojipicker

import "github.com/gammons/slk/internal/emoji"

// Entries, Frecency and Customs are what the picker searches, for a
// copy that searches the same list off slk's UI goroutine (the thread
// page's completion, compose.Completer). None of them is changed in
// place once set.
func (m *Model) Entries() []emoji.EmojiEntry { return m.entries }
func (m *Model) Frecency() emoji.Frecency    { return m.frecency }
func (m *Model) Customs() map[string]string  { return m.emojiCtx.Customs }
