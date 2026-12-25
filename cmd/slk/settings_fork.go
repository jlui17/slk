package main

import (
	"log"
	"strconv"

	"github.com/gammons/slk/internal/config"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/settings"
	"github.com/gammons/slk/internal/ui/messages"
)

// settingsConfig is what config.toml gives each setting it holds
// (internal/settings, Setting.Config), by the setting's key.
func settingsConfig(cfg config.Config) map[string]string {
	return map[string]string{
		settings.TimestampFormat:  cfg.Appearance.TimestampFormat,
		settings.SortDMsByRecency: strconv.FormatBool(cfg.Sidebar.SortDMsByRecency),
	}
}

// applySettings is the one lookup of the settings the page's Settings
// can change (docs/fork.md, "Settings"), over the cache and the loaded
// config. It puts each such setting's value now in cfg, where every
// reader of it in run() finds it, so a terminal slk and slk gui start
// with the same values. A store that does not answer leaves cfg as
// config.toml gave it.
func applySettings(store settings.Store, cfg *config.Config) *settings.Resolver {
	r, err := settings.NewResolver(store, settingsConfig(*cfg))
	if err != nil {
		log.Printf("settings: reading the changed settings: %v", err)
	}
	r.Allow(settings.PageTheme, gui.PageThemeIDs)
	if v, err := r.Effective(settings.TimestampFormat); err == nil {
		cfg.Appearance.TimestampFormat = v.Value
		// run() set it from config.toml before the cache opened.
		messages.SetDateTokenTimeLayout(v.Value)
	}
	if v, err := r.Effective(settings.SortDMsByRecency); err == nil {
		cfg.Sidebar.SortDMsByRecency = v.Value == "true"
	}
	return r
}
