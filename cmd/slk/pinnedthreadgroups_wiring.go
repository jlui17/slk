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

func (s pinnedThreadService) PlaceThread(k pinned.Key, group int64, at time.Time, room ...pinned.Place) error {
	return s.db.PlacePinnedThread(k, group, at, room...)
}

func (s pinnedThreadService) PlaceThreadBack(k pinned.Key, group pinned.ThreadGroup, at time.Time, room ...pinned.Place) error {
	return s.db.PlacePinnedThreadBack(k, group, at, time.Now(), room...)
}

func (s pinnedThreadService) PlaceThreadGroup(team string, group int64, at time.Time, room ...pinned.Place) error {
	return s.db.PlacePinnedThreadGroup(team, group, at, room...)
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
