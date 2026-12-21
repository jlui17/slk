package config

// DefaultGUIPort is the port `slk gui` serves the app at when [gui] port
// is unset.
const DefaultGUIPort = 7740

// GUI is `slk gui`, slk with no terminal that serves the thread page
// at an address that stays the same across restarts (docs/fork.md,
// "slk gui: the page with no terminal").
type GUI struct {
	// Port is the port of http://localhost:<port>/; 0 means
	// DefaultGUIPort. In docker the launcher reads it from the host's
	// config.toml (tools/run-docker.sh gui).
	Port int `toml:"port"`
}

// ListenPort is the port the app is served at.
func (g GUI) ListenPort() int {
	if g.Port <= 0 || g.Port > 65535 {
		return DefaultGUIPort
	}
	return g.Port
}
