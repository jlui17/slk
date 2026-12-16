package ui

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
)

// W opens the page in the reader's browser through the links' opener,
// at the page's address with its token, and needs no herdr: no pane is
// installed here. A second W opens the same address again.
func TestThreadPageInBrowserKey_OpensThePageThroughTheLinksOpener(t *testing.T) {
	app := newTestApp(t, withSize(120, 30))
	t.Setenv(gui.AddrEnv, "")
	t.Cleanup(func() {
		if s := app.threadPage.server; s != nil {
			s.Close()
		}
	})
	// pressKey runs the reader listener W starts too: signals in hand let
	// it return (installThreadPagePane does the same for w).
	app.threadPage.joined = make(chan struct{}, 64)
	for len(app.threadPage.joined) < cap(app.threadPage.joined) {
		app.threadPage.joined <- struct{}{}
	}
	var opened []string
	app.setDesktopForTest(func(d *core.DesktopServiceFuncs) {
		d.Open = func(target string) error {
			opened = append(opened, target)
			return nil
		}
	})
	openTestThread(app, "looking")

	pressKey(t, app, keyPress('w'))

	if len(opened) != 1 || !pageURLShape.MatchString(opened[0]) {
		t.Fatalf("opened %q, want one http://localhost:<port>/<token>/", opened)
	}
	if opened[0] != app.threadPage.server.URL() {
		t.Errorf("opened %q, want the page's own address %q", opened[0], app.threadPage.server.URL())
	}
	if app.threadPage.paneID != "" {
		t.Errorf("paneID = %q, want no herdr pane", app.threadPage.paneID)
	}
	readThreadPage(t, app, opened[0])
	page := pageThread(t, opened[0])
	for _, want := range []string{"the receipt total is wrong", "looking"} {
		if !strings.Contains(page, want) {
			t.Errorf("the page in the browser lacks %q:\n%s", want, page)
		}
	}

	pressKey(t, app, keyPress('w'))
	if len(opened) != 2 || opened[1] != opened[0] {
		t.Errorf("opened %q, want the same address twice", opened)
	}
}
