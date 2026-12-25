package gui

import (
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
)

// The views' rows at the top of the list: Threads with its count of
// threads with new replies, bright; Drafts with how many drafts, grey;
// Activity with its unread count in the amber pill; none with nothing to
// count; and the view slk shows marked as the open row.
func TestListViews(t *testing.T) {
	got := renderList(List{TeamID: "T1", Views: []ListView{
		{Name: "threads", Label: "Threads", Count: 2},
		{Name: "drafts", Label: "Drafts", Count: 1, Quiet: true},
		{Name: "activity", Label: "Activity", Count: 120, Addressed: true, Current: true},
	}})
	for _, want := range []string{
		`<button type="button" class="lrow lview unread" tabindex="-1" data-id="@threads" data-view="threads">`,
		`<span class="nm">Threads</span><span class="num" aria-label="2 unread">2</span>`,
		`<button type="button" class="lrow lview" tabindex="-1" data-id="@drafts" data-view="drafts">`,
		`<span class="num quiet" aria-label="1">1</span>`,
		`data-view="activity" aria-current="page">`,
		`<span class="pill" aria-label="120 unread">99+</span>`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("list lacks %s:\n%s", want, got)
		}
	}
	got = renderList(List{TeamID: "T1", Views: []ListView{{Name: "threads", Label: "Threads"}}})
	if strings.Contains(got, `class="num`) || strings.Contains(got, "unread") {
		t.Errorf("a view with nothing to count shows a count:\n%s", got)
	}
}

// viewsNow is the clock the views' tests draw at: Thursday, December 3rd,
// 2026, 10:00 local.
var viewsNow = time.Date(2026, 12, 3, 10, 0, 0, 0, time.Local)

func viewTS(t time.Time) string { return fmt.Sprintf("%d.000100", t.Unix()) }

// threadsViewOf is a Threads view with invented threads.
func threadsViewOf() ThreadsView {
	return ThreadsView{
		TeamID: "T1",
		Threads: []core.ThreadSummary{
			{ChannelID: "C1", ChannelName: "kiosk-app", ChannelType: "channel", ThreadTS: viewTS(viewsNow.Add(-50 * time.Minute)), ParentTS: viewTS(viewsNow.Add(-50 * time.Minute)),
				ParentUserID: "U1", ParentText: "The new map tiles are in. <@U2> can you check the *Harbor Loop* labels at small sizes?",
				ReplyCount: 2, LastReplyTS: viewTS(viewsNow.Add(-10 * time.Minute)), LastReplyBy: "U3", Unread: true},
			{ChannelID: "C2", ChannelName: "launch-checklist", ChannelType: "private", ThreadTS: viewTS(viewsNow.Add(-26 * time.Hour)), ParentTS: viewTS(viewsNow.Add(-26 * time.Hour)),
				ParentUserID: "U4", ParentText: "Checklist for the Monday rollout: who signs off on the payment tests? :eyes:",
				ReplyCount: 7, LastReplyTS: viewTS(viewsNow.Add(-70 * time.Minute)), LastReplyBy: "U2"},
			{ChannelID: "D1", ChannelName: "Ines Okafor", ChannelType: "dm", ThreadTS: viewTS(viewsNow.Add(-72 * time.Hour)), ParentTS: viewTS(viewsNow.Add(-72 * time.Hour)),
				ParentUserID: "U5", ParentText: "Kiosks at Dockside lose queued rentals when they are offline for more than ten minutes.",
				ReplyCount: 1, LastReplyTS: viewTS(viewsNow.Add(-48 * time.Hour)), LastReplyBy: "U5"},
		},
		Unread:    1,
		More:      true,
		UserNames: map[string]string{"U1": "Mei-Lin Castell", "U2": "Rowan Ashby", "U3": "Tomás Varga", "U4": "Soren Halvorsen", "U5": "Ines Okafor"},
		Now:       viewsNow, SelfID: "U2",
	}
}

