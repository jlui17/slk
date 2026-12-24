package ui

import (
	"mime"
	"path/filepath"
	"regexp"
	"slices"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	imgpkg "github.com/gammons/slk/internal/image"
	"github.com/gammons/slk/internal/ui/compose"
	"github.com/gammons/slk/internal/ui/messages"
)

// Files from the page's boxes go into slk's own message box for the
// thread or conversation (attach, detach), as a file pasted in the
// terminal does: the terminal's box shows them too, and a send from
// either box uploads them through submitWithAttachments, the Enter key's
// path. Downloads and full-size images are served by internal/gui
// (files.go); slk only hands it the file source here.

// pageMaxFiles is how many files the page puts in one box at most: as
// many as the Slack app sends with one message.
const pageMaxFiles = 10

// pageUploadAwaits is what a send's Pending outcome waits on while slk
// uploads its files: slk uploads one batch at a time
// (submitWithAttachments refuses a second), and UploadResultMsg ends it.
const pageUploadAwaits = "upload"

// pageFiles is the page's state for files: where slk's upload stands,
// and what the page's downloads fetch from.
type pageFiles struct {
	sent, of int    // UploadProgressMsg's count while slk uploads
	gen      uint64 // moves with each change to sent and of
	source   gui.FileSource
}

// SetPageFiles is where the page's downloads fetch a message's files
// from, with the user's credentials (cmd/slk: the `d` key's downloader).
func (a *App) SetPageFiles(src gui.FileSource) { a.threadPage.files.source = src }

