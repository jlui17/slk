package ui

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ui/sidebar"
	"github.com/gammons/slk/internal/ui/workspace"
)

// listReads counts the read state reads the sidebar and the list make.
type listReads struct {
	state map[string]core.ReadState
	n     int
}

func (r *listReads) read() map[string]core.ReadState {
	r.n++
	return r.state
}

// listApp is an App in team T1, named Tidewater Bikes, with the given
// conversations in its sidebar (a copy: a test that changes a row's
// presence must not change listItems for the tests after it), read state
// from reads, thread C1/1.0 open, and the page reading.
func listApp(t testing.TB, reads *listReads, items ...sidebar.ChannelItem) (*App, string) {
	t.Helper()
	app := newTestApp(t, withSize(160, 50), withActiveTeam("T1"),
		withWorkspaces(workspace.WorkspaceItem{ID: "T1", Name: "Tidewater Bikes"}), withChannels(slices.Clone(items)...))
	app.readStateReader = reads.read
	app.sidebar.SetReadStateReader(reads.read)
	app.sidebar.SetActiveChannelID("C1")
	app.activeChannelID = "C1"
	calls := installThreadPagePane(t, app)
	openTestThread(app, "looking")
	app.View()
	_, cmd := app.Update(keyPress('W'))
	update(app, drainCmds(cmd))
	readThreadPage(t, app, calls.opens[0].url)
	return app, calls.opens[0].url
}

func pageListHTML(t testing.TB, app *App) (html string, version uint64) {
	t.Helper()
	html, version, _ = app.threadPage.store.Part("list")
	return html, version
}

var listItems = []sidebar.ChannelItem{
	{ID: "C1", Name: "kiosk-app", Type: "channel"},
	{ID: "C2", Name: "launch-checklist", Type: "channel"},
	{ID: "C3", Name: "pricing-review", Type: "private"},
	{ID: "C8", Name: "announcements", Type: "channel", IsMuted: true},
	{ID: "D1", Name: "Ines Okafor", Type: "dm", Presence: "active", DMUserID: "U1"},
	{ID: "G1", Name: "Dario, Soren", Type: "group_dm"},
	{ID: "A1", Name: "Dockhand", Type: "app"},
}

// The list shows the sidebar's conversations, sections and order, each
// with the read state the sidebar draws it with: the workspace's name,
// unread as weight and a dot, mention counts, muted, the open
// conversation, presence and a group's size.
func TestThreadPageList_ShowsTheSidebar(t *testing.T) {
	reads := &listReads{state: map[string]core.ReadState{
		"C2": {HasUnread: true, MentionCount: 2},
		"C3": {HasUnread: true},
		"C8": {HasUnread: true, MentionCount: 1},
		"D1": {HasUnread: true, MentionCount: 1},
	}}
	app, _ := listApp(t, reads, listItems...)
	html, _ := pageListHTML(t, app)
	for _, want := range []string{
		`<div class="ls" data-team="T1"><h2 class="ws">Tidewater Bikes</h2>`,
		`<button type="button" class="lrow" tabindex="-1" data-id="C1" aria-current="page" data-keep>`,
		`data-id="C2"><span class="g" aria-hidden="true">#</span><span class="nm">launch-checklist</span><span class="pill" aria-label="2 mentions">2</span>`,
		`class="lrow unread" tabindex="-1" data-id="C3"><span class="g" role="img" aria-label="private channel">`,
		`class="lrow muted" tabindex="-1" data-id="C8">`,
		`<span class="pill quiet" aria-label="1 mention">1</span>`,
		`data-id="D1"><span class="g" role="img" aria-label="active">`,
		`aria-label="group of 2"><span class="grp">2</span>`,
		`data-id="A1"><span class="g" role="img" aria-label="app">`,
	} {
		if !strings.Contains(html, want) {
			t.Errorf("list lacks %s\n%s", want, html)
		}
	}
	// The sections in the sidebar's order (config mode puts Channels
	// last), Channels and Apps folded as slk collapses them.
	var keys []string
	for _, sec := range strings.Split(html, `<section class="lsec" data-key="`)[1:] {
		keys = append(keys, sec[:strings.Index(sec, `><button`)])
	}
	if got, want := strings.Join(keys, " | "), `Direct Messages" | Apps" data-folded | Channels" data-folded`; got != want {
		t.Errorf("sections:\n got %s\nwant %s", got, want)
	}
}

