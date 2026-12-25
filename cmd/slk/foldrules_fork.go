package main

import (
	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/foldrules"
	"github.com/gammons/slk/internal/ui"
)

// wireFoldRules gives the App the rules of Folded messages (docs/fork.md,
// "Folded messages"), kept in the cache database.
func wireFoldRules(app *ui.App, db *cache.DB) {
	app.SetFoldRules(foldrules.NewBook(db))
}
