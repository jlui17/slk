package gui

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// inboxOf is an Inbox with a row in each group, invented.
func inboxOf() Inbox {
	at := func(d time.Duration) string { return viewTS(viewsNow.Add(-d)) }
	return Inbox{
		TeamID:   "T1",
		Activity: 3,
		Waiting: []InboxRow{
			{ChannelID: "C1", ThreadTS: at(time.Hour), MessageTS: at(time.Minute), Conv: "kiosk-app", ConvType: "channel", Reason: InboxAgentWaits,
				Who: "Claude", Text: "Ship it with 2.14, or hold it?", When: at(time.Minute), Note: "Fix the label wrap", Ask: at(time.Minute)},
			{ChannelID: "C2", MessageTS: at(2 * time.Hour), Conv: "launch-checklist", ConvType: "private", Reason: InboxMention, WhoID: "U1", Text: "<@U9> can you check the *labels*?", When: at(2 * time.Hour), Ask: at(2 * time.Hour)},
			{ChannelID: "G1", MessageTS: at(3 * time.Hour), Conv: "Dario, Soren", ConvType: "group_dm", Reason: InboxDM, WhoID: "U2", Text: "&lt;script&gt;x&lt;/script&gt;", When: at(3 * time.Hour), Ask: at(3 * time.Hour)},
		},
		Working:   []InboxRow{{ChannelID: "C3", ThreadTS: at(time.Hour), MessageTS: at(time.Hour), Conv: "docs", ConvType: "channel", Reason: InboxWorking, Who: "Claude", Text: "is thinking…", Note: "3 min", When: at(3 * time.Minute)}},
		New:       []InboxRow{{ChannelID: "D1", Conv: "Ines Okafor", ConvType: "dm", Presence: "active", Reason: InboxNew, Note: "2 new", WhoID: "U1", Text: "lunch?", When: at(5 * time.Minute)}},
		Earlier:   []InboxRow{{ChannelID: "C4", Conv: "ops", ConvType: "channel", Reason: InboxReplied, When: at(4 * time.Hour)}},
		UserNames: map[string]string{"U1": "Ines Okafor", "U2": "Dario Brandt", "U9": "Rowan"},
		Now:       viewsNow,
		SelfID:    "U9",
	}
}

// The Inbox draws its header with what each group holds, then each
// group in order, each row keyed and placed for the page's actions,
// with its reason as a word beside its shape, who and what, and when;
// a row that waits says so.
func TestRenderInbox(t *testing.T) {
	got, _ := renderInbox(inboxOf())
	for _, want := range []string{
		`<div class="vw ibox" data-view="inbox" data-team="T1" data-activity="3" data-waiting="3">`,
		`<span class="chan">Inbox</span><span class="count">3 wait for you · 1 agent working · 1 new in Slack</span>`,
		`<section class="igroup" data-group="waiting"><h3 class="ihead"><span class="iname">Waiting for you</span><span class="n">3</span><span class="rule">A row stays until you answer it. Reading does not clear it.</span></h3>`,
		`data-channel="C1" data-thread="` + viewTS(viewsNow.Add(-time.Hour)) + `" data-message="` + viewTS(viewsNow.Add(-time.Minute)) + `" data-waits data-ask="` + viewTS(viewsNow.Add(-time.Minute)) + `">`,
		`<span class="tag">Thread</span><span class="why" data-reason="agent-waits"><span class="ig" aria-hidden="true"><svg`,
		`Waits for you</span><span class="inote">Fix the label wrap</span><span class="when">9:59 AM</span>`,
		`<span class="by">Claude</span> <p>Ship it with 2.14, or hold it?</p>`,
		`<span class="g" role="img" aria-label="private channel">`,
		`Mentioned you</span><span class="when">8:00 AM</span>`,
		`<span class="by">Ines Okafor</span> <p><button type="button" class="mention" data-user="U9">@Rowan</button> can you check the <strong>labels</strong>?</p>`,
		`<span class="g" role="img" aria-label="group of 2"><span class="grp">2</span></span>`,
		`&lt;script&gt;x&lt;/script&gt;`,
		`<section class="igroup" data-group="working">`,
		`data-reason="working"><span class="ig" aria-hidden="true"><svg class="i spin" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5A5.5 5.5 0 1 0 13.5 8"/></svg></span>Working</span><span class="inote">3 min</span>`,
		`<section class="igroup" data-group="new">`,
		`<span class="g" role="img" aria-label="active">`,
		`New</span><span class="inote">2 new</span>`,
		`<section class="igroup" data-group="earlier">`,
		`You replied</span><span class="when">6:00 AM</span></div></article>`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("Inbox lacks %s:\n%s", want, got)
		}
	}
	if strings.Count(got, "data-waits") != 3 || strings.Index(got, `data-group="waiting"`) > strings.Index(got, `data-group="working"`) ||
		strings.Index(got, `data-group="new"`) > strings.Index(got, `data-group="earlier"`) {
		t.Errorf("groups out of order, or rows that wait outside Waiting:\n%s", got)
	}
}