// A cursor move in slk's sidebar renders nothing and reads no read
// state; a change to read state, to a row or to the open conversation
// renders the list again.
func TestThreadPageList_SidebarCursorMovesFeedNothing(t *testing.T) {
	reads := &listReads{state: map[string]core.ReadState{}}
	app, _ := listApp(t, reads, listItems...)
	app.focusedPanel = PanelSidebar
	_, before := pageListHTML(t, app)
	n := reads.n
	for _, k := range []rune{'j', 'j', 'k', 'G', 'g', 'j'} {
		app.Update(keyPress(k))
	}
	if _, after := pageListHTML(t, app); after != before {
		t.Errorf("cursor moves rendered the list: version %d -> %d", before, after)
	}
	if reads.n != n {
		t.Errorf("cursor moves read read state %d times", reads.n-n)
	}

	changes := []struct {
		name   string
		change func()
		shows  string
	}{
		{"read state", func() {
			reads.state["C2"] = core.ReadState{HasUnread: true}
			app.Update(ReadStateChangedMsg{WorkspaceID: "T1", ChannelID: "C2"})
		}, `class="lrow unread" tabindex="-1" data-id="C2"`},
		{"presence", func() { app.sidebar.UpdatePresenceByUser("U1", "away") }, `aria-label="away"`},
		{"a new conversation", func() {
			app.sidebar.UpsertItem(sidebar.ChannelItem{ID: "C9", Name: "winter-tuneups", Type: "channel"})
		}, `winter-tuneups`},
		{"open conversation", func() { app.sidebar.SetActiveChannelID("C2") }, `data-id="C2" aria-current="page"`},
	}
	for _, c := range changes {
		_, before := pageListHTML(t, app)
		c.change()
		app.Update(threadPageNoopMsg{})
		html, after := pageListHTML(t, app)
		if after == before || !strings.Contains(html, c.shows) {
			t.Errorf("%s: version %d -> %d, list shows %q: %v", c.name, before, after, c.shows, strings.Contains(html, c.shows))
		}
	}
}

// With no page reading the list renders nothing and reads no read state.
func TestThreadPageList_NothingWithoutAReader(t *testing.T) {
	reads := &listReads{state: map[string]core.ReadState{}}
	app := newTestApp(t, withSize(160, 50), withActiveTeam("T1"), withChannels(listItems...))
	app.readStateReader = reads.read
	installThreadPagePane(t, app)
	openTestThread(app, "looking")
	app.Update(keyPress('W')) // the server starts; no page reads
	app.Update(ReadStateChangedMsg{WorkspaceID: "T1"})
	app.sidebar.SetActiveChannelID("C2")
	reads.n = 0
	app.Update(threadPageNoopMsg{})
	if _, _, ok := app.threadPage.store.Part("list"); ok {
		t.Error("the list was rendered for no reader")
	}
	if reads.n != 0 {
		t.Errorf("an update with no reader read read state %d times", reads.n)
	}
}

// listBenchItems is a workspace's worth of conversations.
func listBenchItems(n int) []sidebar.ChannelItem {
	items := make([]sidebar.ChannelItem, n)
	for i := range items {
		items[i] = sidebar.ChannelItem{ID: fmt.Sprintf("C%03d", i), Name: fmt.Sprintf("channel-%03d", i), Type: "channel"}
		switch i % 5 {
		case 1:
			items[i].Type, items[i].Name, items[i].DMUserID = "dm", fmt.Sprintf("Person %03d", i), fmt.Sprintf("U%d", i)
		case 2:
			items[i].Type = "private"
		}
	}
	return items
}

// benchSections is a sections provider that copies its sections on every
// call, as slk's (cmd/slk/sections.go) builds them anew.
type benchSections []sidebar.SectionMeta

func (b benchSections) Ready() bool { return true }
func (b benchSections) OrderedSlackSections() []sidebar.SectionMeta {
	return append([]sidebar.SectionMeta(nil), b...)
}

// BenchmarkThreadPageListSidebarMove is one j or k in slk's sidebar with
// 300 conversations, with no page, and with a page open and reading, in
// config mode and with Slack's sections.
func BenchmarkThreadPageListSidebarMove(b *testing.B) {
	for _, mode := range []string{"config", "slack"} {
		for _, open := range []bool{false, true} {
			b.Run(fmt.Sprintf("%s/page_open=%v", mode, open), func(b *testing.B) {
				reads := &listReads{state: map[string]core.ReadState{"C010": {HasUnread: true}}}
				var app *App
				if open {
					app, _ = listApp(b, reads, listBenchItems(300)...)
				} else {
					app = newTestApp(b, withSize(160, 50), withActiveTeam("T1"), withChannels(listBenchItems(300)...))
					app.sidebar.SetReadStateReader(reads.read)
				}
				if mode == "slack" {
					app.sidebar.SetSectionsProvider(benchSections{
						{ID: "S1", Type: "stars"}, {ID: "S2", Name: "Team", Type: "standard"},
						{ID: "S3", Name: "Channels", Type: "channels"}, {ID: "S4", Name: "Direct messages", Type: "direct_messages"},
						{ID: "S5", Name: "Apps", Type: "recent_apps"},
					})
					app.Update(threadPageNoopMsg{})
				}
				app.focusedPanel = PanelSidebar
				for _, sec := range []string{"Channels", "S3"} {
					if app.sidebar.IsCollapsed(sec) {
						app.sidebar.ToggleCollapse(sec) // every row in reach of j and k
					}
				}
				app.Update(threadPageNoopMsg{})
				b.ResetTimer()
				for i := 0; i < b.N; i++ {
					k := 'j'
					if i%2 == 1 {
						k = 'k'
					}
					app.Update(keyPress(k))
				}
			})
		}
	}
}

// BenchmarkThreadPageListRender is one feed that renders the list of 300
// conversations: what a read state change costs, read state read from
// memory.
func BenchmarkThreadPageListRender(b *testing.B) {
	reads := &listReads{state: map[string]core.ReadState{"C010": {HasUnread: true}}}
	app, _ := listApp(b, reads, listBenchItems(300)...)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		app.threadPage.readStateGen++
		app.followThreadPage(threadPageNoopMsg{})
	}
}
