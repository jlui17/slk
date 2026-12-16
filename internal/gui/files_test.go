package gui

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
	imgpkg "github.com/gammons/slk/internal/image"
)

// upload is a POST of body to the page's upload path as files.js makes
// it, for query, with edit changing the request first.
func upload(t *testing.T, srv *Server, query string, body io.Reader, edit func(*http.Request)) (int, string) {
	t.Helper()
	req, err := http.NewRequest(http.MethodPost, srv.URL()+"upload?"+query, body)
	if err != nil {
		t.Fatal(err)
	}
	u, _ := url.Parse(srv.URL())
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("Origin", "http://"+u.Host)
	if edit != nil {
		edit(req)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	text, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, strings.TrimSpace(string(text))
}

const uploadQuery = "id=u1&team=T1&channel=C1&thread=1.0&name=totals.csv"

// A file from the page arrives as its bytes and is queued for slk as an
// attach naming the box it goes in.
func TestUploadIsQueuedAsAnAttach(t *testing.T) {
	_, srv := serveTest(t, nil)
	if code, body := upload(t, srv, uploadQuery, strings.NewReader("a,b\n"), nil); code != http.StatusAccepted {
		t.Fatalf("upload: %d %q, want 202", code, body)
	}
	want := Action{Type: ActionAttach, ID: "u1", Target: Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0"}, Args: &Attach{Name: "totals.csv", Bytes: []byte("a,b\n")}}
	if got := queued(srv); len(got) != 1 || !reflect.DeepEqual(got[0], want) {
		t.Errorf("queued %+v, want [%+v]", got, want)
	}
}

// The upload keeps an action's four checks: POST only, its own body type
// (never a form, multipart or plain text, which another page could send
// without a preflight), the page's own origin, and the Host.
func TestUploadKeepsTheWriteChecks(t *testing.T) {
	_, srv := serveTest(t, nil)
	u, _ := url.Parse(srv.URL())
	for name, c := range map[string]struct {
		edit func(*http.Request)
		want int
	}{
		"multipart":          {func(r *http.Request) { r.Header.Set("Content-Type", "multipart/form-data; boundary=x") }, http.StatusUnsupportedMediaType},
		"a form":             {func(r *http.Request) { r.Header.Set("Content-Type", "application/x-www-form-urlencoded") }, http.StatusUnsupportedMediaType},
		"plain text":         {func(r *http.Request) { r.Header.Set("Content-Type", "text/plain") }, http.StatusUnsupportedMediaType},
		"JSON":               {func(r *http.Request) { r.Header.Set("Content-Type", "application/json") }, http.StatusUnsupportedMediaType},
		"no type":            {func(r *http.Request) { r.Header.Del("Content-Type") }, http.StatusUnsupportedMediaType},
		"GET":                {func(r *http.Request) { r.Method = http.MethodGet }, http.StatusMethodNotAllowed},
		"PUT":                {func(r *http.Request) { r.Method = http.MethodPut }, http.StatusMethodNotAllowed},
		"no token":           {func(r *http.Request) { r.URL.Path = "/upload" }, http.StatusNotFound},
		"foreign origin":     {func(r *http.Request) { r.Header.Set("Origin", "http://evil.example") }, http.StatusForbidden},
		"cross-site fetch":   {func(r *http.Request) { r.Header.Del("Origin"); r.Header.Set("Sec-Fetch-Site", "cross-site") }, http.StatusForbidden},
		"neither":            {func(r *http.Request) { r.Header.Del("Origin") }, http.StatusForbidden},
		"a rebound name":     {func(r *http.Request) { r.Host = "evil.example:" + u.Port() }, http.StatusForbidden},
		"127.0.0.1":          {func(r *http.Request) { r.Host = "127.0.0.1:" + u.Port() }, http.StatusForbidden},
		"no id":              {func(r *http.Request) { r.URL.RawQuery = "team=T1&channel=C1&name=a" }, http.StatusBadRequest},
		"same-origin, typed": {func(r *http.Request) { r.Header.Del("Origin"); r.Header.Set("Sec-Fetch-Site", "same-origin") }, http.StatusAccepted},
	} {
		if code, body := upload(t, srv, uploadQuery, strings.NewReader("x"), c.edit); code != c.want {
			t.Errorf("%s: %d %q, want %d", name, code, body, c.want)
		}
	}
	if got := queued(srv); len(got) != 1 {
		t.Errorf("queued %d, want only the same-origin upload", len(got))
	}
	// No JSON action carries a file: actionArgs has no row for one.
	if code, _ := write(t, srv, `{"type":"attach","id":"j1","team":"T1","channel":"C1","thread":"1.0","name":"a","bytes":"eA=="}`, nil); code == http.StatusAccepted {
		t.Errorf("a JSON attach was taken")
	}
	if got := queued(srv); len(got) != 0 {
		t.Errorf("queued %+v", got)
	}
}

// A file over slk's limit, or an empty one, is refused in words that name
// it, and nothing is queued; one at the limit is taken.
func TestUploadSizeLimits(t *testing.T) {
	_, srv := serveTest(t, nil)
	big := bytes.Repeat([]byte("x"), MaxFileBytes+1)
	for name, c := range map[string]struct {
		body io.Reader
		code int
		why  string
	}{
		"over, said":              {bytes.NewReader(big), http.StatusRequestEntityTooLarge, "totals.csv is over 10 MB, the most slk sends."},
		"over, sent in pieces":    {io.MultiReader(bytes.NewReader(big)), http.StatusRequestEntityTooLarge, "totals.csv is over 10 MB, the most slk sends."},
		"empty":                   {strings.NewReader(""), http.StatusBadRequest, "totals.csv is empty, so slk did not add it."},
		"at the limit, is queued": {bytes.NewReader(big[:MaxFileBytes]), http.StatusAccepted, ""},
	} {
		code, body := upload(t, srv, uploadQuery, c.body, nil)
		if code != c.code || body != c.why {
			t.Errorf("%s: %d %q, want %d %q", name, code, body, c.code, c.why)
		}
	}
	if got := queued(srv); len(got) != 1 || len(got[0].Args.(*Attach).Bytes) != MaxFileBytes {
		t.Errorf("queued %d actions, want the one at the limit", len(got))
	}
}

// An upload whose body never ends holds a goroutine and up to 10 MB:
// slk reads at most maxUploads at once, says it is busy to one more,
// and gives each body uploadReadTimeout to arrive.
func TestUploadsAreFewAndEnd(t *testing.T) {
	_, srv := serveTest(t, nil)
	was := uploadReadTimeout
	uploadReadTimeout = 300 * time.Millisecond
	t.Cleanup(func() { uploadReadTimeout = was })

	type answer struct {
		code int
		body string
	}
	answers := make(chan answer, maxUploads)
	for range maxUploads {
		pr, pw := io.Pipe()
		t.Cleanup(func() { pw.Close() })
		go func() {
			_, _ = pw.Write([]byte("a,b\n")) // and nothing more
		}()
		go func() {
			code, body := upload(t, srv, uploadQuery, pr, nil)
			answers <- answer{code, body}
		}()
	}
	// The held uploads are being read before one more asks.
	for deadline := time.Now().Add(2 * time.Second); srv.uploading.Load() < maxUploads && time.Now().Before(deadline); {
		time.Sleep(5 * time.Millisecond)
	}
	if code, body := upload(t, srv, uploadQuery, strings.NewReader("a,b\n"), nil); code != http.StatusServiceUnavailable || body != "slk is busy. Try again in a moment." {
		t.Errorf("one more upload while %d are read: %d %q, want 503 and slk busy", maxUploads, code, body)
	}
	for range maxUploads {
		select {
		case a := <-answers:
			if a.code != http.StatusBadRequest {
				t.Errorf("a body that never ends: %d %q, want 400 once its time is up", a.code, a.body)
			}
		case <-time.After(5 * time.Second):
			t.Fatal("a body that never ends is still being read after 5 s")
		}
	}
	if code, body := upload(t, srv, uploadQuery, strings.NewReader("a,b\n"), nil); code != http.StatusAccepted {
		t.Errorf("an upload after they ended: %d %q, want 202", code, body)
	}
}

// A file's name is kept as the user named it, markup too (every place
// that shows it escapes it), without a path, a control character or
// more than slk keeps.
func TestFileName(t *testing.T) {
	long := strings.Repeat("é", 200) // 400 bytes
	for in, want := range map[string]string{
		"totals.csv":                "totals.csv",
		`<img src=x onerror=1>.png`: `<img src=x onerror=1>.png`,
		"../../etc/passwd":          "passwd",
		`C:\Users\a\report.pdf`:     "report.pdf",
		"a\nb\x00c.txt":             "a_b_c.txt",
		"  spaced.txt  ":            "spaced.txt",
		"":                          "file",
		"/":                         "file",
		"..":                        "file",
		long:                        strings.Repeat("é", 127),
	} {
		if got := FileName(in); got != want {
			t.Errorf("FileName(%q) = %q, want %q", in, got, want)
		}
	}
}

// fakeFiles is the user's file downloader: it hands back what Slack holds
// at a URL, and records each URL asked for.
type fakeFiles struct {
	mu     sync.Mutex
	remote map[string]string
	asked  []string
}

func (f *fakeFiles) Open(_ context.Context, u string) (io.ReadCloser, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.asked = append(f.asked, u)
	body, ok := f.remote[u]
	if !ok {
		return nil, errors.New("HTTP 404 from " + u)
	}
	return io.NopCloser(strings.NewReader(body)), nil
}

var fileLink = regexp.MustCompile(`href="file/([^"]+)"`)

// A message's file downloads through slk: the page links an id under its
// token, slk fetches the file with the user's credentials, and the bytes
// come back as a download under the file's name, never as a page.
func TestFileDownloadsThroughSlk(t *testing.T) {
	files := &fakeFiles{remote: map[string]string{"https://files.slack.com/files-pri/T1-F9/totals.csv": "a,b\n"}}
	store, srv := serveTest(t, nil)
	srv.SetFiles(files)
	th := testThread()
	th.Replies[0].Attachments = []core.Attachment{
		{Kind: "file", FileID: "F9", Name: `to"tals<é>.csv`, Size: 4, URL: "https://acme.slack.com/files/U1/F9", DownloadURL: "https://files.slack.com/files-pri/T1-F9/totals.csv"},
		{Kind: "file", FileID: "F8", Name: "gone.csv", URL: "https://acme.slack.com/files/U1/F8", DownloadURL: "https://files.slack.com/files-pri/T1-F8/gone.csv"},
		{Kind: "file", FileID: "F7", Name: "link-only.pdf", URL: "https://acme.slack.com/files/U1/F7"},
	}
	store.SetThread(th)
	_, page := get(t, srv.URL()+"part/thread")
	if strings.Contains(page, "files-pri") {
		t.Errorf("the page holds a Slack download URL:\n%s", page)
	}
	links := fileLink.FindAllStringSubmatch(page, -1)
	if len(links) != 2 || !strings.Contains(page, `download="to&#34;tals&lt;é&gt;.csv"`) || !strings.Contains(page, `href="https://acme.slack.com/files/U1/F7"`) {
		t.Fatalf("links %v in:\n%s", links, page)
	}
	resp, body := get(t, srv.URL()+"file/"+links[0][1])
	if resp.StatusCode != http.StatusOK || body != "a,b\n" {
		t.Fatalf("download: %d %q", resp.StatusCode, body)
	}
	if ct, cd := resp.Header.Get("Content-Type"), resp.Header.Get("Content-Disposition"); ct != "application/octet-stream" || cd != `attachment; filename*=utf-8''to%22tals%3C%C3%A9%3E.csv` {
		t.Errorf("Content-Type %q, Content-Disposition %q", ct, cd)
	}
	if v := resp.Header.Get("X-Content-Type-Options"); v != "nosniff" {
		t.Errorf("X-Content-Type-Options %q", v)
	}
	if resp, body := get(t, srv.URL()+"file/"+links[1][1]); resp.StatusCode != http.StatusBadGateway || strings.Contains(body, "files-pri") {
		t.Errorf("a file Slack refuses: %d %q, want 502 with no address", resp.StatusCode, body)
	}

	// A request another site's page starts is refused before slk fetches.
	before := len(files.asked)
	req, _ := http.NewRequest(http.MethodGet, srv.URL()+"file/"+links[0][1], nil)
	req.Header.Set("Sec-Fetch-Site", "cross-site")
	if resp, err := http.DefaultClient.Do(req); err != nil || resp.StatusCode != http.StatusForbidden || len(files.asked) != before {
		t.Errorf("cross-site download: %v %v, fetches %d -> %d", resp.StatusCode, err, before, len(files.asked))
	}
	// An id no part shows, or an image's, fetches nothing, and a file's
	// id is no image.
	for _, path := range []string{"file/F1-720", "file/nothing", "img/" + links[0][1]} {
		if resp, _ := get(t, srv.URL()+path); resp.StatusCode != http.StatusNotFound {
			t.Errorf("%s: %d, want 404", path, resp.StatusCode)
		}
	}
	if len(files.asked) != before {
		t.Errorf("fetched %v", files.asked[before:])
	}
	// Once the file leaves the page, its id serves nothing.
	store.SetThread(testThread())
	if resp, _ := get(t, srv.URL()+"file/"+links[0][1]); resp.StatusCode != http.StatusNotFound {
		t.Errorf("file no longer on the page: %d, want 404", resp.StatusCode)
	}
}

// An inline image carries, for the viewer, the id of its full-size image
// (as slk's preview picks it) and of its file to download.
func TestImageCarriesItsFullSize(t *testing.T) {
	store, srv := serveTest(t, nil)
	th := testThread()
	th.Replies[0].Attachments = []core.Attachment{{
		Kind: "image", Name: "shot.png", FileID: "F1", DownloadURL: "https://files.slack.com/files-pri/T1-F1/shot.png", OriginalW: 3000, OriginalH: 2000,
		Thumbs: []core.ThumbSpec{{URL: "https://files.slack.com/t720.png", W: 720, H: 480}, {URL: "https://files.slack.com/t1024.png", W: 1024, H: 683}},
	}}
	store.SetThread(th)
	_, page := get(t, srv.URL()+"part/thread")
	if !strings.Contains(page, `data-full="F1-preview-orig" data-file="file-F1"`) {
		t.Errorf("the image lacks its full size and its file:\n%s", page)
	}
	// Its caption is the link that downloads it, as a file chip's name
	// is: d and the More menu's Download reach it.
	if want := `<figcaption><a class="dl" href="file/file-F1" download="shot.png" title="Download">shot.png</a></figcaption>`; !strings.Contains(page, want) {
		t.Errorf("the image's caption is not its download:\n%s", page)
	}
}

// heldThread is a thread whose reply shows a Slack file image and a link
// preview's image from another site, under a load policy in mode.
func heldThread(mode imgpkg.LoadMode) Thread {
	th := testThread()
	th.Images = imgpkg.NewLoadPolicy(mode, nil)
	th.Replies[0].Attachments = []core.Attachment{{Kind: "image", Name: "shot<1>.png", FileID: "F1", Thumbs: []core.ThumbSpec{{URL: "https://files.slack.com/t720.png", W: 720, H: 400}}}}
	th.Replies[0].Blocks = nil
	th.Replies[1].Attachments = []core.Attachment{{Kind: "image", Name: "pixel.png", FileID: "F2", Thumbs: []core.ThumbSpec{{URL: "https://tracker.example/pixel.png", W: 720, H: 400}}}}
	return th
}

// An image slk's image_loading policy holds back is a line naming it and
// its host with a Load button, as slk's terminal shows a placeholder and
// asks on `I`; the page holds no address of it and fetches nothing.
func TestHeldImagesAsk(t *testing.T) {
	images := &fakeImages{remote: map[string][]byte{}, cached: map[string][]byte{}}
	store, srv := serveTest(t, images)
	store.SetThread(heldThread(imgpkg.LoadConfirm))
	_, page := get(t, srv.URL()+"part/thread")
	for _, want := range []string{
		`<div class="held" data-held="ask" data-image="` + ImageKey("https://files.slack.com/t720.png") + `" data-host="files.slack.com">`,
		`<span class="hname">shot&lt;1&gt;.png</span><span class="hmeta">Not loaded · from files.slack.com</span>`,
		`<div class="held" data-held="ask" data-image="` + ImageKey("https://tracker.example/pixel.png") + `" data-host="tracker.example" data-external="1">`,
		`<button type="button" class="held-load">Load</button>`,
	} {
		if !strings.Contains(page, want) {
			t.Errorf("the page lacks %s:\n%s", want, page)
		}
	}
	if strings.Contains(page, "<img") || strings.Contains(page, "t720") || strings.Contains(page, "pixel.png\"") {
		t.Errorf("the page holds a held image:\n%s", page)
	}
	if resp, _ := get(t, srv.URL()+"img/F1-720"); resp.StatusCode != http.StatusNotFound || len(images.fetched) != 0 {
		t.Errorf("a held image was served: %d, fetches %v", resp.StatusCode, images.fetched)
	}
}

// With images off the page says so and offers no Load; under the trusted
// policy Slack's own image loads and only the other site's is held.
func TestHeldImagesOffAndTrusted(t *testing.T) {
	store, srv := serveTest(t, nil)
	store.SetThread(heldThread(imgpkg.LoadOff))
	_, page := get(t, srv.URL()+"part/thread")
	if strings.Count(page, `<div class="held" data-held="off">`) != 2 || !strings.Contains(page, "Images are off in slk (image_loading)") || strings.Contains(page, "held-load") {
		t.Errorf("images off:\n%s", page)
	}
	store.SetThread(heldThread(imgpkg.LoadTrusted))
	_, page = get(t, srv.URL()+"part/thread")
	if !strings.Contains(page, `<img src="img/F1-720"`) || strings.Count(page, `data-held="ask"`) != 1 {
		t.Errorf("trusted:\n%s", page)
	}
}

// A box part names the files slk's box holds, escaped, and how far slk's
// upload of them got.
func TestBoxPartNamesItsFiles(t *testing.T) {
	store, srv := serveTest(t, nil)
	store.SetBox(Box{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", Files: BoxFiles{Files: []BoxFile{{Name: `<a href="x">.png`, Size: 3}, {Name: "b.txt", Size: 0}}}})
	_, page := get(t, srv.URL()+"part/box")
	if !strings.Contains(page, `><i data-name="&lt;a href=&#34;x&#34;&gt;.png" data-size="3"></i><i data-name="b.txt" data-size="0"></i></div>`) {
		t.Errorf("box part:\n%s", page)
	}
	store.SetChannelBox(ChannelBox{TeamID: "T1", ChannelID: "C1", Files: BoxFiles{Files: []BoxFile{{Name: "c.txt", Size: 1}}, Uploading: true, Sent: 0, Of: 1}})
	_, page = get(t, srv.URL()+"part/channel-box")
	if !strings.Contains(page, `><b data-sent="0" data-of="1"></b><i data-name="c.txt" data-size="1"></i></div>`) {
		t.Errorf("channel box part:\n%s", page)
	}
}

// filesThread is the invented thread tools/pagetest/files.mjs reads: a
// file to download, a message with two images, one with two files, and
// a link preview whose image comes from another site, under the trusted
// policy with that site's images held back unless loaded.
func filesThread(loaded bool) Thread {
	img := func(id, name string, w, h int) core.Attachment {
		return core.Attachment{
			Kind: "image", FileID: id, Name: name, OriginalW: w * 2, OriginalH: h * 2,
			DownloadURL: "https://files.slack.com/files-pri/T1-" + id + "/" + name,
			Thumbs:      []core.ThumbSpec{{URL: "https://files.slack.com/files-tmb/T1-" + id + "/720.png", W: w, H: h}},
		}
	}
	csv := func(id, name string, size int64) core.Attachment {
		return core.Attachment{Kind: "file", FileID: id, Name: name, Size: size, URL: "https://tidewater.slack.com/files/U1/" + id, DownloadURL: "https://files.slack.com/files-pri/T1-" + id + "/" + name}
	}
	policy := imgpkg.NewLoadPolicy(imgpkg.LoadTrusted, nil)
	if loaded {
		policy.AllowHosts("tiles.example")
	}
	at := func(h, m int) string {
		return fmt.Sprint(time.Date(2026, 12, 3, h, m, 0, 0, time.UTC).Unix()) + ".000100"
	}
	return Thread{
		TeamID: "T1", ChannelID: "C1", ThreadTS: at(9, 41),
		Parent: core.MessageItem{TS: at(9, 41), UserID: "U1", UserName: "Ines Okafor", Text: "The Dockside kiosks dropped rentals again overnight. Log attached.",
			Attachments: []core.Attachment{csv("F9", "dockside-outage.csv", 18_432)}},
		Replies: []core.MessageItem{
			{TS: at(9, 58), UserID: "U2", UserName: "Rowan Ashby", Text: "Two screens from the Pier 9 kiosk this morning.",
				Attachments: []core.Attachment{img("F1", "pier9-payment.png", 360, 240), img("F2", "pier9-receipt.png", 240, 320)}},
			{TS: at(10, 12), UserID: "U3", UserName: "Mei-Lin Castell", Text: "Totals for both weeks, to compare.",
				Attachments: []core.Attachment{csv("F5", "totals-week-48.csv", 2_048), csv("F6", "totals-week-49.csv", 2_112)}},
			{TS: at(10, 30), UserID: "U4", UserName: "Tomás Varga", Text: "The new map tiles are up.",
				LegacyAttachments: []blocks.LegacyAttachment{{Title: "Harbor Loop map tiles", TitleLink: "https://tiles.example/harbor-loop", Text: "Street labels at three zoom levels.", ImageURL: "https://tiles.example/harbor-loop/preview.png"}}},
		},
		UserNames:    map[string]string{"U1": "Ines Okafor"},
		ChannelNames: map[string]string{"C1": "kiosk-app"},
		Now:          time.Date(2026, 12, 3, 15, 0, 0, 0, time.UTC),
		Images:       policy,
	}
}

// TestFilesFixtures writes the thread part files.mjs reads, as
// internal/gui renders it from the invented content above:
//
//	tools/go.sh test ./internal/gui -run TestFilesFixtures -args -write-fixtures
func TestFilesFixtures(t *testing.T) {
	if !*writeFixtures {
		t.Skip("writes fixtures only with -write-fixtures")
	}
	dir := filepath.Join("..", "..", "tools", "pagetest", "fixture", "files")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	held, _ := renderThread(filesThread(false))
	loaded, _ := renderThread(filesThread(true))
	for name, html := range map[string]string{"thread.html": held, "thread-loaded.html": loaded} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(html), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}
