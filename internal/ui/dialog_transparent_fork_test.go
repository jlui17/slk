package ui

import (
	"strings"
	"testing"
	"time"

	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/config"
	"github.com/gammons/slk/internal/ui/appshortcuts"
	"github.com/gammons/slk/internal/ui/pinsbookmarks"
	"github.com/gammons/slk/internal/ui/profilecard"
	"github.com/gammons/slk/internal/ui/styles"
)

// The fork's dialogs stay solid with the transparent background on, as
// upstream's do: each draws exactly as it does with the option off.
func TestForkDialogsStaySolidWithTheTransparentBackground(t *testing.T) {
	t.Cleanup(func() {
		styles.SetTransparentBackground(false)
		styles.Apply("dark", config.Theme{})
	})

	var card profilecard.Model
	card.Open(profilecard.Profile{UserID: "U1", RealName: "Alice Example", Title: "Engineer", Presence: "active", TZ: "UTC"},
		func() time.Time { return time.Unix(1_700_000_000, 0) })

	var pins pinsbookmarks.Model
	pins.Open("#general", pinsbookmarks.Pins)
	pins.SetError(pinsbookmarks.Pins, "not_in_channel")
	pins.SetBookmarks(nil)

	form, err := appshortcuts.ParseView(capturedViewOpened(t, "web-1").View)
	if err != nil {
		t.Fatal(err)
	}
	var shortcuts appshortcuts.Model
	shortcuts.OpenForm(appshortcuts.NewForm(form))

	home, _, _ := appHomeApp(t)
	selectColony(home)
	for range 4 {
		homeKey(home, "j") // Review the next 3, which asks to confirm
	}
	homeKey(home, "enter")

	dialogs := []struct {
		name, shows string
		draw        func() string
	}{
		{"profile card", "Alice Example", func() string { return card.ViewOverlay(100, 30, "") }},
		{"pins and bookmarks", "Couldn't load", func() string { return pins.ViewOverlay(100, 30, "") }},
		{"app shortcut form", "Annotate Claude's work", func() string { return shortcuts.ViewOverlay(100, 30, "") }},
		{"App Home confirm", "Start 3 reviews?", func() string { return home.appHome.model.ConfirmBox(100) }},
	}
	for _, d := range dialogs {
		t.Run(d.name, func(t *testing.T) {
			styles.SetTransparentBackground(false)
			styles.Apply("dark", config.Theme{})
			opaque := d.draw()
			if !strings.Contains(ansi.Strip(opaque), d.shows) {
				t.Fatalf("the dialog does not show %q:\n%s", d.shows, ansi.Strip(opaque))
			}
			styles.SetTransparentBackground(true)
			styles.Apply("dark", config.Theme{})
			if got := d.draw(); got != opaque {
				t.Errorf("drawn differently with the transparent background:\nopaque:      %q\ntransparent: %q", opaque, got)
			}
		})
	}
}
