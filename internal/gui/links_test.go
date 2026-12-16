package gui

import "testing"

// The links part names the workspace's subdomains for the page's
// script, escaped.
func TestLinksPartNamesTheSubdomains(t *testing.T) {
	store, srv := serveTest(t, nil)
	store.SetLinks(Links{Domains: []string{"acme", `a"b`}})
	_, body := get(t, srv.URL()+"part/links")
	if body != `<div data-domains="acme a&#34;b"></div>` {
		t.Errorf("links part %q", body)
	}
}
