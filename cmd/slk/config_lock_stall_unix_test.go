//go:build unix

package main

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"golang.org/x/sys/unix"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/filelock"
)

// configSaver is one saver that waits configLockWait for the lock (all
// but the version_ts refresh), with a config it changes.
type configSaver struct {
	name    string
	initial string
	save    func(path string) error
}

func configSavers() []configSaver {
	const ws = "[workspaces.acme]\nteam_id = \"T01ACME\"\n"
	const rule = "[[workspaces.acme.suppress]]\nauthor = \"B1\"\n"
	return []configSaver{
		{"suppress append", ws, func(path string) error {
			return appendSuppressRule(path, "acme", "T01ACME", "Acme", core.SuppressRule{AuthorID: "B1"})
		}},
		{"suppress remove", ws + "\n" + rule, func(path string) error {
			_, err := removeSuppressRule(path, "acme", core.SuppressRule{AuthorID: "B1"})
			return err
		}},
		{"global theme", ws, func(path string) error {
			return saveGlobalTheme(path, "dracula")
		}},
		{"workspace theme", ws, func(path string) error {
			return saveWorkspaceTheme(path, "acme", "T01ACME", "Acme", "dracula")
		}},
		{"sidebar width", ws, func(path string) error {
			return saveWorkspaceWidth(path, "acme", "T01ACME", "Acme", 41)
		}},
		{"add workspace", ws, func(path string) error {
			return appendWorkspaceConfigBlock(path, "birch", "T02BIRCH", "Birch")
		}},
	}
}

// otherKey is what the other instance adds to the config it read.
const otherKey = "\n[keys]\nquit = \"Q\"\n"

// Another slk instance is midway through its own save and stalls there:
// it holds the config's lock, has read the file, and writes its key
// back only after this instance's saver has returned. Each saver
// rewrites the whole file from the copy it read, so a saver that went
// ahead without the lock had its change dropped by the other's write
// while it returned no error. The saver refuses instead: it says it
// saved nothing, and the file is the other instance's, whole.
func TestConfigSavers_AnotherInstanceStallsInsideItsSave(t *testing.T) {
	for _, tc := range configSavers() {
		t.Run(tc.name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "config.toml")
			if err := os.WriteFile(path, []byte(tc.initial), 0o600); err != nil {
				t.Fatal(err)
			}

			// The other instance takes the sidecar lock directly, as a
			// second process would, and reads the file.
			other := filelock.New(configLockPath(path))
			if held, err := other.TryLock(); err != nil || !held {
				t.Fatalf("other instance TryLock = (%v, %v)", held, err)
			}
			read, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}

			saveErr := tc.save(path)
			if err := writeConfigAtomic(path, append(read, []byte(otherKey)...)); err != nil {
				t.Fatal(err)
			}
			other.Unlock()

			if !errors.Is(saveErr, errConfigLockBusy) {
				t.Errorf("the saver returned %v; want errConfigLockBusy, since it saved nothing", saveErr)
			}
			if got, want := readTestConfig(t, path), tc.initial+otherKey; got != want {
				t.Errorf("the file is not the other instance's save:\n%s\nwant:\n%s", got, want)
			}
		})
	}
}

