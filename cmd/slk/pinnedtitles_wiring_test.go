package main

import (
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/config"
)

// The pinned threads' titler and the agent status judge need the label
// model, not herdr: they are there whenever herdr.tab_name_model and a
// key are, and not otherwise. Nothing here calls the model: each is only
// built.
func TestPinnedAssistsFor_TheLabelModelNotHerdr(t *testing.T) {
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
		title, judge := pinnedAssistsFor(c.cfg, nil, send)
		if got := title != nil; got != c.want {
			t.Errorf("%s: titler %v, want %v", c.name, got, c.want)
		}
		if got := judge != nil; got != c.want {
			t.Errorf("%s: judge %v, want %v", c.name, got, c.want)
		}
	}
}

// slk gui has no herdr client (applyGUIConfig turns herdr off, so
// wireHerdr makes none and run() takes wirePinnedAssists' branch) and
// keeps the label model: its pinned threads get titles and verdicts.
func TestPinnedAssistsFor_InSlkGui(t *testing.T) {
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
	title, judge := pinnedAssistsFor(cfg.Herdr, nil, func(tea.Msg) {})
	if title == nil {
		t.Error("slk gui with the label model configured has no titler")
	}
	if judge == nil {
		t.Error("slk gui with the label model configured has no agent status judge")
	}
}
