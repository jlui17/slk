package ui

import (
	"fmt"
	"html"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// groupsService is fakePinnedService with thread groups kept as slk's
// cache keeps them: a save of a pin already stored keeps its group, a
// group with no pinned thread is not listed.
type groupsService struct {
	*fakePinnedService
	groups []pinned.ThreadGroup
	next   int64
	fail   error // when set, every group write fails with it
}

func newGroupsService() *groupsService {
	return &groupsService{fakePinnedService: newFakePinned(), next: 1}
}

func (s *groupsService) SavePin(p pinned.Pin) error {
	s.mu.Lock()
	if old, ok := s.pins[p.Key]; ok {
		p.ThreadGroup = old.ThreadGroup
	}
	s.mu.Unlock()
	return s.fakePinnedService.SavePin(p)
}

func (s *groupsService) listed(team string) []pinned.ThreadGroup {
	var out []pinned.ThreadGroup
	for _, g := range s.groups {
		for _, p := range s.pins {
			if g.Team == team && p.ThreadGroup == g.ID {
				out = append(out, g)
				break
			}
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name) })
	return out
}

func (s *groupsService) ThreadGroups(team string) ([]pinned.ThreadGroup, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.listed(team), nil
}

// makeRoom writes room's places, as the cache does in the write's own
// transaction: one that is not there refuses the whole write.
func (s *groupsService) makeRoom(room []pinned.Place) error {
	for _, r := range room {
		_, isPinned := s.pins[r.Key]
		if r.Group == 0 && !isPinned || r.Group != 0 && !slices.ContainsFunc(s.groups, func(g pinned.ThreadGroup) bool { return g.ID == r.Group }) {
			return fmt.Errorf("making room: %+v is not in the list", r)
		}
	}
	for _, r := range room {
		if r.Group == 0 {
			p := s.pins[r.Key]
			p.PlaceAt = r.At
			s.pins[r.Key] = p
			s.writes = append(s.writes, fmt.Sprintf("room %s %d", r.Key.Thread, placeNanos(r.At)))
			continue
		}
		for i := range s.groups {
			if s.groups[i].ID == r.Group {
				s.groups[i].PlaceAt = r.At
			}
		}
		s.writes = append(s.writes, fmt.Sprintf("room group %d %d", r.Group, placeNanos(r.At)))
	}
	return nil
}

func (s *groupsService) PlaceThread(k pinned.Key, group int64, at time.Time, room ...pinned.Place) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.fail != nil {
		return s.fail
	}
	p, ok := s.pins[k]
	if !ok {
		return fmt.Errorf("that thread is not pinned")
	}
	if err := s.makeRoom(room); err != nil {
		return err
	}
	if p.ThreadGroup != group {
		s.writes = append(s.writes, fmt.Sprintf("group %s %d", k.Thread, group))
	}
	if !p.PlaceAt.Equal(at) {
		s.writes = append(s.writes, fmt.Sprintf("place %s %d", k.Thread, placeNanos(at)))
	}
	p.ThreadGroup, p.PlaceAt = group, at
	s.pins[k] = p
	s.moved()
	return nil
}

// PlaceThreadBack is PlaceThread: this store deletes no group, so an
// Undo never has one to make again.
func (s *groupsService) PlaceThreadBack(k pinned.Key, group pinned.ThreadGroup, at time.Time, room ...pinned.Place) error {
	return s.PlaceThread(k, group.ID, at, room...)
}

func (s *groupsService) PlaceThreadGroup(team string, id int64, at time.Time, room ...pinned.Place) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.fail != nil {
		return s.fail
	}
	if err := s.makeRoom(room); err != nil {
		return err
	}
	for i := range s.groups {
		if s.groups[i].ID == id {
			s.groups[i].PlaceAt = at
		}
	}
	s.moved()
	s.writes = append(s.writes, fmt.Sprintf("place group %d %d", id, placeNanos(at)))
	return nil
}

// placeNanos is a place as the store's column holds it, 0 for none.
func placeNanos(at time.Time) int64 {
	if at.IsZero() {
		return 0
	}
	return at.UnixNano()
}