// The mirrored order: the saver that missed the lock is the slow one.
// The config is a named pipe here, so the test decides when a read of
// it ends: a saver that read without the lock is held inside its read
// while the other instance writes its key, then finishes and writes its
// stale copy over that key. A saver that holds to the rule never opens
// the config, and the other instance's key stays.
func TestConfigSavers_ReadNothingWithoutTheLock(t *testing.T) {
	for _, tc := range configSavers() {
		t.Run(tc.name, func(t *testing.T) {
			// The ioctl that counts a pipe's unread bytes (FIONREAD),
			// which golang.org/x/sys/unix names per system.
			fionread, ok := map[string]uint{"linux": 0x541b, "darwin": 0x4004667f}[runtime.GOOS]
			if !ok {
				t.Skip("no FIONREAD known for " + runtime.GOOS)
			}
			path := filepath.Join(t.TempDir(), "config.toml")
			if err := unix.Mkfifo(path, 0o600); err != nil {
				t.Fatal(err)
			}
			// Open for both ends, so neither this open nor a saver's
			// blocks, and what the file "holds" waits in the pipe. A
			// reader sees its end only once pipe is closed.
			pipe, err := os.OpenFile(path, os.O_RDWR, 0)
			if err != nil {
				t.Fatal(err)
			}
			defer pipe.Close()
			if _, err := pipe.WriteString(tc.initial); err != nil {
				t.Fatal(err)
			}
			unread := func() int {
				n, err := unix.IoctlGetInt(int(pipe.Fd()), fionread)
				if err != nil {
					t.Fatal(err)
				}
				return n
			}

			other := filelock.New(configLockPath(path))
			if held, err := other.TryLock(); err != nil || !held {
				t.Fatalf("other instance TryLock = (%v, %v)", held, err)
			}

			done := make(chan error, 1)
			go func() { done <- tc.save(path) }()
			// Until the saver has returned, or has read the config and
			// waits for the rest of it.
			var saveErr error
			returned := false
			gaveUp := time.After(20 * configLockWait)
			for !returned && unread() > 0 {
				select {
				case saveErr = <-done:
					returned = true
				case <-gaveUp:
					t.Fatalf("the saver neither returned nor read the config within %s", 20*configLockWait)
				case <-time.After(time.Millisecond):
				}
			}
			if left := unread(); left != len(tc.initial) {
				t.Errorf("the saver read the config without the lock: %d of its %d bytes are left in the pipe", left, len(tc.initial))
			}
			// The other instance saves what it read with its key (the
			// pipe's name now names its file) and lets go.
			if err := writeConfigAtomic(path, []byte(tc.initial+otherKey)); err != nil {
				t.Fatal(err)
			}
			other.Unlock()
			pipe.Close()
			if !returned {
				saveErr = <-done
			}

			if saveErr == nil {
				t.Errorf("the saver returned no error; want its refusal, since it did not hold the lock")
			}
			if got := readTestConfig(t, path); !strings.Contains(got, `quit = "Q"`) {
				t.Errorf("the other instance's key was lost:\n%s", got)
			}
		})
	}
}

// The reader is told when the theme or the sidebar width he chose was
// not saved, in words that say what, why and what to do; an error that
// is no refusal of the lock says nothing new.
func TestNotSavedToast_SaysWhatWasNotSavedAndWhy(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.toml")
	other := filelock.New(configLockPath(path))
	if held, err := other.TryLock(); err != nil || !held {
		t.Fatalf("other instance TryLock = (%v, %v)", held, err)
	}
	defer other.Unlock()

	for _, c := range []struct {
		err               error
		what, again, want string
	}{
		{saveGlobalTheme(path, "dracula"), "the theme", "Pick it again",
			"slk could not save the theme: another slk is saving its settings. Pick it again to save it."},
		{saveWorkspaceTheme(path, "acme", "T01ACME", "Acme", "dracula"), "the theme", "Pick it again",
			"slk could not save the theme: another slk is saving its settings. Pick it again to save it."},
		{saveWorkspaceWidth(path, "acme", "T01ACME", "Acme", 41), "the sidebar width", "Resize it again",
			"slk could not save the sidebar width: another slk is saving its settings. Resize it again to save it."},
	} {
		if toast, ok := notSavedToast(c.what, c.again, c.err); !ok || toast.Text != c.want {
			t.Errorf("for %v the reader is told %q (%v), want %q", c.err, toast.Text, ok, c.want)
		}
	}
	if toast, ok := notSavedToast("the theme", "Pick it again", errors.New("no space left on device")); ok {
		t.Errorf("an error that is no refusal of the lock told the reader %q, want nothing", toast.Text)
	}

	// A lock that cannot be taken at all names its cause.
	blocked := filepath.Join(t.TempDir(), "config.toml")
	if err := os.Mkdir(configLockPath(blocked), 0o700); err != nil {
		t.Fatal(err)
	}
	toast, ok := notSavedToast("the theme", "Pick it again", saveGlobalTheme(blocked, "dracula"))
	if !ok || !strings.HasPrefix(toast.Text, "slk could not save the theme: the settings file could not be locked: ") || !strings.HasSuffix(toast.Text, "is a directory.") {
		t.Errorf("for a lock that cannot be taken the reader is told %q (%v)", toast.Text, ok)
	}
}

