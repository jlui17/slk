package ui

import (
	"strings"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/bubbles/commandpicker"
	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/compose"
	"github.com/gammons/slk/internal/ui/mentionpicker"
)

// The page's boxes complete @ people and groups, # channels and :
// emoji from slk's own lists: when a list opens in a box, the page asks
// slk for what that box's terminal list searches (complete-list), and
// slk hands the store a compose.Completer taken on the update loop. The
// page's searches then rank on the server's goroutines with slk's own
// list code, so typing in a list costs slk's update loop nothing, and
// nothing about completion goes to the page with the messages.

// pageCompleteList hands the store what the box the action names
// searches: the thread box's lists with a thread, the channel box's
// without one. It acts on nothing and takes no outcome.
func (a *App) pageCompleteList(act gui.Action) (tea.Cmd, pageOutcome) {
	box := "channel"
	if act.ThreadTS != "" {
		box = "thread"
	}
	c := a.composerFor(act.ThreadTS).Completer()
	a.threadPage.store.SetCompleter(box, pageCompleter(c, a.slashCommandsForPicker()), a.emojiCustoms)
	return nil, pageOutcome{}
}

// pageCompleter ranks as c's lists do, and commands as the box's slash
// list does (cmds is its source's list, taken when the list opened), and
// says each row as the page draws it.
func pageCompleter(c compose.Completer, cmds []core.SlashCommand) gui.Completer {
	return func(list, q string) []gui.Candidate {
		var out []gui.Candidate
		switch list {
		case gui.CompleteMention:
			for _, u := range c.Mentions(q) {
				out = append(out, mentionCandidate(u))
			}
		case gui.CompleteChannel:
			for _, ch := range c.Channels(q) {
				glyph := "#"
				if ch.Type == "private" {
					glyph = "private"
				}
				out = append(out, gui.Candidate{Name: ch.Name, Insert: compose.ChannelInsert(ch), Glyph: glyph})
			}
		case gui.CompleteEmoji:
			for _, e := range c.Emoji(q) {
				out = append(out, gui.Candidate{Name: ":" + e.Name + ":", Insert: compose.EmojiInsert(e), Emoji: e.Name})
			}
		case gui.CompleteCommand:
			out = commandCandidates(cmds, q)
		case gui.CompleteMentionNames, gui.CompleteChannelNames:
			trigger := byte('@')
			if list == gui.CompleteChannelNames {
				trigger = '#'
			}
			for _, name := range c.SendNames(trigger, q) {
				out = append(out, gui.Candidate{Name: name})
			}
		case gui.CompleteEmojiNames:
			if c.OwnEmoji(q) {
				out = append(out, gui.Candidate{Name: q})
			}
		}
		return out
	}
}

// mentionCandidate is an @ list row: the name the terminal's list shows,
// with its user name and the words it puts after it in grey.
func mentionCandidate(u mentionpicker.User) gui.Candidate {
	c := gui.Candidate{Name: u.DisplayName, Insert: compose.MentionInsert(u)}
	var detail []string
	switch {
	case strings.HasPrefix(u.ID, "special:"):
		c.Glyph = "@"
		detail = append(detail, "Everyone in "+map[string]string{"here": "the channel who is active", "channel": "the channel", "everyone": "the workspace"}[u.DisplayName])
	case strings.HasPrefix(u.ID, "usergroup:"):
		c.Glyph = "@"
		detail = append(detail, "Group")
	case u.Username != "" && u.Username != u.DisplayName:
		detail = append(detail, u.Username)
	}
	switch {
	case !u.InChannel:
		detail = append(detail, "not in this channel")
	case u.IsExternal:
		detail = append(detail, "from another organization")
	}
	c.Detail = strings.Join(detail, " · ")
	return c
}

// commandCandidates is what the box's slash list offers for q, typed
// after the /: a fresh picker over cmds, as the box's own opens on its
// source and filters, each row its name with its usage and description
// after it, and a pick puts in "/name ", as the picker's Tab does.
func commandCandidates(cmds []core.SlashCommand, q string) []gui.Candidate {
	p := commandpicker.New(func() []core.SlashCommand { return cmds })
	if !p.Open() {
		return nil
	}
	p.SetQuery(q)
	var out []gui.Candidate
	for _, c := range p.Filtered() {
		var detail []string
		for _, s := range []string{c.Usage, c.Desc} {
			if s = strings.Join(strings.Fields(s), " "); s != "" {
				detail = append(detail, s)
			}
		}
		out = append(out, gui.Candidate{Name: c.Name, Detail: strings.Join(detail, " — "), Insert: c.Name + " "})
	}
	return out
}