// The Threads view draws each thread the view lists, in its order and
// keyed by channel and thread: where it is, who started it and its first
// message drawn as a message is, and a replies line with the count, "new
// replies" for an unread one and its last reply's time and author ("you"
// for the reader). Its root names the view and the workspace, and says
// when more rows can come.
func TestThreadsView(t *testing.T) {
	v := threadsViewOf()
	got, _ := renderThreadsView(v)
	for _, want := range []string{
		`<div class="vw" data-view="threads" data-team="T1" data-more="1">`,
		`<header class="head-in" data-title="Threads"><span class="chan">Threads</span><span class="count">1 with new replies</span></header>`,
		`<article class="vrow trow unread" data-key="C1/` + v.Threads[0].ThreadTS + `" data-channel="C1" data-thread="` + v.Threads[0].ThreadTS + `">`,
		`<span class="cn">kiosk-app</span>`,
		`<span class="name">Mei-Lin Castell</span>`,
		`<button type="button" class="mention" data-user="U2">@Rowan Ashby</button>`,
		`<strong>Harbor Loop</strong>`,
		`<span>2 replies</span><span class="fresh">new replies</span><span class="last">last reply 9:50 AM from Tomás Varga</span>`,
		`aria-label="private channel"`,
		`<span class="last">last reply 8:50 AM from you</span>`,
		`<span class="last">last reply Tuesday, December 1st from Ines Okafor</span>`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("Threads lacks %s:\n%s", want, got)
		}
	}
	if a, b, c := strings.Index(got, `data-channel="C1"`), strings.Index(got, `data-channel="C2"`), strings.Index(got, `data-channel="D1"`); !(a < b && b < c) {
		t.Errorf("rows out of the view's order: %d %d %d", a, b, c)
	}
	if strings.Count(got, `class="vrow trow unread"`) != 1 {
		t.Errorf("unread marks: %d", strings.Count(got, `class="vrow trow unread"`))
	}
}

// A Threads row names a direct message, with a person, a group or an
// app, without the "#" a channel's row takes.
func TestThreadsView_DirectMessageRowTakesNoHash(t *testing.T) {
	for _, chType := range []string{"dm", "group_dm", "app"} {
		v := threadsViewOf()
		v.Threads = v.Threads[2:]
		v.Threads[0].ChannelType = chType
		if got, _ := renderThreadsView(v); strings.Contains(got, `<span class="g" aria-hidden="true">#</span>`) {
			t.Errorf("%s: the row names a direct message with a #:\n%s", chType, got)
		}
	}
}

// What the Threads view draws while it has no rows: loading, empty, and
// Slack not answering, which keeps the rows slk had.
func TestThreadsViewStates(t *testing.T) {
	for _, c := range []struct {
		name string
		v    ThreadsView
		want string
	}{
		{"loading", ThreadsView{TeamID: "T1", Loading: true}, "Loading your threads"},
		{"empty", ThreadsView{TeamID: "T1"}, "No threads yet."},
		{"unavailable", ThreadsView{TeamID: "T1", Unavailable: true, Threads: threadsViewOf().Threads}, `data-kind="failed">Slack did not send the list of threads.`},
		{"parent not loaded", ThreadsView{TeamID: "T1", Threads: []core.ThreadSummary{{ChannelID: "C1", ThreadTS: "1.0"}}}, "slk has not loaded the first message yet."},
	} {
		got, _ := renderThreadsView(c.v)
		if !strings.Contains(got, c.want) {
			t.Errorf("%s: lacks %q:\n%s", c.name, c.want, got)
		}
	}
	if got, _ := renderThreadsView(ThreadsView{}); got != "" {
		t.Errorf("a view slk does not show draws %q", got)
	}
}

func activityViewOf() ActivityView {
	return ActivityView{
		TeamID: "T1",
		Items: []ActivityRow{
			{Key: "k1", Kind: "at_user", Who: "Mei-Lin Castell", WhoID: "U1", What: "Mention in #kiosk-app", When: viewTS(viewsNow.Add(-8 * time.Minute)),
				Text: "<@U2> the Harbor Loop labels look cramped at the smallest size.", Unread: true, Openable: true},
			{Key: "k2", Kind: "message_reaction", Who: "Tomás Varga", WhoID: "U3", What: "Reacted in #field-ops", When: viewTS(viewsNow.Add(-40 * time.Minute)),
				Reaction: "tada", Text: "Pier 9 has its second card reader.", Openable: true},
			{Key: "k3", Kind: "thread_v2", Who: "Soren Halvorsen", WhoID: "U4", What: "Thread in ◆ launch-checklist", When: viewTS(viewsNow.Add(-25 * time.Hour)),
				Text: "Payment tests pass on the staging kiosks.", Openable: true},
			{Key: "k4", Kind: "dm", Who: "Ines Okafor", What: "DM", When: viewTS(viewsNow.Add(-50 * time.Hour)), Text: "I'll bring the spare screens.", Yours: true, Openable: true},
			{Key: "k5", Kind: "saved_reminder", What: "Reminder", When: viewTS(viewsNow.Add(-75 * time.Hour))},
		},
		UserNames: map[string]string{"U1": "Mei-Lin Castell", "U2": "Rowan Ashby", "U3": "Tomás Varga", "U4": "Soren Halvorsen"},
		Now:       viewsNow, SelfID: "U2",
	}
}