func (s *groupsService) NewThreadGroup(k pinned.Key, name string) error {
	s.mu.Lock()
	var id int64
	for _, g := range s.listed(k.Team) {
		if strings.EqualFold(g.Name, name) {
			id = g.ID
		}
	}
	if id == 0 {
		id = s.next
		s.next++
		s.groups = append(s.groups, pinned.ThreadGroup{ID: id, Team: k.Team, Name: name})
	}
	at := s.pins[k].PlaceAt
	s.mu.Unlock()
	return s.PlaceThread(k, id, at)
}

func (s *groupsService) EditThreadGroup(g pinned.ThreadGroup) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.groups {
		if s.groups[i].ID == g.ID {
			s.groups[i] = g
		}
	}
	s.moved()
	s.writes = append(s.writes, fmt.Sprintf("edit %d %q %q", g.ID, g.Name, g.Icon))
	return nil
}

func (s *groupsService) Ungroup(team string, id int64) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for k, p := range s.pins {
		if p.ThreadGroup == id {
			p.ThreadGroup = 0
			s.pins[k] = p
		}
	}
	s.moved()
	s.writes = append(s.writes, fmt.Sprintf("ungroup %d", id))
	return nil
}

// groupsPageApp is pinnedPageApp over svc, its groups loaded with its
// pins.
func groupsPageApp(t *testing.T, svc *groupsService) (*App, string) {
	t.Helper()
	a, _, pageURL := pageApp(t, nil)
	now := pinClock
	a.SetNowFunc(func() time.Time { return now })
	a.channelNames = map[string]string{"C1": "kiosk-app"}
	a.currentUserID = "USELF"
	a.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	a.SetPinnedThreadService(svc)
	runPinned(a, reducePinnedOnly(a, loadPinnedThreadsFrom(svc, "T1")))
	a.Update(threadPageNoopMsg{})
	return a, pageURL
}

// groupAction is a group action on thread k with its own fields args,
// as the page's post decodes it.
func groupAction(k pinned.Key, args any) gui.Action {
	return gui.Action{Target: gui.Target{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread}, Args: args}
}

// listOrder is the list's rows and group headers in the order the
// pinned part draws them: "g<id>" for a header, the root's minute
// ("m30") for a row.
func listOrder(t *testing.T, a *App) string {
	t.Helper()
	html, _ := pinnedHTML(a)
	list, _, _ := strings.Cut(html, `<div class="pn-foot">`)
	var out []string
	for _, m := range regexp.MustCompile(`class="pn-ghead pn-stop" role="button" data-key="group:(\d+)"|class="pn-row pn-stop" role="button" data-key="C1/([0-9.]+)"`).FindAllStringSubmatch(list, -1) {
		if m[1] != "" {
			out = append(out, "g"+m[1])
			continue
		}
		out = append(out, fmt.Sprintf("m%d", int(pinClock.Sub(pinnedTSTime(m[2])).Round(time.Minute)/time.Minute)))
	}
	return strings.Join(out, " ")
}

