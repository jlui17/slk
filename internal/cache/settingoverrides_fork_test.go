package cache

import (
	"maps"
	"path/filepath"
	"slices"
	"testing"
)

// A changed setting is one row, read by every slk on the cache at its
// next lookup; the last write wins and a reset takes the row away.
func TestSettingOverrides_KeptAcrossSlks(t *testing.T) {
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
	if got, err := a.SettingOverrides(); err != nil || len(got) != 0 {
		t.Fatalf("a new cache holds %v %v; want no changed setting", got, err)
	}
	for _, w := range []struct {
		db         *DB
		key, value string
	}{{a, "page.theme", "dark"}, {b, "page.look", "slk"}, {b, "page.theme", "harbor-night"}} {
		if err := w.db.SetSettingOverride(w.key, w.value); err != nil {
			t.Fatal(err)
		}
	}
	want := map[string]string{"page.theme": "harbor-night", "page.look": "slk"}
	for name, db := range map[string]*DB{"the slk that wrote first": a, "the other slk": b} {
		if got, err := db.SettingOverrides(); err != nil || !maps.Equal(got, want) {
			t.Errorf("%s reads %v %v; want %v", name, got, err, want)
		}
	}
	if err := a.ResetSettingOverride("page.theme"); err != nil {
		t.Fatal(err)
	}
	if err := a.ResetSettingOverride("page.theme"); err != nil {
		t.Errorf("a reset of a setting with no row: %v", err)
	}
	if got, err := b.SettingOverrides(); err != nil || !maps.Equal(got, map[string]string{"page.look": "slk"}) {
		t.Errorf("after the reset the other slk reads %v %v; want only page.look", got, err)
	}
}

// An older slk on the same cache never reads the table: its start and
// its writes leave the rows as they were, and it works as before.
func TestOlderSlk_LeavesSettingOverridesAsTheyWere(t *testing.T) {
	dsn := filepath.Join(t.TempDir(), "cache.db")
	newer, err := New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer newer.Close()
	if err := newer.SetSettingOverride("page.theme", "dark"); err != nil {
		t.Fatal(err)
	}
	before := rowsWhere(t, newer.conn, "setting_overrides", "1")

	older := openOlder(t, dsn)
	if err := older.MarkAgentThread("T1", "C1", "1765300000.000100"); err != nil {
		t.Fatalf("the older slk pins a thread: %v", err)
	}
	if pins, err := older.PinnedThreads("T1"); err != nil || len(pins) != 1 {
		t.Errorf("the older slk lists %v %v; want its one pin", pins, err)
	}
	older.start(t) // a second start of it
	if after := rowsWhere(t, newer.conn, "setting_overrides", "1"); !slices.Equal(after, before) {
		t.Errorf("the older slk changed the settings.\nbefore: %v\nafter:  %v", before, after)
	}
	if got, err := newer.SettingOverrides(); err != nil || got["page.theme"] != "dark" {
		t.Errorf("the newer slk reads %v %v; want page.theme dark", got, err)
	}
}
