package ui

import (
	"slices"
	"strconv"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// A place he gives a row of the sidebar by hand (docs/fork.md, "Thread
// groups"): a drop names the two rows it landed between, as the sidebar
// drew them, and slk turns them into a time between theirs
// (pinned.PlaceBetween), stored on the pin or on the group. slk refuses
// a drop whose two rows are no longer neighbours, so a drop aimed at a
// list that moved under the pointer does nothing. Two rows with no time
// between them are no refusal: slk gives the rows beside the slot new
// places that keep their order (pinned.MakeRoom) and stores them with
// the drop.

const (
	refusePlaceStale  = "The list changed. Drag again."
	refusePlaceNeeds  = "Rows that need you stay on top in their own order, so nothing was moved."
	refusePlaceShelf  = "Only a row of the list can be moved, so nothing was moved."
	refusePlaceFrozen = "slk is catching up after a reconnect. Drop it again in a moment."
)

// pinnedSlotItem is one entry of the list a drop can land beside: a
// thread's row, or a group's whole block at the list's top level.
type pinnedSlotItem struct {
	id     string     // as the page names it: gui.PinnedKey, or gui.PinnedGroupKey and the id
	key    pinned.Key // the thread, or a group's first
	group  int64      // the group whose block it is, 0 for a thread's row
	at     time.Time  // where it sorts in the list
	placed bool       // he placed it by hand: at is its place
	needs  bool       // it shows among the rows that need him, which slk orders
	// adrift says its slot may not be where its time puts it: the open
	// thread's row keeps the slot he clicked it in, and a group's block
	// sits where the row moving out of it was.
	adrift bool
}

func pinnedGroupItemID(group int64) string {
	return gui.PinnedGroupKey + strconv.FormatInt(group, 10)
}

// pinnedSlotItems is the list as the sidebar draws it at now, without
// the entry moving: its top level for group 0, else group's members.
// over is where the entry above group's block sorts, zero when nothing
// of the list is above it. listed says moving is in the list.
func (a *App) pinnedSlotItems(group int64, moving string, now time.Time) (items []pinnedSlotItem, over time.Time, listed bool) {
	s, threads, _ := a.pinnedView(now)
	open := a.pinnedOpenKey()
	needs := map[pinned.Key]bool{}
	for _, k := range s.Top[:s.Needs] {
		needs[k] = true
	}
	item := func(k pinned.Key) pinnedSlotItem {
		return pinnedSlotItem{id: gui.PinnedKey(k), key: k, at: pinned.ListAt(threads[k]), placed: !threads[k].PlaceAt.IsZero(), needs: needs[k], adrift: k == open}
	}
	blocks := pinned.Blocks([][]pinned.Key{s.Top}, func(k pinned.Key) int64 { return threads[k].ThreadGroup }, open)[0]
	var top []pinnedSlotItem
	for _, b := range blocks {
		var members []pinnedSlotItem
		var rest []pinned.Key
		for _, k := range b.Keys {
			if gui.PinnedKey(k) == moving {
				listed = true
				continue
			}
			members = append(members, item(k))
			rest = append(rest, k)
		}
		if b.ThreadGroup == 0 {
			top = append(top, members...)
			continue
		}
		if pinnedGroupItemID(b.ThreadGroup) == moving {
			listed = true
			continue
		}
		if b.ThreadGroup == group {
			items = members
			if n := len(top); n > 0 && !top[n-1].needs {
				over = top[n-1].at
			}
		}
		if len(members) == 0 {
			continue // its one row is the row moving
		}
		// A group's block sits where its first member is, or the open
		// one (pinned.Blocks), and sorts there unless he placed it. With
		// the row moving gone it sorts by the rows it keeps.
		anchor := rest[0]
		if slices.Contains(rest, open) {
			anchor = open
		}
		it := item(anchor)
		it.id, it.group, it.placed = pinnedGroupItemID(b.ThreadGroup), b.ThreadGroup, false
		if g, _ := a.pinnedGroup(b.ThreadGroup); !g.PlaceAt.IsZero() {
			it.at, it.placed = g.PlaceAt, true
		} else if len(rest) < len(b.Keys) {
			it.adrift = true
		}
		top = append(top, it)
	}
	if group == 0 {
		return top, time.Time{}, listed
	}
	return items, over, listed
}

// pinnedPlaceAt is the place of moving (a thread's or a group's name on
// the page) dropped in group (0: the list's top level) between the rows
// the page names above and below, or why slk will not place it. A group
// with neither row is a drop on its header: the top of its rows. room is
// the places the entries beside the slot take with it, when they leave
// no time between them.
func (a *App) pinnedPlaceAt(moving string, group int64, above, below string) (at time.Time, room []pinned.Place, why string) {
	if a.pinnedThreads.frozen != nil {
		return time.Time{}, nil, refusePlaceFrozen
	}
	now := a.now()
	items, over, listed := a.pinnedSlotItems(group, moving, now)
	if !listed {
		return time.Time{}, nil, refusePlaceShelf
	}
	slot := -1
	switch {
	case group != 0 && above == "" && below == "":
		slot = 0
		for slot < len(items) && items[slot].needs {
			slot++
		}
	case above == "":
		if len(items) == 0 && below == "" || len(items) > 0 && items[0].id == below {
			slot = 0
		}
	default:
		for i, it := range items {
			if it.id != above {
				continue
			}
			if i+1 == len(items) && below == "" || i+1 < len(items) && items[i+1].id == below {
				slot = i + 1
			}
		}
	}
	switch {
	case slot < 0:
		return time.Time{}, nil, refusePlaceStale
	case slot < len(items) && items[slot].needs:
		return time.Time{}, nil, refusePlaceNeeds
	}
	// An entry adrift whose time is not between its neighbours' says
	// nothing of the slots around it.
	skip := make([]bool, len(items))
	for i, it := range items {
		skip[i] = it.adrift && (i > 0 && !items[i-1].needs && !items[i-1].at.After(it.at) || i+1 < len(items) && !it.at.After(items[i+1].at))
	}
	// The entries over and under the slot, nearest first.
	var aboves, belows []pinnedSlotItem
	for i := slot - 1; i >= 0 && !items[i].needs; i-- {
		if !skip[i] {
			aboves = append(aboves, items[i])
		}
	}
	for i := slot; i < len(items); i++ {
		if !skip[i] {
			belows = append(belows, items[i])
		}
	}
	spots := func(items []pinnedSlotItem) []pinned.Spot {
		out := make([]pinned.Spot, len(items))
		for i, it := range items {
			out[i] = pinned.Spot{At: it.at, Placed: it.placed}
		}
		return out
	}
	hi, lo := spots(aboves), spots(belows)
	if group != 0 && len(hi) == 0 && len(lo) > 0 {
		// The top of a group's rows: a group he did not place sits where
		// its first row sorts, so that row goes under the entry above the
		// group and the group stays where it is.
		if g, _ := a.pinnedGroup(group); g.PlaceAt.IsZero() && over.After(lo[0].At) {
			hi = []pinned.Spot{{At: over}}
		} else {
			return lo[0].At.Add(time.Second), nil, ""
		}
	}
	var hi0, lo0 time.Time
	if len(hi) > 0 {
		hi0 = hi[0].At
	}
	if len(lo) > 0 {
		lo0 = lo[0].At
	}
	if at, ok := pinned.PlaceBetween(hi0, lo0, now); ok {
		return at, nil, ""
	}
	at, up, down := pinned.MakeRoom(hi, lo)
	place := func(it pinnedSlotItem, t time.Time) pinned.Place {
		if it.group != 0 {
			return pinned.Place{Group: it.group, At: placeTime(t)}
		}
		return pinned.Place{Key: it.key, At: placeTime(t)}
	}
	for i, t := range up {
		room = append(room, place(aboves[i], t))
	}
	for i, t := range down {
		room = append(room, place(belows[i], t))
	}
	return at, room, ""
}

// pinnedPlaceNow is the place the thread or the group r names holds, and
// whether slk has it.
func (a *App) pinnedPlaceNow(r pinned.Place) (time.Time, bool) {
	if r.Group != 0 {
		g, ok := a.pinnedGroup(r.Group)
		return g.PlaceAt, ok
	}
	e, ok := a.pinnedThreads.entries[r.Key]
	if !ok {
		return time.Time{}, false
	}
	return e.pin.PlaceAt, true
}

// makePinnedRoom gives room's entries their places at once, and answers
// the same entries as they were; the write of the drop they make room
// for stores them.
func (a *App) makePinnedRoom(room []pinned.Place) (before []pinned.Place) {
	p := &a.pinnedThreads
	for _, r := range room {
		was, _ := a.pinnedPlaceNow(r)
		before = append(before, pinned.Place{Key: r.Key, Group: r.Group, At: was})
		if r.Group == 0 {
			p.entries[r.Key].pin.PlaceAt = r.At
			a.notePinnedEdit(r.Key)
			continue
		}
		for i := range p.groups {
			if p.groups[i].ID == r.Group {
				p.groups[i].PlaceAt = r.At
			}
		}
	}
	return before
}

// pinnedRoomBack is the places Undo gives back to the entries the move r
// moved to make room: each one's place before it, where the entry still
// holds the place the move gave it.
func (a *App) pinnedRoomBack(r pinnedMoveRecord) (back []pinned.Place) {
	for i, after := range r.room {
		if now, ok := a.pinnedPlaceNow(after); ok && now.Equal(after.At) {
			back = append(back, r.roomBefore[i])
		}
	}
	return back
}

// placeTime is at as the store keeps a place: to the nanosecond, in the
// local zone, so a place slk wrote equals the place it reads back.
func placeTime(at time.Time) time.Time {
	if at.IsZero() {
		return time.Time{}
	}
	return time.Unix(0, at.UnixNano())
}

// withGroupPlace is t with the place he gave its group by hand, which
// every thread of the group sorts by, with a Slack thread or with none.
func (a *App) withGroupPlace(t pinned.Thread) pinned.Thread {
	if g, ok := a.pinnedGroup(t.ThreadGroup); ok {
		t.GroupPlaceAt = g.PlaceAt
	}
	return t
}

// holdOpenAgain holds the open thread's row where the order puts it
// now: he moved a row by hand, and the list he sees after it is the
// order's own.
func (a *App) holdOpenAgain(now time.Time) {
	p := &a.pinnedThreads
	if p.held == nil {
		return
	}
	_, list := a.pinnedThreadList()
	p.held = pinned.HoldAt(pinned.Order(list, nil, now, a.pinnedOptions()), a.pinnedOpenKey())
	p.changed()
}

// placePinnedThread puts the pinned thread k in group (0: none) at the
// place at (zero: none), stores both, and answers with the notice that
// confirms it, whose Undo takes it back (undoPinnedMove); the notice has
// no ID when the thread is there already. The row takes its place at
// once. The menu's group items and a drop both end here.
func (a *App) placePinnedThread(k pinned.Key, group int64, at time.Time, room ...pinned.Place) (gui.PinnedNotice, tea.Cmd) {
	p := &a.pinnedThreads
	e := p.entries[k]
	at = placeTime(at)
	was := a.pinnedKnownGroup(e.pin).ThreadGroup
	if was == group && e.pin.PlaceAt.Equal(at) {
		return gui.PinnedNotice{}, nil
	}
	now := a.now()
	before := *e
	left, emptied := a.pinnedGroupLeft(k, before.pin.ThreadGroup)
	e.pin.ThreadGroup, e.pin.PlaceAt = group, at
	roomBefore := a.makePinnedRoom(room)
	a.notePinnedEdit(k)
	a.placeMoved(k, now)
	a.holdOpenAgain(now)
	a.lastMoveRecord(pinnedMoveRecord{move: pinned.MovePlace, key: k, before: &before, beforeGroup: left, emptiedGroup: emptied, after: e.pin, room: room, roomBefore: roomBefore})
	t := a.pinnedThreadOf(e)
	what, name, title, tail := pinned.PlaceNotice(t, a.pinnedGroupName(was), a.pinnedGroupName(group), pinned.GroupOf(t, now) == pinned.Needs)
	cmd := a.pinnedGroupWrite(func(g PinnedThreadGroupService) error {
		return groupGoneSays(g.PlaceThread(k, group, at, room...), errPinnedMoveGroupGone) // threadpage_pinnedwrites_fork.go
	})
	return gui.PinnedNotice{ID: p.lastMove, What: what, Group: name, Title: title, Tail: tail, Ring: gui.PinnedKey(k), Undo: true}, cmd
}

// pinnedGroupName is the active workspace's group id's name, "" for no
// group.
func (a *App) pinnedGroupName(id int64) string {
	g, _ := a.pinnedGroup(id)
	return g.Name
}

// undoPinnedPlace puts e's thread back in the group and at the place it
// had before the move r, the entries the move made room with back at
// theirs, and stores them. A group the move emptied is made again, as
// the record holds it, when its row is gone since. A group that kept a
// thread is written by its id alone, so the store makes none again: the
// caller refused the Undo if slk knows no thread in it any more, and
// the store refuses it if another slk ungrouped it a moment ago, which
// slk says in the caller's words.
func (a *App) undoPinnedPlace(e *pinnedEntry, r pinnedMoveRecord) tea.Cmd {
	group, at := r.beforeGroup, r.before.pin.PlaceAt
	if !r.emptiedGroup {
		group = pinned.ThreadGroup{ID: group.ID}
	}
	e.pin.ThreadGroup, e.pin.PlaceAt = group.ID, at
	back := a.pinnedRoomBack(r)
	a.makePinnedRoom(back)
	a.notePinnedEdit(r.key)
	a.holdOpenAgain(a.now())
	return a.pinnedGroupWrite(func(g PinnedThreadGroupService) error {
		return groupGoneSays(g.PlaceThreadBack(r.key, group, at, back...), errPinnedUndoGroupGone) // threadpage_pinnedwrites_fork.go
	})
}

// setPinnedGroupPlace gives the group id the place at at once and stores
// it, with the places of room's entries, which the caller gave them
// (makePinnedRoom).
func (a *App) setPinnedGroupPlace(id int64, at time.Time, room ...pinned.Place) tea.Cmd {
	p := &a.pinnedThreads
	for i := range p.groups {
		if p.groups[i].ID == id {
			p.groups[i].PlaceAt = at
		}
	}
	p.changed()
	a.holdOpenAgain(a.now())
	team := p.team
	return a.pinnedGroupWrite(func(g PinnedThreadGroupService) error { return g.PlaceThreadGroup(team, id, at, room...) })
}

// placePinnedGroup gives the group id, which slk knows and draws, the place at
// (zero: none), stores it, and answers with the notice that confirms it,
// whose Undo takes it back. Its block takes its place at once. The
// notice rings the group's block.
func (a *App) placePinnedGroup(id int64, at time.Time, room ...pinned.Place) (gui.PinnedNotice, tea.Cmd) {
	p := &a.pinnedThreads
	g, _ := a.pinnedGroup(id)
	at = placeTime(at)
	if g.PlaceAt.Equal(at) {
		return gui.PinnedNotice{}, nil
	}
	now := a.now()
	s, threads, _ := a.pinnedView(now)
	var first pinned.Key
	needs := false
	for i, k := range s.Top {
		if threads[k].ThreadGroup == id {
			first, needs = k, i < s.Needs
			break
		}
	}
	roomBefore := a.makePinnedRoom(room)
	cmd := a.setPinnedGroupPlace(id, at, room...)
	a.lastMoveRecord(pinnedMoveRecord{move: pinned.MovePlace, key: first, group: id, groupBefore: g.PlaceAt, groupAfter: at, room: room, roomBefore: roomBefore})
	what, tail := pinned.PlacedNotice, ""
	switch {
	case needs:
		what, tail = pinned.PlacedLaterNotice, pinned.GroupPlaceNeedsTail
	case !at.IsZero():
		tail = pinned.PlaceStaysTail
	}
	return gui.PinnedNotice{ID: p.lastMove, What: what, Title: g.Name, Tail: tail, Ring: gui.PinnedKey(first), RingGroup: id, Undo: true}, cmd
}

// undoPinnedGroupPlace takes back the group's place the move r gave it,
// while the group still has it.
func (a *App) undoPinnedGroupPlace(r pinnedMoveRecord) (tea.Cmd, error) {
	g, ok := a.pinnedGroup(r.group)
	if !ok || !g.PlaceAt.Equal(r.groupAfter) {
		return nil, errPinnedUndoGroupMoved
	}
	back := a.pinnedRoomBack(r)
	a.makePinnedRoom(back)
	return a.setPinnedGroupPlace(r.group, r.groupBefore, back...), nil
}

// pagePlaceThread drops the action's pinned thread between the two rows
// it names, in the group it names or in none; with Auto it gives up the
// place the thread holds ("Put back in activity order").
func (a *App) pagePlaceThread(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.PlaceThread)
	if args.Group != 0 {
		if why := a.refuseMoveInto(args.Group); why != "" { // pinnedthreads_groups_fork.go
			return nil, refused(why)
		}
	} else if a.pinnedGroupService() == nil {
		return nil, refused(refuseNoGroups)
	}
	k := pinnedKeyOf(act.Target)
	if args.Auto {
		n, cmd := a.placePinnedThread(k, a.pinnedKnownGroup(a.pinnedThreads.entries[k].pin).ThreadGroup, time.Time{})
		n.What = pinned.PlaceResetNotice
		return cmd, a.pinnedPlaced(n)
	}
	at, room, why := a.pinnedPlaceAt(gui.PinnedKey(k), args.Group, args.Above, args.Below)
	if why != "" {
		return nil, refused(why)
	}
	n, cmd := a.placePinnedThread(k, args.Group, at, room...)
	return cmd, a.pinnedPlaced(n)
}

