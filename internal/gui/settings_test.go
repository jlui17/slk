package gui

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/settings"
)

// rowStore is the changed settings in memory.
type rowStore map[string]string

func (s rowStore) SettingOverrides() (map[string]string, error) { return s, nil }
func (s rowStore) SetSettingOverride(key, value string) error   { s[key] = value; return nil }
func (s rowStore) ResetSettingOverride(key string) error        { delete(s, key); return nil }

func testResolver(t *testing.T, rows rowStore, config map[string]string) *settings.Resolver {
	t.Helper()
	r, err := settings.NewResolver(rows, config)
	if err != nil {
		t.Fatal(err)
	}
	r.Allow(settings.PageTheme, func() []string { return []string{"default", "grove", "harbor-night"} })
	return r
}

func readSettings(t *testing.T, srv *Server) map[string]PageSetting {
	t.Helper()
	resp, body := get(t, srv.URL()+"settings")
	var a struct{ Settings []PageSetting }
	if resp.StatusCode != 200 || json.Unmarshal([]byte(body), &a) != nil {
		t.Fatalf("%d %s", resp.StatusCode, body)
	}
	out := map[string]PageSetting{}
	for _, s := range a.Settings {
		out[s.Key] = s
	}
	if len(out) != len(settings.Registry) {
		t.Fatalf("GET settings gave %d settings; the registry holds %d", len(out), len(settings.Registry))
	}
	return out
}

// GET settings asks the resolver as each request arrives: a write made
// behind the server's back (another slk's) shows in the next answer,
// with where each value comes from, a saved value that is gone, and the
// value slk started with.
func TestSettingsRouteAsksTheResolverEachTime(t *testing.T) {
	rows := rowStore{}
	_, srv := serveTest(t, nil)
	srv.SetSettings(testResolver(t, rows, map[string]string{settings.TimestampFormat: "3:04 PM", settings.SortDMsByRecency: "false"}))

	got := readSettings(t, srv)
	if s := got[settings.PageTheme]; s.Value != "default" || s.Source != settings.FromDefault || s.Section != "Appearance" || s.Label != "Theme" || len(s.Choices) != 0 || s.Choices == nil {
		t.Errorf("the theme: %+v", s)
	}
	if s := got[settings.SortDMsByRecency]; s.Value != "false" || s.Source != settings.FromConfig || len(s.Choices) != 2 || s.Choices[0] != (settings.Choice{Value: "true", Label: "Recent first"}) {
		t.Errorf("the order config.toml sets: %+v", s)
	}
	if s := got[settings.TimestampFormat]; !s.Restart || s.Started != "3:04 PM" || s.Value != "3:04 PM" {
		t.Errorf("the time format: %+v", s)
	}

	rows[settings.PageTheme] = "harbor-night"
	rows[settings.PageLook] = "t4" // a look this slk does not know
	rows[settings.TimestampFormat] = "15:04"
	got = readSettings(t, srv)
	if s := got[settings.PageTheme]; s.Value != "harbor-night" || s.Source != settings.FromOverride {
		t.Errorf("after another slk's write, the theme: %+v", s)
	}
	if s := got[settings.PageLook]; s.Value != "t3" || s.Unavailable != "t4" {
		t.Errorf("a saved look that is gone: %+v", s)
	}
	if s := got[settings.TimestampFormat]; s.Value != "15:04" || s.Started != "3:04 PM" || s.Source != settings.FromOverride {
		t.Errorf("a time format saved after the start: %+v", s)
	}
	if resp, _ := get(t, strings.TrimSuffix(srv.URL(), "/")+"x/settings"); resp.StatusCode != 404 {
		t.Errorf("without the token: %d", resp.StatusCode)
	}

	// A clock layout config.toml holds that is none of the choices comes
	// with what it shows, in a reader's words; a choice needs none.
	srv.SetSettings(testResolver(t, rowStore{}, map[string]string{settings.TimestampFormat: "15:04:05", settings.SortDMsByRecency: "false"}))
	got = readSettings(t, srv)
	if s := got[settings.TimestampFormat]; s.Value != "15:04:05" || s.Source != settings.FromConfig || s.Words != "24-hour clock with seconds" {
		t.Errorf("a clock layout of config.toml with seconds: %+v", s)
	}
	if s := got[settings.SortDMsByRecency]; s.Words != "" {
		t.Errorf("a value that is one of the choices has words of its own: %+v", s)
	}
}

// deadStore is a cache that does not answer.
type deadStore struct{}

func (deadStore) SettingOverrides() (map[string]string, error) {
	return nil, errors.New("database is locked")
}
func (deadStore) SetSettingOverride(key, value string) error { return errors.New("database is locked") }
func (deadStore) ResetSettingOverride(key string) error      { return errors.New("database is locked") }

// A cache that does not answer is said, not shown as nothing changed:
// the answer carries what a reset gives and a sentence that says so.
func TestSettingsRouteSaysTheCacheDidNotAnswer(t *testing.T) {
	_, srv := serveTest(t, nil)
	r, _ := settings.NewResolver(deadStore{}, map[string]string{settings.TimestampFormat: "15:04"})
	srv.SetSettings(r)
	_, body := get(t, srv.URL()+"settings")
	var a struct {
		Settings []PageSetting
		Failed   string
	}
	if err := json.Unmarshal([]byte(body), &a); err != nil {
		t.Fatal(err)
	}
	if want := "slk could not read the settings you changed. These are the ones it starts with."; a.Failed != want {
		t.Errorf("failed %q, want %q", a.Failed, want)
	}
	if len(a.Settings) != len(settings.Registry) {
		t.Errorf("%d settings, want the registry's %d", len(a.Settings), len(settings.Registry))
	}

	srv.SetSettings(testResolver(t, rowStore{}, nil))
	if _, body := get(t, srv.URL()+"settings"); strings.Contains(body, `"failed"`) {
		t.Errorf("a cache that answers: %s", body)
	}
}

