package main

import (
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/config"
)

// The pinned threads' titler needs the label model, not herdr: it is
// there whenever herdr.tab_name_model and a key are, and not otherwise.
// Nothing here calls the model: a titler is only built.
func TestPinnedTitlerFor_TheLabelModelNotHerdr(t *testing.T) {
	t.Setenv("ANTHROPIC_API_KEY", "")
	t.Setenv("SLK_ANTHROPIC_TOKEN_ADDR", "")
	send := func(tea.Msg) {}
	for _, c := range []struct {
		name string
		cfg  config.Herdr
		want bool
	}{
		{"nothing configured", config.Herdr{}, false},
		{"a model and no key or login", config.Herdr{TabNameModel: "claude-test-model"}, false},
		{"a key and no model", config.Herdr{AnthropicAPIKey: "test-key"}, false},
		{"a model and a key", config.Herdr{TabNameModel: "claude-test-model", AnthropicAPIKey: "test-key"}, true},
	} {
		if got := pinnedTitlerFor(c.cfg, send) != nil; got != c.want {
			t.Errorf("%s: titler %v, want %v", c.name, got, c.want)
		}
	}
}

// slk gui has no herdr client (applyGUIConfig turns herdr off, so
// wireHerdr makes none and run() takes wirePinnedTitler's branch) and
// keeps the label model: its pinned threads get titles.
func TestPinnedTitlerFor_InSlkGui(t *testing.T) {
	t.Setenv("ANTHROPIC_API_KEY", "")
	t.Setenv("SLK_ANTHROPIC_TOKEN_ADDR", "")
	was := guiMode
	guiMode = &guiSettings{}
	t.Cleanup(func() { guiMode = was })
	cfg := config.Config{Herdr: config.Herdr{TabNameModel: "claude-test-model", AnthropicAPIKey: "test-key"}}
	applyGUIConfig(&cfg)
	if !cfg.Herdr.Disabled {
		t.Fatal("slk gui keeps herdr on")
	}
	if pinnedTitlerFor(cfg.Herdr, func(tea.Msg) {}) == nil {
		t.Error("slk gui with the label model configured has no titler")
	}
}
