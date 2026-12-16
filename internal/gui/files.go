package gui

import (
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"path"
	"strconv"
	"strings"
	"sync/atomic"
	"time"
	"unicode"
	"unicode/utf8"
)

// Files on the page: a box sends files with its text, a message's files
// download through slk, and its images open at full size (viewer.js).
//
// A file the page attaches goes into slk's own message box for the
// thread or conversation, as a file pasted in the terminal does, so the
// two boxes hold the same files as they hold the same text, and the
// terminal's Enter could send them as well as the page's. Its bytes come
// in on their own request, never in JSON: POST <token>/upload with the
// file as the body, typed application/octet-stream, and the action's id
// and target and the file's name in the query. The four write checks
// hold as for an action: POST only, the body's type (octet-stream needs a
// CORS preflight from another page as JSON does, and the server answers
// none), the page's own Origin, and the Host. The request queues an
// ActionAttach, which slk checks against its own state as any action.

// ActionAttach puts a file into slk's own message box for the thread or
// conversation the action names. It comes only from an upload request
// (Server.upload): actionArgs has no row for it, so no JSON action can
// carry one.
const ActionAttach = "attach"

// ActionDetach takes a file out of slk's message box for the thread or
// conversation the action names.
const ActionDetach = "detach"

// ActionLoadImages loads the images of the message the action names
// that slk's image_loading policy holds back, as the answer to slk's `I`
// prompt does: these images, or with Trust every image from their hosts
// for the rest of the session.
const ActionLoadImages = "load-images"

// LoadImages is a load's own fields: the held images the page's
// question named, each by the ImageKey of the URL it is drawn from, and
// their hosts, as slk's prompt binds them when it opens. slk refuses the
// load when what it holds back no longer matches them.
type LoadImages struct {
	Trust  bool     `json:"trust"`
	Images []string `json:"images"`
	Hosts  []string `json:"hosts"`
}

// ImageKey names an image the page draws, or holds back, by its URL
// without the URL reaching the page.
func ImageKey(url string) string { return urlKey(url) }

// MaxFileBytes is the largest file a box takes, as slk's terminal takes
// (maxAttachmentSize in internal/ui).
const MaxFileBytes = 10 << 20

// maxFileName is the longest file name kept, in bytes.
const maxFileName = 255

// Attach is an attach's own fields, read from the upload request.
type Attach struct {
	Name  string
	Bytes []byte
}

// Detach names the file to take out of slk's box: its place among the
// box's files, with its name and size, so that a file the terminal took
// out meanwhile is not taken out in its place.
type Detach struct {
	Index int    `json:"index"`
	Name  string `json:"name"`
	Size  int64  `json:"size"`
}

// BoxFile is one file in slk's message box, as the box part says it and
// a send names it: slk sends a box's files only when they are the ones
// the page showed.
type BoxFile struct {
	Name string `json:"name"`
	Size int64  `json:"size"`
}

// BoxFiles is what a box part says of slk's box's files: each file, and
// while slk uploads them, how many it sent of how many.
type BoxFiles struct {
	Files     []BoxFile
	Uploading bool
	Sent, Of  int
}

// filesData is a box part's children for its files: data for the page's
// script, never shown as it is.
func filesData(f BoxFiles) string {
	if len(f.Files) == 0 && !f.Uploading {
		return ""
	}
	var b strings.Builder
	if f.Uploading {
		fmt.Fprintf(&b, `<b data-sent="%d" data-of="%d"></b>`, f.Sent, f.Of)
	}
	for _, x := range f.Files {
		fmt.Fprintf(&b, `<i data-name="%s" data-size="%d"></i>`, esc(x.Name), x.Size)
	}
	return b.String()
}

// FileSource fetches a Slack file with the user's credentials, which
// never leave it: the page gets only the bytes. The caller closes the
// body.
type FileSource interface {
	Open(ctx context.Context, url string) (io.ReadCloser, error)
}

// SetFiles has the server serve a message's files from src (the file
// path is not found while src is nil).
func (s *Server) SetFiles(src FileSource) { s.files.Store(&src) }

// fileSlot is the server's FileSource, set after it started serving.
type fileSlot struct{ atomic.Pointer[FileSource] }

// source is the FileSource set, or nil.
func (f *fileSlot) source() FileSource {
	if p := f.Load(); p != nil {
		return *p
	}
	return nil
}

// handleFiles adds the files' paths under base.
func (s *Server) handleFiles(mux *http.ServeMux, base string) {
	mux.HandleFunc("POST "+base+"upload", s.upload)
	mux.HandleFunc("GET "+base+"file/{id}", s.file)
}