// The frame carries both of what slk writes on it as it serves it: the
// settings on its root, and the view a pinned thread open in slk starts
// the page in (firstview.go).
func TestIndexCarriesTheSettingsAndTheFirstView(t *testing.T) {
	store, srv := serveTest(t, nil)
	srv.SetMoves(nil)
	srv.SetSettings(testResolver(t, rowStore{settings.PageLook: "slk"}, nil))
	store.SetPinned(PinnedSidebar{TeamID: "T1", Open: "C1/1700000000.000100"})
	_, body := get(t, srv.URL())
	if !strings.Contains(body, ` data-look="slk"`) || !strings.Contains(body, frameInThread) {
		t.Errorf("the page lacks the look the reader set, or the thread view of the open pinned thread: %.300s", body)
	}
}

// The outcome of a save carries the setting's row only when the cache
// gave it: a row it could not read would be what a reset gives, which
// the page would show in place of the value it just saved.
func TestASavesOutcomeCarriesNoRowTheCacheDidNotGive(t *testing.T) {
	r, _ := settings.NewResolver(deadStore{}, nil)
	if got := PageSettingJSON(r, settings.PageComposeEnter); got != "" {
		t.Errorf("with a cache that does not answer the outcome carries %s, want no row", got)
	}
	if got := PageSettingJSON(testResolver(t, rowStore{settings.PageComposeEnter: settings.ComposeEnterNewLine}, nil), settings.PageComposeEnter); !strings.Contains(got, `"value":"newline"`) {
		t.Errorf("with a cache that answers the outcome lacks the row as it is: %s", got)
	}
}

// A cache that does not answer as slk serves the page says nothing of
// what the reader chose for Enter: the root says Enter starts a new
// line, under which no Enter sends a message for someone who chose that,
// and every other setting is what a reset gives.
func TestIndexSaysEnterStartsALineWhenTheCacheDidNotAnswer(t *testing.T) {
	_, srv := serveTest(t, nil)
	r, _ := settings.NewResolver(deadStore{}, nil)
	srv.SetSettings(r)
	_, body := get(t, srv.URL())
	for _, want := range []string{` data-compose-enter="newline"`, ` data-look="t3"`} {
		if !strings.Contains(body, want) {
			at := strings.Index(body, "<html ")
			t.Errorf("the root lacks%s: %.300s", want, body[max(at, 0):])
		}
	}
}

// The page's frame carries every setting the page's files read on its
// root element, under the attribute the registry names for it, as it is
// when the page is asked for, so the first paint has them.
func TestIndexCarriesEveryPageSetting(t *testing.T) {
	rows := rowStore{}
	_, srv := serveTest(t, nil)
	root := func() string {
		t.Helper()
		_, body := get(t, srv.URL())
		at := strings.Index(body, "<html ")
		if at < 0 {
			t.Fatalf("the page has no root element: %.120s", body)
		}
		return body[at : at+strings.Index(body[at:], ">")+1]
	}
	if got := root(); got != `<html lang="en" data-look="t3">` {
		t.Fatalf("with no resolver the root is not index.html's: %s", got)
	}
	resolver := testResolver(t, rows, nil)
	srv.SetSettings(resolver)
	holds := func(when string, want ...string) {
		t.Helper()
		got := root()
		attrs := 0
		for _, st := range settings.Registry {
			if st.PageAttr == "" {
				continue
			}
			attrs++
			v, _ := resolver.Effective(st.Key)
			if !strings.Contains(got, " "+st.PageAttr+`="`+v.Value+`"`) {
				t.Errorf("%s: the root lacks %s=%q (%s): %s", when, st.PageAttr, v.Value, st.Key, got)
			}
		}
		if n := strings.Count(got, `="`); n != attrs+1 {
			t.Errorf("%s: the root holds %d attributes, want lang and one for each of the %d settings the page reads: %s", when, n, attrs, got)
		}
		for _, w := range want {
			if !strings.Contains(got, " "+w) {
				t.Errorf("%s: the root lacks %s: %s", when, w, got)
			}
		}
	}
	holds("with nothing changed", `data-look="t3"`, `data-theme-id="default"`)
	rows[settings.PageLook], rows[settings.PageTheme] = "slk", "harbor-night"
	holds("with both changed", `data-look="slk"`, `data-theme-id="harbor-night"`)
	// A saved theme that is gone is not written: the root has what a
	// reset gives.
	rows[settings.PageTheme] = "removed-theme"
	holds("with a theme that is gone", `data-look="slk"`, `data-theme-id="default"`)
}

// The answer GET settings gives with nothing changed, which the page's
// checks start from (tools/pagetest/lib.mjs).
//
//	tools/go.sh test ./internal/gui -run TestSettingsFixture -args -write-fixtures
func TestSettingsFixture(t *testing.T) {
	r := testResolver(t, rowStore{}, map[string]string{settings.TimestampFormat: "3:04 PM", settings.SortDMsByRecency: "true"})
	body, err := json.MarshalIndent(PageSettings(r), "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	checkFixture(t, "settings", "answer.json", string(body)+"\n")
}
