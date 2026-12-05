package gui

import (
	"context"
	"crypto/rand"
	"embed"
	"fmt"
	"image"
	"net"
	"net/http"
	"os"
	"strings"
	"time"

	imgpkg "github.com/gammons/slk/internal/image"
)

//go:embed assets
var assets embed.FS

// ImageSource fetches Slack images with the user's credentials, which
// never leave it: the page gets only the bytes. *image.Fetcher is one.
type ImageSource interface {
	Fetch(ctx context.Context, req imgpkg.FetchRequest) (imgpkg.FetchResult, error)
	Bytes(key string) ([]byte, error)
}

// HostEnv names the variable that holds the host the browser reaches
// slk's thread page at, when that is not 127.0.0.1: tools/run-docker.sh
// sets it to the container's name on the Mac.
const HostEnv = "SLK_THREAD_PAGE_HOST"

// keepAlive is how often an idle event stream sends a comment, so nothing
// between the page and slk drops it as dead.
const keepAlive = 25 * time.Second

// Server serves a Store's page over HTTP. Every path sits under a random
// token, since the page shows Slack messages.
type Server struct {
	store  *Store
	images ImageSource
	token  string
	host   string // the host in the page's URL
	addr   *net.TCPAddr
	srv    *http.Server
}

// Serve starts serving store on a free port. With HostEnv unset the
// browser is on this machine, so the server listens on 127.0.0.1 only;
// with it set the browser sits outside slk's container, so it listens
// on every interface. With images nil, no image loads.
func Serve(store *Store, images ImageSource) (*Server, error) {
	host, listen := os.Getenv(HostEnv), "0.0.0.0:0"
	if host == "" {
		host, listen = "127.0.0.1", "127.0.0.1:0"
	}
	ln, err := net.Listen("tcp", listen)
	if err != nil {
		return nil, err
	}
	s := &Server{store: store, images: images, token: rand.Text(), host: host, addr: ln.Addr().(*net.TCPAddr)}
	s.srv = &http.Server{Handler: s.handler(), ReadHeaderTimeout: 10 * time.Second}
	go func() { _ = s.srv.Serve(ln) }()
	return s, nil
}

// URL is the page's address as the browser reaches it.
func (s *Server) URL() string {
	return fmt.Sprintf("http://%s/%s/", net.JoinHostPort(s.host, fmt.Sprint(s.addr.Port)), s.token)
}

// Close stops the server and ends every open event stream.
func (s *Server) Close() error { return s.srv.Close() }

func (s *Server) handler() http.Handler {
	mux := http.NewServeMux()
	base := "/" + s.token + "/"
	mux.HandleFunc("GET "+base+"{$}", s.asset("assets/index.html", "text/html; charset=utf-8"))
	mux.HandleFunc("GET "+base+"page.css", s.asset("assets/page.css", "text/css; charset=utf-8"))
	mux.HandleFunc("GET "+base+"page.js", s.asset("assets/page.js", "text/javascript; charset=utf-8"))
	mux.HandleFunc("GET "+base+"thread", s.thread)
	mux.HandleFunc("GET "+base+"events", s.events)
	mux.HandleFunc("GET "+base+"img/{id}", s.image)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		// The page loads nothing from anywhere else and runs no script
		// but its own, whatever a message holds.
		h.Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Cache-Control", "no-store")
		mux.ServeHTTP(w, r)
	})
}

func (s *Server) asset(name, contentType string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		body, err := assets.ReadFile(name)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", contentType)
		_, _ = w.Write(body)
	}
}

func (s *Server) thread(w http.ResponseWriter, r *http.Request) {
	html, _ := s.store.Page()
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, _ = w.Write([]byte(html))
}

// events tells the page the page's version now and at every change.
func (s *Server) events(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	s.store.join()
	defer s.store.leave()
	changed := s.store.Changed()
	_, version := s.store.Page()
	fmt.Fprintf(w, "data: %d\n\n", version)
	flusher.Flush()
	tick := time.NewTicker(keepAlive)
	defer tick.Stop()
	for {
		select {
		case <-changed:
			changed = s.store.Changed()
			_, version = s.store.Page()
			fmt.Fprintf(w, "data: %d\n\n", version)
		case <-tick.C:
			fmt.Fprint(w, ": keep-alive\n\n")
		case <-r.Context().Done():
			return
		}
		flusher.Flush()
	}
}

// image serves the bytes of an image the current page shows, and nothing
// else: an id the page does not hold is not found.
func (s *Server) image(w http.ResponseWriter, r *http.Request) {
	ref, ok := s.store.image(r.PathValue("id"))
	if !ok || s.images == nil {
		http.NotFound(w, r)
		return
	}
	// Fetch first, even for an image on disk: it is where image_loading
	// refuses a gated image, and a disk hit makes no request. FitWithin
	// keeps the fetcher from memoizing a decoded copy for the terminal
	// panes, which never ask for this one. The fetch outlives the page's
	// request: the fetcher shares one fetch of a key among its callers,
	// so a page dropping its <img> must not cancel a pane's fetch of the
	// same thumbnail.
	_, err := s.images.Fetch(context.WithoutCancel(r.Context()), imgpkg.FetchRequest{Key: ref.Key, URL: ref.URL, FitWithin: image.Pt(4096, 4096), Gated: ref.Gated})
	var body []byte
	if err == nil {
		body, err = s.images.Bytes(ref.Key)
	}
	contentType := http.DetectContentType(body)
	if err != nil || !strings.HasPrefix(contentType, "image/") {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", "private, max-age=86400")
	_, _ = w.Write(body)
}