// maxUploads is how many uploads slk reads at once, each up to
// MaxFileBytes in memory; the page sends one at a time.
const maxUploads = 2

// uploadReadTimeout is how long an upload's body may take to arrive. It
// is the upload's own: a server-wide ReadTimeout would end the event
// stream.
var uploadReadTimeout = 2 * time.Minute

// upload queues one file from the page for slk's box (see the top of
// this file): 202 once queued, as an action is.
func (s *Server) upload(w http.ResponseWriter, r *http.Request) {
	if code, why := s.refuseWriteOf(r, "application/octet-stream"); code != 0 {
		http.Error(w, why, code)
		return
	}
	if s.uploading.Add(1) > maxUploads {
		s.uploading.Add(-1)
		http.Error(w, "slk is busy. Try again in a moment.", http.StatusServiceUnavailable)
		return
	}
	defer s.uploading.Add(-1)
	_ = http.NewResponseController(w).SetReadDeadline(time.Now().Add(uploadReadTimeout))
	q := r.URL.Query()
	act := Action{Type: ActionAttach, ID: q.Get("id"), Target: Target{TeamID: q.Get("team"), ChannelID: q.Get("channel"), ThreadTS: q.Get("thread")}}
	// The counter, as an action's body carries it: one missing is the
	// zero counter, which slk refuses as it refuses an old one.
	act.PlaceCounter.Process = q.Get("place.process")
	var badCounter error
	if n := q.Get("place.n"); n != "" {
		act.PlaceCounter.N, badCounter = strconv.ParseUint(n, 10, 64)
	}
	if act.ID == "" || len(act.ID) > maxActionID || badCounter != nil {
		http.Error(w, "The page sent something slk could not read.", http.StatusBadRequest)
		return
	}
	name := FileName(q.Get("name"))
	tooBig := fmt.Sprintf("%s is over 10 MB, the most slk sends.", name)
	if r.ContentLength > MaxFileBytes {
		http.Error(w, tooBig, http.StatusRequestEntityTooLarge)
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, MaxFileBytes))
	var max *http.MaxBytesError
	switch {
	case errors.As(err, &max):
		http.Error(w, tooBig, http.StatusRequestEntityTooLarge)
		return
	case err != nil:
		http.Error(w, "The page sent something slk could not read.", http.StatusBadRequest)
		return
	case len(body) == 0:
		http.Error(w, name+" is empty, so slk did not add it.", http.StatusBadRequest)
		return
	}
	act.Args = &Attach{Name: name, Bytes: body}
	select {
	case s.actions <- act:
		w.WriteHeader(http.StatusAccepted)
	default:
		http.Error(w, "slk is busy. Try again in a moment.", http.StatusServiceUnavailable)
	}
}

// FileName is name as slk keeps a file the page sends: its last path
// element, with control characters as "_", trimmed, at most maxFileName
// bytes, and "file" when nothing is left. Anything else stays, markup
// too: every place that shows a name escapes it.
func FileName(name string) string {
	name = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return '_'
		}
		return r
	}, name)
	name = strings.TrimSpace(path.Base(strings.ReplaceAll(name, `\`, "/")))
	for len(name) > maxFileName {
		_, size := utf8.DecodeLastRuneInString(name)
		name = name[:len(name)-size]
	}
	if name == "" || name == "." || name == ".." || name == "/" {
		return "file"
	}
	return name
}

// file serves a file a part shows, by its id, as a download: always as
// bytes to save, never as a page or a script of the page's origin. An id
// no part shows is not found, so the path fetches nothing else.
func (s *Server) file(w http.ResponseWriter, r *http.Request) {
	ref, ok := s.store.image(r.PathValue("id"))
	files := s.files.source()
	if !ok || ref.File == "" || files == nil {
		http.NotFound(w, r)
		return
	}
	// Another site's page cannot start a download through slk where the
	// browser says where a request comes from (not on the docker page's
	// plain-http name, which is no trustworthy origin).
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" && site != "none" {
		http.Error(w, "Only the thread page may download.", http.StatusForbidden)
		return
	}
	body, err := files.Open(r.Context(), ref.URL)
	if err != nil {
		http.Error(w, "slk could not fetch the file from Slack.", http.StatusBadGateway)
		return
	}
	defer body.Close()
	disposition := mime.FormatMediaType("attachment", map[string]string{"filename": ref.File})
	if disposition == "" {
		disposition = "attachment"
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", disposition)
	_, _ = io.Copy(w, body)
}