// The Activity view draws each item in the feed's order, keyed by its
// key: who, what and where in slk's words, when, unread as a word beside
// a dot, the reaction's emoji, "You:" before the reader's own message in
// a direct message, and the message it points to.
func TestActivityView(t *testing.T) {
	got, _ := renderActivityView(activityViewOf())
	for _, want := range []string{
		`<div class="vw" data-view="activity" data-team="T1">`,
		`<span class="count">1 unread</span><button type="button" class="vfilter" data-key="u" aria-pressed="false" title="Show unread only   u">Unread only <kbd>u</kbd></button></header>`,
		`<article class="vrow arow unread" data-key="k1" data-read="false">`,
		`<span class="name">Mei-Lin Castell</span><span class="what">Mention in #kiosk-app</span><span class="when">9:52 AM</span><span class="fresh">unread</span>`,
		`<button type="button" class="mention" data-user="U2">@Rowan Ashby</button>`,
		`<article class="vrow arow" data-key="k2" data-read="true">`,
		`<span class="reacted">🎉</span>`,
		`<span class="what">Thread in ◆ launch-checklist</span><span class="when">Yesterday</span>`,
		`<span class="you">You:</span> <p>I&#39;ll bring the spare screens.</p>`,
		`<article class="vrow arow" data-key="k5" data-read="true" data-closed="1">`,
		`Open Slack to see this reminder`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("Activity lacks %s:\n%s", want, got)
		}
	}
	only := activityViewOf()
	only.Items, only.UnreadOnly = nil, true
	if got, _ := renderActivityView(only); !strings.Contains(got, `data-unread-only="1"`) || !strings.Contains(got, "Nothing unread.") {
		t.Errorf("unread-only, empty:\n%s", got)
	}
	// Unread only on: the header's button is pressed, with a check before
	// its words, and its title says what a click does now.
	if got, _ := renderActivityView(activityUnreadOnlyOf()); !strings.Contains(got, `<button type="button" class="vfilter" data-key="u" aria-pressed="true" title="Showing unread only. Click to show all   u">`+svgCheck+`Unread only <kbd>u</kbd></button></header>`) {
		t.Errorf("unread-only, its button:\n%s", got)
	}
}

// activityUnreadOnlyOf is the Activity view with Unread only on: its
// unread items alone.
func activityUnreadOnlyOf() ActivityView {
	v := activityViewOf()
	v.UnreadOnly = true
	v.Items = slices.DeleteFunc(v.Items, func(it ActivityRow) bool { return !it.Unread })
	return v
}

func draftsViewOf() DraftsView {
	return DraftsView{TeamID: "T1", Drafts: []DraftsRow{
		{ID: "Dr1", Where: "#kiosk-app", Age: "5m", Text: "I checked the labels at 80%, they read fine but the pier names wrap", Openable: true, Shown: "s-Dr1"},
		{ID: "Dr2", Where: "#launch-checklist › thread", Age: "2h", Text: "I can sign off on the payment tests once staging is green", Openable: true, Shown: "s-Dr2"},
		{ID: "Dr3", Where: "Ines Okafor", Age: "Dec 1", Marker: "scheduled Dec 4 9:00 AM", Text: "Morning! Screens are in the van.", Openable: true, Shown: "s-Dr3"},
		{ID: "Dr4", Where: "(no recipient)", Age: "3d", Marker: "saved", Text: "<b>notes</b> for the Friday review", Shown: "s-Dr4"},
	}}
}

