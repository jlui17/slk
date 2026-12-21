package ui

import (
	"slices"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// Thread groups (docs/fork.md, "Thread groups"): the reader's named sets
// of pinned threads, which the sidebar draws as one block each. The
// store keeps them (internal/cache); slk keeps the active workspace's
// groups beside its pins, and reads both again when the version moves.
// The page's actions on them are here.

// PinnedThreadGroupService is the thread groups' store. cmd/slk's
// pinnedThreadService implements it beside PinnedThreadService; a
// service that does not has no groups, and every action on one is
// refused. Every method may block. Each write moves the pins' version.
type PinnedThreadGroupService interface {
	// ThreadGroups is team's groups that hold a pinned thread, by name.
	ThreadGroups(team string) ([]pinned.ThreadGroup, error)
	// SetThreadGroup puts the pinned thread k in group (0: out of its
	// group).
	SetThreadGroup(k pinned.Key, group int64) error
	// NewThreadGroup puts the pinned thread k in the group named name,
	// one of its workspace's (case ignored) or a new one.
	NewThreadGroup(k pinned.Key, name string) error
	// EditThreadGroup gives g's group g's name and icon.
	EditThreadGroup(g pinned.ThreadGroup) error
	// Ungroup takes every thread out of team's group and deletes it.
	Ungroup(team string, group int64) error
}

// pinnedGroupService is the store's groups, nil when it keeps none.
func (a *App) pinnedGroupService() PinnedThreadGroupService {
	g, _ := a.pinnedThreads.svc.(PinnedThreadGroupService)
	return g
}

// loadThreadGroups is team's groups, read off the update loop; none when
// the store keeps none or the read failed (their threads then draw
// ungrouped until the next read).
func loadThreadGroups(svc PinnedThreadService, team string) []pinned.ThreadGroup {
	g, ok := svc.(PinnedThreadGroupService)
	if !ok {
		return nil
	}
	groups, err := g.ThreadGroups(team)
	if err != nil {
		debuglog.General("pinned threads: thread groups of %s: %v", team, err)
		return nil
	}
	return groups
}

// pinnedGroupsReloaded takes the groups a read of the store found.
func (a *App) pinnedGroupsReloaded(groups []pinned.ThreadGroup) {
	p := &a.pinnedThreads
	if !slices.Equal(p.groups, groups) {
		p.groups = groups
		p.changed()
	}
}

// pinnedGroup is the active workspace's group id, if slk knows it.
func (a *App) pinnedGroup(id int64) (pinned.ThreadGroup, bool) {
	for _, g := range a.pinnedThreads.groups {
		if g.ID == id && id != 0 {
			return g, true
		}
	}
	return pinned.ThreadGroup{}, false
}

// pinnedKnownGroup is pin with no group when slk does not know its group:
// one the store's listing left out, or one read before the groups.
func (a *App) pinnedKnownGroup(pin pinned.Pin) pinned.Pin {
	if _, ok := a.pinnedGroup(pin.ThreadGroup); !ok {
		pin.ThreadGroup = 0
	}
	return pin
}

// pinnedGroupsDrawn is the groups that hold a pinned thread of threads,
// in the store's order: a group whose last thread left is gone at once,
// before the store's listing says so.
func pinnedGroupsDrawn(groups []pinned.ThreadGroup, threads map[pinned.Key]pinned.Thread) []pinned.ThreadGroup {
	held := map[int64]bool{}
	for _, t := range threads {
		held[t.ThreadGroup] = true
	}
	var out []pinned.ThreadGroup
	for _, g := range groups {
		if held[g.ID] {
			out = append(out, g)
		}
	}
	return out
}

// pinnedBlocks is the list's parts of s (Top, the Working rows when
// they sit in the list, QuietBelow) with each group's members drawn
// together (pinned.Blocks); Working is s's when it is a shelf.
func pinnedBlocks(s pinned.Sidebar, threads map[pinned.Key]pinned.Thread, open pinned.Key, o pinned.Options) (top, working, quiet []pinned.Key) {
	lists := [][]pinned.Key{s.Top, s.QuietBelow}
	if o.QuietBelowWorking {
		lists = [][]pinned.Key{s.Top, s.Working, s.QuietBelow}
	}
	blocks := pinned.Blocks(lists, func(k pinned.Key) int64 { return threads[k].ThreadGroup }, open)
	flat := make([][]pinned.Key, len(blocks))
	for i, bs := range blocks {
		for _, b := range bs {
			flat[i] = append(flat[i], b.Keys...)
		}
	}
	if o.QuietBelowWorking {
		return flat[0], flat[1], flat[2]
	}
	return flat[0], s.Working, flat[1]
}

// pinnedGroupWrite queues a write of the groups, then a read of the
// pins and groups, which lands after it (one queue): a group made or
// emptied draws from what the store holds.
func (a *App) pinnedGroupWrite(write func(PinnedThreadGroupService) error) tea.Cmd {
	g := a.pinnedGroupService()
	cmd := a.pinnedWrite(func(PinnedThreadService) error { return write(g) })
	return tea.Batch(cmd, a.pinnedVersionMoved(-1))
}

const refuseNoGroups = "slk keeps no thread groups here, so nothing was done."

// refuseThreadGroup says why slk will not act on the active workspace's
// group id, or "".
func (a *App) refuseThreadGroup(id int64) string {
	if a.pinnedGroupService() == nil {
		return refuseNoGroups
	}
	if _, ok := a.pinnedGroup(id); !ok {
		return "That group is gone, so nothing was done."
	}
	return ""
}

// pageSetThreadGroup puts the action's pinned thread in the group it
// names, or out of its group (0). The row takes its new place at once.
func (a *App) pageSetThreadGroup(act gui.Action) (tea.Cmd, pageOutcome) {
	id := act.Args.(*gui.SetThreadGroup).Group
	if id != 0 {
		if why := a.refuseThreadGroup(id); why != "" {
			return nil, refused(why)
		}
	} else if a.pinnedGroupService() == nil {
		return nil, refused(refuseNoGroups)
	}
	k := pinnedKeyOf(act.Target)
	e := a.pinnedThreads.entries[k]
	done := pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	if a.pinnedKnownGroup(e.pin).ThreadGroup == id {
		return nil, done
	}
	e.pin.ThreadGroup = id
	a.notePinnedEdit(k)
	a.placeMoved(k, a.now())
	return a.pinnedGroupWrite(func(g PinnedThreadGroupService) error { return g.SetThreadGroup(k, id) }), done
}

// pageNewThreadGroup puts the action's pinned thread in the group of the
// name the reader typed: one of the workspace's by that name (case
// ignored), else a new one. The row moves once the store answers.
func (a *App) pageNewThreadGroup(act gui.Action) (tea.Cmd, pageOutcome) {
	if a.pinnedGroupService() == nil {
		return nil, refused(refuseNoGroups)
	}
	name, err := pinned.ThreadGroupName(act.Args.(*gui.NewThreadGroup).Name)
	if err != nil {
		return nil, refused(pinnedRefusal(err))
	}
	k := pinnedKeyOf(act.Target)
	return a.pinnedGroupWrite(func(g PinnedThreadGroupService) error { return g.NewThreadGroup(k, name) }),
		pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageEditThreadGroup renames a group, or gives it an icon (none for
// ""): what the action leaves out stays.
func (a *App) pageEditThreadGroup(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.EditThreadGroup)
	if why := a.refuseThreadGroup(args.Group); why != "" {
		return nil, refused(why)
	}
	g, _ := a.pinnedGroup(args.Group)
	var err error
	if args.Name != nil {
		if g.Name, err = pinned.ThreadGroupName(*args.Name); err != nil {
			return nil, refused(pinnedRefusal(err))
		}
	}
	if args.Icon != nil {
		if g.Icon, err = pinned.ThreadGroupIcon(*args.Icon); err != nil {
			return nil, refused(pinnedRefusal(err))
		}
	}
	p := &a.pinnedThreads
	for i := range p.groups {
		if p.groups[i].ID == g.ID {
			p.groups[i] = g
		}
	}
	p.changed()
	return a.pinnedGroupWrite(func(s PinnedThreadGroupService) error { return s.EditThreadGroup(g) }),
		pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageUngroupThreads takes every thread out of a group, which goes; the
// threads stay pinned, each in its own place at once.
func (a *App) pageUngroupThreads(act gui.Action) (tea.Cmd, pageOutcome) {
	id := act.Args.(*gui.UngroupThreads).Group
	if why := a.refuseThreadGroup(id); why != "" {
		return nil, refused(why)
	}
	now := a.now()
	for _, k := range a.pinnedKeys() {
		if e := a.pinnedThreads.entries[k]; e.pin.ThreadGroup == id {
			e.pin.ThreadGroup = 0
			a.notePinnedEdit(k)
			a.placeMoved(k, now)
		}
	}
	team := a.pinnedThreads.team
	return a.pinnedGroupWrite(func(g PinnedThreadGroupService) error { return g.Ungroup(team, id) }),
		pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pinnedGroupMenuItem is a row menu's item that opens the group menu.
func pinnedGroupMenuItem(t pinned.Thread) gui.PinnedMenuItem {
	if t.ThreadGroup != 0 {
		return gui.PinnedMenuItem{Action: gui.PinnedGroupMenu, Label: "Move to group…"}
	}
	return gui.PinnedMenuItem{Action: gui.PinnedGroupMenu, Label: "Add to group…"}
}
