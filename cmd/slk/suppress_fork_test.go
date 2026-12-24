//go:build unix

package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/filelock"
)

// The suppress savers rewrite the whole config.toml from the copy they
// read, as every other saver does, and many slk processes share the
// file. Each runs a suppress edit while another process is midway
// through its own read-modify-write of a different key: the edit must
// wait for that process's lock, so both changes survive.
func TestSuppressSavers_WaitForAnotherInstancesSave(t *testing.T) {
	const ws = "[workspaces.acme]\nteam_id = \"T01ACME\"\n"
	const rule = "[[workspaces.acme.suppress]]\nauthor = \"B1\"\n"
	cases := []struct {
		name    string
		initial string
		edit    func(path string) error
		check   func(t *testing.T, got string)
	}{
		{"append", ws, func(path string) error {
			return appendSuppressRule(path, "acme", "T01ACME", "Acme", core.SuppressRule{AuthorID: "B1"})
		}, func(t *testing.T, got string) {
			if !strings.Contains(got, `author = "B1"`) {
				t.Errorf("the appended rule was lost:\n%s", got)
			}
		}},
		{"remove", ws + "\n" + rule, func(path string) error {
			_, err := removeSuppressRule(path, "acme", core.SuppressRule{AuthorID: "B1"})
			return err
		}, func(t *testing.T, got string) {
			if strings.Contains(got, `author = "B1"`) {
				t.Errorf("the removed rule came back:\n%s", got)
			}
		}},
	}
	for _, tc := range cases {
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

			done := make(chan error, 1)
			go func() { done <- tc.edit(path) }()

			// It writes back what it read plus its own key as soon as the
			// edit waits for the lock (it holds configWriteMu while it
			// does) or has returned: well inside configLockWait however
			// loaded the machine is, so a waiting edit still gets the
			// lock. A fixed 150 ms here lost the race under load.
			var editErr error
			returned := false
			for !returned && configWriteMu.TryLock() {
				configWriteMu.Unlock()
				select {
				case editErr = <-done:
					returned = true
				case <-time.After(time.Millisecond):
				}
			}
			if err := writeConfigAtomic(path, append(read, []byte("\n[appearance]\ntheme = \"nord\"\n")...)); err != nil {
				t.Fatal(err)
			}
			other.Unlock()
			if !returned {
				editErr = <-done
			}
			if errors.Is(editErr, errConfigLockBusy) {
				// The machine was too slow for the other instance to let
				// go inside the edit's wait. The edit refused and wrote
				// nothing; done again, as the reader would, it saves.
				editErr = tc.edit(path)
			}
			if editErr != nil {
				t.Fatalf("edit: %v", editErr)
			}

			got := readTestConfig(t, path)
			if !strings.Contains(got, `theme = "nord"`) {
				t.Errorf("the other instance's key was lost:\n%s", got)
			}
			tc.check(t, got)
		})
	}
}
