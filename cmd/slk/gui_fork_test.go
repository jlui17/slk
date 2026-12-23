package main

import (
	"bytes"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gammons/slk/internal/config"
	"github.com/gammons/slk/internal/filelock"
	"github.com/gammons/slk/internal/gui"
)

// guiDataDir points slk's data dir at a new folder.
func guiDataDir(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	t.Setenv("XDG_DATA_HOME", root)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(root, "config"))
	dir := xdgData()
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	return dir
}

func tokenFile(t *testing.T, dir string) (string, os.FileMode) {
	t.Helper()
	info, err := os.Stat(filepath.Join(dir, guiTokenFile))
	if err != nil {
		t.Fatal(err)
	}
	b, _ := os.ReadFile(filepath.Join(dir, guiTokenFile))
	return strings.TrimSpace(string(b)), info.Mode().Perm()
}

// captured runs f with stdout and stderr captured.
func captured(t *testing.T, f func() int) (code int, out string) {
	t.Helper()
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	stdout, stderr := os.Stdout, os.Stderr
	os.Stdout, os.Stderr = w, w
	done := make(chan string)
	go func() {
		var b bytes.Buffer
		io.Copy(&b, r)
		done <- b.String()
	}()
	code = f()
	os.Stdout, os.Stderr = stdout, stderr
	w.Close()
	return code, <-done
}

// The token file is made once, 0600, with a token of 128 random bits, and
// read back as it is after that.
func TestGUIToken_MadeOwnerOnlyAndKept(t *testing.T) {
	dir := guiDataDir(t)
	first, err := guiToken(dir)
	if err != nil {
		t.Fatal(err)
	}
	stored, mode := tokenFile(t, dir)
	if stored != first || mode != 0o600 || !validGUIToken(first) {
		t.Fatalf("token file %q mode %o, want the token %q at 0600", stored, mode, first)
	}
	again, err := guiToken(dir)
	if err != nil || again != first {
		t.Errorf("second read %q (%v), want the same token", again, err)
	}
	if _, mode := tokenFile(t, dir); mode != 0o600 {
		t.Errorf("mode %o after a read, want 0600", mode)
	}
}

