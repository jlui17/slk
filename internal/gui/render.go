package gui

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"html"
	"image"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/emoji"
	imgpkg "github.com/gammons/slk/internal/image"
	"github.com/gammons/slk/internal/linkscheme"
	"github.com/gammons/slk/internal/pinned"
)

// imageRef is an image the page shows: the image cache key and the URL
// to fetch it from. Gated images (file thumbnails, images a message's
// sender chose) load only as slk's image_loading policy allows.
type imageRef struct {
	Key   string
	URL   string
	Gated bool
	// File, when set, makes the ref a file the page downloads whole under
	// that name (file/<id>, files.go), never an image (img/<id>).
	File string
}

// thumbWidth is the narrowest Slack thumbnail an inline image uses: wide
// enough for a reading column on a high-density screen.
const thumbWidth = 720

// renderer turns one thread into HTML. Every piece of message text goes
// through esc or a renderer that escapes it: message text is untrusted.
type renderer struct {
	t      Thread
	images map[string]imageRef
	// marking is set while a message's own blocks render, so the end of
	// their text is marked for its edited mark (endOfText).
	marking bool
	// channel is the channel being drawn (channel.go), nil for a thread.
	channel *Channel
	// ids, when set, is its messages' id prefix in place of "m-" or "c-"
	// (the picker's preview, threadpreview.go).
	ids string
	// timeline marks each message as a row of the open thread
	// (data-timeline-row-kind, T3 Code's name), a hook a theme's
	// decoration may read (docs/fork.md, "Theme files for the thread page").
	timeline bool

	press *pressing // the message's buttons slk can press (press.go)

	// fold is set in the parts whose messages fold (the thread, the
	// channel), and mentionsReader while a message is drawn, once one of
	// its mentions is the reader's (foldrules.go).
	fold           *folding
	mentionsReader bool
}

func esc(s string) string { return html.EscapeString(s) }

// renderHead is the header part, one line: the thread's channel, whose
// thread it is, and its reply count at the right. Its data-title is the
// page's title, its data-back what its back link goes back to.
func renderHead(t Thread) string {
	if t.ThreadTS == "" {
		return `<div class="head-in" data-title="slk"><span class="chan">slk</span></div>`
	}
	channel := channelName(t)
	// data-back is what the header's back link goes back to, for its
	// tooltip.
	back := "the channel"
	if core.IsDirectMessage(t.ChannelType) {
		back = "the direct message"
	}
	return fmt.Sprintf(`<div class="head-in" data-title="%s" data-back="%s"><span class="where">%s</span><span class="chan">Thread from %s</span><span class="count">%s</span></div>`,
		esc(ThreadTitle(channel, t.ChannelType)), back, esc(threadWhere(channel, t.ChannelType)), esc(t.Parent.UserName), replyCount(len(t.Replies)))
}

// ThreadTitle is what the header calls a thread in the conversation
// named channel, of kind chType: the page's title while the thread
// shows.
func ThreadTitle(channel, chType string) string {
	return "Thread in " + threadWhere(channel, chType)
}

// threadWhere is how a thread's header names its conversation: a channel
// with its "#", a direct message (core.IsDirectMessage) by its name
// alone, as the channel column's header does.
func threadWhere(channel, chType string) string {
	if core.IsDirectMessage(chType) {
		return channel
	}
	return "#" + channel
}

// channelName is the name of t's channel, or its ID when slk has no name
// for it.
func channelName(t Thread) string {
	if name := t.ChannelNames[t.ChannelID]; name != "" {
		return name
	}
	return t.ChannelID
}

// renderThread is the messages part and the images it shows, by the id
// the page asks for them under. Its root names the thread it shows, so
// the page can tell another thread from a change to this one, and the
// page's actions can name it.
func renderThread(t Thread) (string, map[string]imageRef) {
	r := &renderer{t: t, images: map[string]imageRef{}, timeline: true, fold: &folding{}}
	var b strings.Builder
	if t.ThreadTS == "" {
		b.WriteString(`<div class="msgs" data-team="" data-thread=""><p class="empty">No thread is open in slk. Open one and it shows here.</p></div>`)
		return b.String(), r.images
	}
	msgs := append([]core.MessageItem{t.Parent}, t.Replies...)
	// The parent and the first reply never form a run, so only a reply
	// can be continued.
	fmt.Fprintf(&b, `<div class="msgs" data-team="%s" data-thread="%s"%s>`, esc(t.TeamID), esc(t.ChannelID+"/"+t.ThreadTS), r.ownNext(msgs[1:]))
	// Every day opens with a divider naming it, the thread's first message
	// too. A reply by the author of the one before it, soon after it and on
	// the same day, continues it, by the terminal's rule; the parent and the
	// first reply never form a run, as in slk's thread pane.
	loc := t.Now.Location()
	var last time.Time
	for i, m := range msgs {
		if day, ok := dayOf(m.TS, loc); ok && !day.Equal(last) {
			fmt.Fprintf(&b, `<div class="day" id="d-%s">%s</div>`, esc(m.TS), esc(dayLabel(day, t.Now)))
			last = day
		}
		b.WriteString(r.message(m, i > 1 && r.continues(msgs[i-1], m)))
	}
	b.WriteString(`</div>`)
	return b.String(), r.images
}

