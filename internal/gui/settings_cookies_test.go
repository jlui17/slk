package gui

import (
	"io"
	"maps"
	"net/http"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/settings"
)

// Before Settings the page kept the look and the theme in two cookies.
// The page slk serves to a request that still carries them is the one he
// had: each cookie's value is written as the setting, once, and the
// cookie is dropped. A setting he changed since stands, a value slk does
// not allow is dropped unwritten, and a cache that did not answer leaves
// the cookie for the next load.
func TestIndexCarriesTheOldCookiesOver(t *testing.T) {
	open := func(t *testing.T, srv *Server, cookies string) (root string, dropped []string) {
		t.Helper()
		req, err := http.NewRequest(http.MethodGet, srv.URL(), nil)
		if err != nil {
			t.Fatal(err)
		}
		if cookies != "" {
			req.Header.Set("Cookie", cookies)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		body, _ := io.ReadAll(resp.Body)
		at := strings.Index(string(body), "<html ")
		if resp.StatusCode != 200 || at < 0 {
			t.Fatalf("%d %.120s", resp.StatusCode, body)
		}
		for _, c := range resp.Cookies() {
			if c.MaxAge < 0 && c.Value == "" && c.Path == "/" {
				dropped = append(dropped, c.Name)
			} else {
				t.Errorf("the page set a cookie: %+v", c)
			}
		}
		return string(body[at : at+strings.Index(string(body[at:]), ">")+1]), dropped
	}
	for _, c := range []struct {
		name    string
		rows    rowStore
		cookies string
		want    rowStore
		root    []string
		dropped string
	}{
		{
			name: "a look and a custom theme", rows: rowStore{},
			cookies: "slk.page.look=slk; slk.page.theme=harbor-night",
			want:    rowStore{settings.PageLook: "slk", settings.PageTheme: "harbor-night"},
			root:    []string{`data-look="slk"`, `data-theme-id="harbor-night"`, `data-theme-mode="system"`},
			dropped: "slk.page.look slk.page.theme",
		},
		{
			name: "dark is the Mode now", rows: rowStore{},
			cookies: "slk.page.theme=dark",
			want:    rowStore{settings.PageMode: "dark"},
			root:    []string{`data-look="t3"`, `data-theme-id="default"`, `data-theme-mode="dark"`},
			dropped: "slk.page.theme",
		},
		{
			name: "a setting he changed since stands", rows: rowStore{settings.PageLook: "slk", settings.PageTheme: "grove"},
			cookies: "slk.page.look=t3; slk.page.theme=harbor-night",
			want:    rowStore{settings.PageLook: "slk", settings.PageTheme: "grove"},
			root:    []string{`data-look="slk"`, `data-theme-id="grove"`},
			dropped: "slk.page.look slk.page.theme",
		},
		{
			name: "a theme he changed since leaves the old Mode unwritten too", rows: rowStore{settings.PageTheme: "grove"},
			cookies: "slk.page.theme=dark",
			want:    rowStore{settings.PageTheme: "grove"},
			root:    []string{`data-theme-id="grove"`, `data-theme-mode="system"`},
			dropped: "slk.page.theme",
		},
		{
			name: "a theme whose file is gone, and a look that is none", rows: rowStore{},
			cookies: "slk.page.look=neon; slk.page.theme=no-such-theme",
			want:    rowStore{},
			root:    []string{`data-look="t3"`, `data-theme-id="default"`},
			dropped: "slk.page.look slk.page.theme",
		},
		{
			name: "the page's other cookies are not slk's to read", rows: rowStore{},
			cookies: "slk.page.list=300; slk.page.themes=dark",
			want:    rowStore{},
			root:    []string{`data-look="t3"`, `data-theme-mode="system"`},
		},
	} {
		t.Run(c.name, func(t *testing.T) {
			_, srv := serveTest(t, nil)
			srv.SetSettings(testResolver(t, c.rows, nil))
			root, dropped := open(t, srv, c.cookies)
			if !maps.Equal(c.rows, c.want) {
				t.Errorf("slk keeps %v, want %v", c.rows, c.want)
			}
			for _, attr := range c.root {
				if !strings.Contains(root, " "+attr) {
					t.Errorf("the page served lacks %s: %s", attr, root)
				}
			}
			if got := strings.Join(dropped, " "); got != c.dropped {
				t.Errorf("dropped %q, want %q", got, c.dropped)
			}
			// Once: the browser sends the cookies no more, and nothing is
			// written or dropped again.
			was := maps.Clone(c.rows)
			if _, dropped := open(t, srv, ""); len(dropped) != 0 || !maps.Equal(c.rows, was) {
				t.Errorf("the next load dropped %v and left %v, want nothing and %v", dropped, c.rows, was)
			}
		})
	}

	t.Run("a cache that did not answer leaves the cookies", func(t *testing.T) {
		_, srv := serveTest(t, nil)
		r, _ := settings.NewResolver(deadStore{}, nil)
		srv.SetSettings(r)
		if _, dropped := open(t, srv, "slk.page.look=slk; slk.page.theme=dark"); len(dropped) != 0 {
			t.Errorf("dropped %v with nothing written", dropped)
		}
	})

	t.Run("a server with no settings reads no cookie", func(t *testing.T) {
		_, srv := serveTest(t, nil)
		if root, dropped := open(t, srv, "slk.page.look=slk"); len(dropped) != 0 || root != `<html lang="en" data-look="t3">` {
			t.Errorf("dropped %v, root %s", dropped, root)
		}
	})
}

// countingStore counts the writes slk makes to the changed settings.
type countingStore struct {
	rowStore
	writes int
}

func (s *countingStore) SetSettingOverride(key, value string) error {
	s.writes++
	return s.rowStore.SetSettingOverride(key, value)
}

func (s *countingStore) ResetSettingOverride(key string) error {
	s.writes++
	return s.rowStore.ResetSettingOverride(key)
}

// pageWith asks for the page as the browser does, with method and the
// cookies, and says which cookies the answer drops.
func pageWith(t *testing.T, srv *Server, method, cookies string) (dropped []string) {
	t.Helper()
	req, err := http.NewRequest(method, srv.URL(), nil)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Cookie", cookies)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		t.Fatalf("%s the page: %d", method, resp.StatusCode)
	}
	for _, c := range resp.Cookies() {
		dropped = append(dropped, c.Name)
	}
	return dropped
}