// With nothing that waits, Waiting says so; with nothing at all, the
// Inbox says what would show there; with no workspace it draws nothing.
func TestRenderInbox_Empty(t *testing.T) {
	v := inboxOf()
	v.Waiting = nil
	got, _ := renderInbox(v)
	if !strings.Contains(got, `<section class="igroup" data-group="waiting"><h3 class="ihead"><span class="iname">Waiting for you</span><span class="rule">`) ||
		!strings.Contains(got, `<p class="ilone">Nothing waits for you.</p>`) {
		t.Errorf("Waiting with nothing:\n%s", got)
	}
	got, _ = renderInbox(Inbox{TeamID: "T1"})
	if !strings.Contains(got, `<p class="empty">Nothing waits for you, no agent is working and nothing is new.`) || strings.Contains(got, "igroup") ||
		!strings.Contains(got, `<span class="chan">Inbox</span></header>`) {
		t.Errorf("empty Inbox:\n%s", got)
	}
	if got, _ := renderInbox(Inbox{}); got != "" {
		t.Errorf("no workspace: %q", got)
	}
}

// The Inbox's row in the list carries what waits in the amber pill.
func TestListViews_Inbox(t *testing.T) {
	got := renderList(List{TeamID: "T1", Views: []ListView{{Name: "inbox", Label: "Inbox", Count: 4, Waits: true}}})
	if !strings.Contains(got, `data-id="@inbox" data-view="inbox"><span class="g" aria-hidden="true"><svg`) ||
		!strings.Contains(got, `<span class="nm">Inbox</span><span class="pill" aria-label="4 wait for you">4</span>`) {
		t.Errorf("list:\n%s", got)
	}
}

// The agents part is data for the page: each thread with its state and
// the agent's words, escaped; none draws nothing.
func TestRenderAgents(t *testing.T) {
	got := renderAgents(Agents{TeamID: "T1", Threads: []AgentThread{
		{ChannelID: "C1", ThreadTS: "5.0", State: AgentWaits, Agent: "Claude", Title: `Fix "the" &lt;wrap&gt;`, Status: ""},
		{ChannelID: "C2", ThreadTS: "8.0", State: AgentWorking, Status: "is thinking…"},
	}})
	want := `<div class="agents" data-team="T1"><i data-thread="C1/5.0" data-state="waits" data-agent="Claude" data-title="Fix &#34;the&#34; &lt;wrap&gt;" data-status=""></i>` +
		`<i data-thread="C2/8.0" data-state="working" data-agent="" data-title="" data-status="is thinking…"></i></div>`
	if got != want {
		t.Errorf("agents\n got %s\nwant %s", got, want)
	}
	if got := renderAgents(Agents{TeamID: "T1"}); got != "" {
		t.Errorf("no agents: %q", got)
	}
}