// A thread put in a group from the page joins its group's block at
// once, at the block's place; one put in a new group (a name the reader
// typed) draws under a header named as typed, escaped; a second thread
// given the same name in other letter case joins that group; Ungroup
// puts each thread back in its own place.
func TestThreadGroups_ThePageMakesFillsAndEndsAGroup(t *testing.T) {
	svc := newGroupsService()
	k300 := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	k200 := personPin(svc.fakePinnedService, 200, "the label printer jams")
	k100 := personPin(svc.fakePinnedService, 100, "order more inner tubes")
	a, pageURL := groupsPageApp(t, svc)
	if got, want := listOrder(t, a), "m100 m200 m300"; got != want {
		t.Fatalf("before any group the list is %q; want %q", got, want)
	}
	name := `<b>"Q&A"</b> 🚀 שחרור`
	if st, why := postPinned(t, a, pageURL, "g1", gui.ActionNewThreadGroup, "T1", k300, fmt.Sprintf(`,"name":%q`, "  "+name+"  ")); st != "done" {
		t.Fatalf("new-thread-group: %s %q", st, why)
	}
	if got, want := listOrder(t, a), "m100 m200 g1 m300"; got != want {
		t.Errorf("after the new group the list is %q; want %q", got, want)
	}
	html, _ := pinnedHTML(a)
	escaped := `&lt;b&gt;&#34;Q&amp;A&#34;&lt;/b&gt; 🚀 שחרור`
	for _, want := range []string{
		`title="` + escaped + `"`,
		`<span class="nm"><bdi>` + escaped + `</bdi></span>`,
		`Ungroup <bdi>` + escaped + `</bdi>? Its 1 thread stay pinned.`,
		`data-name="` + escaped + `"`,
	} {
		if !strings.Contains(html, want) {
			t.Errorf("the part has no %s", want)
		}
	}
	if strings.Contains(html, "<b>\"Q") {
		t.Errorf("the part holds the name unescaped")
	}
	// The same name in other letters joins the group; the block sits at
	// its first member's place.
	if st, why := postPinned(t, a, pageURL, "g2", gui.ActionNewThreadGroup, "T1", k100, fmt.Sprintf(`,"name":%q`, strings.ToUpper(name))); st != "done" {
		t.Fatalf("new-thread-group again: %s %q", st, why)
	}
	if got, want := listOrder(t, a), "g1 m100 m300 m200"; got != want {
		t.Errorf("after a second thread joined the list is %q; want %q", got, want)
	}
	// set-thread-group moves a row into the block at once, before the
	// store answers (its Cmd, which waits for the write, is not run).
	cmd, out := a.pageSetThreadGroup(groupAction(k200, &gui.SetThreadGroup{Group: 1}))
	if out.State != gui.Done {
		t.Fatalf("set-thread-group: %+v", out)
	}
	a.Update(threadPageNoopMsg{})
	if got, want := listOrder(t, a), "g1 m100 m200 m300"; got != want {
		t.Errorf("right after set-thread-group the list is %q; want %q", got, want)
	}
	runPinned(a, cmd)
	if got := svc.stored(k200).ThreadGroup; got != 1 {
		t.Errorf("the store has m200 in group %d; want 1", got)
	}
	if st, why := postPinned(t, a, pageURL, "g4", gui.ActionUngroupThreads, "T1", pinned.Key{}, `,"group":1`); st != "done" {
		t.Fatalf("ungroup-threads: %s %q", st, why)
	}
	if got, want := listOrder(t, a), "m100 m200 m300"; got != want {
		t.Errorf("after Ungroup the list is %q; want %q", got, want)
	}
	for _, k := range []pinned.Key{k100, k200, k300} {
		if g := svc.stored(k).ThreadGroup; g != 0 {
			t.Errorf("after Ungroup the store has %s in group %d", k.Thread, g)
		}
	}
}

// A rename or an icon from the page is the group's at once and in the
// store; what the action leaves out stays.
func TestThreadGroups_RenameAndIcon(t *testing.T) {
	svc := newGroupsService()
	k := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	a, pageURL := groupsPageApp(t, svc)
	postPinned(t, a, pageURL, "n", gui.ActionNewThreadGroup, "T1", k, `,"name":"Dock"`)
	if st, why := postPinned(t, a, pageURL, "i", gui.ActionEditThreadGroup, "T1", pinned.Key{}, `,"group":1,"icon":"🚲"`); st != "done" {
		t.Fatalf("icon: %s %q", st, why)
	}
	if st, why := postPinned(t, a, pageURL, "r", gui.ActionEditThreadGroup, "T1", pinned.Key{}, `,"group":1,"name":"Dock & yard"`); st != "done" {
		t.Fatalf("rename: %s %q", st, why)
	}
	want := pinned.ThreadGroup{ID: 1, Team: "T1", Name: "Dock & yard", Icon: "🚲"}
	if g, _ := a.pinnedGroup(1); g != want {
		t.Errorf("slk has the group as %+v; want %+v", g, want)
	}
	if got := svc.listed("T1"); len(got) != 1 || got[0] != want {
		t.Errorf("the store has %+v; want %+v", got, want)
	}
	html, _ := pinnedHTML(a)
	if !strings.Contains(html, `<span class="gi">🚲</span><span class="nm"><bdi>Dock &amp; yard</bdi></span>`) {
		t.Errorf("the header does not show the icon and the new name:\n%s", html)
	}
}

