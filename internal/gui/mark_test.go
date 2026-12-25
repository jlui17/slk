package gui

import (
	"net/http"
	"strings"
	"testing"
)

// The page names its mark as the tab's icon, and the server serves it as
// it serves the page's other assets: under the token, as an SVG, with the
// same Cache-Control as a stylesheet.
func TestServerServesTheMarkAsTheTabsIcon(t *testing.T) {
	_, srv := serveTest(t, nil)
	if _, page := get(t, srv.URL()); !strings.Contains(page, `<link rel="icon" type="image/svg+xml" href="t3slack.svg">`) {
		t.Errorf("the page names no icon:\n%.600s", page)
	}
	css, _ := get(t, srv.URL()+"page.css")
	resp, body := get(t, srv.URL()+"t3slack.svg")
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "image/svg+xml" || !strings.HasPrefix(body, "<svg ") {
		t.Errorf("GET t3slack.svg: %d %q %.40q", resp.StatusCode, resp.Header.Get("Content-Type"), body)
	}
	if got, want := resp.Header.Get("Cache-Control"), css.Header.Get("Cache-Control"); got != want || got == "" {
		t.Errorf("t3slack.svg's Cache-Control %q, want page.css's %q", got, want)
	}
}

// The sidebar's top draws the same file inline, then the name and the
// workspace, then the button that closes the sidebar.
func TestPinnedTopDrawsTheMarkTheNameAndTheWorkspace(t *testing.T) {
	file, err := assets.ReadFile("assets/t3slack.svg")
	if err != nil {
		t.Fatal(err)
	}
	got := renderPinned(PinnedSidebar{TeamID: "T1", Workspace: "Tidewater <Bikes>"})
	want := `<div class="pn-ws"><svg class="pn-mark" aria-hidden="true" ` + strings.TrimPrefix(strings.TrimSpace(string(file)), "<svg ") +
		`<span class="pn-app">T3Slack</span><span class="pn-wsn">Tidewater &lt;Bikes&gt;</span>` +
		`<button type="button" class="pn-shut" tabindex="-1" aria-label="Close the sidebar" title="Close the sidebar">`
	if !strings.Contains(got, want) {
		t.Errorf("the sidebar's top is not the mark, the name, the workspace and the Close button:\n%.900s", got)
	}
}
