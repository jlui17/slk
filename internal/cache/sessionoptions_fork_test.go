package cache

import (
	"path/filepath"
	"testing"
)

// A thread's options are kept for that thread only, replaced by the
// next choice, and seen by every slk on the cache.
func TestSessionOptions_KeptPerThreadAcrossSlks(t *testing.T) {
	dsn := filepath.Join(t.TempDir(), "cache.db")
	a, err := New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer a.Close()
	b, err := New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	if _, _, _, _, _, _, ok, err := a.SessionOptions("T1", "C1", "1.000100"); ok || err != nil {
		t.Fatalf("a thread with none: ok %v err %v", ok, err)
	}
	v0, _ := b.PinnedThreadsVersion()
	if err := a.SaveSessionOption("T1", "C1", "1.000100", "mode", "opus", "high", "plan", "folder", "", ""); err != nil {
		t.Fatal(err)
	}
	// Each slk writes only the option it changed: a's model and b's
	// where both stay, whatever else each held.
	if err := a.SaveSessionOption("T1", "C1", "1.000100", "model", "sonnet", "high", "plan", "folder", "", ""); err != nil {
		t.Fatal(err)
	}
	if err := b.SaveSessionOption("T1", "C1", "1.000100", "where", "opus", "low", "default", "worktree", "off", ""); err != nil {
		t.Fatal(err)
	}
	if err := b.SaveSessionOption("T1", "C1", "1.000100", "chrome", "opus", "low", "default", "worktree", "on", ""); err != nil {
		t.Fatal(err)
	}
	if err := b.SaveSessionOption("T1", "C1", "1.000100", "fast", "opus", "low", "default", "worktree", "off", "on"); err != nil {
		t.Fatal(err)
	}
	if err := a.SaveSessionOption("T1", "C1", "1.000100", "mode", "sonnet", "high", "acceptEdits", "folder", "", ""); err != nil {
		t.Fatal(err)
	}
	if v1, _ := b.PinnedThreadsVersion(); v1 != v0+6 {
		t.Errorf("the pins' version went %d to %d; want 6 moves", v0, v1)
	}
	if err := a.SaveSessionOption("T1", "C1", "1.000100", "argv", "", "", "", "", "", ""); err == nil {
		t.Error("an option with no column was written")
	}
	m, e, p, w, ch, fast, ok, err := b.SessionOptions("T1", "C1", "1.000100")
	if !ok || err != nil || m != "sonnet" || e != "high" || p != "acceptEdits" || w != "worktree" || ch != "on" || fast != "on" {
		t.Errorf("the other slk reads %q %q %q %q %q %q ok %v err %v", m, e, p, w, ch, fast, ok, err)
	}
	for _, other := range [][3]string{{"T1", "C1", "1.000200"}, {"T1", "C2", "1.000100"}, {"T2", "C1", "1.000100"}} {
		if _, _, _, _, _, _, ok, _ := b.SessionOptions(other[0], other[1], other[2]); ok {
			t.Errorf("%v reads another thread's options", other)
		}
	}
}
