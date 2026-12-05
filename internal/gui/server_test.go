package gui

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"image"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	imgpkg "github.com/gammons/slk/internal/image"
)

var pngBytes = []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR")

// fakeImages stands in for the image fetcher: remote is what Slack's file
// host answers by URL, cached what the fetcher has on disk by key.
// downloads counts the fetches that went to remote.
type fakeImages struct {
	mu        sync.Mutex
	remote    map[string][]byte
	cached    map[string][]byte
	fetched   []imgpkg.FetchRequest
	downloads int
}

func (f *fakeImages) Fetch(_ context.Context, req imgpkg.FetchRequest) (imgpkg.FetchResult, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.fetched = append(f.fetched, req)
	if _, ok := f.cached[req.Key]; ok {
		return imgpkg.FetchResult{}, nil
	}
	f.downloads++
	body, ok := f.remote[req.URL]
	if !ok {
		return imgpkg.FetchResult{}, errors.New("404")
	}
	f.cached[req.Key] = body
	return imgpkg.FetchResult{}, nil
}

func (f *fakeImages) Bytes(key string) ([]byte, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	body, ok := f.cached[key]
	if !ok {
		return nil, errors.New("not cached")
	}
	return body, nil
}

func serveTest(t *testing.T, images ImageSource) (*Store, *Server) {
	t.Helper()
	t.Setenv(HostEnv, "")
	store := NewStore()
	store.join() // a page reads it, so Set keeps what it renders
	srv, err := Serve(store, images)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { srv.Close() })
	return store, srv
}

func get(t *testing.T, url string) (*http.Response, string) {
	t.Helper()
	resp, err := http.Get(url)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	return resp, string(body)
}

func TestServerNeedsTheToken(t *testing.T) {
	store, srv := serveTest(t, nil)
	store.Set(testThread())
	page := srv.URL()
	if !strings.HasPrefix(page, "http://127.0.0.1:") {
		t.Fatalf("URL %s, want 127.0.0.1 with %s unset", page, HostEnv)
	}
	u, _ := url.Parse(page)
	root, token := "http://"+u.Host+"/", strings.Trim(u.Path, "/")
	for _, path := range []string{"", "thread", "events", "wrongtoken/thread", "wrongtoken/", token[:len(token)-1] + "x/thread", strings.ToLower(token) + "/thread"} {
		resp, body := get(t, root+path)
		if resp.StatusCode != http.StatusNotFound || strings.Contains(body, "the total is wrong") {
			t.Errorf("GET /%s: %d %q, want 404 and no thread", path, resp.StatusCode, body)
		}
	}
	resp, body := get(t, page)
	if resp.StatusCode != http.StatusOK || !strings.Contains(body, `<script src="page.js"`) {
		t.Errorf("GET page: %d %q", resp.StatusCode, body)
	}
	if csp := resp.Header.Get("Content-Security-Policy"); !strings.Contains(csp, "script-src 'self'") || !strings.Contains(csp, "default-src 'none'") {
		t.Errorf("CSP %q", csp)
	}
	if rp := resp.Header.Get("Referrer-Policy"); rp != "no-referrer" {
		t.Errorf("Referrer-Policy %q: a link would send the token to its site", rp)
	}
}

func TestServerRendersTheThread(t *testing.T) {
	store, srv := serveTest(t, nil)
	_, body := get(t, srv.URL()+"thread")
	if body != "" {
		t.Errorf("empty store: %q", body)
	}
	store.Set(testThread())
	resp, body := get(t, srv.URL()+"thread")
	if ct := resp.Header.Get("Content-Type"); ct != "text/html; charset=utf-8" {
		t.Errorf("Content-Type %q", ct)
	}
	for _, want := range []string{`<span class="chan">#checkout-web</span>`, `id="m-1.0"`, "the total is wrong", "fixed", "2 replies"} {
		if !strings.Contains(body, want) {
			t.Errorf("thread lacks %q:\n%s", want, body)
		}
	}
}