// A token file anyone else can read, or one that does not hold one
// token, is replaced by a new token in a 0600 file: a token another user
// may have read never opens the page.
func TestGUIToken_ReplacedWhenWiderOrWrong(t *testing.T) {
	good := "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
	for _, c := range []struct {
		name string
		make func(path string)
	}{
		{"group readable", func(p string) { os.WriteFile(p, []byte(good+"\n"), 0o640); os.Chmod(p, 0o640) }},
		{"world readable", func(p string) { os.WriteFile(p, []byte(good+"\n"), 0o644); os.Chmod(p, 0o644) }},
		{"too short", func(p string) { os.WriteFile(p, []byte(good[:20]+"\n"), 0o600) }},
		{"too long", func(p string) { os.WriteFile(p, []byte(good+"AB\n"), 0o600) }},
		{"not base32", func(p string) { os.WriteFile(p, []byte(strings.ToLower(good)+"\n"), 0o600) }},
		{"empty", func(p string) { os.WriteFile(p, nil, 0o600) }},
		{"a link", func(p string) {
			target := p + ".target"
			os.WriteFile(target, []byte(good+"\n"), 0o600)
			os.Symlink(target, p)
		}},
		{"a folder", func(p string) { os.Mkdir(p, 0o700) }},
	} {
		t.Run(c.name, func(t *testing.T) {
			dir := guiDataDir(t)
			path := filepath.Join(dir, guiTokenFile)
			c.make(path)
			token, err := guiToken(dir)
			if c.name == "a folder" {
				if err == nil {
					t.Fatalf("a folder at the token's path gave token %v", token != "")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			info, err := os.Lstat(path)
			if err != nil {
				t.Fatal(err)
			}
			b, _ := os.ReadFile(path)
			if token == good || strings.TrimSpace(string(b)) != token || !info.Mode().IsRegular() || info.Mode().Perm() != 0o600 {
				t.Errorf("kept the old token %v, file holds the new one %v, plain file %v, mode %o; want a new token in a 0600 plain file",
					token == good, strings.TrimSpace(string(b)) == token, info.Mode().IsRegular(), info.Mode().Perm())
			}
		})
	}
}

// A second slk gui starts nothing and rewrites nothing while one runs,
// says where the running one is, and never says its token. --new-token
// refuses the same way: a running app keeps the address it started with.
func TestGUIMain_ASecondOneStartsNothing(t *testing.T) {
	dir := guiDataDir(t)
	token, err := guiToken(dir)
	if err != nil {
		t.Fatal(err)
	}
	if err := writeFileAtomic(filepath.Join(dir, guiAddressFile), []byte("localhost:7740\n")); err != nil {
		t.Fatal(err)
	}
	running := filelock.New(filepath.Join(dir, guiLockFile))
	if ok, err := running.TryLock(); !ok || err != nil {
		t.Fatalf("lock: %v %v", ok, err)
	}
	defer running.Unlock()
	for _, args := range [][]string{nil, {"--no-open"}, {"--new-token"}} {
		code, out := captured(t, func() int { return guiMain(args) })
		if code != 1 || strings.Contains(out, token) {
			t.Errorf("%v: exit %d, says the token %v: %q", args, code, strings.Contains(out, token), out)
		}
		want := "slk gui runs already, at http://localhost:7740/"
		if len(args) == 1 && args[0] == "--new-token" {
			want = "Stop it first, then run slk gui --new-token again"
		}
		if !strings.Contains(out, want) {
			t.Errorf("%v: said %q, want %q", args, out, want)
		}
		if now, _ := tokenFile(t, dir); now != token {
			t.Errorf("%v: the token file changed", args)
		}
	}
	if guiMode != nil {
		t.Error("a second slk gui set itself up to run")
	}
}

// --new-token, with no slk gui running, replaces the token (0600) and
// does not print it.
func TestGUIMain_NewToken(t *testing.T) {
	dir := guiDataDir(t)
	old, err := guiToken(dir)
	if err != nil {
		t.Fatal(err)
	}
	code, out := captured(t, func() int { return guiMain([]string{"--new-token"}) })
	now, mode := tokenFile(t, dir)
	if code != 0 || now == old || mode != 0o600 || !validGUIToken(now) {
		t.Fatalf("exit %d, changed %v, mode %o: %q", code, now != old, mode, out)
	}
	if strings.Contains(out, now) || strings.Contains(out, old) {
		t.Errorf("--new-token printed a token: %q", out)
	}
}

// The app's opener in docker writes the URL to the launch's spool, a
// 0600 file, and runs nothing: the token is in no command line.
func TestGUIPeer_OpenSpoolsTheURL(t *testing.T) {
	spool := t.TempDir()
	t.Setenv("SLK_SPOOL_DIR", spool)
	t.Setenv("BROWSER", "/bin/false") // were it run, the open would fail
	url := "http://localhost:7740/ABCDEFGHIJKLMNOPQRSTUVWXYZ/"
	if err := (guiPeer{}).Open(url); err != nil {
		t.Fatal(err)
	}
	entries, _ := os.ReadDir(spool)
	if len(entries) != 1 || !strings.HasPrefix(entries[0].Name(), "url-") {
		t.Fatalf("spool holds %v, want one url- file", entries)
	}
	info, _ := entries[0].Info()
	b, _ := os.ReadFile(filepath.Join(spool, entries[0].Name()))
	if strings.TrimSpace(string(b)) != url || info.Mode().Perm() != 0o600 {
		t.Errorf("spooled %q mode %o, want the URL at 0600", b, info.Mode().Perm())
	}
}

// `w` finds slk gui by its lock on the data dir they share, and sends
// nothing anywhere: a program at the app's port that answers 200 to
// anything is never asked, let alone handed the token. A free lock is no
// slk gui, whatever address file is left (slk gui killed), and the stale
// file goes.
func TestGUIPeer_RunningIsTheLock(t *testing.T) {
	dir := guiDataDir(t)
	peer := guiPeer{dataDir: dir}
	if _, err := guiToken(dir); err != nil {
		t.Fatal(err)
	}
	var asked atomic.Int32
	anything := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked.Add(1)
		w.WriteHeader(http.StatusOK)
	}))
	defer anything.Close()
	addressPath := filepath.Join(dir, guiAddressFile)
	writeFileAtomic(addressPath, []byte(strings.Replace(anything.Listener.Addr().String(), "127.0.0.1", "localhost", 1)+"\n"))

	if peer.Running() {
		t.Error("with the lock free, slk gui is taken to run")
	}
	if _, err := os.Stat(addressPath); err == nil {
		t.Error("the address slk gui left behind is still there")
	}

	running := filelock.New(filepath.Join(dir, guiLockFile))
	if ok, err := running.TryLock(); !ok || err != nil {
		t.Fatalf("lock: %v %v", ok, err)
	}
	defer running.Unlock()
	writeFileAtomic(addressPath, []byte("localhost:7740\n"))
	if !peer.Running() || peer.URL() == "" {
		t.Error("with the lock held, slk gui is not taken to run")
	}
	if n := asked.Load(); n != 0 {
		t.Errorf("the program at the app's port was asked %d times", n)
	}
}

