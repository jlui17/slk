package compose

import (
	"github.com/gammons/slk/internal/bubbles/channelpicker"
	"github.com/gammons/slk/internal/emoji"
	"github.com/gammons/slk/internal/ui/emojipicker"
	"github.com/gammons/slk/internal/ui/mentionpicker"
)

// Completer is what a box's completion lists search, taken from the box
// at one moment: the people and groups its @ list offers in the
// conversation the box is in, the channels its # list offers, and the
// emoji its : list offers with the user's own first. Each method ranks
// on a list of its own, as the terminal's list ranks, so a Completer may
// search on any goroutine while the box goes on. The thread page's boxes
// complete with it (threadpage_complete_fork.go).
type Completer struct {
	users    []mentionpicker.User
	channels []channelpicker.Channel
	emoji    []emoji.EmojiEntry
	frecency emoji.Frecency
	customs  map[string]string
}

// Completer takes what the box's lists search now. The @ list's people
// are worked out again first, as the terminal does each time @ opens it.
// What it holds is never changed in place: the box replaces each list
// whole when it changes.
func (m *Model) Completer() Completer {
	m.rebuildMentionUsers()
	return Completer{
		users:    m.mentionPicker.Users(),
		channels: m.channels,
		emoji:    m.emojiPicker.Entries(),
		frecency: m.emojiPicker.Frecency(),
		customs:  m.emojiPicker.Customs(),
	}
}

// Mentions is what the @ list offers for q, typed after the @.
func (c Completer) Mentions(q string) []mentionpicker.User {
	p := mentionpicker.New()
	p.SetUsers(c.users)
	p.Open()
	p.SetQuery(q)
	return p.Filtered()
}

// Channels is what the # list offers for q, typed after the #.
func (c Completer) Channels(q string) []channelpicker.Channel {
	p := channelpicker.New()
	p.SetChannels(c.channels)
	p.Open()
	p.SetQuery(q)
	return p.Filtered()
}

// Emoji is what the : list offers for q, typed after the colon.
func (c Completer) Emoji(q string) []emoji.EmojiEntry {
	p := emojipicker.New()
	p.SetEntries(c.emoji)
	p.SetFrecency(c.frecency)
	p.SetEmojiCustoms(c.customs)
	p.Open(q)
	return p.Filtered()
}

// MentionInsert, ChannelInsert and EmojiInsert are what picking a row
// puts in place of the trigger and what was typed after it, as
// insertMention, insertChannel and insertEmoji put it.
func MentionInsert(u mentionpicker.User) string    { return "@" + u.DisplayName + " " }
func ChannelInsert(c channelpicker.Channel) string { return "#" + c.Name + " " }
func EmojiInsert(e emoji.EmojiEntry) string        { return ":" + e.Name + ": " }