// The event stream says the version at once and again at each change.
func TestServerEventsFollowTheStore(t *testing.T) {
	store, srv := serveTest(t, nil)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, srv.URL()+"events", nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	lines := bufio.NewReader(resp.Body)
	next := func() string {
		for {
			line, err := lines.ReadString('\n')
			if err != nil {
				t.Fatalf("event stream: %v", err)
			}
			if strings.HasPrefix(line, "data: ") {
				return strings.TrimSpace(line)
			}
		}
	}
	if got := next(); got != "data: 0" {
		t.Errorf("first event %q, want data: 0", got)
	}
	store.Set(testThread())
	if got := next(); got != "data: 1" {
		t.Errorf("after a change %q, want data: 1", got)
	}
}

// The image path serves only the images the current page shows, as bytes:
// the page never holds Slack's file URLs, and the fetcher's credentials
// never reach the browser.
func TestServerImages(t *testing.T) {
	images := &fakeImages{
		remote: map[string][]byte{
			"https://files.slack.com/t720.png":  pngBytes,
			"https://files.slack.com/login.png": []byte("<html>sign in</html>"),
		},
		cached: map[string][]byte{},
	}
	store, srv := serveTest(t, images)
	th := testThread()
	th.Replies[0].Attachments = []core.Attachment{
		{Kind: "image", Name: "shot.png", FileID: "F1", Thumbs: []core.ThumbSpec{{URL: "https://files.slack.com/t720.png", W: 720, H: 400}}},
		{Kind: "image", Name: "login.png", FileID: "F2", Thumbs: []core.ThumbSpec{{URL: "https://files.slack.com/login.png", W: 720, H: 400}}},
	}
	store.Set(th)

	_, page := get(t, srv.URL()+"thread")
	if strings.Contains(page, "files.slack.com") {
		t.Errorf("the page holds a Slack file URL:\n%s", page)
	}
	resp, body := get(t, srv.URL()+"img/F1-720")
	if resp.StatusCode != http.StatusOK || body != string(pngBytes) || resp.Header.Get("Content-Type") != "image/png" {
		t.Errorf("F1-720: %d %q %q", resp.StatusCode, resp.Header.Get("Content-Type"), body)
	}
	for _, h := range []string{"Authorization", "Set-Cookie", "Cookie"} {
		if v := resp.Header.Get(h); v != "" {
			t.Errorf("image response carries %s: %q", h, v)
		}
	}
	if images.downloads != 1 || !images.fetched[0].Gated || images.fetched[0].Key != "F1-720" {
		t.Errorf("fetches %+v, want one gated fetch of F1-720", images.fetched)
	}
	// A second load comes from the fetcher's cache.
	get(t, srv.URL()+"img/F1-720")
	if images.downloads != 1 {
		t.Errorf("second load downloaded again: %+v", images.fetched)
	}

	// Slack's sign-in page is not an image and is not served as one.
	if resp, _ := get(t, srv.URL()+"img/F2-720"); resp.StatusCode != http.StatusNotFound {
		t.Errorf("non-image bytes: %d, want 404", resp.StatusCode)
	}
	// An id the page does not show reaches no fetch: the path is not a
	// proxy to anything the fetcher can reach.
	before := len(images.fetched)
	if resp, _ := get(t, srv.URL()+"img/F9-720"); resp.StatusCode != http.StatusNotFound || len(images.fetched) != before {
		t.Errorf("unknown id: %d, fetches %d -> %d", resp.StatusCode, before, len(images.fetched))
	}
	// Once the image leaves the page, its id serves nothing.
	store.Set(testThread())
	if resp, _ := get(t, srv.URL()+"img/F1-720"); resp.StatusCode != http.StatusNotFound {
		t.Errorf("image no longer on the page: %d, want 404", resp.StatusCode)
	}
}