// The moment a pane holds the lock to look does not stop slk gui from
// starting: slk gui tries again for a moment.
func TestTryGUILock_WaitsOutAPanesLook(t *testing.T) {
	dir := guiDataDir(t)
	look := filelock.New(filepath.Join(dir, guiLockFile))
	if ok, _ := look.TryLock(); !ok {
		t.Fatal("no lock")
	}
	go func() {
		time.Sleep(50 * time.Millisecond)
		look.Unlock()
	}()
	held, err := tryGUILock(filelock.New(filepath.Join(dir, guiLockFile)))
	if !held || err != nil {
		t.Errorf("slk gui gave up on a lock a pane held for 50 ms: %v %v", held, err)
	}
}

// In slk gui, what only a terminal slk does is off in the config slk
// runs with, and config.toml on disk is not touched.
func TestApplyGUIConfig(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "config.toml")
	body := "[notifications]\nenabled = true\nstatus_command = \"echo hi\"\n[appearance]\nimage_protocol = \"kitty\"\n"
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	cfg, err := config.Load(path)
	if err != nil {
		t.Fatal(err)
	}
	applyGUIConfig(&cfg)
	if !cfg.Notifications.Enabled || cfg.Appearance.ImageProtocol != "kitty" {
		t.Fatal("applyGUIConfig changed a terminal slk's config")
	}
	guiMode = &guiSettings{}
	defer func() { guiMode = nil }()
	applyGUIConfig(&cfg)
	if cfg.Notifications.Enabled || cfg.Notifications.StatusCommand != "" || !cfg.Herdr.Disabled || cfg.Appearance.ImageProtocol != "off" || cfg.Appearance.EmojiImages != "off" {
		t.Errorf("slk gui's config: %+v %+v %+v", cfg.Notifications, cfg.Herdr.Disabled, cfg.Appearance.ImageProtocol)
	}
	// The saved place stays as config.toml has it: on, unless [restore]
	// disabled is set.
	if cfg.Restore.Disabled {
		t.Error("slk gui turned its saved place off")
	}
	off := config.Config{Restore: config.Restore{Disabled: true}}
	if applyGUIConfig(&off); !off.Restore.Disabled {
		t.Error("slk gui turned on a saved place config.toml turns off")
	}
	if b, _ := os.ReadFile(path); string(b) != body {
		t.Errorf("config.toml changed:\n%s", b)
	}
	if ctl, err := startControlSocketUnlessGUI(filepath.Join(dir, "control.sock"), nil); ctl != nil || err != nil {
		t.Errorf("slk gui took the control socket: %v %v", ctl, err)
	}
}

