package settings_test

import (
	"errors"
	"maps"
	"path/filepath"
	"sync"
	"testing"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/settings"
)

// open is a cache at dsn, as one slk holds it.
func open(t *testing.T, dsn string) *cache.DB {
	t.Helper()
	db, err := cache.New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return db
}

func resolver(t *testing.T, db settings.Store, config map[string]string) *settings.Resolver {
	t.Helper()
	r, err := settings.NewResolver(db, config)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func effective(t *testing.T, r *settings.Resolver, key string) settings.Value {
	t.Helper()
	v, err := r.Effective(key)
	if err != nil {
		t.Fatalf("Effective(%s): %v", key, err)
	}
	return v
}

func rows(t *testing.T, db *cache.DB) map[string]string {
	t.Helper()
	got, err := db.SettingOverrides()
	if err != nil {
		t.Fatal(err)
	}
	return got
}

// The order: the reader's override, else config.toml, else the default.
func TestEffective_OverrideThenConfigThenDefault(t *testing.T) {
	db := open(t, filepath.Join(t.TempDir(), "cache.db"))
	r := resolver(t, db, map[string]string{settings.TimestampFormat: "3:04 PM", settings.SortDMsByRecency: "false"})

	if got := effective(t, r, settings.TimestampFormat); got.Value != "3:04 PM" || got.Source != settings.FromDefault {
		t.Errorf("config.toml with the default: %+v; want the default, from default", got)
	}
	if got := effective(t, r, settings.SortDMsByRecency); got.Value != "false" || got.Source != settings.FromConfig {
		t.Errorf("config.toml sets A to Z: %+v; want false, from config", got)
	}
	if got := effective(t, r, settings.PageLook); got.Value != "t3" || got.Source != settings.FromDefault {
		t.Errorf("a setting only the page has: %+v; want t3, from default", got)
	}

	if err := r.Set(settings.SortDMsByRecency, "true"); err != nil {
		t.Fatal(err)
	}
	if got := effective(t, r, settings.SortDMsByRecency); got.Value != "true" || got.Source != settings.FromOverride {
		t.Errorf("after the reader chose Recent first: %+v; want true, from override", got)
	}
	if err := r.Reset(settings.SortDMsByRecency); err != nil {
		t.Fatal(err)
	}
	if got := effective(t, r, settings.SortDMsByRecency); got.Value != "false" || got.Source != settings.FromConfig {
		t.Errorf("after Reset: %+v; want config.toml's false again", got)
	}
	if got := rows(t, db); len(got) != 0 {
		t.Errorf("after Reset the table holds %v; want no row", got)
	}
}

// config.toml may hold a clock layout Settings has no choice for: it
// is obeyed as before, and Settings can still change it.
func TestEffective_ConfigValueWithNoChoice(t *testing.T) {
	db := open(t, filepath.Join(t.TempDir(), "cache.db"))
	r := resolver(t, db, map[string]string{settings.TimestampFormat: "15:04:05"})
	if got := effective(t, r, settings.TimestampFormat); got.Value != "15:04:05" || got.Source != settings.FromConfig || got.Started != "15:04:05" {
		t.Errorf("%+v; want config.toml's layout, from config, as slk started with it", got)
	}
	if err := r.Set(settings.TimestampFormat, "15:04:05"); err == nil {
		t.Error("Settings wrote a layout that is none of its choices")
	}
	if err := r.Set(settings.TimestampFormat, "15:04"); err != nil {
		t.Fatal(err)
	}
	if got := effective(t, r, settings.TimestampFormat); got.Value != "15:04" || got.Source != settings.FromOverride {
		t.Errorf("after 24-hour: %+v", got)
	}
}

// Every write is checked against the registry: a key that is no
// setting and a value the setting may not be are refused with a
// sentence, and nothing is written.
func TestSet_RefusesWhatTheRegistryDoesNotHold(t *testing.T) {
	db := open(t, filepath.Join(t.TempDir(), "cache.db"))
	r := resolver(t, db, nil)
	r.Allow(settings.PageTheme, func() []string { return []string{"default", "grove", "ocean"} })
	for name, write := range map[string]func() error{
		"a key that is no setting":        func() error { return r.Set("claude_code.permission_mode", "bypassPermissions") },
		"a reset of a key that is none":   func() error { return r.Reset("gui.port") },
		"a value that is no choice":       func() error { return r.Set(settings.PageLook, "t4") },
		"an empty value":                  func() error { return r.Set(settings.PageLook, "") },
		"a theme that is not here":        func() error { return r.Set(settings.PageTheme, "harbor-night") },
		"a choice's label, not its value": func() error { return r.Set(settings.TimestampFormat, "24-hour") },
	} {
		err := write()
		var refusal *settings.Refusal
		if !errors.As(err, &refusal) || refusal.Why == "" {
			t.Errorf("%s: %v; want a refusal that says why", name, err)
		}
	}
	if _, err := r.Effective("gui.port"); err == nil {
		t.Error("Effective answered for a key that is no setting")
	}
	if got := rows(t, db); len(got) != 0 {
		t.Errorf("the refused writes left %v; want no row", got)
	}
}

// Changed means differs from what Reset gives: choosing the value a
// reset would give takes the row away, whichever of config.toml and the
// default that is.
func TestSet_TheFallbackValueDeletesTheRow(t *testing.T) {
	db := open(t, filepath.Join(t.TempDir(), "cache.db"))
	r := resolver(t, db, map[string]string{settings.SortDMsByRecency: "false"})
	for _, w := range [][2]string{{settings.PageLook, "slk"}, {settings.SortDMsByRecency, "true"}} {
		if err := r.Set(w[0], w[1]); err != nil {
			t.Fatal(err)
		}
	}
	if got := rows(t, db); !maps.Equal(got, map[string]string{settings.PageLook: "slk", settings.SortDMsByRecency: "true"}) {
		t.Fatalf("two changed settings left %v", got)
	}
	for _, w := range [][2]string{{settings.PageLook, "t3"}, {settings.SortDMsByRecency, "false"}} {
		if err := r.Set(w[0], w[1]); err != nil {
			t.Fatal(err)
		}
		if got := effective(t, r, w[0]); got.Value != w[1] || got.Source == settings.FromOverride {
			t.Errorf("%s set to what Reset gives: %+v; want it not changed", w[0], got)
		}
	}
	if got := rows(t, db); len(got) != 0 {
		t.Errorf("the table holds %v; want no row", got)
	}
	// A row another slk left that equals the fallback reads as not
	// changed too.
	if err := db.SetSettingOverride(settings.PageLook, "t3"); err != nil {
		t.Fatal(err)
	}
	if got := effective(t, r, settings.PageLook); got.Source != settings.FromDefault {
		t.Errorf("a row equal to the default: %+v; want from default", got)
	}
}

// A saved value the setting may not be any more is not obeyed and not
// hidden: the value is what a reset gives, the saved one is named, and
// the row stays, so it holds again when it comes back.
func TestEffective_ASavedValueThatIsGoneIsNamed(t *testing.T) {
	db := open(t, filepath.Join(t.TempDir(), "cache.db"))
	r := resolver(t, db, nil)
	themes := []string{"default", "grove", "ocean", "harbor-night"}
	r.Allow(settings.PageTheme, func() []string { return themes })
	if err := r.Set(settings.PageTheme, "harbor-night"); err != nil {
		t.Fatal(err)
	}
	themes = themes[:3] // its file is gone
	want := settings.Value{Value: "default", Source: settings.FromDefault, Unavailable: "harbor-night"}
	if got := effective(t, r, settings.PageTheme); got != want {
		t.Errorf("the theme's file is gone: %+v; want %+v", got, want)
	}
	if got := rows(t, db); got[settings.PageTheme] != "harbor-night" {
		t.Errorf("the row is %q; want it kept", got[settings.PageTheme])
	}
	themes = append(themes, "harbor-night")
	if got := effective(t, r, settings.PageTheme); got.Value != "harbor-night" || got.Source != settings.FromOverride || got.Unavailable != "" {
		t.Errorf("the file is back: %+v; want harbor-night again", got)
	}
	// A value a newer slk wrote for a setting with fixed choices.
	if err := db.SetSettingOverride(settings.PageLook, "t4"); err != nil {
		t.Fatal(err)
	}
	if got := effective(t, r, settings.PageLook); got.Value != "t3" || got.Unavailable != "t4" {
		t.Errorf("a look this slk does not know: %+v; want t3 with t4 named", got)
	}
}

// A setting slk reads at its start carries the value this slk started
// with, whatever is saved afterwards.
func TestEffective_StartedIsWhatThisSlkStartedWith(t *testing.T) {
	dsn := filepath.Join(t.TempDir(), "cache.db")
	db := open(t, dsn)
	r := resolver(t, db, map[string]string{settings.TimestampFormat: "3:04 PM"})
	if err := r.Set(settings.TimestampFormat, "15:04"); err != nil {
		t.Fatal(err)
	}
	if got := effective(t, r, settings.TimestampFormat); got.Value != "15:04" || got.Started != "3:04 PM" {
		t.Errorf("after the change: %+v; want 15:04 saved and 3:04 PM started", got)
	}
	if got := effective(t, r, settings.PageLook); got.Started != "" {
		t.Errorf("a setting that needs no restart carries Started %q", got.Started)
	}
	// The next slk to start reads the saved value.
	next := resolver(t, open(t, dsn), map[string]string{settings.TimestampFormat: "3:04 PM"})
	if got := effective(t, next, settings.TimestampFormat); got.Value != "15:04" || got.Started != "15:04" {
		t.Errorf("the next slk: %+v; want 15:04 saved and started", got)
	}
}

// Two slks on one cache: each lookup reads the table, so one slk's
// write shows in the other's next lookup, and of two writes at once the
// last one wins in both.
func TestTwoSlksOnOneCache_TheLastWriteWinsInBoth(t *testing.T) {
	dsn := filepath.Join(t.TempDir(), "cache.db")
	a := resolver(t, open(t, dsn), nil)
	b := resolver(t, open(t, dsn), nil)
	themes := func() []string { return []string{"default", "grove", "ocean"} }
	a.Allow(settings.PageTheme, themes)
	b.Allow(settings.PageTheme, themes)

	if err := a.Set(settings.PageTheme, "ocean"); err != nil {
		t.Fatal(err)
	}
	if got := effective(t, b, settings.PageTheme); got.Value != "ocean" || got.Source != settings.FromOverride {
		t.Errorf("the other slk reads %+v; want the first slk's dark", got)
	}
	if err := b.Reset(settings.PageTheme); err != nil {
		t.Fatal(err)
	}
	if got := effective(t, a, settings.PageTheme); got.Value != "default" || got.Source != settings.FromDefault {
		t.Errorf("after the other slk's reset the first reads %+v; want system", got)
	}

	var wg sync.WaitGroup
	for i, w := range []struct {
		r     *settings.Resolver
		theme string
		look  string
	}{{a, "grove", "slk"}, {b, "ocean", "t3"}} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for range 50 {
				if err := w.r.Set(settings.PageTheme, w.theme); err != nil {
					t.Errorf("slk %d writes the theme: %v", i, err)
				}
				if err := w.r.Set(settings.PageLook, w.look); err != nil {
					t.Errorf("slk %d writes the look: %v", i, err)
				}
				if _, err := w.r.Effective(settings.PageTheme); err != nil {
					t.Errorf("slk %d reads the theme: %v", i, err)
				}
			}
		}()
	}
	wg.Wait()
	for _, key := range []string{settings.PageTheme, settings.PageLook} {
		inA, inB := effective(t, a, key), effective(t, b, key)
		if inA != inB {
			t.Errorf("%s: one slk reads %+v and the other %+v", key, inA, inB)
		}
	}
	if got := effective(t, a, settings.PageTheme).Value; got != "grove" && got != "ocean" {
		t.Errorf("the theme is %q; want one of the two written", got)
	}
}

// failing is a store that does not answer.
type failing struct{}

func (failing) SettingOverrides() (map[string]string, error) { return nil, errors.New("disk gone") }
func (failing) SetSettingOverride(string, string) error      { return errors.New("disk gone") }
func (failing) ResetSettingOverride(string) error            { return errors.New("disk gone") }

// A store that does not answer: the lookup says so and gives what a
// reset gives, and a write's error is not a refusal.
func TestEffective_AStoreThatDoesNotAnswer(t *testing.T) {
	r, err := settings.NewResolver(failing{}, map[string]string{settings.TimestampFormat: "15:04"})
	if err == nil {
		t.Error("NewResolver said nothing of a store that does not answer")
	}
	got, err := r.Effective(settings.TimestampFormat)
	if err == nil || got.Value != "15:04" || got.Source != settings.FromConfig || got.Started != "15:04" {
		t.Errorf("%+v %v; want config.toml's value and the error", got, err)
	}
	var refusal *settings.Refusal
	if err := r.Set(settings.PageLook, "slk"); err == nil || errors.As(err, &refusal) {
		t.Errorf("a failed write: %v; want an error that is no refusal", err)
	}
}
