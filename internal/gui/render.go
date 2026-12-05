package gui

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"html"
	"image"
	"net/url"
	"strings"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/emoji"
	imgpkg "github.com/gammons/slk/internal/image"
	"github.com/gammons/slk/internal/linkscheme"
)

// imageRef is an image the page shows: the image cache key and the URL
// to fetch it from. Gated images (file thumbnails, images a message's
// sender chose) load only as slk's image_loading policy allows.
type imageRef struct {
	Key   string
	URL   string
	Gated bool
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
}

func esc(s string) string { return html.EscapeString(s) }

// renderThread is the page's thread fragment and the images it shows, by
// the id the page asks for them under.
func renderThread(t Thread) (string, map[string]imageRef) {
	r := &renderer{t: t, images: map[string]imageRef{}}
	var b strings.Builder
	if t.ThreadTS == "" {
		b.WriteString(`<header class="top" id="head" data-title="slk"><div><span class="chan">slk</span></div></header>`)
		b.WriteString(`<p id="empty" class="empty">No thread is open in slk. Open one and it shows here.</p>`)
		return b.String(), r.images
	}
	channel := t.ChannelNames[t.ChannelID]
	if channel == "" {
		channel = t.ChannelID
	}
	fmt.Fprintf(&b, `<header class="top" id="head" data-thread="%s" data-title="%s"><div><span class="where">Thread in</span> <span class="chan">#%s</span></div><div class="count">%s</div></header>`,
		esc(t.ChannelID+"/"+t.ThreadTS), esc("Thread in #"+channel), esc(channel), replyCount(len(t.Replies)))
	// Every day opens with a divider naming it, the thread's first message
	// too. A reply by the author of the one before it, soon after it and on
	// the same day, continues it, by the terminal's rule; the parent and the
	// first reply never form a run, as in slk's thread pane.
	loc := t.Now.Location()
	msgs := append([]core.MessageItem{t.Parent}, t.Replies...)
	var last time.Time
	for i, m := range msgs {
		if day, ok := dayOf(m.TS, loc); ok && !day.Equal(last) {
			fmt.Fprintf(&b, `<div class="day" id="d-%s">%s</div>`, esc(m.TS), esc(dayLabel(day, t.Now)))
			last = day
		}
		b.WriteString(r.message(m, i > 1 && core.Continues(msgs[i-1], m, loc)))
	}
	return b.String(), r.images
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
func (r *renderer) message(m core.MessageItem, cont bool) string {
	var b strings.Builder
	class := "msg"
	if cont {
		class += " cont"
	}
	hm, ampm := clock(m, r.t.Now.Location(), r.t.Clock24)
	when := m.Timestamp
	if day, ok := dayOf(m.TS, r.t.Now.Location()); ok {
		when = strings.TrimSuffix(dayLabel(day, r.t.Now)+" at "+m.Timestamp, " at ")
	}
	fmt.Fprintf(&b, `<article class="%s" id="m-%s"><time class="time" title="%s">%s`, class, esc(m.TS), esc(when), esc(hm))
	if !cont && ampm != "" {
		b.WriteString(`<span class="ampm">` + esc(ampm) + `</span>`)
	}
	b.WriteString(`</time><div class="main">`)
	if !cont {
		fmt.Fprintf(&b, `<div class="who"><span class="name">%s</span>`, esc(m.UserName))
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
	r.marking = true
	var text string
	if !blocksCarryBody(m.Blocks) && m.Text != "" {
		text = r.endOfText(r.mrkdwn(m.Text))
	}
	text += r.blocks(m.Blocks)
	r.marking = false
	if m.IsEdited {
		const mark = `<span class="edited">(edited)</span>`
		if i := strings.LastIndex(text, editedSpot); i >= 0 {
			text = text[:i] + mark + text[i:]
		} else {
			text += `<p>` + mark + `</p>`
		}
	}
	b.WriteString(strings.ReplaceAll(text, editedSpot, ""))
	for _, la := range m.LegacyAttachments {
		b.WriteString(r.legacyAttachment(la))
	}
	for _, f := range m.Attachments {
		b.WriteString(r.file(f))
	}
	if len(m.Reactions) > 0 {
		b.WriteString(`<div class="reacts">`)
		for _, re := range m.Reactions {
			class, you := "react", ""
			if re.HasReacted {
				class, you = "react mine", `<span class="you">you</span>`
			}
			fmt.Fprintf(&b, `<span class="%s" title=":%s:"><span class="emoji">%s</span>%d%s</span>`, class, esc(re.Emoji), r.emoji(re.Emoji), re.Count, you)
		}
		b.WriteString(`</div>`)
	}
	b.WriteString(`</div></div></article>`)
	return b.String()
}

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
		id := r.image(imageRef{Key: f.FileID + "-" + suffix, URL: u, Gated: true})
		return shot(fmt.Sprintf(`<img src="img/%s" width="%d" height="%d" alt="%s" loading="lazy">`, id, w, h, esc(f.Name)), esc(f.Name))
	}
	meta := ""
	if f.Size > 0 {
		meta = `<span class="fmeta">` + esc(fileSize(f.Size)) + `</span>`
	}
	return `<div class="file">` + pageIcon + `<span><span class="fname">` + link(f.URL, esc(f.Name)) + `</span>` + meta + `</span></div>`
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
