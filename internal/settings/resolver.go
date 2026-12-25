package settings

import (
	"fmt"
	"slices"
)

// Store is where the changed settings are kept: the cache database
// (internal/cache, settingoverrides_fork.go).
type Store interface {
	SettingOverrides() (map[string]string, error)
	SetSettingOverride(key, value string) error
	ResetSettingOverride(key string) error
}

// Where a setting's value comes from.
const (
	FromOverride = "override" // the reader changed it in Settings
	FromConfig   = "config"   // config.toml sets it
	FromDefault  = "default"
)

// Refusal is why a write was not made, as a sentence for the reader: no
// such setting, or a value the setting may not be.
type Refusal struct{ Why string }

func (e *Refusal) Error() string { return e.Why }

func noSetting(key string) error {
	return &Refusal{Why: fmt.Sprintf("Settings has no setting named %q.", key)}
}

// Value is what a setting is now.
type Value struct {
	// Value is the value in effect.
	Value string
	// Source is where it comes from. A value is the reader's override
	// only while it differs from what a reset would give.
	Source string
	// Unavailable is the value the reader saved when the setting may
	// not be that any more (a theme whose file is gone). The row stays,
	// so the value holds again if it comes back; meanwhile Value is
	// what a reset would give.
	Unavailable string
	// Started is, for a setting slk reads when it starts, the value
	// this slk started with.
	Started string
}

// Resolver answers what each setting is now: the reader's override,
// else config.toml's value, else the default. It reads the store on
// each call and keeps no copy, so a write by another slk on the same
// cache shows at the next call, and the last write wins.
type Resolver struct {
	store   Store
	config  map[string]string
	allowed map[string]func() []string
	started map[string]string
}

// NewResolver is the resolver over store. config is what config.toml
// gives each setting it holds (Setting.Config), by key, as slk loaded
// it. The settings read at start are read here, once.
func NewResolver(store Store, config map[string]string) (*Resolver, error) {
	r := &Resolver{store: store, config: config, allowed: map[string]func() []string{}, started: map[string]string{}}
	var first error
	for _, s := range Registry {
		if !s.Restart {
			continue
		}
		v, err := r.Effective(s.Key)
		if err != nil && first == nil {
			first = err
		}
		r.started[s.Key] = v.Value
	}
	return r, first
}

// Allow names the values key may be for a setting with no Choices:
// values is asked on each call.
func (r *Resolver) Allow(key string, values func() []string) { r.allowed[key] = values }

// fallback is what a reset of s gives, and where that comes from.
func (r *Resolver) fallback(s Setting) (value, source string) {
	if v, ok := r.config[s.Key]; ok && s.Config && v != s.Default {
		return v, FromConfig
	}
	return s.Default, FromDefault
}

func (r *Resolver) allows(s Setting, value string) bool {
	if values, ok := r.allowed[s.Key]; ok {
		return slices.Contains(values(), value)
	}
	return slices.ContainsFunc(s.Choices, func(c Choice) bool { return c.Value == value })
}

// Effective is what the setting named key is now. With an error (no
// such setting, or the store did not answer) the value is the one a
// reset gives.
func (r *Resolver) Effective(key string) (Value, error) {
	s, ok := Find(key)
	if !ok {
		return Value{}, noSetting(key)
	}
	value, source := r.fallback(s)
	v := Value{Value: value, Source: source, Started: r.started[key]}
	rows, err := r.store.SettingOverrides()
	if err != nil {
		return v, err
	}
	saved, ok := rows[key]
	switch {
	case !ok || saved == value:
	case !r.allows(s, saved):
		v.Unavailable = saved
	default:
		v.Value, v.Source = saved, FromOverride
	}
	return v, nil
}

// Set makes value the setting's. A key that is no setting and a value
// the setting may not be are refused, and nothing is written. A value
// equal to what a reset gives takes the row away, so the setting never
// reads as changed while it is not.
func (r *Resolver) Set(key, value string) error {
	s, ok := Find(key)
	if !ok {
		return noSetting(key)
	}
	if !r.allows(s, value) {
		return &Refusal{Why: fmt.Sprintf("%s cannot be %q.", s.Label, value)}
	}
	if fallback, _ := r.fallback(s); value == fallback {
		return r.store.ResetSettingOverride(key)
	}
	return r.store.SetSettingOverride(key, value)
}

// Reset takes the reader's override of key away.
func (r *Resolver) Reset(key string) error {
	if _, ok := Find(key); !ok {
		return noSetting(key)
	}
	return r.store.ResetSettingOverride(key)
}
