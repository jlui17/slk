package main

import (
	"go/ast"
	"go/parser"
	"go/token"
	"path/filepath"
	"testing"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/config"
	"github.com/gammons/slk/internal/settings"
)

// A slk that starts reads the settings the page's Settings changed:
// they come before config.toml's values in every reader of cfg, and the
// resolver still knows what config.toml said, which is what Reset gives.
func TestApplySettings_ChangedSettingsComeBeforeConfig(t *testing.T) {
	db, err := cache.New(filepath.Join(t.TempDir(), "cache.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	cfg := config.Default()
	cfg.Sidebar.SortDMsByRecency = false // config.toml says A to Z

	applySettings(db, &cfg)
	if cfg.Appearance.TimestampFormat != "3:04 PM" || cfg.Sidebar.SortDMsByRecency {
		t.Errorf("with nothing changed: %q recent=%v; want config.toml's values", cfg.Appearance.TimestampFormat, cfg.Sidebar.SortDMsByRecency)
	}

	for key, value := range map[string]string{settings.TimestampFormat: "15:04", settings.SortDMsByRecency: "true"} {
		if err := db.SetSettingOverride(key, value); err != nil {
			t.Fatal(err)
		}
	}
	r := applySettings(db, &cfg)
	if cfg.Appearance.TimestampFormat != "15:04" || !cfg.Sidebar.SortDMsByRecency {
		t.Errorf("with both changed: %q recent=%v; want 15:04 and recent first", cfg.Appearance.TimestampFormat, cfg.Sidebar.SortDMsByRecency)
	}
	if uiSettingsFromConfig(cfg).TimestampFormat != "15:04" || !uiSettingsFromConfig(cfg).SidebarStyle.SortDMsByRecency {
		t.Error("the App's settings do not carry the changed values")
	}
	if err := r.Reset(settings.SortDMsByRecency); err != nil {
		t.Fatal(err)
	}
	if v, err := r.Effective(settings.SortDMsByRecency); err != nil || v.Value != "false" || v.Source != settings.FromConfig {
		t.Errorf("after Reset: %+v %v; want config.toml's A to Z", v, err)
	}
	if v, _ := r.Effective(settings.TimestampFormat); v.Started != "15:04" {
		t.Errorf("the clock slk started with is %q; want 15:04", v.Started)
	}
}

// run() loads config.toml a second time after first-run onboarding, which
// would put config.toml's values back over the settings the reader
// changed. run() opens a terminal and signs in to Slack, so no test
// reaches it: this reads its source, and holds that the settings are
// applied after the last load.
func TestRun_AppliesSettingsAfterEveryConfigLoad(t *testing.T) {
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, "main.go", nil, parser.SkipObjectResolution)
	if err != nil {
		t.Fatal(err)
	}
	var lastLoad, lastApply token.Pos
	for _, d := range f.Decls {
		fn, ok := d.(*ast.FuncDecl)
		if !ok || fn.Name.Name != "run" {
			continue
		}
		ast.Inspect(fn.Body, func(n ast.Node) bool {
			call, ok := n.(*ast.CallExpr)
			if !ok {
				return true
			}
			switch fun := call.Fun.(type) {
			case *ast.Ident:
				if fun.Name == "applySettings" {
					lastApply = call.Pos()
				}
			case *ast.SelectorExpr:
				if pkg, ok := fun.X.(*ast.Ident); ok && pkg.Name == "config" && fun.Sel.Name == "Load" {
					lastLoad = call.Pos()
				}
			}
			return true
		})
	}
	if !lastLoad.IsValid() || !lastApply.IsValid() {
		t.Fatalf("run() loads config.toml at %v and applies the settings at %v: both must be there", fset.Position(lastLoad), fset.Position(lastApply))
	}
	if lastLoad > lastApply {
		t.Errorf("run() loads config.toml at %v, after it last applied the settings (%v): that run shows config.toml's values over the reader's changes", fset.Position(lastLoad), fset.Position(lastApply))
	}
}
