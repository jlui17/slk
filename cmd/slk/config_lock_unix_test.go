//go:build unix

package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/filelock"
)

// A second slk instance must wait for a save in progress rather than
// read a config someone else is midway through rewriting.
func TestLockConfig_ExcludesASecondHolder(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.toml")

	unlock, err := lockConfig(path)
	if err != nil {
		t.Fatalf("lockConfig: %v", err)
	}

	// The contender stands in for another process, so it takes the
	// sidecar lock directly: a second lockConfig call would block on
	// this process's configWriteMu before ever reaching the file.
	contender := filelock.New(path + ".lock")
	held, err := contender.TryLock()
	if err != nil {
		t.Fatalf("contender TryLock: %v", err)
	}
	if held {
		t.Fatal("contender took the lock while a save held it")
	}

	unlock()

	held, err = contender.TryLock()
	if err != nil {
		t.Fatalf("contender TryLock after release: %v", err)
	}
	if !held {
		t.Fatal("contender could not take the lock after the save released it")
	}
	contender.Unlock()
}

// A holder that stalls must not freeze the UI, and must not be written
// past: the theme and width savers run on bubbletea's Update goroutine,
// so a save waits only briefly for another instance, and then refuses
// without reading or writing the file.
func TestLockConfig_RefusesBehindAStalledHolder(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.toml")
	const was = "[appearance]\ntheme = \"dark\"\n"
	if err := os.WriteFile(path, []byte(was), 0o600); err != nil {
		t.Fatal(err)
	}

	stalled := filelock.New(path + ".lock")
	held, err := stalled.TryLock()
	if err != nil || !held {
		t.Fatalf("setup: holder TryLock = (%v, %v)", held, err)
	}
	defer stalled.Unlock()

	start := time.Now()
	err = saveGlobalTheme(path, "nord")
	waited := time.Since(start)
	if !errors.Is(err, errConfigLockBusy) {
		t.Errorf("saveGlobalTheme = %v; want errConfigLockBusy: the save must say it saved nothing", err)
	}
	if waited < configLockWait {
		t.Errorf("save returned after %s, before the %s bound: it never waited for the holder", waited, configLockWait)
	}
	// Generous slack over the bound so a loaded machine doesn't fail a
	// save that did give up on time.
	if limit := 20 * configLockWait; waited > limit {
		t.Errorf("save waited %s on a stalled holder; want it to give up within %s", waited, limit)
	}
	if got := readTestConfig(t, path); got != was {
		t.Errorf("the save wrote without the lock; the file reads:\n%s", got)
	}
}

// Onboarding refuses behind another instance's lock as every config
// writer does. Two unlocked appends pick the same slug and leave a
// config go-toml refuses to parse, which stops slk from starting at
// all. Its error does not name the lock file: deleting that file while
// an instance holds it would let a second one take "the" lock.
func TestAppendWorkspaceConfigBlock_RefusesWhenAnotherInstanceHoldsTheLock(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.toml")

	holder := filelock.New(path + ".lock")
	held, err := holder.TryLock()
	if err != nil || !held {
		t.Fatalf("setup: holder TryLock = (%v, %v)", held, err)
	}
	defer holder.Unlock()

	err = appendWorkspaceConfigBlock(path, "acme", "T01ABCDEF", "ACME")
	if err == nil {
		t.Fatal("append wrote the block while another instance held the lock")
	}
	if !errors.Is(err, errConfigLockBusy) || strings.Contains(err.Error(), ".lock") {
		t.Errorf("error %q; want errConfigLockBusy, with no lock file for the user to delete", err)
	}
	if _, err := os.Stat(path); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("config.toml exists after the refusal (stat: %v); the append must write nothing", err)
	}
}