// An agent's task is often its thread's first message as slk has it,
// mrkdwn and all, cut short: the strip, the pill and the Inbox show
// the characters Slack would show, on one line.
func TestAgentTaskIsPlainText(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{"**New skill: `some_name`** (asked by <@U1|rowan> in <#C2|kiosk-app>) ~old~ _now_ <https://x.dev|the spec> :tada:",
			"New skill: some_name (asked by @rowan in #kiosk-app) old now the spec 🎉"},
		{"*Fix the label wr…", "Fix the label wr…"},
		{"first line\nsecond line", "first line"},
		{"&gt; quoted", "quoted"},
		{"snake_case stays, `*code* keeps` its marks", "snake_case stays, *code* keeps its marks"},
		{"Fix &lt;wrap&gt; &amp; more", "Fix <wrap> & more"},
		{"Keep the kiosk screen on", "Keep the kiosk screen on"},
	} {
		if got := plainLine(c.in); got != c.want {
			t.Errorf("plainLine(%q)\n got %q\nwant %q", c.in, got, c.want)
		}
	}
	task := "**New skill: `slk-review`** (asked by <@U1|rowan>)"
	agents := renderAgents(Agents{TeamID: "T1", Threads: []AgentThread{{ChannelID: "C1", ThreadTS: "5.0", State: AgentWaits, Agent: "Claude", Title: task}}})
	if !strings.Contains(agents, `data-title="New skill: slk-review (asked by @rowan)"`) {
		t.Errorf("the strip's and pill's task: %s", agents)
	}
	in := inboxOf()
	in.Waiting = []InboxRow{{ChannelID: "C1", ThreadTS: "5.0", Conv: "kiosk-app", ConvType: "channel", Reason: InboxAgentWaits, Who: "Claude", Text: "Ship it?", Note: task}}
	inbox, _ := renderInbox(in)
	if !strings.Contains(inbox, `<span class="inote">New skill: slk-review (asked by @rowan)</span>`) {
		t.Errorf("the Inbox row's task: %s", inbox)
	}
}

