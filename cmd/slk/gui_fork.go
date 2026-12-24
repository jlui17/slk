package main

import (
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/config"
	"github.com/gammons/slk/internal/filelock"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui"
	"github.com/gammons/slk/internal/ui/messages"
)

// slk gui: slk with no terminal, serving the thread page at an address
// that stays the same across restarts (docs/fork.md, "slk gui: the page
// with no terminal"). Its files, in slk's data dir:
//
//	gui-token    the page's token, mode 0600, made once and kept
//	gui-address  host:port the page is served at, while slk gui runs
//	gui.lock     held while slk gui runs: one at a time
//
// The token is in no log line, no error, no message and no command line
// slk builds: a page URL is opened through the launch's spool, a file.

const (
	guiTokenFile   = "gui-token"
	guiAddressFile = "gui-address"
	guiLockFile    = "gui.lock"
)

// guiPaneStateKey is the key slk gui's saved place (workspace,
// conversation, open thread) is kept under, as a pane's is under its
// herdr pane id (paneStateKey): slk gui comes back where it was after a
// restart. The key is its own, whatever pane started it, so no terminal
// slk reads or moves it, and one slk gui runs per data dir (gui.lock),
// so one writer has it.
const guiPaneStateKey = "gui"

// entryMayMark says whether the fetch of a conversation, which brought
// items, may mark it read as it is entered: it brought something, and
// the entry is not one slk gui made by itself with no page asking for it
// (ui.App.EntryMarkAllowed), which no one has seen.
func entryMayMark(app *ui.App, channelID string, items []messages.MessageItem) bool {
	return len(items) > 0 && app.EntryMarkAllowed(channelID)
}

// guiTokenLen is the length of rand.Text's 128 random bits.
var guiTokenLen = len(rand.Text())

// guiSettings is what `slk gui` hands run(): set only in slk gui.
type guiSettings struct {
	token string
	port  int
	host  string // the app's own host name (gui.AppHostFor)
	open  bool
	app   *ui.App
	// t3slack is the socket a shell's commands come in by
	// (t3slack_socket_fork.go), nil when slk gui could not listen.
	t3slack io.Closer
}

var guiMode *guiSettings

var errGUINoWorkspace = errors.New("slk gui: no workspace is set up; add one with slk --add-workspace, then start slk gui again")

func guiUsage(w io.Writer) {
	fmt.Fprint(w, `Usage: slk gui [--no-open]   serve T3Slack, slk's web page, with no terminal
       slk gui --new-token   give T3Slack a new address; the old one stops working
       slk gui t3slack ...   act on the running T3Slack from a shell (slk gui t3slack --help)

T3Slack is at http://t3slack.localhost:<port>/ ([gui] port in config.toml,
7740 by default) once the browser came in through its way in,
http://t3slack.localhost:<port>/<token>/, with a token slk keeps in its
data dir. w in any slk opens the way in, and so does slk gui as it starts
(unless --no-open).
`)
}

// guiMain runs `slk gui` and returns its exit code.
func guiMain(args []string) int {
	if len(args) > 0 && args[0] == gui.CLIName {
		return t3slack{socket: t3slackSocketPath(), out: os.Stdout, err: os.Stderr}.main(args[1:])
	}
	open := true
	newToken := false
	for _, a := range args {
		switch a {
		case "--no-open":
			open = false
		case "--new-token":
			newToken = true
		case "-h", "--help", "help":
			guiUsage(os.Stdout)
			return 0
		default:
			fmt.Fprintf(os.Stderr, "slk gui: unknown argument %q\n", a)
			guiUsage(os.Stderr)
			return 2
		}
	}
	dataDir := xdgData()
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		fmt.Fprintf(os.Stderr, "slk gui: %v\n", err)
		return 1
	}
	lock := filelock.New(filepath.Join(dataDir, guiLockFile))
	held, err := tryGUILock(lock)
	if err != nil {
		fmt.Fprintf(os.Stderr, "slk gui: %v\n", err)
		return 1
	}
	if !held {
		fmt.Fprintln(os.Stderr, guiRunningMessage(dataDir, newToken))
		return 1
	}
	defer lock.Unlock()
	if newToken {
		if _, err := writeGUIToken(dataDir); err != nil {
			fmt.Fprintf(os.Stderr, "slk gui: %v\n", err)
			return 1
		}
		fmt.Println("slk gui has a new address. The old one no longer opens T3Slack; open the new one with w in any slk, or start slk gui.")
		return 0
	}

	token, err := guiToken(dataDir)
	if err != nil {
		fmt.Fprintf(os.Stderr, "slk gui: %v\n", err)
		return 1
	}
	cfg, err := config.Load(filepath.Join(xdgConfig(), "config.toml"))
	if err != nil {
		fmt.Fprintf(os.Stderr, "slk gui: loading config: %v\n", err)
		return 1
	}
	port := cfg.GUI.ListenPort()
	host := gui.AppHostFor(os.Getenv("SLK_ROLE"))
	address := guiAddress(host, port)
	addressPath := filepath.Join(dataDir, guiAddressFile)
	if err := writeFileAtomic(addressPath, []byte(address+"\n")); err != nil {
		fmt.Fprintf(os.Stderr, "slk gui: %v\n", err)
		return 1
	}
	defer os.Remove(addressPath)

	stdinFromNull()
	guiMode = &guiSettings{token: token, port: port, host: host, open: open}
	fmt.Printf("slk gui: T3Slack is at http://%s/ (open it with w in any slk). Ctrl+C stops it.\n", address)
	err = run(nil)
	if guiMode.t3slack != nil {
		guiMode.t3slack.Close()
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	if guiMode.app != nil {
		if err := guiMode.app.GUIError(); err != nil {
			fmt.Fprintf(os.Stderr, "slk gui: T3Slack could not start at %s: %v\n", address, guiSafeError(err, token))
			return 1
		}
	}
	return 0
}

