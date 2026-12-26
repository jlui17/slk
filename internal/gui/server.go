package gui

import (
	"bytes"
	"context"
	"crypto/rand"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"html/template"
	"image"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"time"

	imgpkg "github.com/gammons/slk/internal/image"
	"github.com/gammons/slk/internal/settings"
)

//go:embed assets
var assets embed.FS

// ImageSource fetches Slack images with the user's credentials, which
// never leave it: the page gets only the bytes. *image.Fetcher is one.
type ImageSource interface {
	Fetch(ctx context.Context, req imgpkg.FetchRequest) (imgpkg.FetchResult, error)
	Bytes(key string) ([]byte, error)
}

// AddrEnv names the variable that holds the address, host:port, the
// browser reaches slk's thread page at when the browser is outside slk's
// container: on the Mac, tools/host-bridge.py relays localhost:<port>
// there to the same port here (docs/fork.md, "The URL host").
const AddrEnv = "SLK_THREAD_PAGE_ADDR"

// keepAlive is how often an idle event stream sends a comment, so nothing
// between the page and slk drops it as dead.
const keepAlive = 25 * time.Second

// redial is how long the browser waits before it dials a dropped event
// stream again, where its own time is about 3 s: after a restart the page
// is back a quarter second after slk answers. While slk is down the page
// dials this often (docs/fork.md, "The address is a secret").
const redial = 250 * time.Millisecond

// feedWait is how long a page that joins waits for the feeder before it
// is told the versions anyway (events). A var for tests.
var feedWait = time.Second

// Server serves a Store's page over HTTP and takes the page's actions.
// Every path sits under a random token, since the page shows Slack
// messages and can post as the user.
type Server struct {
	store  *Store
	images ImageSource
	token  string
	public string // host:port in the page's URL; the Host and Origin a write must carry
	// app is slk gui's own host:port (apphost.go), where the page is
	// served at / to a browser with the cookie; "" in a pane's slk.
	app     string
	appMux  *http.ServeMux
	addr    *net.TCPAddr // where it listens
	srv     *http.Server
	actions chan Action // see Actions
	files   fileSlot    // a message's files, for download (files.go)
	// uploading counts the uploads being read (files.go), at most
	// maxUploads.
	uploading atomic.Int32
	indexPage atomic.Pointer[[]byte]            // the frame, as SetMoves last made it
	resolver  atomic.Pointer[settings.Resolver] // what each setting is now (settings.go)
}

// Serve starts serving store under a new random token: a slk with a
// terminal serves its page while it runs. With AddrEnv unset the browser
// is on this machine, so the server listens on a free port of 127.0.0.1
// only and names it localhost, the one name Chrome counts as a secure
// context (127.0.0.1 is one too, but the Mac's browser policy allows
// WebAssembly at localhost only). With AddrEnv set the browser sits
// outside slk's container, behind a relay to the address's port, so the
// server listens on that port on every interface. With images nil, no
// image loads.
func Serve(store *Store, images ImageSource) (*Server, error) {
	return ServeAt(store, images, rand.Text(), 0, "")
}

// ServeAt is Serve under token, and with AddrEnv unset at port (0: a free
// one) of both loopback addresses: `slk gui` keeps both across restarts.
// With appHost (AppHostFor), the page is also served at that host name's
// / to a browser that came in through its token URL (apphost.go).
func ServeAt(store *Store, images ImageSource, token string, port int, appHost string) (*Server, error) {
	public := os.Getenv(AddrEnv)
	var lns []net.Listener
	if public != "" {
		_, port, err := net.SplitHostPort(public)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", AddrEnv, err)
		}
		ln, err := net.Listen("tcp", net.JoinHostPort("0.0.0.0", port))
		if err != nil {
			return nil, err
		}
		lns = []net.Listener{ln}
	} else {
		var err error
		if lns, err = loopbackListeners(port); err != nil {
			return nil, err
		}
	}
	addr := lns[0].Addr().(*net.TCPAddr)
	if public == "" {
		public = net.JoinHostPort("localhost", strconv.Itoa(addr.Port))
	}
	s := &Server{store: store, images: images, token: token, public: public, addr: addr, actions: make(chan Action, actionQueue)}
	if appHost != "" {
		s.app = net.JoinHostPort(appHost, strconv.Itoa(addr.Port)) // behind the relay, its port
	}
	s.SetMoves(nil)
	s.srv = &http.Server{Handler: s.handler(), ReadHeaderTimeout: 10 * time.Second}
	go pageBuild() // build.go: read the program now, while its file is this build's
	for _, ln := range lns {
		go func() { _ = s.srv.Serve(ln) }()
	}
	return s, nil
}