// Every group action is refused, with its reason and nothing written,
// for a name or icon outside the rules, a group slk does not know,
// another workspace, a thread not pinned, and a store that keeps no
// groups.
func TestThreadGroups_Refusals(t *testing.T) {
	svc := newGroupsService()
	k := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	a, pageURL := groupsPageApp(t, svc)
	postPinned(t, a, pageURL, "n", gui.ActionNewThreadGroup, "T1", k, `,"name":"Dock"`)
	before := len(svc.saved())
	notPinned := pinKey("1638950000.000100")
	n := 0
	for _, c := range []struct {
		typ, team string
		k         pinned.Key
		fields    string
		why       string
	}{
		{gui.ActionNewThreadGroup, "T1", k, `,"name":"Dock\tyard"`, "A group's name cannot hold a tab, a new line or another control character, so nothing was done."},
		{gui.ActionNewThreadGroup, "T1", k, `,"name":"line "`, ""},
		{gui.ActionNewThreadGroup, "T1", k, `,"name":"   "`, "A group needs a name, so nothing was done."},
		{gui.ActionNewThreadGroup, "T2", k, `,"name":"Dock"`, "slk has switched to another workspace, so nothing was done."},
		{gui.ActionNewThreadGroup, "T1", notPinned, `,"name":"Dock"`, "That thread is not pinned, so nothing was done."},
		{gui.ActionSetThreadGroup, "T1", k, `,"group":9`, "That group is gone, so nothing was done."},
		{gui.ActionSetThreadGroup, "T1", notPinned, `,"group":1`, "That thread is not pinned, so nothing was done."},
		{gui.ActionEditThreadGroup, "T1", pinned.Key{}, `,"group":1,"icon":"abc"`, "A group's icon is one emoji, or one or two letters or digits, so nothing was done."},
		{gui.ActionEditThreadGroup, "T1", pinned.Key{}, `,"group":1,"name":"a\nb"`, "A group's name cannot hold a tab, a new line or another control character, so nothing was done."},
		{gui.ActionEditThreadGroup, "T1", pinned.Key{}, `,"group":9,"name":"x"`, "That group is gone, so nothing was done."},
		{gui.ActionEditThreadGroup, "T2", pinned.Key{}, `,"group":1,"name":"x"`, "slk has switched to another workspace, so nothing was done."},
		{gui.ActionUngroupThreads, "T1", pinned.Key{}, `,"group":9`, "That group is gone, so nothing was done."},
		{gui.ActionUngroupThreads, "T2", pinned.Key{}, `,"group":1`, "slk has switched to another workspace, so nothing was done."},
	} {
		n++
		st, why := postPinned(t, a, pageURL, fmt.Sprintf("x%d", n), c.typ, c.team, c.k, c.fields)
		why = html.UnescapeString(why)
		if st != "refused" || (c.why != "" && why != c.why) || why == "" {
			t.Errorf("%s %s%s: %s %q; want refused %q", c.typ, c.team, c.fields, st, why, c.why)
		}
	}
	if w := svc.saved()[before:]; len(w) != 0 {
		t.Errorf("refused actions wrote %v", w)
	}
	// A store with no groups refuses each.
	plain := newFakePinned()
	k2 := personPin(plain, 300, "who has the van keys?")
	b, pageURL2, _ := pinnedPageApp(t, plain)
	for i, c := range []struct{ typ, fields string }{
		{gui.ActionNewThreadGroup, `,"name":"Dock"`},
		{gui.ActionSetThreadGroup, `,"group":0`},
		{gui.ActionEditThreadGroup, `,"group":1,"name":"x"`},
		{gui.ActionUngroupThreads, `,"group":1`},
	} {
		if st, why := postPinned(t, b, pageURL2, fmt.Sprintf("p%d", i), c.typ, "T1", k2, c.fields); st != "refused" || why != refuseNoGroups {
			t.Errorf("%s with no groups: %s %q; want refused %q", c.typ, st, why, refuseNoGroups)
		}
	}
}

// A name of more than 80 characters keeps its first 80.
func TestThreadGroups_ALongNameIsCut(t *testing.T) {
	svc := newGroupsService()
	k := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	a, pageURL := groupsPageApp(t, svc)
	long := strings.Repeat("ש", 79) + "🚀xyz"
	postPinned(t, a, pageURL, "n", gui.ActionNewThreadGroup, "T1", k, fmt.Sprintf(`,"name":%q`, long))
	if got := svc.listed("T1"); len(got) != 1 || got[0].Name != strings.Repeat("ש", 79)+"🚀" {
		t.Errorf("the group is %+v; want the first 80 characters", got)
	}
}