// pendingPrefix starts the ts of a message slk shows while it is still
// being sent (its placeholder), and only of those.
const pendingPrefix = "local:"

// sendingMark stands where a message's time will while it is still being
// sent: the page's still dotted ring and the word. The page draws the
// same on the message it shows before slk has one (box.js, sendingRing).
var sendingMark = `<span class="time sending">` + pinnedIcon(string(pinned.ShapeDottedRing), "") + `Sending</span>`

// sentNow is m with a placeholder's ts, which names no time, made the
// second the page is rendered at: a message still being sent is one sent
// now.
func (r *renderer) sentNow(m core.MessageItem) core.MessageItem {
	if strings.HasPrefix(m.TS, pendingPrefix) {
		m.TS = strconv.FormatInt(r.t.Now.Unix(), 10)
	}
	return m
}

// continues is core.Continues with a placeholder taken as sent now, so
// it has a name or none as the message that takes its place will, and
// that message stands where it stood.
func (r *renderer) continues(prev, m core.MessageItem) bool {
	return core.Continues(r.sentNow(prev), r.sentNow(m), r.t.Now.Location())
}

// ownNext is what the page needs to show a message of the reader's
// before slk has one for it (box.js), as attributes of the messages'
// root: his name as his messages carry it (data-you), and the second
// until which one he sends continues the newest of msgs, the messages a
// new one can continue (data-run-until; none when it starts a group
// whenever it is sent): the newest's own second plus core.GroupGap, and
// no later than the end of its day.
func (r *renderer) ownNext(msgs []core.MessageItem) string {
	out := ` data-you="` + esc(r.t.SelfName) + `"`
	if len(msgs) == 0 {
		return out
	}
	last := r.sentNow(msgs[len(msgs)-1])
	loc := r.t.Now.Location()
	if !core.Continues(last, core.MessageItem{UserID: r.t.SelfID, UserName: r.t.SelfName, TS: last.TS}, loc) {
		return out
	}
	day, _ := dayOf(last.TS, loc)
	sec, _, _ := strings.Cut(last.TS, ".")
	at, _ := strconv.ParseInt(sec, 10, 64)
	until := min(at+int64(core.GroupGap/time.Second), day.AddDate(0, 0, 1).Unix())
	return out + ` data-run-until="` + strconv.FormatInt(until, 10) + `"`
}

func replyCount(n int) string {
	if n == 1 {
		return "1 reply"
	}
	return fmt.Sprintf("%d replies", n)
}

// editedSpot marks where a message's text ends, for its edited mark. It
// cannot occur in escaped text, and message drops every one it leaves.
const editedSpot = "<!--edited-->"

// endOfText marks the end of the last paragraph in h, the spot the
// edited mark takes when h is the last text of its message.
func (r *renderer) endOfText(h string) string {
	if i := strings.LastIndex(h, "</p>"); r.marking && i >= 0 {
		return h[:i] + editedSpot + h[i:]
	}
	return h
}

// message renders one message: the time in its own column, then the
// author over the body. A message that continues a run (cont) has no
// author and its time has no AM or PM, which the run's first carries.
// bodyText is the text of m's body: its text or its blocks, with the
// edited mark at the end of the text when edited. The draft preview
// draws the same (draftpreview.go), so what the page shows for a
// message before slk does is this, byte for byte.
func (r *renderer) bodyText(m core.MessageItem, edited bool) string {
	r.marking = true
	var text string
	if !blocksCarryBody(m.Blocks) && m.Text != "" {
		text = r.endOfText(r.mrkdwn(m.Text))
	}
	text += r.blocks(m.Blocks)
	r.marking = false
	if edited {
		const mark = `<span class="edited">(edited)</span>`
		if i := strings.LastIndex(text, editedSpot); i >= 0 {
			text = text[:i] + mark + text[i:]
		} else {
			text += `<p>` + mark + `</p>`
		}
	}
	return strings.ReplaceAll(text, editedSpot, "")
}