// pinnedPlaced shows the notice of a place just given, if it changed
// anything, and is the action's outcome.
func (a *App) pinnedPlaced(n gui.PinnedNotice) pageOutcome {
	if n.ID != 0 {
		a.showPinnedNotice(n)
	}
	return pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pagePlaceThreadGroup drops a group's block between the two entries of
// the list's top level the action names, or with Auto gives up the
// group's place.
func (a *App) pagePlaceThreadGroup(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.PlaceThreadGroup)
	if why := a.refuseThreadGroup(args.Group); why != "" {
		return nil, refused(why)
	}
	if args.Auto {
		// A group with every thread on a shelf draws no header to ask this
		// from, and its notice would have no row to ring or to undo by.
		if _, _, listed := a.pinnedSlotItems(0, pinnedGroupItemID(args.Group), a.now()); !listed {
			return nil, refused(refusePlaceShelf)
		}
		n, cmd := a.placePinnedGroup(args.Group, time.Time{})
		n.What = pinned.PlaceResetNotice
		return cmd, a.pinnedPlaced(n)
	}
	at, room, why := a.pinnedPlaceAt(pinnedGroupItemID(args.Group), 0, args.Above, args.Below)
	if why != "" {
		return nil, refused(why)
	}
	n, cmd := a.placePinnedGroup(args.Group, at, room...)
	return cmd, a.pinnedPlaced(n)
}