// The error slk gui prints for a page that could not start has no token.
func TestGUISafeError(t *testing.T) {
	err := io.ErrUnexpectedEOF
	if got := guiSafeError(&net.OpError{Op: "dial", Err: err, Net: "tcp"}, "ABC"); strings.Contains(got, "ABC") {
		t.Errorf("%q", got)
	}
	if got := guiSafeError(io.EOF, "EOF"); got != "<token>" {
		t.Errorf("%q, want the token taken out", got)
	}
}

// With no spool and no osascript, the app is not opened: every other
// opener takes the URL in its argv.
func TestGUIPeer_OpenNeedsAnOpenerWithNoArgv(t *testing.T) {
	if runtime.GOOS == "darwin" {
		t.Skip("a Mac opens through osascript's stdin")
	}
	t.Setenv("SLK_SPOOL_DIR", "")
	marker := filepath.Join(t.TempDir(), "ran")
	t.Setenv("BROWSER", "touch "+marker)
	if err := (guiPeer{}).Open("http://localhost:7740/ABCDEFGHIJKLMNOPQRSTUVWXYZ/"); err == nil {
		t.Error("opened with no spool and no osascript")
	}
	time.Sleep(100 * time.Millisecond)
	if _, err := os.Stat(marker); err == nil {
		t.Error("$BROWSER ran with the URL in its argv")
	}
}

// The app's address is its role's own host name at the relay's port in
// docker, else at the configured port: what slk gui prints and writes to
// gui-address, and what `w` opens with the token.
func TestGUIAddress(t *testing.T) {
	t.Setenv(gui.AddrEnv, "")
	if got := guiAddress(gui.AppHostFor("user"), 7740); got != "t3slack.localhost:7740" {
		t.Errorf("user role: %q", got)
	}
	if got := guiAddress(gui.AppHostFor("agent"), 7740); got != "t3slack-agent.localhost:7740" {
		t.Errorf("agent role: %q", got)
	}
	t.Setenv(gui.AddrEnv, "localhost:60902")
	if got := guiAddress(gui.AppHostFor(""), 7740); got != "t3slack.localhost:60902" {
		t.Errorf("behind the relay: %q, want the relay's port", got)
	}
}

// slk gui --help names the short address and the way in at the app's
// host name.
func TestGUIUsage_NamesTheShortAddress(t *testing.T) {
	var b bytes.Buffer
	guiUsage(&b)
	for _, want := range []string{"http://" + gui.AppHost + ":<port>/ ", "http://" + gui.AppHost + ":<port>/<token>/"} {
		if !strings.Contains(b.String(), want) {
			t.Errorf("slk gui --help has no %q:\n%s", want, b.String())
		}
	}
}

// slk gui reads nothing from its standard input, and still keeps that
// descriptor open: once it closed, the next open in the process got
// descriptor 0, and when that was SQLite's of the cache file SQLite
// closed it again at once, which dropped slk's lock on the cache file.
// Here a pipe stands for the standard input; a write to it fails once
// its reading end has closed.
func TestStdinFromNull_KeepsTheStandardInputOpen(t *testing.T) {
	stdin := os.Stdin
	t.Cleanup(func() { os.Stdin, startStdin = stdin, nil })
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer w.Close()
	os.Stdin = r
	r = nil

	stdinFromNull()

	if n, err := os.Stdin.Read(make([]byte, 1)); n != 0 || err != io.EOF {
		t.Fatalf("a read of os.Stdin gave %d bytes and %v, want none and the end of the file", n, err)
	}
	// A file nothing refers to is closed when its memory is collected.
	for range 10 {
		runtime.GC()
		time.Sleep(5 * time.Millisecond)
		if _, err := w.Write([]byte{0}); err != nil {
			t.Fatalf("the standard input slk gui started with was closed once os.Stdin read from the null device: a write to it: %v", err)
		}
	}
}