func (r *renderer) message(m core.MessageItem, cont bool) string {
	var b strings.Builder
	r.press = pressingOf(m)
	// The body and the attachments are drawn first: a rule of Folded
	// messages reads the drawn text, and whether a mention in either is
	// the reader's (foldrules.go).
	r.mentionsReader = false
	body := r.bodyText(m, m.ShowsEditedMark())
	// What stands under the text: files, reactions, the thread's replies.
	var under strings.Builder
	for _, la := range m.LegacyAttachments {
		under.WriteString(r.legacyAttachment(la))
	}
	fold, cont := r.foldRow(m, cont, body)
	class := "msg"
	if cont {
		class += " cont"
	}
	if r.t.SelfID != "" && m.UserID == r.t.SelfID {
		class += " own"
	}
	pending := strings.HasPrefix(m.TS, pendingPrefix)
	if pending {
		class += " pending"
	}
	if m.Ephemeral { // only the reader sees it, and Slack acts on no ephemeral message
		class += " ephemeral"
	}
	hm, ampm := clock(m, r.t.Now.Location(), r.t.Clock24)
	when := m.Timestamp
	if day, ok := dayOf(m.TS, r.t.Now.Location()); ok {
		when = strings.TrimSuffix(dayLabel(day, r.t.Now)+" at "+m.Timestamp, " at ")
	}
	id := "m-"
	if r.channel != nil {
		id = "c-"
	}
	if r.ids != "" {
		id = r.ids
	}
	row := ""
	if r.timeline {
		row = ` data-timeline-row-kind="message"`
	}
	fmt.Fprintf(&b, `<article class="%s" id="%s%s"%s%s>`, class, id, esc(m.TS), row, fold)
	switch {
	case pending: // the word stands where its time will
		b.WriteString(sendingMark)
	default:
		fmt.Fprintf(&b, `<time class="time" title="%s">%s`, esc(when), esc(hm))
		if !cont && ampm != "" {
			b.WriteString(`<span class="ampm">` + esc(ampm) + `</span>`)
		}
		b.WriteString(`</time>`)
	}
	b.WriteString(`<div class="main">`)
	if !cont {
		fmt.Fprintf(&b, `<div class="who"><span class="name">%s</span>`, esc(m.UserName))
		b.WriteString(r.authorStatus(m.UserID)) // status.go
		if m.BotID != "" {
			b.WriteString(`<span class="tag">APP</span>`)
		}
		b.WriteString(`</div>`)
	}
	// A /me line is italic, as in Slack's clients and the terminal.
	if m.Subtype == "me_message" {
		b.WriteString(`<div class="body me">`)
	} else {
		b.WriteString(`<div class="body">`)
	}
	b.WriteString(body)
	for _, f := range m.Attachments {
		under.WriteString(r.file(f))
	}
	if len(m.Reactions) > 0 {
		under.WriteString(`<div class="reacts">`)
		for _, re := range m.Reactions {
			class, you := "react", ""
			if re.HasReacted {
				class, you = "react mine", `<span class="you">you</span>`
			}
			// A button: a click adds the reader's reaction or takes it off.
			fmt.Fprintf(&under, `<button type="button" class="%s" data-emoji="%s" title=":%s:" aria-pressed="%t"><span class="emoji">%s</span>%d%s</button>`, class, esc(re.Emoji), esc(re.Emoji), re.HasReacted, r.emoji(re.Emoji), re.Count, you)
		}
		under.WriteString(`</div>`)
	}
	if r.channel != nil {
		under.WriteString(r.replies(m))
	}
	if under.Len() > 0 {
		b.WriteString(textEnd)
		b.WriteString(under.String())
	}
	b.WriteString(`</div></div></article>`)
	return b.String()
}

// textEnd stands in a message's body between its text and what stands
// under it, when something does: the page shows an edit he saved by
// putting the new text in the old one's place (edit.js), and this says
// where the text ends.
const textEnd = `<!--text-end-->`

// clock is a message's time as the time column shows it: the clock and
// its AM or PM apart ("10:12", "AM"). A display time longer than a
// clock (a configured format with seconds or a date in it) gives way
// to the hour and minute of the message's ts, on a 24-hour clock when
// clock24 says slk's format uses one ("14:07", no AM or PM), as the
// terminal's margin time does.
func clock(m core.MessageItem, loc *time.Location, clock24 bool) (hm, ampm string) {
	s := strings.TrimSpace(m.Timestamp)
	for _, suffix := range []string{"AM", "PM", "am", "pm"} {
		if rest, ok := strings.CutSuffix(s, suffix); ok {
			s, ampm = strings.TrimSpace(rest), strings.ToUpper(suffix)
			break
		}
	}
	if s != "" && len(s) <= len("12:59") {
		return s, ampm
	}
	at, ok := timeOf(m.TS, loc)
	if !ok {
		return s, ampm
	}
	if clock24 {
		return at.Format("15:04"), ""
	}
	return at.Format("3:04"), at.Format("PM")
}