// Another slk's change to the groups (a rename, a thread moved) draws
// here at the next version read, and a group whose last thread left
// draws no header and leaves the group menu at once.
func TestThreadGroups_AnotherSlksChangeDrawsAtTheNextRead(t *testing.T) {
	svc := newGroupsService()
	k300 := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	k200 := personPin(svc.fakePinnedService, 200, "the label printer jams")
	a, pageURL := groupsPageApp(t, svc)
	postPinned(t, a, pageURL, "n", gui.ActionNewThreadGroup, "T1", k300, `,"name":"Dock"`)
	// Another slk renames it and moves m200 in.
	svc.EditThreadGroup(pinned.ThreadGroup{ID: 1, Team: "T1", Name: "Yard"})
	svc.PlaceThread(k200, 1, time.Time{})
	v, _ := svc.Version()
	runPinned(a, reducePinnedOnly(a, PinnedVersionMsg{Version: v}))
	waitPinnedWrites(a)
	html, _ := pinnedHTML(a)
	if got, want := listOrder(t, a), "g1 m200 m300"; got != want || !strings.Contains(html, "<bdi>Yard</bdi>") {
		t.Errorf("after another slk's change the list is %q (want %q), named Yard: %v", got, want, strings.Contains(html, "<bdi>Yard</bdi>"))
	}
	// This slk takes both out: the header and the menu's entry go at
	// once, before the store is read again (the Cmds are not run).
	var cmds []tea.Cmd
	for _, k := range []pinned.Key{k200, k300} {
		cmd, _ := a.pageSetThreadGroup(groupAction(k, &gui.SetThreadGroup{}))
		cmds = append(cmds, cmd)
	}
	a.Update(threadPageNoopMsg{})
	html, _ = pinnedHTML(a)
	if strings.Contains(html, `data-key="group:1"`) || strings.Contains(html, `class="pn-gi"`) {
		t.Errorf("a group with no thread left still draws:\n%s", html)
	}
	runPinned(a, tea.Batch(cmds...))
}

// A grouped thread whose group slk does not know (one the store's
// listing left out) draws ungrouped, and its Working row stays on the
// Working shelf.
func TestThreadGroups_AnUnknownGroupDrawsNoBlock(t *testing.T) {
	svc := newGroupsService()
	k := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	p := svc.pins[k]
	p.ThreadGroup = 7
	svc.pins[k] = p
	a, _ := groupsPageApp(t, svc)
	if th, _ := a.pinnedThread(k); th.ThreadGroup != 0 {
		t.Errorf("a thread of an unknown group reads as in group %d", th.ThreadGroup)
	}
	if html, _ := pinnedHTML(a); strings.Contains(html, "pn-ghead") || strings.Contains(html, `data-group=`) {
		t.Errorf("an unknown group draws:\n%s", html)
	}
}

// fixGroups is the day with two groups: a launch group of a halted
// thread, one with news, one working and one snoozed, and a group with a
// name that needs escaping, of two quiet threads and a settled one.
func fixGroups() ([]pinned.Thread, []pinned.ThreadGroup) {
	day := fixDay()
	groups := []pinned.ThreadGroup{
		{ID: 2, Team: "T1", Name: `<b>"Q&A"</b> & שחרור`, Icon: "QA"},
		{ID: 1, Team: "T1", Name: "Kiosk launch", Icon: "🚀"},
	}
	for _, i := range []int{0, 4, 10, 14} {
		day[i].ThreadGroup = 1
	}
	for _, i := range []int{6, 8, 20} {
		day[i].ThreadGroup = 2
	}
	return day, groups
}

// fixGroupSidebar is fixSidebar with groups, and the thread open at
// index open of ts (-1 for none).
func fixGroupSidebar(ts []pinned.Thread, groups []pinned.ThreadGroup, open int) gui.PinnedSidebar {
	o := pinned.DefaultOptions()
	v := fixSidebar(ts, "", nil, o)
	threads := map[pinned.Key]pinned.Thread{}
	for _, t := range ts {
		threads[t.Key] = t
	}
	var k pinned.Key
	if open >= 0 {
		k = ts[open].Key
	}
	g := pinnedSidebarOf(pinned.Order(ts, nil, fixNow, o), threads, groups, k, fixNow, o)
	g.TeamID, g.Workspace, g.SlackCount, g.Titles = v.TeamID, v.Workspace, v.SlackCount, v.Titles
	if open >= 0 {
		g.Open = gui.PinnedKey(k)
	}
	return g
}