// tryGUILock takes slk gui's lock, trying again for a moment: a pane's `w`
// holds it for an instant to see whether slk gui runs (guiPeer.Running).
func tryGUILock(lock *filelock.Lock) (bool, error) {
	for try := 0; ; try++ {
		held, err := lock.TryLock()
		if held || err != nil || try == 10 {
			return held, err
		}
		time.Sleep(20 * time.Millisecond)
	}
}

// guiSafeError is err's text with the token taken out, should any layer
// below have put it in.
func guiSafeError(err error, token string) string {
	return strings.ReplaceAll(err.Error(), token, "<token>")
}

// guiRunningMessage is what a second slk gui says: where the running one
// is, never its token.
func guiRunningMessage(dataDir string, newToken bool) string {
	if newToken {
		return "slk gui is running. Stop it first, then run slk gui --new-token again: a running app keeps the address it started with."
	}
	where := "its address"
	if b, err := os.ReadFile(filepath.Join(dataDir, guiAddressFile)); err == nil {
		if a := strings.TrimSpace(string(b)); a != "" {
			where = "http://" + a + "/"
		}
	}
	return "slk gui runs already, at " + where + ". Open it with w in any slk."
}

// applyGUIConfig turns off, in memory only, what a slk with no terminal
// must not do: lead desktop notifications or run the status command,
// report to herdr, and draw images for a terminal. config.toml is not
// written.
func applyGUIConfig(cfg *config.Config) {
	if guiMode == nil {
		return
	}
	cfg.Notifications.Enabled = false
	cfg.Notifications.StatusCommand = ""
	cfg.Herdr.Disabled = true
	cfg.Appearance.ImageProtocol = "off"
	cfg.Appearance.EmojiImages = "off"
}

// wireGUI makes app slk gui's in slk gui, and in every slk lets `w` find
// a running slk gui.
func wireGUI(app *ui.App, dataDir string) {
	peer := guiPeer{dataDir: dataDir}
	app.SetRunningGUI(peer)
	if guiMode == nil {
		return
	}
	guiMode.app = app
	port := guiMode.port
	if os.Getenv(gui.AddrEnv) != "" {
		port = 0 // the relay's address names it
	}
	app.SetGUI(guiMode.token, port, guiMode.host, guiMode.open)
}

// guiAddress is host:port the reader opens the app at: the app's own host
// name, at the relay's port (AddrEnv) in docker, else at port.
func guiAddress(host string, port int) string {
	if relay := os.Getenv(gui.AddrEnv); relay != "" {
		if _, p, err := net.SplitHostPort(relay); err == nil {
			return net.JoinHostPort(host, p)
		}
	}
	return net.JoinHostPort(host, strconv.Itoa(port))
}

// programOptions is the program's: a terminal slk draws on stdout and
// reads keys; slk gui draws nothing and reads nothing.
func programOptions(out io.Writer) []tea.ProgramOption {
	if guiMode == nil {
		return []tea.ProgramOption{tea.WithOutput(out)}
	}
	return []tea.ProgramOption{tea.WithoutRenderer(), tea.WithInput(nil), tea.WithOutput(io.Discard), tea.WithWindowSize(160, 48)}
}

// startGUIPage starts slk gui's page once the program runs.
func startGUIPage(send func(tea.Msg)) {
	if guiMode == nil {
		return
	}
	// With no socket T3Slack still serves its page: only t3slack, the
	// command for a shell, finds no app.
	ln, err := startT3SlackSocket(t3slackSocketPath(), send)
	if err != nil {
		fmt.Fprintf(os.Stderr, "slk gui: t3slack will find no T3Slack: %v\n", err)
	}
	guiMode.t3slack = ln
	go send(ui.GUIStartMsg{})
}

// startControlSocketUnlessGUI is startControlSocket, except in slk gui,
// which takes no pane's `slk --open`.
func startControlSocketUnlessGUI(path string, send func(tea.Msg)) (io.Closer, error) {
	if guiMode != nil {
		return nil, nil
	}
	return startControlSocket(path, send)
}