// A cookie that holds the value already in effect is dropped with no
// write: the page asked for again and again writes nothing each time.
func TestIndexCarryOverWritesNothingForTheValueInEffect(t *testing.T) {
	store := &countingStore{rowStore: rowStore{settings.PageTheme: "grove"}}
	resolver, err := settings.NewResolver(store, nil)
	if err != nil {
		t.Fatal(err)
	}
	resolver.Allow(settings.PageTheme, func() []string { return []string{"default", "grove"} })
	_, srv := serveTest(t, nil)
	srv.SetSettings(resolver)
	for load := 1; load <= 5; load++ {
		// The look's default, and a theme he has since changed.
		if got := strings.Join(pageWith(t, srv, http.MethodGet, "slk.page.look=t3; slk.page.theme=grove"), " "); got != "slk.page.look slk.page.theme" {
			t.Errorf("load %d dropped %q, want both cookies", load, got)
		}
	}
	if store.writes != 0 {
		t.Errorf("five loads made %d writes to the store, want none", store.writes)
	}
	delete(store.rowStore, settings.PageTheme)
	// A theme's cookie that names the default theme, with nothing changed.
	pageWith(t, srv, http.MethodGet, "slk.page.theme=default")
	if store.writes != 0 || len(store.rowStore) != 0 {
		t.Errorf("a cookie of the default theme made %d writes and left %v", store.writes, store.rowStore)
	}
}

// Only a GET of the page carries the cookies over: a HEAD reads nothing
// of them, writes nothing and drops nothing.
func TestIndexCarriesCookiesOverOnGetOnly(t *testing.T) {
	rows := rowStore{}
	_, srv := serveTest(t, nil)
	srv.SetSettings(testResolver(t, rows, nil))
	if dropped := pageWith(t, srv, http.MethodHead, "slk.page.look=slk; slk.page.theme=dark"); len(dropped) != 0 || len(rows) != 0 {
		t.Errorf("a HEAD dropped %v and wrote %v, want nothing", dropped, rows)
	}
	if dropped := pageWith(t, srv, http.MethodGet, "slk.page.look=slk; slk.page.theme=dark"); len(dropped) != 2 || !maps.Equal(rows, rowStore{settings.PageLook: "slk", settings.PageMode: "dark"}) {
		t.Errorf("a GET dropped %v and wrote %v, want both cookies carried", dropped, rows)
	}
}
