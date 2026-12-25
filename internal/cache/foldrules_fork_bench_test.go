package cache_test

import (
	"fmt"
	"path/filepath"
	"testing"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/foldrules"
)

// The store of Folded messages at its fullest, 100 rules, one in four with
// a pattern: opening it
// with the cache, listing its rules, and one rule turned off and on.
// internal/foldrules/bench_test.go has the command that runs these.
func BenchmarkFolds_Store(b *testing.B) {
	path := filepath.Join(b.TempDir(), "cache.db")
	db, err := cache.New(path)
	if err != nil {
		b.Fatal(err)
	}
	book := foldrules.NewBook(db)
	var last string
	for i := range foldrules.MaxRules {
		r := foldrules.Rule{Name: fmt.Sprintf("Rule %d", i), On: true, Where: foldrules.WhereEverywhere, SenderStarts: "Deploy notices"}
		if i%4 == 0 {
			r.TextMatches = fmt.Sprintf(`deployed kiosk-%d [0-9a-f]{7}`, i)
		}
		c, err := book.Save("T1", r)
		if err != nil {
			b.Fatal(err)
		}
		last = c.Is.ID
	}
	b.Run("rows", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			if rows, err := db.FoldRules("T1"); err != nil || len(rows) != foldrules.MaxRules {
				b.Fatal(len(rows), err)
			}
		}
	})
	b.Run("list", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			if rules, err := book.Rules("T1"); err != nil || len(rules) != foldrules.MaxRules {
				b.Fatal(len(rules), err)
			}
		}
	})
	b.Run("turn", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; b.Loop(); i++ {
			if _, err := book.SetOn("T1", last, i%2 == 1); err != nil {
				b.Fatal(err)
			}
		}
	})
	if err := db.Close(); err != nil {
		b.Fatal(err)
	}
	b.Run("open", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			db, err := cache.New(path)
			if err != nil {
				b.Fatal(err)
			}
			db.Close()
		}
	})
}