// loopbackListeners listens at port (0: one free on both) of 127.0.0.1
// and ::1, so a browser that tries localhost's IPv6 address first meets
// this server and no other process listening there, as the bridge's
// relay does (tools/host-bridge.py, page_listeners). Either address
// taken is an error. A machine with no IPv6 loopback gets 127.0.0.1
// alone: there is no ::1 for another process to take either.
func loopbackListeners(port int) ([]net.Listener, error) {
	for tries := 0; ; tries++ {
		v4, err := net.Listen("tcp4", net.JoinHostPort("127.0.0.1", strconv.Itoa(port)))
		if err != nil {
			return nil, err
		}
		at := strconv.Itoa(v4.Addr().(*net.TCPAddr).Port)
		v6, err := net.Listen("tcp6", net.JoinHostPort("::1", at))
		switch {
		case err == nil:
			return []net.Listener{v4, v6}, nil
		case noIPv6Loopback(err):
			return []net.Listener{v4}, nil
		}
		v4.Close()
		if port != 0 || !errors.Is(err, syscall.EADDRINUSE) || tries == 20 {
			return nil, err
		}
	}
}

// noIPv6Loopback says err is a machine's having no ::1, not ::1 taken.
func noIPv6Loopback(err error) bool {
	return errors.Is(err, syscall.EADDRNOTAVAIL) || errors.Is(err, syscall.EAFNOSUPPORT) || errors.Is(err, syscall.EPROTONOSUPPORT)
}

// URL is the page's address as the browser reaches it: the way in, at the
// app's own host when it has one.
func (s *Server) URL() string {
	return "http://" + s.Address() + "/" + s.token + "/"
}

// Address is the page's host:port as the browser reaches it, with no
// token: what slk may say and log.
func (s *Server) Address() string {
	if s.app != "" {
		return s.app
	}
	return s.public
}

// Close stops the server and ends every open event stream.
func (s *Server) Close() error { return s.srv.Close() }

func (s *Server) handler() http.Handler {
	mux := s.routes("/" + s.token + "/")
	s.appMux = s.routes("/")
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		// The page loads nothing from anywhere else and runs no script
		// but its own, whatever a message holds, and no other page frames
		// it or loads what it serves. A data: image (a theme's
		// decoration, pagethemes.go) makes no request.
		h.Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Cross-Origin-Resource-Policy", "same-origin")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Cache-Control", "no-store")
		// Every request, a read too, names this server as the page's URL
		// does: behind the token, this keeps out a page that rebinds its
		// own name to this machine (refuseWrite says the same of writes).
		switch {
		case r.Host == s.public:
			mux.ServeHTTP(w, r)
		case s.isApp(r.Host):
			s.serveApp(w, r)
		default:
			http.Error(w, "Wrong host.", http.StatusForbidden)
		}
	})
}

// routes is the page's routes under base: the token's path, or / at the
// app's own host.
func (s *Server) routes(base string) *http.ServeMux {
	mux := http.NewServeMux()
	mux.HandleFunc("GET "+base+"{$}", s.index)
	for _, name := range slices.Concat(styles, scripts, icons) {
		mux.HandleFunc("GET "+base+name, s.asset)
	}
	mux.HandleFunc("GET "+base+"first-paint.css", s.firstPaint) // firstpaint.go
	mux.HandleFunc("GET "+base+"part/{name}", s.part)
	mux.HandleFunc("GET "+base+"events", s.events)
	mux.HandleFunc("GET "+base+"commits", s.commits) // commits.go
	mux.HandleFunc("GET "+base+"img/{id}", s.image)
	mux.HandleFunc("GET "+base+"emoji", s.emojiSearch)
	mux.HandleFunc("GET "+base+"jump", s.jumpSearch)
	mux.HandleFunc("POST "+base+"jump", s.jumpSearch)
	mux.HandleFunc("POST "+base+"search", s.searchMessages)
	mux.HandleFunc("GET "+base+"complete", s.completeSearch)
	mux.HandleFunc("GET "+base+"emoji-names", emojiNames) // emojinames.go
	mux.HandleFunc("GET "+base+"forward", s.forwardSearch)
	mux.HandleFunc("GET "+base+"people", s.peopleSearch)    // people.go
	mux.HandleFunc("GET "+base+"list-filter", s.listFilter) // listfilter.go
	mux.HandleFunc("GET "+base+"themes", s.themes)          // pagethemes.go
	mux.HandleFunc("GET "+base+"settings", s.settingsRoute) // settings.go
	mux.HandleFunc("POST "+base+"action", s.action)
	s.handleFiles(mux, base)
	mux.HandleFunc("GET "+base+"saved/{id}", s.serveSaved) // commands.go
	return mux
}

// The page's own stylesheets and scripts: every .css and .js file in
// assets, page.css and page.js first and the rest by name, so a feature
// adds its own file and no line to a shared one.
var styles, scripts = assetsEnding(".css", "page.css"), assetsEnding(".js", "page.js")

