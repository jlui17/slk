package main

import "sync"

// channelNameStore is a workspace's channel ID -> name store for
// channelResolver. Upstream reuses its engine-side userNameStore for
// this; the fork deleted that type in favor of *usernames.Store (see
// docs/fork.md), so this is upstream's store under its own name, cut to
// what the channel names use. The UI is handed a copy from
// SnapshotForUI and learns later names through NotifyFrom's notifier
// (uiChannelNameNotifier). A nil store reads as empty and drops writes.
type channelNameStore struct {
	mu    sync.RWMutex
	names map[string]string
	// seq counts the Sets that added or changed a name; changed[id] is
	// the seq of id's latest such Set, so NotifyFrom can find the names
	// learned since a snapshot without reading the UI's copy.
	seq     uint64
	changed map[string]uint64
	// notify, once set by NotifyFrom, is told of every Set that adds or
	// changes a name. Called outside mu.
	notify func(id, name string)
}

// newChannelNameStore returns a store seeded with a copy of seed (which
// may be nil).
func newChannelNameStore(seed map[string]string) *channelNameStore {
	names := make(map[string]string, len(seed))
	for id, name := range seed {
		names[id] = name
	}
	return &channelNameStore{names: names, changed: map[string]uint64{}}
}

// Get returns the name recorded for id.
func (s *channelNameStore) Get(id string) (string, bool) {
	if s == nil {
		return "", false
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	name, ok := s.names[id]
	return name, ok
}

// Set records a name for id and, if it is new or changed and a notifier
// is installed, reports it.
func (s *channelNameStore) Set(id, name string) {
	if s == nil {
		return
	}
	s.mu.Lock()
	if old, had := s.names[id]; had && old == name {
		s.mu.Unlock()
		return
	}
	s.names[id] = name
	s.seq++
	s.changed[id] = s.seq
	notify := s.notify
	s.mu.Unlock()
	if notify != nil {
		notify(id, name)
	}
}

// NotifyFrom installs notify and immediately reports every name added
// or changed after since, the version SnapshotForUI returned with the
// map the UI was handed. Installing the notifier and finding the gap
// happen under one lock, so a concurrent Set is either in the gap or
// sees the notifier.
func (s *channelNameStore) NotifyFrom(since uint64, notify func(id, name string)) {
	if s == nil {
		return
	}
	type entry struct{ id, name string }
	s.mu.Lock()
	s.notify = notify
	var gap []entry
	for id, at := range s.changed {
		if at > since {
			gap = append(gap, entry{id, s.names[id]})
		}
	}
	s.mu.Unlock()
	for _, e := range gap {
		notify(e.id, e.name)
	}
}

// Snapshot returns an independent copy of every recorded name.
func (s *channelNameStore) Snapshot() map[string]string {
	m, _ := s.SnapshotForUI()
	return m
}

// SnapshotForUI is Snapshot plus the store's version at that moment,
// for NotifyFrom. The map is the caller's from then on.
func (s *channelNameStore) SnapshotForUI() (map[string]string, uint64) {
	if s == nil {
		return map[string]string{}, 0
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make(map[string]string, len(s.names))
	for id, name := range s.names {
		out[id] = name
	}
	return out, s.seq
}
