//go:build unix

package gui

import (
	"os"
	"path/filepath"
	"syscall"
	"testing"
	"time"
)

// A named pipe in a themes folder is not opened: opening one waits for a
// writer, which would hang every read of the themes. It is listed as a
// file that does not load.
func TestReadThemesOpensNoNamedPipe(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "a-good.json"), []byte(darkTheme), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := syscall.Mkfifo(filepath.Join(dir, "pipe.json"), 0o600); err != nil {
		t.Skip("no named pipes here: ", err)
	}
	type read struct {
		themes  []PageTheme
		skipped []SkippedTheme
	}
	done := make(chan read, 1)
	go func() {
		themes, skipped := ReadThemes(dir)
		done <- read{themes, skipped}
	}()
	select {
	case got := <-done:
		if len(got.themes) != 1 || len(got.skipped) != 1 || got.skipped[0].File != "pipe.json" ||
			got.skipped[0].Why != "It is not a plain file (a link, a folder or a device)." {
			t.Errorf("themes %v, skipped %+v; want the good file, and the pipe as no plain file", got.themes, got.skipped)
		}
	case <-time.After(5 * time.Second):
		// Free the reader, so the test ends.
		if w, err := os.OpenFile(filepath.Join(dir, "pipe.json"), os.O_WRONLY|syscall.O_NONBLOCK, 0); err == nil {
			w.Close()
		}
		t.Fatal("reading the themes waits on the named pipe")
	}
}