// The version_ts refresh runs in its own goroutine, so it waits for
// another instance well past configLockWait, and then saves: both keys
// are in the file.
func TestSaveWorkspaceVersionTS_WaitsForAnotherInstancesSave(t *testing.T) {
	const ws = "[workspaces.acme]\nteam_id = \"T01ACME\"\n"
	path := filepath.Join(t.TempDir(), "config.toml")
	if err := os.WriteFile(path, []byte(ws), 0o600); err != nil {
		t.Fatal(err)
	}
	other := filelock.New(configLockPath(path))
	if held, err := other.TryLock(); err != nil || !held {
		t.Fatalf("other instance TryLock = (%v, %v)", held, err)
	}

	start := time.Now()
	done := make(chan error, 1)
	go func() { done <- saveWorkspaceVersionTS(path, "acme", "T01ACME", "Acme", "1712345678") }()
	const held = 3 * configLockWait
	select {
	case err := <-done:
		t.Fatalf("the refresh returned %v after %s, while another instance held the lock", err, time.Since(start))
	case <-time.After(held):
	}
	if err := writeConfigAtomic(path, []byte(ws+otherKey)); err != nil {
		t.Fatal(err)
	}
	other.Unlock()

	if err := <-done; err != nil {
		t.Fatalf("the refresh: %v", err)
	}
	got := readTestConfig(t, path)
	if !strings.Contains(got, "1712345678") || !strings.Contains(got, `quit = "Q"`) {
		t.Errorf("the file lacks the refresh's key or the other instance's:\n%s", got)
	}
}

// A wait longer than configLockWait still ends: behind a holder that
// never lets go, the refusal comes once the wait is over.
func TestLockConfigWithin_RefusesOnceItsWaitIsOver(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.toml")
	other := filelock.New(configLockPath(path))
	if held, err := other.TryLock(); err != nil || !held {
		t.Fatalf("other instance TryLock = (%v, %v)", held, err)
	}
	defer other.Unlock()

	const wait = 3 * configLockWait
	start := time.Now()
	unlock, err := lockConfigWithin(path, wait)
	if waited := time.Since(start); !errors.Is(err, errConfigLockBusy) || unlock != nil || waited < wait {
		t.Errorf("lockConfigWithin = (unlock %v, %v) after %s; want errConfigLockBusy and no unlock, after at least %s", unlock != nil, err, waited, wait)
	}
	// configWriteMu is free again: the next saver in this process is
	// not left waiting.
	if !configWriteMu.TryLock() {
		t.Fatal("configWriteMu is still held after the refusal")
	}
	configWriteMu.Unlock()
}

// A long wait lets go of configWriteMu between its rounds: with another
// instance holding the lock, a theme save that arrives while the
// version_ts refresh waits gets its own wait and its refusal, and the
// refresh is still waiting when it returns. A wait that held the mutex
// throughout would hold the theme save, on the Update goroutine, until
// the refresh gave up.
func TestLockConfigWithin_LetsAnotherSaverInBetweenRounds(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.toml")
	other := filelock.New(configLockPath(path))
	if held, err := other.TryLock(); err != nil || !held {
		t.Fatalf("other instance TryLock = (%v, %v)", held, err)
	}
	defer other.Unlock()

	refreshed := make(chan error, 1)
	go func() { refreshed <- saveWorkspaceVersionTS(path, "acme", "T01ACME", "Acme", "1712345678") }()
	// The refresh is inside a round once it holds configWriteMu.
	for start := time.Now(); configWriteMu.TryLock(); time.Sleep(time.Millisecond) {
		configWriteMu.Unlock()
		if time.Since(start) > 20*configLockWait {
			t.Fatal("the refresh never took configWriteMu")
		}
	}

	if err := saveGlobalTheme(path, "nord"); !errors.Is(err, errConfigLockBusy) {
		t.Errorf("saveGlobalTheme = %v; want errConfigLockBusy", err)
	}
	select {
	case err := <-refreshed:
		t.Fatalf("the theme save returned only once the refresh's whole wait was over (the refresh: %v)", err)
	default:
	}

	other.Unlock()
	if err := <-refreshed; err != nil {
		t.Errorf("the refresh, once the other instance let go: %v", err)
	}
}