// icons are the page's own pictures (mark.go): every .svg file in assets.
var icons = assetsEnding(".svg", "")

func assetsEnding(ext, first string) []string {
	names, _ := fs.Glob(assets, "assets/*"+ext)
	parts, _ := fs.Glob(assets, "assets/*/*"+ext)
	for _, p := range parts {
		names = append(names, path.Dir(p)+ext)
	}
	for i, n := range names {
		names[i] = path.Base(n)
	}
	slices.Sort(names)
	names = slices.Compact(names)
	slices.SortFunc(names, func(a, b string) int {
		switch {
		case a == first:
			return -1
		case b == first:
			return 1
		}
		return strings.Compare(a, b)
	})
	return names
}

// assetText is an asset as the page gets it: its file, or, for one kept as
// a folder of parts (assets/page is page.js), the parts joined in name
// order with nothing between them.
func assetText(name string) ([]byte, error) {
	ext := path.Ext(name)
	parts, _ := fs.Glob(assets, "assets/"+strings.TrimSuffix(name, ext)+"/*"+ext)
	if len(parts) == 0 {
		return assets.ReadFile("assets/" + name)
	}
	var text []byte
	for _, p := range parts {
		b, err := assets.ReadFile(p)
		if err != nil {
			return nil, err
		}
		text = append(text, b...)
	}
	return text, nil
}

var indexTemplate = template.Must(template.ParseFS(assets, "assets/index.html"))

// indexPage is the page's frame, telling it the actions it may post with
// no act of the reader's and those that may move slk's place.
func indexPage(moves []string) []byte {
	var b bytes.Buffer
	if err := indexTemplate.Execute(&b, map[string][]string{"Styles": styles, "Scripts": scripts, "PostedAlone": PostedAloneTypes(), "Moves": moves, "Build": {pageBuild()}}); err != nil {
		panic(err)
	}
	return b.Bytes()
}

// SetMoves tells the page the types of the actions that may move slk's
// place; slk calls it once, as it starts the server.
func (s *Server) SetMoves(types []string) {
	page := indexPage(types)
	s.indexPage.Store(&page)
}

func (s *Server) index(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	s.carryCookiesOver(w, r)                                         // settings.go
	_, _ = w.Write(s.firstView(s.withSettings(*s.indexPage.Load()))) // firstview.go, settings.go
}

// asset serves one of the page's stylesheets, scripts or icons.
func (s *Server) asset(w http.ResponseWriter, r *http.Request) {
	name := path.Base(r.URL.Path)
	contentType := map[string]string{".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml"}[path.Ext(name)]
	body, err := assetText(name)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", contentType)
	_, _ = w.Write(body)
}

// part serves one part of the page as the store holds it.
func (s *Server) part(w http.ResponseWriter, r *http.Request) {
	html, version, ok := s.store.Part(r.PathValue("name"))
	if !ok {
		http.NotFound(w, r)
		return
	}
	// The part's own version, and every part's version once it was read:
	// parts the page fetched at once can be rendered on either side of a
	// change, and these let the page skip one older than another it holds.
	versions, _ := json.Marshal(s.store.Versions())
	w.Header().Set("X-Part-Version", strconv.FormatUint(version, 10))
	w.Header().Set("X-Versions", string(versions))
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, _ = w.Write([]byte(html))
}

// events tells the page every part's version now and at every change, as
// one JSON object of part name to version; the page fetches the parts
// whose version it has not seen. Each commit event names the last
// commit's version and the slk that counts it (its process): the page
// asks when either is not what it holds, as the same number of another
// slk is another commit. Its first line sets the browser's redial time
// (redial).
func (s *Server) events(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	s.store.join()
	defer s.store.leave()
	// A page that joins after the last one left (a reload, a reconnect)
	// would read the parts leave emptied, and lose its selection and
	// place, so its first versions wait for the feeder to fill them; a
	// slk too busy to feed gets feedWait.
	select {
	case <-s.store.fedCh():
	case <-time.After(feedWait):
	case <-r.Context().Done():
		return
	}
	changed := s.store.Changed()
	send := func() {
		versions, _ := json.Marshal(s.store.Versions())
		fmt.Fprintf(w, "data: %s\n\n", versions)
		fmt.Fprintf(w, "event: commit\ndata: {\"version\":%d,\"process\":%q,\"build\":%q}\n\n", s.store.Version(), process, pageBuild()) // commits.go, build.go
	}
	fmt.Fprintf(w, "retry: %d\n\n", redial.Milliseconds())
	send()
	flusher.Flush()
	tick := time.NewTicker(keepAlive)
	defer tick.Stop()
	for {
		select {
		case <-changed:
			changed = s.store.Changed()
			send()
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
	if !ok || s.images == nil || ref.File != "" {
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