// threadGroupFixtures is the sidebars tools/pagetest/groups.mjs draws:
// the two groups with an ungrouped thread open, with a member of the
// second open, and with that member mentioned, so its group rises to
// the top.
func threadGroupFixtures() map[string]gui.PinnedSidebar {
	day, groups := fixGroups()
	risen, _ := fixGroups()
	fxMention("Owen Pike", "can you check the Q&A list before the shop opens?", 5*time.Minute)(&risen[8])
	return map[string]gui.PinnedSidebar{
		"groups.html":              fixGroupSidebar(day, groups, 1),
		"groups-open.html":         fixGroupSidebar(day, groups, 8),
		"groups-risen.html":        fixGroupSidebar(risen, groups, 1),
		"groups-placed.html":       fixDropped(10, 0),
		"groups-joined.html":       fixDropped(10, 2),
		"groups-needs-placed.html": fixDropped(2, 0),
		"groups-left.html":         fixDropped(7, 0),
		"groups-group-placed.html": fixDropped(0, 0),
	}
}

// fixDropped is groups.html right after a drop
// (tools/pagetest/sidebar-drag.mjs), with the notice that confirms it.
// The drop is of thread n, between the two rows over the second group
// (group 0) or on the second group's header, so on top of its rows; with
// n 0 it is of the second group itself, between those two rows. Thread
// 10 is the list's last row, thread 7 is in the second group, and thread
// 2 needs him, so it stays on top.
func fixDropped(n int, group int64) gui.PinnedSidebar {
	day, groups := fixGroups()
	byN := func(n int) *pinned.Thread {
		for i := range day {
			if fixN(day[i].Key) == n {
				return &day[i]
			}
		}
		panic("no fixture thread " + strconv.Itoa(n))
	}
	name := func(id int64) string {
		if i := slices.IndexFunc(groups, func(g pinned.ThreadGroup) bool { return g.ID == id }); i >= 0 {
			return groups[i].Name
		}
		return ""
	}
	slot, _ := pinned.PlaceBetween(pinned.ListAt(*byN(6)), pinned.ListAt(*byN(4)), fixNow)
	if n == 0 {
		g := &groups[slices.IndexFunc(groups, func(g pinned.ThreadGroup) bool { return g.ID == 2 })]
		g.PlaceAt = slot
		for i := range day {
			if day[i].ThreadGroup == g.ID {
				day[i].GroupPlaceAt = slot // as App.withGroupPlace does
			}
		}
		v := fixGroupSidebar(day, groups, 1)
		v.Notice = &gui.PinnedNotice{ID: 12, What: pinned.PlacedNotice, Title: g.Name, Ring: gui.PinnedKey(byN(7).Key), RingGroup: g.ID, Undo: true, Tail: pinned.PlaceStaysTail}
		return v
	}
	moved := byN(n)
	from := name(moved.ThreadGroup)
	moved.ThreadGroup, moved.PlaceAt = group, slot
	if group != 0 {
		moved.PlaceAt = pinned.ListAt(*byN(7)).Add(time.Second)
	}
	v := fixGroupSidebar(day, groups, 1)
	what, in, title, tail := pinned.PlaceNotice(*moved, from, name(group), pinned.GroupOf(*moved, fixNow) == pinned.Needs)
	v.Notice = &gui.PinnedNotice{ID: 12, What: what, Group: in, Title: title, Tail: tail, Ring: gui.PinnedKey(moved.Key), Undo: true}
	return v
}

// fixN is the number fixThread made k's thread with.
func fixN(k pinned.Key) int {
	n, _ := strconv.Atoi(k.Thread[5:10])
	return n
}