// With no host set the page is for a browser on this machine, and the
// server listens on loopback only; a container's host name opens it to
// the browser outside.
func TestServerAddressFollowsTheHostEnv(t *testing.T) {
	_, local := serveTest(t, nil)
	if ip := local.addr.IP.String(); ip != "127.0.0.1" || !strings.HasPrefix(local.URL(), "http://127.0.0.1:") {
		t.Errorf("no host: listens on %s, URL %s; want 127.0.0.1 for both", ip, local.URL())
	}

	t.Setenv(HostEnv, "slk-agent-backend.orb.local")
	container, err := Serve(NewStore(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer container.Close()
	if ip := container.addr.IP; !ip.IsUnspecified() || !strings.HasPrefix(container.URL(), "http://slk-agent-backend.orb.local:") || !strings.HasSuffix(container.URL(), "/") {
		t.Errorf("container host: listens on %s, URL %s; want every interface and the host name", ip, container.URL())
	}
}

// tinyPNG is a whole 1x1 PNG, which the real fetcher decodes.
var tinyPNG = func() []byte {
	var b bytes.Buffer
	_ = png.Encode(&b, image.NewRGBA(image.Rect(0, 0, 1, 1)))
	return b.Bytes()
}()

func pageWithImage(t *testing.T, store *Store, url string) {
	t.Helper()
	th := testThread()
	th.Replies[0].Attachments = []core.Attachment{{Kind: "image", Name: "shot.png", FileID: "F1", Thumbs: []core.ThumbSpec{{URL: url, W: 720, H: 400}}}}
	store.Set(th)
}

// With image_loading off, the page refuses a gated image as the panes
// do, even one already on disk from before the policy.
func TestServerImagesFollowTheLoadPolicy(t *testing.T) {
	cache, err := imgpkg.NewCache(t.TempDir(), 10)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := cache.Put("F1-720", "png", tinyPNG); err != nil {
		t.Fatal(err)
	}
	fetcher := imgpkg.NewFetcher(cache, nil)
	store, srv := serveTest(t, fetcher)
	pageWithImage(t, store, "https://files.slack.com/t720.png")

	if resp, _ := get(t, srv.URL()+"img/F1-720"); resp.StatusCode != http.StatusOK {
		t.Fatalf("image_loading unset: %d, want 200", resp.StatusCode)
	}
	fetcher.SetLoadPolicy(imgpkg.NewLoadPolicy(imgpkg.LoadOff, nil))
	if resp, body := get(t, srv.URL()+"img/F1-720"); resp.StatusCode != http.StatusNotFound {
		t.Errorf("image_loading off: %d with %d bytes, want 404", resp.StatusCode, len(body))
	}
}

// A page that gives up on an image (a swap drops its <img>, the pane
// closes) does not fail the terminal pane's fetch of the same thumbnail,
// which the fetcher joins to the page's.
func TestServerImageFetchOutlivesThePageRequest(t *testing.T) {
	slack := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-time.After(500 * time.Millisecond):
		case <-r.Context().Done():
			return
		}
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write(tinyPNG)
	}))
	defer slack.Close()
	cache, err := imgpkg.NewCache(t.TempDir(), 10)
	if err != nil {
		t.Fatal(err)
	}
	fetcher := imgpkg.NewFetcher(cache, nil)
	store, srv := serveTest(t, fetcher)
	pageWithImage(t, store, slack.URL+"/t720.png")

	pageAsked := make(chan struct{})
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
		defer cancel()
		req, _ := http.NewRequestWithContext(ctx, http.MethodGet, srv.URL()+"img/F1-720", nil)
		close(pageAsked)
		if resp, err := http.DefaultClient.Do(req); err == nil {
			resp.Body.Close()
		}
	}()
	<-pageAsked
	time.Sleep(30 * time.Millisecond)
	if _, err := fetcher.Fetch(context.Background(), imgpkg.FetchRequest{Key: "F1-720", URL: slack.URL + "/t720.png", Target: image.Pt(100, 100), Gated: true}); err != nil {
		t.Errorf("the pane's fetch, joined to the page's: %v", err)
	}
}
