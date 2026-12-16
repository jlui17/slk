package gui

import (
	"image"
	neturl "net/url"

	"github.com/gammons/slk/internal/core"
	imgpkg "github.com/gammons/slk/internal/image"
)

// viewerBudget is the most pixels the page's full-size viewer shows an
// image at: a wide screen at twice its density. The viewer's image is
// picked as the terminal's preview picks one for its pane
// (PickPreviewSource), under the same cache key.
var viewerBudget = image.Pt(2880, 1800)

// fileChip is an attached file that is not drawn inline: its name and
// size, downloaded through slk (files.go) by a click on it, as a click on
// a file in slk's terminal downloads it. A file with no download address
// links to Slack as before.
func (r *renderer) fileChip(f core.Attachment) string {
	meta := ""
	if f.Size > 0 {
		meta = `<span class="fmeta">` + esc(fileSize(f.Size)) + `</span>`
	}
	name := link(f.URL, esc(f.Name))
	if id := r.download(f); id != "" {
		name = downloadLink(id, f.Name)
	}
	return `<div class="file">` + pageIcon + `<span><span class="fname">` + name + `</span>` + meta + `</span></div>`
}

// downloadLink is a file's name as the link that downloads it through
// slk: a file chip's, and an inline image's caption, so `d` and the
// More menu's Download reach an image as slk's `d` does.
func downloadLink(id, name string) string {
	return `<a class="dl" href="file/` + id + `" download="` + esc(name) + `" title="Download">` + esc(name) + `</a>`
}

// download registers f as a file the page downloads through slk and
// returns its id, or "" for a file with no download address.
func (r *renderer) download(f core.Attachment) string {
	if f.DownloadURL == "" {
		return ""
	}
	key := "file-" + f.FileID
	if f.FileID == "" {
		key = "file-" + urlKey(f.DownloadURL)
	}
	return r.image(imageRef{Key: key, URL: f.DownloadURL, File: f.Name})
}

// fullImage is the attributes an inline image of f carries for the
// viewer: data-full, the image at full size, and data-file, the file to
// download.
func (r *renderer) fullImage(f core.Attachment) string {
	thumbs := make([]imgpkg.ThumbSpec, len(f.Thumbs))
	for i, t := range f.Thumbs {
		thumbs[i] = imgpkg.ThumbSpec{URL: t.URL, W: t.W, H: t.H}
	}
	original := imgpkg.ThumbSpec{URL: f.DownloadURL, W: f.OriginalW, H: f.OriginalH}
	attrs := ""
	if u, suffix := imgpkg.PickPreviewSource(thumbs, original, viewerBudget); u != "" {
		attrs += ` data-full="` + r.image(imageRef{Key: f.FileID + "-preview-" + suffix, URL: u, Gated: true}) + `"`
	}
	if id := r.download(f); id != "" {
		attrs += ` data-file="` + id + `"`
	}
	return attrs
}

// imageIcon marks an image slk holds back.
const imageIcon = `<svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><rect x="1.75" y="3.75" width="18.5" height="14.5" rx="2"/><circle cx="7.5" cy="9" r="1.75"/><path d="m2.5 16.5 5-5 3.5 3.5 3-3 5.5 5.5"/></svg>`

// held is what stands for the image at url, named alt, when slk's
// image_loading policy holds it back, or "" when it loads. One the user
// may allow is a line with a Load button, which asks first on the page
// as slk's `I` asks (files.js); one the policy never loads says so. An
// image sized by class (a small one in a line or beside a section) is a
// mark the size of a word: the message's own Load covers it.
func (r *renderer) held(url, alt, class string) string {
	switch r.t.Images.Decide(url) {
	case imgpkg.Load:
		return ""
	case imgpkg.Ask:
		// The image's key, its host and whether Slack serves it, for
		// the question Load asks first, in the words of slk's own, and
		// for its answer to name.
		host, data := imgpkg.HostOf(url), ""
		if u, err := neturl.Parse(url); err != nil || !imgpkg.TrustedHost(u.Hostname()) {
			data = ` data-external="1"`
		}
		data = ` data-held="ask" data-image="` + ImageKey(url) + `" data-host="` + esc(host) + `"` + data
		if class != "" {
			return `<span class="held-mini"` + data + ` title="Image not loaded">` + imageIcon + `</span>`
		}
		return `<div class="held"` + data + `>` + imageIcon +
			`<span class="hwhat"><span class="hname">` + esc(heldName(alt)) + `</span><span class="hmeta">Not loaded · from ` + esc(host) + `</span></span>` +
			`<button type="button" class="held-load">Load</button></div>`
	}
	why := "slk does not load images from this address"
	if r.t.Images.Mode() == imgpkg.LoadOff {
		why = "Images are off in slk (image_loading)"
	}
	if class != "" {
		return `<span class="held-mini" data-held="off" title="` + esc(why) + `">` + imageIcon + `</span>`
	}
	return `<div class="held" data-held="off">` + imageIcon + `<span class="hwhat"><span class="hname">` + esc(heldName(alt)) + `</span><span class="hmeta">` + esc(why) + `</span></span></div>`
}

// heldName is what a held image is called on its line.
func heldName(alt string) string {
	if alt == "" {
		return "Image"
	}
	return alt
}