// The group fixtures show what they are for: each group's rows in one
// block under its header, in slk's order; the working member in its
// block; the snoozed and settled members flat on their shelves, named.
func TestThreadGroupFixtures_ShowTheirStates(t *testing.T) {
	fx := threadGroupFixtures()
	order := func(v gui.PinnedSidebar) string {
		var out []string
		for _, r := range v.Top {
			out = append(out, fmt.Sprintf("%d:%d", fixN(r.Key), r.ThreadGroup.ID))
		}
		return strings.Join(out, " ")
	}
	day := fx["groups.html"]
	if got := order(day); !strings.HasPrefix(got, "1:1 11:1 5:1 2:0 3:0 ") || !strings.HasSuffix(got, " 7:2 9:2 8:0 10:0") {
		t.Errorf("groups.html's list is %s; want the launch group's three list members first (the halted one leads it) and the second group at its first quiet member", got)
	}
	risen := fx["groups-risen.html"]
	if got := order(risen); !strings.Contains(got, "9:2 7:2") {
		t.Errorf("groups-risen.html's list is %s; want the second group's block led by its mentioned member", got)
	}
	for _, s := range day.Shelves {
		for _, r := range s.Rows {
			if fixN(r.Key) == 15 && r.ThreadGroup.Name != "Kiosk launch" {
				t.Errorf("the snoozed member on %s names group %+v", s.Name, r.ThreadGroup)
			}
		}
	}
	a, _, _ := pageApp(t, nil)
	a.threadPage.store.SetPinned(day)
	html, _ := pinnedHTML(a)
	if n := strings.Count(html, `class="pn-ghead `); n != 2 {
		t.Errorf("groups.html has %d headers; want 2", n)
	}
	if !strings.Contains(html, `<span class="pn-gtag"><span class="gi">🚀</span><span class="nm"><bdi>Kiosk launch</bdi></span></span>`) {
		t.Errorf("groups.html's snoozed member does not name its group")
	}
	if !strings.Contains(html, `Ungroup <bdi>Kiosk launch</bdi>? Its 4 threads stay pinned.`) {
		t.Errorf("groups.html's Ungroup question does not count the snoozed member")
	}
}

// A folded group's header shows the word of its loudest member, and of
// members equally loud the one with the newest activity, wherever he
// put them: a row dropped on top of a group's rows does not put its own,
// older time on the header.
func TestThreadGroups_TheHeaderShowsItsNewestMembersTime(t *testing.T) {
	fx := threadGroupFixtures()
	word := regexp.MustCompile(`data-key="group:2".*?<span class="st time">([^<]*)</span>`)
	for _, name := range []string{"groups.html", "groups-joined.html"} {
		a, _, _ := pageApp(t, nil)
		a.threadPage.store.SetPinned(fx[name])
		html, _ := pinnedHTML(a)
		if m := word.FindStringSubmatch(html); m == nil || m[1] != "1d" {
			t.Errorf("%s: the second group's header shows %q; want 1d, the time of its member with the newest activity", name, m)
		}
	}
}

// A group write the store refuses (another slk held the cache too long)
// is said on the page, in the toasts slk keeps for it, and the sidebar
// draws what the store holds again: the move the page drew at once is
// taken back.
func TestThreadGroups_AFailedWriteIsSaidOnThePageAndTakenBack(t *testing.T) {
	svc := newGroupsService()
	k300 := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	k200 := personPin(svc.fakePinnedService, 200, "the label printer jams")
	a, pageURL := groupsPageApp(t, svc)
	if st, why := postPinned(t, a, pageURL, "g1", gui.ActionNewThreadGroup, "T1", k300, `,"name":"Dock"`); st != "done" {
		t.Fatalf("new-thread-group: %s %q", st, why)
	}
	before := listOrder(t, a)
	svc.mu.Lock()
	svc.fail = fmt.Errorf("database is locked (5) (SQLITE_BUSY)")
	svc.mu.Unlock()
	keepToasts(t)
	act := groupAction(k200, &gui.SetThreadGroup{Group: 1})
	act.Type, act.ID = gui.ActionSetThreadGroup, "g2"
	cmd, out := a.pageSetThreadGroup(act)
	if out.State != gui.Done {
		t.Fatalf("set-thread-group: %+v", out)
	}
	runToEnd(a, causedBy(cmd, causeOf(act)))
	a.Update(threadPageNoopMsg{})
	said := pageToastsOf(t, pageURL)
	if !slices.ContainsFunc(said, func(s string) bool { return strings.Contains(s, "could not save") }) {
		t.Errorf("after the failed write the page's toasts are %q; want slk's \"could not save\"", said)
	}
	if got := listOrder(t, a); got != before {
		t.Errorf("after the failed write the list is %q; want what the store holds, %q", got, before)
	}
}