// pageAttach puts the page's file in slk's message box for the thread or
// conversation the action names, as a pasted file goes in: the next
// send's attachments.
func (a *App) pageAttach(act gui.Action) (tea.Cmd, pageOutcome) {
	f := act.Args.(*gui.Attach)
	box, why := a.pageFilesBox(act.Target)
	if why == "" {
		why = a.pageBlocked(act.Target)
	}
	switch {
	case why != "":
		return nil, refused(why)
	case len(box.Attachments()) >= pageMaxFiles:
		return nil, refused("A message takes 10 files at most, so slk did not add " + f.Name + ".")
	}
	box.AddAttachment(core.PendingAttachment{
		Filename: f.Name,
		Bytes:    f.Bytes,
		Mime:     mime.TypeByExtension(filepath.Ext(f.Name)),
		Size:     int64(len(f.Bytes)),
	})
	return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageDetach takes the file the action names out of slk's message box,
// when it is still there and in the place the page showed it. Not while
// the terminal has one of the box's images selected: its selection is a
// place in the row of thumbnails, so a file taken out before it would
// move it to another image, or off the row, and the terminal's next ⌫
// or Enter (view) would remove another image or send the message.
func (a *App) pageDetach(act gui.Action) (tea.Cmd, pageOutcome) {
	d := act.Args.(*gui.Detach)
	box, why := a.pageFilesBox(act.Target)
	if why != "" {
		return nil, refused(why)
	}
	if a.selectedPasteThumb(box) >= 0 {
		return nil, refused("slk has an image selected in this box in the terminal. Press Esc there first.")
	}
	files := box.Attachments()
	if d.Index < 0 || d.Index >= len(files) || files[d.Index].Filename != d.Name || files[d.Index].Size != d.Size {
		return nil, refused("That file is no longer in slk's message box.")
	}
	box.RemoveAttachmentAt(d.Index)
	return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageFilesBox is slk's message box for t's thread or conversation, and
// why its files cannot change now, "" when they can: not while slk
// uploads (its box is sending them), edits a message there, or has the
// box open in an editor, and only while the box is on t.
func (a *App) pageFilesBox(t gui.Target) (*compose.Model, string) {
	box, where, panel := a.composerFor(t.ThreadTS), pageWhere(t), PanelMessages
	if t.ThreadTS != "" {
		panel = PanelThread
	}
	switch {
	case a.compose.Uploading() || a.threadCompose.Uploading():
		return box, "slk is uploading a file. Try again when it finishes."
	case a.editing.IsActive() && a.editing.Panel() == panel:
		return box, "slk is editing a message in this " + where + ". Finish or cancel the edit there first."
	case box.EditingExternally():
		return box, "slk has this box open in an editor. Try again when the editor closes."
	}
	if _, bound := box.SlotText(t.TeamID, t.ChannelID, t.ThreadTS); !bound {
		return box, "slk's message box is not on this " + where + ". Open the " + where + " in slk again."
	}
	return box, ""
}

// pageBlocked is why t's conversation takes no message, as its box says
// it (sendBlockedReason for a thread, composeBlockedText for the
// channel's box), "" when it takes one.
func (a *App) pageBlocked(t gui.Target) string {
	switch {
	case t.ThreadTS != "":
		if r := a.sendBlockedReason(t.ChannelID); r != "" {
			return r + "."
		}
	case a.composeDisabled:
		return a.composeBlockedText() + "."
	}
	return ""
}

// pageFilesDiffer says why a send naming files cannot go when slk's box
// holds others, "" when they are the files the page showed, in order.
func pageFilesDiffer(box *compose.Model, files []gui.BoxFile, where string) string {
	held := box.Attachments()
	if slices.EqualFunc(held, files, func(h core.PendingAttachment, f gui.BoxFile) bool { return h.Filename == f.Name && h.Size == f.Size }) {
		return ""
	}
	if len(files) == 0 {
		return "slk's message box for this " + where + " holds a file the page does not show. Look at the box and send again."
	}
	return "The files in slk's message box for this " + where + " changed as you sent. Look at them and send again."
}

// pageUpload sends the files in box with its text as their caption, by
// the Enter key's path (submitWithAttachments), once pageCompose passed
// the send: slk's box keeps them, muted, until Slack has them all, and
// the outcome stays Pending until then. A reply asking to go to the
// channel too is refused: slk's upload has no such flag, and an upload
// cannot be taken back.
func (a *App) pageUpload(box *compose.Model, broadcast bool) (tea.Cmd, pageOutcome) {
	switch {
	case broadcast:
		return nil, refused("slk sends files to the thread only. Untick “Also send to” and send again.")
	case a.editing.IsActive(): // submitWithAttachments sends no file during any edit
		return nil, refused("slk is editing a message, and sends no files until the edit ends. Finish or cancel it there first.")
	case a.files == nil:
		return nil, refused("slk cannot send files here.")
	}
	cmd := a.submitWithAttachments(box)
	if !box.Uploading() {
		return cmd, refused("slk did not send the files. Look at slk for why.")
	}
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: pageUploadAwaits}
}

// settleUpload follows slk's upload: its count for the box parts, and
// the end of a send's outcome, with Slack's reason when it failed. The
// files stay in slk's box on a failure, as the terminal keeps them.
func (p *threadPage) settleUpload(msg tea.Msg) {
	switch m := msg.(type) {
	case UploadProgressMsg:
		p.files.sent, p.files.of = m.Done, m.Total
		p.files.gen++
	case UploadResultMsg:
		p.files.sent, p.files.of = 0, 0
		p.files.gen++
		failed := ""
		if m.Err != nil {
			failed = "Slack did not take the files (" + withoutURLs(slackSaid(m.Err)) + "). They are still in the box."
		}
		p.settleOutcome(pageUploadAwaits, failed)
	}
}

// urlPattern is a web address in an error's text.
var urlPattern = regexp.MustCompile(`https?://\S+`)

// withoutURLs is an error's text with its web addresses taken out: an
// upload's address carries what lets anyone send to it.
func withoutURLs(s string) string {
	return urlPattern.ReplaceAllString(s, "(an address)")
}

// pageBoxFiles is what a box part says of the files in box, slk's box
// for key: none when the box is not on key.
func (a *App) pageBoxFiles(box *compose.Model, key core.DraftKey) gui.BoxFiles {
	if _, bound := box.SlotText(key.TeamID, key.ChannelID, key.ThreadTS); !bound {
		return gui.BoxFiles{}
	}
	out := gui.BoxFiles{Uploading: box.Uploading()}
	for _, f := range box.Attachments() {
		out.Files = append(out.Files, gui.BoxFile{Name: f.Filename, Size: f.Size})
	}
	if out.Uploading {
		out.Sent, out.Of = a.threadPage.files.sent, a.threadPage.files.of
		if out.Of == 0 {
			out.Of = len(out.Files)
		}
	}
	return out
}

// pageLoadImages is the answer Load (or, with Trust, "Trust this host
// this session") gives to slk's `I` prompt on the message the action
// names: the images the page's question named go into the session's
// policy by the prompt's own reducer, and the panes and the page draw
// them. slk's prompt never opens. The prompt binds its images and hosts
// when it opens (loadImagesChoice); the page's question names them in
// the action, and slk refuses when what it holds back on the message no
// longer matches: another host, or a named image no longer held. Load
// allows the named images, each with all its sizes; Trust the hosts.
func (a *App) pageLoadImages(act gui.Action) (tea.Cmd, pageOutcome) {
	msg, _ := a.pageMessage(act.Target)
	p := a.imageCtx.Policy
	if p.Mode() == imgpkg.LoadOff {
		return nil, refused(`Images are off in slk (image_loading = "off").`)
	}
	urls, hosts := heldImages(p, msg)
	if len(urls) == 0 {
		return nil, refused("No images are waiting to load on this message.")
	}
	args := act.Args.(*gui.LoadImages)
	named, ok := namedHeldImages(msg, urls, args.Images)
	asked := slices.Clone(args.Hosts)
	slices.Sort(asked)
	if !ok || !slices.Equal(slices.Compact(asked), hosts) {
		return nil, refused("The images on this message changed since the page asked, so none were loaded. Look at them again.")
	}
	allow := imagesAllowedMsg{URLs: named}
	if args.Trust {
		allow = imagesAllowedMsg{Hosts: hosts}
	}
	cmd, _ := reduceLoadImages(a, allow)
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// namedHeldImages is the held URLs (held, from heldImages) of the images
// the page named by the gui.ImageKey of the URL it draws each from: an
// attached image's every size, or the one URL of any other. ok is false
// when a named image is not held.
func namedHeldImages(msg messages.MessageItem, held, names []string) (urls []string, ok bool) {
	byKey := map[string]string{}
	for _, u := range held {
		byKey[gui.ImageKey(u)] = u
	}
	sizes := map[string][]string{} // a held URL -> every held size of its image
	for _, att := range msg.Attachments {
		if att.Kind != "image" {
			continue
		}
		var all []string
		for _, t := range att.Thumbs {
			if slices.Contains(held, t.URL) {
				all = append(all, t.URL)
			}
		}
		for _, u := range all {
			sizes[u] = all
		}
	}
	for _, n := range names {
		u, ok := byKey[n]
		if !ok {
			return nil, false
		}
		if all, ok := sizes[u]; ok {
			urls = append(urls, all...)
		} else {
			urls = append(urls, u)
		}
	}
	slices.Sort(urls)
	return slices.Compact(urls), len(urls) > 0
}