// TestInboxFixtures writes the Inbox's parts and the list with its row,
// as internal/gui renders them from invented content, for
// tools/pagetest/inbox.mjs and look-t3-inbox.mjs:
//
//	tools/go.sh test ./internal/gui -run TestInboxFixtures -args -write-fixtures
func TestInboxFixtures(t *testing.T) {
	if !*writeFixtures {
		t.Skip("writes fixtures only with -write-fixtures")
	}
	dir := filepath.Join("..", "..", "tools", "pagetest", "fixture", "inbox")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	at := func(d time.Duration) string { return viewTS(viewsNow.Add(-d)) }
	full := inboxOf()
	full.Waiting = append(full.Waiting, InboxRow{ChannelID: "C5", ThreadTS: at(5 * time.Hour), MessageTS: at(40 * time.Minute), Conv: "field-ops", ConvType: "channel",
		Reason: InboxAgentFinished, Who: "Claude", Text: "Done: the Pier 9 screen stays on while a payment is open. Tests pass.", When: at(40 * time.Minute), Note: "Keep the kiosk screen on", Ask: at(40 * time.Minute)})
	full.Working = append(full.Working, InboxRow{ChannelID: "C1", ThreadTS: at(6 * time.Hour), MessageTS: at(6 * time.Hour), Conv: "kiosk-app", ConvType: "channel",
		Reason: InboxWorking, Who: "Claude", Text: "Reading the offline queue code", Note: "12 min", When: at(12 * time.Minute)})
	full.New = append(full.New, InboxRow{ChannelID: "C6", Conv: "design-crit", ConvType: "channel", Reason: InboxNew, Note: "5 new", WhoID: "U2",
		Text: "New map tiles for the Harbor Loop kiosks are up for review.", When: at(20 * time.Minute)})
	full.Earlier = append(full.Earlier, InboxRow{ChannelID: "D2", Conv: "Tomás Varga", ConvType: "dm", Presence: "away", Reason: InboxDone, WhoID: "U3",
		Text: "Can you look at the rc1 notes?", When: at(5 * time.Hour)})
	full.UserNames["U3"] = "Tomás Varga"
	inbox, _ := renderInbox(full)
	calm := full
	calm.Waiting = nil
	nothingWaits, _ := renderInbox(calm)
	empty, _ := renderInbox(Inbox{TeamID: "T1", Activity: 0, Now: viewsNow})
	agents := renderAgents(Agents{TeamID: "T1", Threads: []AgentThread{
		{ChannelID: "C1", ThreadTS: "10.0", State: AgentWorking, Agent: "Claude", Title: "Keep queued rentals offline", Status: "is reading the queue code…"},
		{ChannelID: "C1", ThreadTS: "20.0", State: AgentWaits, Agent: "Claude", Title: "Fix the label wrap"},
		{ChannelID: "C1", ThreadTS: "21.0", State: AgentFinished, Agent: "Claude", Title: "Keep the kiosk screen on"},
	}})
	// A long agent name (40 characters) and a long task with markup (120),
	// for the strip's one line.
	long := renderAgents(Agents{TeamID: "T1", Threads: []AgentThread{
		{ChannelID: "C1", ThreadTS: "20.0", State: AgentWaits, Agent: "Harbor Loops Kiosk Release Assistant Bot",
			Title: "**New skill: `kiosk-label-wrap`** (asked by <@U1|rowan>): cut the longest Harbor Loop labels to two lines on tiny kiosks"},
	}})
	listOf := func(waiting int) string {
		return renderList(List{TeamID: "T1", Workspace: "Tidewater Bikes", Views: []ListView{
			{Name: "inbox", Label: "Inbox", Count: waiting, Waits: true},
			{Name: "threads", Label: "Threads", Count: 1},
			{Name: "activity", Label: "Activity", Count: 3, Addressed: true},
		}, Sections: []ListSection{
			{Key: "S1", Name: "Channels", Rows: []ListRow{
				{ID: "C1", Name: "kiosk-app", Type: "channel", Open: true},
				{ID: "C2", Name: "launch-checklist", Type: "private", Unread: true, Mentions: 1},
				{ID: "C6", Name: "design-crit", Type: "channel", Unread: true},
			}},
			{Key: "S2", Name: "Direct messages", Rows: []ListRow{{ID: "D1", Name: "Ines Okafor", Type: "dm", Presence: "active", Unread: true}}},
		}})
	}
	list := listOf(len(full.Waiting))
	// What slk commits when a row is marked done (its pageInboxDone): the
	// Inbox with that row ("Dario, Soren") out of Waiting and done in
	// Earlier, the list with one fewer waiting, and the sidebar with its
	// notice and its Slack row one fewer too. inbox.mjs puts the notice
	// and the Slack row in the stub's day of pinned threads.
	marked := full
	marked.Waiting, marked.Earlier = nil, nil
	for _, r := range full.Waiting {
		if r.ChannelID != "G1" {
			marked.Waiting = append(marked.Waiting, r)
			continue
		}
		r.Reason, r.Ask = InboxDone, ""
		marked.Earlier = append(marked.Earlier, r)
	}
	marked.Earlier = append(marked.Earlier, full.Earlier...)
	inboxDone, _ := renderInbox(marked)
	listDone := listOf(len(marked.Waiting))
	pinnedDone := renderPinned(PinnedSidebar{TeamID: "T1", Workspace: "Tidewater Bikes", SlackCount: len(marked.Waiting),
		Notice: &PinnedNotice{ID: 1, What: "Marked done", Title: "Dario, Soren", Ring: "G1/", Undo: true}})
	for name, html := range map[string]string{"inbox.html": inbox, "inbox-nothing-waits.html": nothingWaits, "inbox-empty.html": empty, "agents.html": agents, "agents-long.html": long, "list.html": list, "inbox-done.html": inboxDone, "list-done.html": listDone, "pinned-done.html": pinnedDone} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(html), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

// An agent's state is drawn in the Inbox with the shape its pinned row
// has: the pause bars, the arc that turns, the bare check.
func TestInboxShapes_AnAgentsStateIsThePinnedRowsShape(t *testing.T) {
	for reason, want := range map[string]string{
		InboxAgentWaits:    pinnedIcon(string(pinned.ShapePause), ""),
		InboxWorking:       pinnedIcon(string(pinned.ShapeArc), "spin"),
		InboxAgentFinished: pinnedIcon(string(pinned.ShapeCheck), ""),
	} {
		if got := inboxShapes[reason]; got != want {
			t.Errorf("the Inbox's %s is drawn %s, the pinned row %s", reason, got, want)
		}
	}
}

// An agent's state reads in the Inbox as on the page's pinned row
// (internal/pinned/words.go) and its agent pill: "Waits for you" and
// "Done", one word for one state on every surface.
func TestInboxWords_AnAgentsStateIsThePinnedRowsWord(t *testing.T) {
	for reason, want := range map[string]string{InboxAgentWaits: "Waits for you", InboxAgentFinished: "Done", InboxWorking: "Working"} {
		if got := inboxWords[reason]; got != want {
			t.Errorf("the Inbox's %s reads %q, the pinned row %q", reason, got, want)
		}
	}
}