// guiToken is the page's token from the token file, made anew when the
// file is missing, wider than 0600, not a plain file, or not a token.
func guiToken(dataDir string) (string, error) {
	if token, ok := readGUIToken(dataDir); ok {
		return token, nil
	}
	return writeGUIToken(dataDir)
}

// readGUIToken is the token file's token while the file is one only its
// owner can read and holds one token, as writeGUIToken wrote it.
func readGUIToken(dataDir string) (string, bool) {
	path := filepath.Join(dataDir, guiTokenFile)
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0o077 != 0 || info.Size() > 256 {
		return "", false
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return "", false
	}
	token := strings.TrimSpace(string(b))
	if !validGUIToken(token) {
		return "", false
	}
	return token, true
}

func validGUIToken(t string) bool {
	if len(t) != guiTokenLen {
		return false
	}
	for _, c := range t {
		if !(c >= 'A' && c <= 'Z' || c >= '2' && c <= '7') {
			return false
		}
	}
	return true
}

// writeGUIToken makes a new token and replaces the token file with it.
func writeGUIToken(dataDir string) (string, error) {
	token := rand.Text()
	if err := writeFileAtomic(filepath.Join(dataDir, guiTokenFile), []byte(token+"\n")); err != nil {
		return "", fmt.Errorf("writing the app's token: %w", err)
	}
	return token, nil
}

// writeFileAtomic replaces path with b through a new 0600 file renamed
// over it, so no reader sees part of it and no mode wider than 0600 ever
// holds it.
func writeFileAtomic(path string, b []byte) error {
	f, err := os.CreateTemp(filepath.Dir(path), ".tmp-"+filepath.Base(path)+"-")
	if err != nil {
		return err
	}
	tmp := f.Name()
	if err := f.Chmod(0o600); err != nil {
		f.Close()
		os.Remove(tmp)
		return err
	}
	if _, err := f.Write(b); err != nil {
		f.Close()
		os.Remove(tmp)
		return err
	}
	if err := f.Close(); err != nil {
		os.Remove(tmp)
		return err
	}
	if err := os.Rename(tmp, path); err != nil {
		os.Remove(tmp)
		return err
	}
	return nil
}

// guiPeer is a running slk gui as a terminal slk finds it: through the
// files in the data dir they share.
type guiPeer struct{ dataDir string }

func (g guiPeer) address() string {
	b, err := os.ReadFile(filepath.Join(g.dataDir, guiAddressFile))
	if err != nil {
		return ""
	}
	a := strings.TrimSpace(string(b))
	if _, _, err := net.SplitHostPort(a); err != nil {
		return ""
	}
	return a
}

// URL is the running app's address, token and all, or "".
func (g guiPeer) URL() string {
	address := g.address()
	token, ok := readGUIToken(g.dataDir)
	if address == "" || !ok {
		return ""
	}
	return "http://" + address + "/" + token + "/"
}

// Running says whether slk gui runs: whether its lock on the data dir
// they share is held. Nothing is sent anywhere, so whatever listens at the
// app's port never sees the token. A free lock is no slk gui, and an
// address file it left behind (killed with no chance to remove it) goes.
func (g guiPeer) Running() bool {
	lock := filelock.New(filepath.Join(g.dataDir, guiLockFile))
	free, err := lock.TryLock()
	if err != nil {
		return false
	}
	if free {
		os.Remove(filepath.Join(g.dataDir, guiAddressFile))
		lock.Unlock()
		return false
	}
	return g.address() != ""
}

// guiSpoolSeq names each URL this slk spools.
var guiSpoolSeq atomic.Uint64

// Open opens url in the reader's browser and puts it in no command line:
// in docker it is spooled as tools/spool-open spools a link, a file the
// host bridge reads; on a Mac it goes to osascript on stdin; anywhere
// else slk does not open it.
func (g guiPeer) Open(url string) error {
	if spool := os.Getenv("SLK_SPOOL_DIR"); spool != "" {
		name := fmt.Sprintf("url-gui-%d-%d", os.Getpid(), guiSpoolSeq.Add(1))
		return writeFileAtomic(filepath.Join(spool, name), []byte(url+"\n"))
	}
	if runtime.GOOS == "darwin" {
		cmd := exec.Command("osascript", "-")
		cmd.Stdin = strings.NewReader(`open location "` + strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(url) + `"`)
		return cmd.Run()
	}
	return errGUINoOpener
}

var errGUINoOpener = errors.New("slk opens the app only through a launch's spool or a Mac's osascript, which keep its address out of command lines")

// startStdin is the standard input slk gui started with, kept so that
// descriptor 0 stays open: a file nothing refers to is closed when its
// memory is collected, and the next open in the process then gets
// descriptor 0. SQLite uses no descriptor under 3: handed 0 for the
// cache file it closes it at once, and a close of any descriptor of a
// file drops every lock the process holds on that file.
var startStdin *os.File

// stdinFromNull makes os.Stdin the null device: slk gui has no terminal,
// so nothing reads stdin, and the terminal probes find none.
func stdinFromNull() {
	if null, err := os.Open(os.DevNull); err == nil {
		startStdin, os.Stdin = os.Stdin, null
	}
}
