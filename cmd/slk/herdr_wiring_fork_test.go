package main

import (
	"reflect"
	"testing"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/config"
	"github.com/gammons/slk/internal/ui"
)

// The Inbox reads the cache whether or not slk runs in herdr: slk gui
// turns herdr off, and a terminal slk may run outside it.
func TestWireHerdr_InboxStoreWithoutHerdr(t *testing.T) {
	for _, tc := range []struct {
		name string
		env  string
		cfg  config.Herdr
	}{
		{"herdr turned off", "1", config.Herdr{Disabled: true}},
		{"outside herdr", "", config.Herdr{}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("HERDR_ENV", tc.env)
			t.Setenv("HERDR_PANE_ID", "pane-1")
			db, err := cache.New(":memory:")
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			app := ui.NewApp()
			if hr, closeHerdr := wireHerdr(app, db, tc.cfg, nil); hr != nil || closeHerdr != nil {
				t.Fatal("wireHerdr wired herdr")
			}
			// The store is App's own; reflect reads it without an accessor
			// that only this test would call.
			store := reflect.ValueOf(app).Elem().FieldByName("threadPage").FieldByName("inbox").FieldByName("store")
			if store.IsNil() {
				t.Error("the Inbox has no cache: its asks, answers and done marks are never read, and e is refused")
			}
		})
	}
}
