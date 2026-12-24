package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"time"

	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/filelock"
)

// configLockPath is the sidecar whose file lock guards configPath.
func configLockPath(configPath string) string {
	return configPath + ".lock"
}

// lockConfig takes both locks guarding a read-modify-write cycle on
// configPath — configWriteMu for this process, an advisory file lock
// for every other slk instance — and returns the release for both. It
// refuses, with errConfigLockBusy or errConfigLockFailed, when it does
// not hold the file lock: a saver neither reads nor writes without it.
//
// The whole cycle has to run under it, not just the write: each saver
// rewrites the entire file from the copy it read, so two instances
// interleaving read and write lose one another's update even though
// writeConfigAtomic makes each write indivisible. A saver that went
// ahead unlocked after its wait did exactly that when the holder
// stalled between its read and its write, which a busy machine with
// many slk panes makes happen: one of the two changes was gone, and
// the saver had returned no error. Refusing costs the reader one
// repeat of what he did, and he is told; a lost key costs him a
// setting nobody told him about.
//
// The lock lives on a sidecar file rather than on config.toml, because
// writeConfigAtomic renames a fresh file over the config: a lock taken
// on config.toml would be left holding an inode no later writer opens.
// The sidecar is never deleted, for the same reason: a holder keeps its
// lock on the file it opened, and a new file under the name would let
// a second instance hold "the" lock beside it. A holder that died left
// nothing to delete: the lock belongs to its open file, and the OS
// released it when the process ended (internal/filelock).
func lockConfig(configPath string) (unlock func(), err error) {
	return lockConfigWithin(configPath, configLockWait)
}

// lockConfigWithin is lockConfig with the wait chosen: at most
// configLockWait on bubbletea's Update goroutine, longer only off it
// (configLockWaitOffUI). It waits in rounds of configLockWait and lets
// go of configWriteMu between them, yielding so a saver that queued on
// it during the round takes it first: a saver on the Update goroutine
// gets its own wait, and its own answer, while a long wait is still
// going (TestLockConfigWithin_LetsAnotherSaverInBetweenRounds).
func lockConfigWithin(configPath string, wait time.Duration) (unlock func(), err error) {
	if err := os.MkdirAll(filepath.Dir(configPath), 0755); err != nil {
		return nil, err
	}
	lock := filelock.New(configLockPath(configPath))
	deadline := time.Now().Add(wait)
	for {
		configWriteMu.Lock()
		err := acquireConfigLock(lock, min(configLockWait, time.Until(deadline)))
		if err == nil {
			return func() {
				lock.Unlock()
				configWriteMu.Unlock()
			}, nil
		}
		configWriteMu.Unlock()
		if !errors.Is(err, errConfigLockBusy) {
			return nil, err
		}
		if !time.Now().Before(deadline) {
			debuglog.General("config lock held by another instance for %s, not saving", wait)
			return nil, err
		}
		runtime.Gosched()
	}
}

// errConfigLockBusy is lockConfig's refusal when another slk instance
// held the lock for the whole wait. Its words reach the reader (a
// suppress toast, notSavedToast).
var errConfigLockBusy = errors.New("another slk is saving its settings")

// errConfigLockFailed is lockConfig's refusal when the lock could not
// be asked for at all: a filesystem with no flock, a config directory
// that turned read-only. The error wrapping it names the cause.
var errConfigLockFailed = errors.New("the settings file could not be locked")

// configLockWait bounds how long a saver on bubbletea's Update
// goroutine waits for another instance to finish: the theme, width and
// suppress savers run there, and a longer wait freezes the TUI. The
// locked section is a single small read, rewrite and rename, so a wait
// this long means the holder stalled (a busy machine, a stopped
// process, a hung filesystem), and the saver refuses. A locked section
// that ever grows beyond one file rewrite makes this value wrong.
//
// It bounds one acquisition, not a saver's total wait: configWriteMu
// queues this process's savers behind each other, so a theme save
// landing while W workspaces boot behind a stalled holder waits for one
// round of each of their version_ts refreshes first, roughly (W+1)
// times this value.
const configLockWait = 250 * time.Millisecond

// configLockWaitOffUI is the wait of a saver that blocks nothing the
// reader sees: the version_ts refresh, which runs in its own goroutine
// once per workspace at launch, when every relaunched slk pane saves at
// the same moment.
const configLockWaitOffUI = 5 * time.Second

// acquireConfigLock takes lock within wait, or says why it did not:
// errConfigLockBusy when another instance held it throughout, an error
// wrapping errConfigLockFailed when the lock call itself failed.
func acquireConfigLock(lock *filelock.Lock, wait time.Duration) error {
	deadline := time.Now().Add(wait)
	for {
		held, err := lock.TryLock()
		if err != nil {
			debuglog.General("config lock unavailable, not saving: %v", err)
			return fmt.Errorf("%w: %v", errConfigLockFailed, err)
		}
		if held {
			return nil
		}
		if time.Now().After(deadline) {
			return errConfigLockBusy // lockConfigWithin logs it, once its whole wait is over
		}
		time.Sleep(10 * time.Millisecond)
	}
}