// file is an attached file: an image inline, anything else a named chip.
func (r *renderer) file(f core.Attachment) string {
	if f.Kind == "image" && f.FileID != "" && len(f.Thumbs) > 0 {
		thumbs := make([]imgpkg.ThumbSpec, len(f.Thumbs))
		for i, t := range f.Thumbs {
			thumbs[i] = imgpkg.ThumbSpec{URL: t.URL, W: t.W, H: t.H}
		}
		u, suffix := imgpkg.PickThumb(thumbs, image.Pt(thumbWidth, 0))
		var w, h int
		for _, t := range f.Thumbs {
			if t.URL == u {
				w, h = t.W, t.H
			}
		}
		if held := r.held(u, f.Name, ""); held != "" { // filesrender.go
			return held
		}
		id := r.image(imageRef{Key: f.FileID + "-" + suffix, URL: u, Gated: true})
		caption := esc(f.Name)
		if dl := r.download(f); dl != "" { // filesrender.go
			caption = downloadLink(dl, f.Name)
		}
		return shot(fmt.Sprintf(`<img src="img/%s" width="%d" height="%d" alt="%s" loading="lazy"%s>`, id, w, h, esc(f.Name), r.fullImage(f)), caption)
	}
	return r.fileChip(f) // filesrender.go
}

// shot is an image in its frame, with captionHTML under it when there
// is one.
func shot(imgHTML, captionHTML string) string {
	if captionHTML != "" {
		captionHTML = `<figcaption>` + captionHTML + `</figcaption>`
	}
	return `<figure><div class="shot">` + imgHTML + `</div>` + captionHTML + `</figure>`
}

// pageIcon is the file chip's plain page.
const pageIcon = `<svg width="22" height="28" viewBox="0 0 22 28" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M2 1.75h11l7 7v17.5H2z"/><path d="M13 1.75v7h7"/><path d="M6 15h10M6 19h10M6 23h6"/></svg>`

// gridIcon marks a block the page cannot draw.
const gridIcon = `<svg width="18" height="14" viewBox="0 0 18 14" fill="none" stroke="currentColor" stroke-width="1.25" aria-hidden="true"><rect x="0.75" y="0.75" width="16.5" height="12.5" rx="1.75"/><path d="M0.75 7h16.5M9 0.75v12.5"/></svg>`

// noDraw is the line standing in for something the page cannot draw.
func noDraw(textHTML string) string {
	return `<div class="nodraw">` + gridIcon + `<span>` + textHTML + `</span></div>`
}

func fileSize(n int64) string {
	switch {
	case n >= 1<<20:
		return fmt.Sprintf("%.1f MB", float64(n)/(1<<20))
	case n >= 1<<10:
		return fmt.Sprintf("%d KB", n/(1<<10))
	}
	return fmt.Sprintf("%d B", n)
}

// link is labelHTML as a link to target when target has a scheme slk
// treats as a link, and labelHTML alone otherwise. The page's own address
// never reaches the linked site (no referrer).
func link(target, labelHTML string) string {
	return anchor(target, "", labelHTML)
}

// bareLink is link for a URL shown as itself, which may break anywhere
// rather than push the page wide.
func bareLink(target, labelHTML string) string {
	return anchor(target, ` class="bare-url"`, labelHTML)
}

func anchor(target, classAttr, labelHTML string) string {
	if !linkscheme.HasPrefix(target) {
		return labelHTML
	}
	return `<a` + classAttr + ` href="` + esc(target) + `" target="_blank" rel="noopener noreferrer">` + labelHTML + `</a>`
}

// image registers ref under its cache key and returns the id the page
// asks for it under, escaped for a src attribute.
func (r *renderer) image(ref imageRef) string {
	r.images[ref.Key] = ref
	return esc(url.PathEscape(ref.Key))
}

// urlKey is the image cache key of an image known only by its URL.
func urlKey(u string) string {
	sum := sha256.Sum256([]byte(u))
	return "gui-" + hex.EncodeToString(sum[:10])
}

// emoji is the emoji name names (no colons) as a character, or as an
// image for a custom one, or as the :name: text when nothing resolves
// it. A custom emoji shadows the built-in of the same name.
func (r *renderer) emoji(name string) string {
	if _, custom := r.t.EmojiCustoms[name]; !custom {
		if cps, ok := emoji.CodepointsForShortcode(name); ok {
			return esc(string(cps))
		}
		if cps, ok := emoji.ComposeSkinTonedCodepoints(name); ok {
			return esc(string(cps))
		}
	}
	if u, ok := emoji.URLForShortcode(name, r.t.EmojiCustoms); ok {
		id := r.image(imageRef{Key: urlKey(u), URL: u})
		return `<img class="emoji" src="img/` + id + `" alt=":` + esc(name) + `:">`
	}
	return esc(":" + name + ":")
}
