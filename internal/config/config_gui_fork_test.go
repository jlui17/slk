package config

import (
	"os"
	"path/filepath"
	"testing"
)

// [gui] port names the app's port; unset, or out of range, it is 7740.
func TestGUIPort(t *testing.T) {
	for _, c := range []struct {
		toml string
		want int
	}{
		{"", 7740},
		{"[gui]\nport = 7801\n", 7801},
		{"[gui]\nport = 0\n", 7740},
		{"[gui]\nport = 70000\n", 7740},
	} {
		path := filepath.Join(t.TempDir(), "config.toml")
		if err := os.WriteFile(path, []byte(c.toml), 0o600); err != nil {
			t.Fatal(err)
		}
		cfg, err := Load(path)
		if err != nil {
			t.Fatalf("%q: %v", c.toml, err)
		}
		if got := cfg.GUI.ListenPort(); got != c.want {
			t.Errorf("%q: port %d, want %d", c.toml, got, c.want)
		}
	}
}
