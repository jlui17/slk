package ui

import (
	"strings"
	"time"
	"unicode/utf8"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// The page's draft preview (draftpreview.js): the page sends a box's
// text and slk answers with what it will look like once sent, converted
// as a send converts it (the box's mentions, then mrkdwn, as the sent
// message's placeholder shows it) and drawn by gui's message renderer,
// in the draft-preview part. It changes nothing in slk: the terminal's
// own preview stays as Ctrl+R there left it.
//
// The mrkdwn conversion runs off slk's update loop, one at a time and
// bounded: the preview asks on every typing pause, with any text the page
// sends, and the parser's cost grows fast on some texts (mixed unclosed
// *, _ and ~), so no text the page sends can stop slk while it converts.
// A text longer than a message can be, or one that takes longer than
// pagePreviewWait, gets a sentence instead of a preview.

// pagePreviewMaxRunes is the longest text previewed: the most Slack takes
// in a message.
const pagePreviewMaxRunes = 40000

// pagePreviewWait is how long a preview's conversion may take before the
// page is told it was skipped.
var pagePreviewWait = time.Second

// previewConvert is the preview's conversion: a send's.
var previewConvert = convertForPlaceholder

// What the preview says when it skips a text.
const (
	previewTooLong = "No preview: Slack takes 40,000 characters in a message at most."
	previewTooSlow = "No preview: slk took more than a second to lay this text out."
	previewWaiting = "No preview yet: slk is still laying out an earlier text."
)

// pagePreviews is where the preview's conversions stand: at most one runs
// off the loop, and the newest ask waits behind it.
type pagePreviews struct {
	running bool
	stuck   bool // the running one outlasted pagePreviewWait
	next    *pagePreviewJob
}

// pagePreviewJob is one ask's preview, its text with the box's mentions
// translated, to convert.
type pagePreviewJob struct {
	preview gui.DraftPreview
	text    string
}

// pagePreviewMsg is a conversion's end, or pagePreviewWait passing
// before it: then rest gives the conversion when it ends.
type pagePreviewMsg struct {
	job    pagePreviewJob
	done   bool
	text   string
	blocks []blockkit.Block
	rest   <-chan pagePreviewMsg
}

// pageDraftPreview renders the preview act asks for. A box whose files
// slk holds says the caption is sent as typed, as the terminal's
// preview does, for the box slk shows; a box slk does not show has no
// files.
func (a *App) pageDraftPreview(act gui.Action) (tea.Cmd, pageOutcome) {
	ask := act.Args.(*gui.DraftPreviewAsk)
	box := a.composerFor(act.ThreadTS)
	_, shown := box.SlotText(act.TeamID, act.ChannelID, act.ThreadTS)
	p := gui.DraftPreview{
		TeamID: act.TeamID, ChannelID: act.ChannelID, ThreadTS: act.ThreadTS, Seq: ask.Seq, Edited: ask.Edited,
		Note:         pageDraftPreviewNote(ask.Text, shown && len(box.Attachments()) > 0, ask.Edited),
		UserNames:    a.threadPanel.UserNames(),
		ChannelNames: a.threadPanel.ChannelNames(),
		UserGroups:   a.userGroups,
		EmojiCustoms: a.emojiCustoms,
	}
	if p.Note == "" && utf8.RuneCountInString(ask.Text) > pagePreviewMaxRunes {
		p.Note = previewTooLong
	}
	if p.Note != "" {
		a.threadPage.store.SetDraftPreview(p)
		return nil, pageOutcome{}
	}
	job := pagePreviewJob{preview: p, text: box.TranslateMentionsForSend(ask.Text)}
	r := &a.threadPage.preview
	if r.running {
		r.next = &job
		if r.stuck {
			p.Note = previewWaiting
			a.threadPage.store.SetDraftPreview(p)
		}
		return nil, pageOutcome{}
	}
	return a.convertPagePreview(job), pageOutcome{}
}

// convertPagePreview converts job's text off the loop, answering once it
// ends or once pagePreviewWait has passed.
func (a *App) convertPagePreview(job pagePreviewJob) tea.Cmd {
	a.threadPage.preview.running = true
	wait := pagePreviewWait
	return func() tea.Msg {
		rest := make(chan pagePreviewMsg, 1)
		go func() {
			text, blocks := previewConvert(job.text)
			rest <- pagePreviewMsg{job: job, done: true, text: text, blocks: blocks}
		}()
		select {
		case m := <-rest:
			return m
		case <-time.After(wait):
			return pagePreviewMsg{job: job, rest: rest}
		}
	}
}

// reducePagePreview shows a conversion's preview, or says it was skipped
// and waits for it to end; once one ends, the newest ask that waited for
// it converts.
func (a *App) reducePagePreview(m pagePreviewMsg) tea.Cmd {
	r := &a.threadPage.preview
	p := m.job.preview
	if !m.done {
		r.stuck = true
		p.Note = previewTooSlow
		a.threadPage.store.SetDraftPreview(p)
		rest := m.rest
		return func() tea.Msg { return <-rest }
	}
	r.running, r.stuck = false, false
	if r.next == nil {
		// The newest ask's preview; one the page asked again after shows
		// nothing there (draftpreview.js reads its last ask's only).
		p.Message = core.MessageItem{UserID: a.currentUserID, Text: m.text, Blocks: m.blocks}
		a.threadPage.store.SetDraftPreview(p)
		return nil
	}
	next := *r.next
	r.next = nil
	return a.convertPagePreview(next)
}

// pageDraftPreviewNote is draftPreviewNote for the page's text: the
// page's box never holds an edit (the page edits in place), so a slash
// command is always one.
func pageDraftPreviewNote(text string, files, edited bool) string {
	if edited { // an edit's text is a message's whatever it starts with, and the box's files are not its
		files = false
	} else if _, _, ok := parseSlashCommand(text); ok {
		return "slash command, not a message"
	}
	if files {
		return "caption is sent as typed"
	}
	if strings.TrimSpace(text) == "" {
		return "nothing to preview"
	}
	return ""
}