// The Drafts view draws each draft in the view's order, keyed by its id:
// its conversation, its age and kind, over its text, escaped, and what it
// shows named for an action on it.
func TestDraftsView(t *testing.T) {
	got := renderDraftsView(draftsViewOf())
	for _, want := range []string{
		`<span class="count">4 drafts</span>`,
		`<article class="vrow drow" data-key="Dr1" data-shown="s-Dr1"><div class="where" role="button"><span class="conv"><span class="cn">#kiosk-app</span></span><span class="when">5m</span></div>`,
		`<span class="tag">scheduled Dec 4 9:00 AM</span>`,
		`<article class="vrow drow" data-key="Dr4" data-shown="s-Dr4" data-closed="1">`,
		`&lt;b&gt;notes&lt;/b&gt; for the Friday review`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("Drafts lacks %s:\n%s", want, got)
		}
	}
	if got := renderDraftsView(DraftsView{TeamID: "T1"}); !strings.Contains(got, "No drafts.") {
		t.Errorf("empty Drafts:\n%s", got)
	}
}

// Every string from Slack in a view is escaped.
func TestViewsEscape(t *testing.T) {
	bad := `<script>x</script>`
	th, _ := renderThreadsView(ThreadsView{TeamID: `T"<`, Threads: []core.ThreadSummary{{ChannelID: `C"<`, ChannelName: bad, ThreadTS: `1"<`, ParentUserID: "U1", ParentText: bad}}, UserNames: map[string]string{"U1": bad}})
	ac, _ := renderActivityView(ActivityView{TeamID: "T1", Items: []ActivityRow{{Key: `k"<`, Who: bad, What: bad, Text: bad}}})
	dr := renderDraftsView(DraftsView{TeamID: "T1", Drafts: []DraftsRow{{ID: `d"<`, Where: bad, Age: bad, Marker: bad, Text: bad}}})
	for name, got := range map[string]string{"threads": th, "activity": ac, "drafts": dr} {
		for _, b := range []string{"<script>", `"<`} {
			if strings.Contains(got, b) {
				t.Errorf("%s holds %s unescaped:\n%s", name, b, got)
			}
		}
	}
}

// writeFixtures writes the views' parts, as internal/gui renders them
// from the invented content above, for tools/pagetest/views.mjs:
//
//	tools/go.sh test ./internal/gui -run TestViewsFixtures -args -write-fixtures
var writeFixtures = flag.Bool("write-fixtures", false, "write tools/pagetest/fixture/views")

func TestViewsFixtures(t *testing.T) {
	if !*writeFixtures {
		t.Skip("writes fixtures only with -write-fixtures")
	}
	dir := filepath.Join("..", "..", "tools", "pagetest", "fixture", "views")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	threads, _ := renderThreadsView(threadsViewOf())
	activity, _ := renderActivityView(activityViewOf())
	unreadOnly, _ := renderActivityView(activityUnreadOnlyOf())
	views := func(current string) []ListView {
		return []ListView{
			{Name: "threads", Label: "Threads", Count: 1, Current: current == "threads"},
			{Name: "drafts", Label: "Drafts", Count: 4, Quiet: true, Current: current == "drafts"},
			{Name: "activity", Label: "Activity", Count: 1, Addressed: true, Current: current == "activity"},
		}
	}
	list := func(current string) string {
		return renderList(List{TeamID: "T1", Workspace: "Tidewater Bikes", Views: views(current), Sections: []ListSection{
			{Key: "S1", Name: "Channels", Rows: []ListRow{
				{ID: "C1", Name: "kiosk-app", Type: "channel", Open: current == ""},
				{ID: "C2", Name: "launch-checklist", Type: "private", Unread: true, Mentions: 2},
				{ID: "C3", Name: "field-ops", Type: "channel", Unread: true},
			}},
			{Key: "S2", Name: "Direct messages", Rows: []ListRow{{ID: "D1", Name: "Ines Okafor", Type: "dm", Presence: "active"}}},
		}})
	}
	for name, html := range map[string]string{
		"view-threads.html":              threads,
		"view-activity.html":             activity,
		"view-activity-unread-only.html": unreadOnly,
		"view-drafts.html":               renderDraftsView(draftsViewOf()),
		"list-threads.html":              list("threads"),
		"list-activity.html":             list("activity"),
		"list-drafts.html":               list("drafts"),
		"list-channel.html":              list(""),
	} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(html), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}
