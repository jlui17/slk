package main

import (
	"time"

	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui"
)

// pinnedThreadService's thread groups (docs/fork.md, "Thread groups"),
// in slk's cache.

var _ ui.PinnedThreadGroupService = pinnedThreadService{}

func (s pinnedThreadService) ThreadGroups(team string) ([]pinned.ThreadGroup, error) {
	return s.db.PinnedThreadGroups(team)
}

func (s pinnedThreadService) SetThreadGroup(k pinned.Key, group int64) error {
	return s.db.SetPinnedThreadGroup(k, group)
}

func (s pinnedThreadService) NewThreadGroup(k pinned.Key, name string) error {
	_, err := s.db.NewPinnedThreadGroup(k, name, time.Now())
	return err
}

func (s pinnedThreadService) EditThreadGroup(g pinned.ThreadGroup) error {
	return s.db.EditPinnedThreadGroup(g)
}

func (s pinnedThreadService) Ungroup(team string, group int64) error {
	return s.db.UngroupPinnedThreads(team, group)
}
