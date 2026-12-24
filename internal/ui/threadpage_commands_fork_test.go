package ui

import (
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/sidebar"
	"github.com/gammons/slk/internal/ui/workspace"
)

// headerFakes records what slk's commands from the page reach: Slack's
// star calls, the clipboard, the reloads, the saved files, the agent
// marks, the tab-label requests and the hidden people.
type headerFakes struct {
	stars     []string // "C1 true"
	starErr   error
	clipboard []string
	reloads   int
	saveErr   error
	saveDir   string
	marks     fakeAgentMarks
	labels    []string // "C2/1.0"
	hidden    *fakeSuppression
}

// headerApp is an App in workspace T1, Tidewater Bikes, signed in as U1,
// showing #general (C1) with the thread C2/1.0 of #kiosk-ops open beside
// it, and the page reading both. The thread's replies are the user's own
// (2.0) and an app's, Pilot (UBOT, 3.0); 1.0 in the thread and 4.0 in the
// conversation are Nadia's (U9), 5.0 the user's. Every service a command
// reaches is a fake recording into the returned headerFakes; slk runs in
// a herdr pane with tab labels configured. A toast's clear is never
// scheduled, so commands drain at once.
func headerApp(t *testing.T) (*App, *headerFakes, string) {
	t.Helper()
	oldTick := toastTick
	toastTick = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	t.Cleanup(func() { toastTick = oldTick })

	f := &headerFakes{marks: fakeAgentMarks{}, saveDir: t.TempDir(), hidden: &fakeSuppression{set: core.NewSuppression(nil)}}
	app := newTestApp(t, withSize(160, 40), withActiveTeam("T1"), withActiveChannel("C1"),
		withWorkspaces(workspace.WorkspaceItem{ID: "T1", Name: "Tidewater Bikes"}),
		withChannels(sidebar.ChannelItem{ID: "C1", Name: "general", Type: "channel"}, sidebar.ChannelItem{ID: "C2", Name: "kiosk-ops", Type: "channel"}),
		withMessages(
			messages.MessageItem{TS: "4.0", UserID: "U9", UserName: "Nadia", Text: "the receipt total is wrong"},
			messages.MessageItem{TS: "5.0", UserID: "U1", UserName: "Owen", Text: "shipping the fix today"},
		))
	pane := installThreadPagePane(t, app)
	app.SetCurrentUserID("U1")
	showChannel(app, "general", "", "channel")
	app.threadPanel.SetThread(messages.MessageItem{TS: "1.0", UserID: "U9", UserName: "Nadia", Text: "the kiosk at Pier 9 restarts at noon", ReplyCount: 2}, []messages.MessageItem{
		{TS: "2.0", ThreadTS: "1.0", UserID: "U1", UserName: "Owen", Text: "can you look into it"},
		{TS: "3.0", ThreadTS: "1.0", UserID: "UBOT", UserName: "Pilot", Text: "looking now"},
	}, "C2", "1.0")
	app.threadVisible = true

	app.SetAgentReporter(
		func(string, string, string, AgentState, string) {},
		func(string, string, string, string) {},
		func(string) {},
		func(userID string) (string, bool, bool) {
			name, ok := map[string]string{"UBOT": "Pilot", "U9": "Nadia", "U1": "Owen"}[userID]
			return name, userID == "UBOT", ok
		},
	)
	app.SetAgentThreadMarks(f.marks)
	app.SetAgentTabRelabeler(func(_, channelID, threadTS, _, _ string, _ uint64, _ bool) {
		f.labels = append(f.labels, channelID+"/"+threadTS)
	})
	app.SetReloader(func() { f.reloads++ })
	app.SetClipboardWriter(func(text string) tea.Cmd {
		f.clipboard = append(f.clipboard, text)
		return nil
	})
	app.setDesktopForTest(func(d *core.DesktopServiceFuncs) {
		d.SaveThread = func(parent core.MessageItem, _ []core.MessageItem, _, _ map[string]string, channelName string) (string, error) {
			if f.saveErr != nil {
				return "", f.saveErr
			}
			path := filepath.Join(f.saveDir, "slk-thread-"+channelName+".md")
			return path, os.WriteFile(path, []byte("# "+parent.Text+"\n"), 0o644)
		}
	})
	fns := channelFuncsForTest(app)
	fns.SetStarred = func(teamID ids.TeamID, channelID ids.ChannelID, starred bool) core.Cmd {
		f.stars = append(f.stars, string(channelID)+" "+map[bool]string{true: "true", false: "false"}[starred])
		err := f.starErr
		return func() core.Msg {
			return ChannelStarSetMsg{TeamID: string(teamID), ChannelID: string(channelID), Starred: starred, Err: err}
		}
	}
	setChannelFuncsForTest(app, fns)
	app.SetSuppressionService(f.hidden.service())

	app.focusedPanel = PanelMessages
	pressKey(t, app, keyPress('W'))
	pageURL := pane.opens[0].url
	readThreadPage(t, app, pageURL)
	return app, f, pageURL
}

// onThread and onChannel are an action of typ with args on the thread the
// page shows, or on the conversation; at names a message in it.
func onThread(typ, id, at string, args any) gui.Action {
	return gui.Action{Type: typ, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "C2", ThreadTS: "1.0", MessageTS: at}, Args: args}
}

func onChannel(typ, id, at string, args any) gui.Action {
	return gui.Action{Type: typ, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "C1", MessageTS: at}, Args: args}
}

func onWorkspace(typ, id, team string, args any) gui.Action {
	return gui.Action{Type: typ, ID: id, Target: gui.Target{TeamID: team}, Args: args}
}

// retarget is act on conversation channel and thread instead.
func retarget(act gui.Action, channel, thread string) gui.Action {
	act.ChannelID, act.ThreadTS = channel, thread
	return act
}

func command(name string) *gui.Command { return &gui.Command{Name: name} }

// pageRun hands act to app as the page does and runs every answer back
// through slk, as the program would.
func pageRun(t *testing.T, app *App, act gui.Action) {
	t.Helper()
	runAll(app, pageAct(t, app, act))
}

// commandsData is the attributes of the commands part's entry for col
// ("channel" or "thread").
func commandsData(t *testing.T, pageURL, col string) string {
	t.Helper()
	m := regexp.MustCompile(`<i data-col="` + col + `"([^>]*)></i>`).FindStringSubmatch(fetchPart(t, pageURL, "commands"))
	if m == nil {
		return ""
	}
	return strings.TrimSpace(m[1])
}

// :agent from the page's thread menu marks the thread and tracks it, as
// :agent in the terminal does, and the menu then offers to unmark it; a
// second run takes the mark away. Nothing reaches Slack, and the
// terminal's mode, focus and boxes stay as they were.
func TestPageAgent_MarksAndUnmarksAsTheCommandDoes(t *testing.T) {
	keyApp, keyFakes, _ := headerApp(t)
	keyApp.focusedPanel = PanelThread
	update(keyApp, drainCmds(executeCommand(keyApp, "agent")))

	app, f, pageURL := headerApp(t)
	before := terminalOf(app)
	pageRun(t, app, onThread(gui.ActionCommand, "a1", "", command(gui.CommandAgent)))
	if got := pageOutcomeOf(t, pageURL, "a1"); got != "done Marked agent thread (@Pilot)." {
		t.Errorf("outcome %q", got)
	}
	if !f.marks[[3]string{"T1", "C2", "1.0"}] || !app.tracksThread("T1", "C2", "1.0") || app.agentSidebar.thread.botUserID != "UBOT" {
		t.Errorf("marks %v, tracking %v (bot %q)", f.marks, app.tracksThread("T1", "C2", "1.0"), app.agentSidebar.thread.botUserID)
	}
	if !maps.Equal(f.marks, keyFakes.marks) || app.agentSidebar.thread.botUserID != keyApp.agentSidebar.thread.botUserID ||
		strings.Join(f.labels, ",") != strings.Join(keyFakes.labels, ",") {
		t.Errorf("the page left marks %v, bot %q, labels %v; :agent left %v, %q, %v",
			f.marks, app.agentSidebar.thread.botUserID, f.labels, keyFakes.marks, keyApp.agentSidebar.thread.botUserID, keyFakes.labels)
	}
	if got := commandsData(t, pageURL, "thread"); !strings.Contains(got, `data-agent="1"`) {
		t.Errorf("the thread's commands say %q, want it marked", got)
	}
	if after := terminalOf(app); after != before {
		t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
	}

	pageRun(t, app, onThread(gui.ActionCommand, "a2", "", &gui.Command{Name: gui.CommandAgent, Marked: true}))
	if got := pageOutcomeOf(t, pageURL, "a2"); got != "done Unmarked agent thread." || len(f.marks) != 0 {
		t.Errorf("outcome %q, marks %v", got, f.marks)
	}
	if got := commandsData(t, pageURL, "thread"); strings.Contains(got, "data-agent") {
		t.Errorf("the thread's commands say %q after unmarking", got)
	}
}

// :agent is a toggle, so the page's run says which way its menu showed
// the mark. When the terminal moves the mark, the menu follows it at
// once; a run from a menu drawn before (the mark it carries is not
// slk's) is refused and moves nothing.
func TestPageAgent_FollowsTheTerminalsMark(t *testing.T) {
	app, f, pageURL := headerApp(t)
	app.focusedPanel = PanelThread
	update(app, drainCmds(executeCommand(app, "agent")))
	app.focusedPanel = PanelMessages
	app.Update(threadPageNoopMsg{})
	if got := commandsData(t, pageURL, "thread"); !strings.Contains(got, `data-agent="1"`) || !f.marks[[3]string{"T1", "C2", "1.0"}] {
		t.Fatalf("after the terminal's :agent the thread's commands say %q, marks %v; want it marked", got, f.marks)
	}
	pageRun(t, app, onThread(gui.ActionCommand, "a1", "", command(gui.CommandAgent)))
	if got, want := pageOutcomeOf(t, pageURL, "a1"), "refused This thread's agent mark changed in slk. The menu shows it now."; got != want || !f.marks[[3]string{"T1", "C2", "1.0"}] {
		t.Errorf("a run from a menu that showed it unmarked: outcome %q, want %q; marks %v", got, want, f.marks)
	}
	pageRun(t, app, onThread(gui.ActionCommand, "a2", "", &gui.Command{Name: gui.CommandAgent, Marked: true}))
	if got := pageOutcomeOf(t, pageURL, "a2"); got != "done Unmarked agent thread." || len(f.marks) != 0 {
		t.Errorf("a run from a menu that showed it marked: outcome %q, marks %v", got, f.marks)
	}
}

// Each command refuses a target slk no longer shows, and runs nothing.
func TestPageCommands_RefuseWhatSlkNoLongerShows(t *testing.T) {
	app, f, pageURL := headerApp(t)
	for _, tc := range []struct {
		act  gui.Action
		want string
	}{
		{retarget(onThread(gui.ActionCommand, "r1", "", command(gui.CommandAgent)), "C2", "7.0"), "refused This thread is no longer open in slk, so nothing was sent."},
		{onChannel(gui.ActionCommand, "r2", "", command(gui.CommandAgent)), "refused This thread is no longer open in slk, so nothing was sent."},
		{onChannel(gui.ActionCommand, "r3", "", command(gui.CommandSave)), "refused This thread is no longer open in slk, so nothing was sent."},
		{onChannel(gui.ActionCommand, "r4", "", command(gui.CommandRetitle)), "refused This thread is no longer open in slk, so nothing was sent."},
		{retarget(onChannel(gui.ActionCommand, "r5", "", command(gui.CommandHuddle)), "C2", ""), "refused This conversation is no longer open in slk, so nothing was sent."},
		{onWorkspace(gui.ActionCommand, "r6", "T2", command(gui.CommandReload)), "refused slk has switched to another workspace, so nothing was done."},
		{onThread(gui.ActionCommand, "r7", "", command("ws")), "refused The page cannot run that command."},
		{retarget(onChannel(gui.ActionStar, "r8", "", &gui.Star{Starred: true}), "C2", ""), "refused This conversation is no longer open in slk, so nothing was sent."},
		{onThread(gui.ActionStar, "r9", "", &gui.Star{Starred: true}), "refused That is not in the conversation slk shows, so nothing was sent."},
		{onThread(gui.ActionHideAuthor, "r10", "5.0", &gui.HideAuthor{}), "refused That message is no longer in the thread, so nothing was sent."},
		{onWorkspace(gui.ActionUnhide, "r11", "T2", &gui.Unhide{Author: "U9"}), "refused slk has switched to another workspace, so nothing was done."},
	} {
		pageRun(t, app, tc.act)
		if got := pageOutcomeOf(t, pageURL, tc.act.ID); got != tc.want {
			t.Errorf("%s %+v: outcome %q, want %q", tc.act.ID, tc.act.Target, got, tc.want)
		}
	}
	if len(f.marks)+len(f.clipboard)+f.reloads+len(f.stars)+len(f.labels) != 0 || len(f.hidden.set.Rules()) != 0 {
		t.Errorf("a refused command ran: %+v", f)
	}
	if entries, _ := os.ReadDir(f.saveDir); len(entries) != 0 {
		t.Errorf("a refused save wrote %d files", len(entries))
	}
}

// Outside herdr, :agent and :retitle are refused with slk's own reasons.
func TestPageAgent_RefusedWithSlksReasonOutsideHerdr(t *testing.T) {
	app, f, pageURL := headerApp(t)
	app.SetAgentReporter(nil, nil, nil, nil)
	pageRun(t, app, onThread(gui.ActionCommand, "a1", "", command(gui.CommandAgent)))
	pageRun(t, app, onThread(gui.ActionCommand, "a2", "", command(gui.CommandRetitle)))
	if got := pageOutcomeOf(t, pageURL, "a1"); got != "refused Agent threads need slk in a herdr pane." {
		t.Errorf("agent: %q", got)
	}
	if got := pageOutcomeOf(t, pageURL, "a2"); got != "refused Tab labels need slk in a herdr pane." {
		t.Errorf("retitle: %q", got)
	}
	if len(f.marks)+len(f.labels) != 0 {
		t.Errorf("something ran: marks %v, labels %v", f.marks, f.labels)
	}
}

// :retitle asks for the thread's label as the command does; without a
// label model it is refused with slk's reason.
func TestPageRetitle(t *testing.T) {
	app, f, pageURL := headerApp(t)
	pageRun(t, app, onThread(gui.ActionCommand, "t1", "", command(gui.CommandRetitle)))
	if got := pageOutcomeOf(t, pageURL, "t1"); got != "done Re-deriving tab label…" || strings.Join(f.labels, ",") != "C2/1.0" {
		t.Errorf("outcome %q, labels %v", got, f.labels)
	}
	app.SetAgentTabRelabeler(nil)
	pageRun(t, app, onThread(gui.ActionCommand, "t2", "", command(gui.CommandRetitle)))
	if got := pageOutcomeOf(t, pageURL, "t2"); !strings.HasPrefix(got, "refused Tab labeling not configured") || len(f.labels) != 1 {
		t.Errorf("outcome %q, labels %v", got, f.labels)
	}
}

// Reload reconnects as ctrl+r does; with nothing to reload with it is
// refused.
func TestPageReload(t *testing.T) {
	app, f, pageURL := headerApp(t)
	before := terminalOf(app)
	pageRun(t, app, onWorkspace(gui.ActionCommand, "l1", "T1", command(gui.CommandReload)))
	if got := pageOutcomeOf(t, pageURL, "l1"); got != "done Reloading connections…" || f.reloads != 1 {
		t.Errorf("outcome %q, %d reloads", got, f.reloads)
	}
	if after := terminalOf(app); after != before {
		t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
	}
	app.SetReloader(nil)
	pageRun(t, app, onWorkspace(gui.ActionCommand, "l2", "T1", command(gui.CommandReload)))
	if got := pageOutcomeOf(t, pageURL, "l2"); got != "refused slk cannot reload its connections here." || f.reloads != 1 {
		t.Errorf("outcome %q, %d reloads", got, f.reloads)
	}
}

// The huddle link from the thread is the thread's conversation's, and
// from the conversation the conversation's, as H gives with the thread
// or the messages focused; it goes through slk's copy, and slk's focus
// stays where it was.
func TestPageHuddleMatchesTheHKey(t *testing.T) {
	for _, tc := range []struct {
		name  string
		panel Panel
		act   gui.Action
		in    string
	}{
		{"thread", PanelThread, onThread(gui.ActionCommand, "h1", "", command(gui.CommandHuddle)), "C2"},
		{"conversation", PanelMessages, onChannel(gui.ActionCommand, "h1", "", command(gui.CommandHuddle)), "C1"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			keyApp, keyFakes, _ := headerApp(t)
			keyApp.focusedPanel = tc.panel
			pressKey(t, keyApp, keyPress('H'))

			app, f, pageURL := headerApp(t)
			before := terminalOf(app)
			pageRun(t, app, tc.act)
			if len(keyFakes.clipboard) != 1 || strings.Join(f.clipboard, ",") != keyFakes.clipboard[0] || !strings.Contains(f.clipboard[0], tc.in) {
				t.Errorf("the page copied %v, H copied %v", f.clipboard, keyFakes.clipboard)
			}
			if got := pageOutcomeOf(t, pageURL, "h1"); got != "done Copied huddle link." {
				t.Errorf("outcome %q", got)
			}
			if after := terminalOf(app); after != before {
				t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
			}
		})
	}
}

// Save writes the thread through S's own path, Pending until the file
// is written, and then the page can download it from slk; a failure
// says slk's reason. slk's focus stays where it was.
func TestPageSaveThread(t *testing.T) {
	app, f, pageURL := headerApp(t)
	before := terminalOf(app)
	msgs := pageAct(t, app, onThread(gui.ActionCommand, "s1", "", command(gui.CommandSave)))
	if got := pageOutcomeOf(t, pageURL, "s1"); got != "pending " {
		t.Errorf("before the file is written: %q", got)
	}
	update(app, msgs)
	if got := pageOutcomeOf(t, pageURL, "s1"); got != "done " {
		t.Errorf("after: %q", got)
	}
	if after := terminalOf(app); after != before {
		t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
	}
	entries, _ := os.ReadDir(f.saveDir)
	if len(entries) != 1 {
		t.Fatalf("saved %d files", len(entries))
	}
	name := entries[0].Name()
	if got := app.statusbar.Toast(); got != "Saved "+name {
		t.Errorf("the terminal says %q, as S says", got)
	}
	m := regexp.MustCompile(`data-saved="([^"]+)" data-saved-name="([^"]+)"`).FindStringSubmatch(fetchPart(t, pageURL, "commands"))
	if m == nil || m[2] != name {
		t.Fatalf("the commands part offers %v, want %s", m, name)
	}
	resp, err := http.Get(pageURL + "saved/" + m[1])
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if string(body) != "# the kiosk at Pier 9 restarts at noon\n" || resp.Header.Get("Content-Disposition") != `attachment; filename="`+name+`"` {
		t.Errorf("download: %q, %q", body, resp.Header.Get("Content-Disposition"))
	}
	if resp, err := http.Get(pageURL + "saved/" + strings.ToLower(m[1])); err != nil || resp.StatusCode != http.StatusNotFound {
		t.Errorf("an unknown id answers %v %v", resp.StatusCode, err)
	}

	f.saveErr = errors.New("disk full")
	pageRun(t, app, onThread(gui.ActionCommand, "s2", "", command(gui.CommandSave)))
	if got := pageOutcomeOf(t, pageURL, "s2"); got != "failed slk could not save the thread (disk full)." {
		t.Errorf("failure: %q", got)
	}

	// An os error names the file or folder; the page names no path of
	// the machine, only the cause.
	for i, c := range []struct{ err, want string }{
		{"mkdir /home/kiosk/.local/share/slk/threads: permission denied", "failed slk could not save the thread (permission denied)."},
		{"export: open /tmp/slk-thread.md: no space left on device", "failed slk could not save the thread (no space left on device)."},
		{"write /tmp/slk-thread.md", "failed slk could not save the thread."},
	} {
		f.saveErr = errors.New(c.err)
		id := fmt.Sprintf("p%d", i)
		pageRun(t, app, onThread(gui.ActionCommand, id, "", command(gui.CommandSave)))
		if got := pageOutcomeOf(t, pageURL, id); got != c.want || strings.Contains(fetchPart(t, pageURL, "outcomes"), "/tmp") {
			t.Errorf("%q: outcome %q, want %q", c.err, got, c.want)
		}
	}
}

// The star asks Slack as a click on slk's header star does, shows at once
// on the page and in slk, and is Pending until Slack answers; a refusal
// puts it back and says Slack's reason.
func TestPageStar(t *testing.T) {
	keyApp, keyFakes, _ := headerApp(t)
	update(keyApp, drainCmds(keyApp.setStarredChannel("C1", true))) // the header click's own step

	app, f, pageURL := headerApp(t)
	before := terminalOf(app)
	msgs := pageAct(t, app, onChannel(gui.ActionStar, "st1", "", &gui.Star{Starred: true}))
	if got := pageOutcomeOf(t, pageURL, "st1"); got != "pending " || !strings.Contains(commandsData(t, pageURL, "channel"), `data-starred="1"`) {
		t.Errorf("before Slack answers: %q, commands %q", got, commandsData(t, pageURL, "channel"))
	}
	update(app, msgs)
	if got := pageOutcomeOf(t, pageURL, "st1"); got != "done " {
		t.Errorf("after: %q", got)
	}
	starred, _ := app.sidebar.IsItemStarred("C1")
	keyStarred, _ := keyApp.sidebar.IsItemStarred("C1")
	if strings.Join(f.stars, ",") != "C1 true" || strings.Join(f.stars, ",") != strings.Join(keyFakes.stars, ",") ||
		!starred || !keyStarred || !app.messagepane.HeaderStarred() || !keyApp.messagepane.HeaderStarred() {
		t.Errorf("the page asked %v and left %v; the click asked %v and left %v", f.stars, starred, keyFakes.stars, keyStarred)
	}
	if after := terminalOf(app); after != before {
		t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
	}

	f.starErr = errors.New("not_allowed")
	pageRun(t, app, onChannel(gui.ActionStar, "st2", "", &gui.Star{Starred: false}))
	if got := pageOutcomeOf(t, pageURL, "st2"); got != "failed Slack did not change the star (not_allowed)." {
		t.Errorf("refused by Slack: %q", got)
	}
	if starred, _ := app.sidebar.IsItemStarred("C1"); !starred || !strings.Contains(commandsData(t, pageURL, "channel"), `data-starred="1"`) {
		t.Errorf("the star did not come back: sidebar %v, commands %q", starred, commandsData(t, pageURL, "channel"))
	}
}

// Hiding an author from the page answers :suppress's question for the
// message the page names: here (the message's conversation) or
// everywhere, the rule :suppress's answer makes, with slk's own words.
// The user's own message is refused. The hidden people then list the
// rules in :suppressed's words, and removing one is Backspace there.
func TestPageHideAuthor(t *testing.T) {
	app, f, pageURL := headerApp(t)
	before := terminalOf(app)
	pageRun(t, app, onThread(gui.ActionHideAuthor, "x1", "3.0", &gui.HideAuthor{}))
	pageRun(t, app, onChannel(gui.ActionHideAuthor, "x2", "4.0", &gui.HideAuthor{Everywhere: true}))
	pageRun(t, app, onChannel(gui.ActionHideAuthor, "x3", "5.0", &gui.HideAuthor{}))
	for id, want := range map[string]string{
		"x1": "done Hiding Pilot in #kiosk-ops.",
		"x2": "done Hiding Nadia everywhere.",
		"x3": "refused You can't hide your own messages.",
	} {
		if got := pageOutcomeOf(t, pageURL, id); got != want {
			t.Errorf("%s: %q, want %q", id, got, want)
		}
	}
	want := []core.SuppressRule{{AuthorID: "UBOT", ChannelID: "C2", Note: "Pilot in #kiosk-ops"}, {AuthorID: "U9", Note: "Nadia"}}
	if got := f.hidden.set.Rules(); len(got) != 2 || got[0] != want[0] || got[1] != want[1] {
		t.Errorf("rules %+v, want %+v", got, want)
	}
	if after := terminalOf(app); after != before {
		t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
	}

	if got := fetchPart(t, pageURL, "hidden"); !strings.HasPrefix(got, "404") {
		t.Errorf("the hidden part was fed before the page asked: %s", got)
	}
	pageRun(t, app, onWorkspace(gui.ActionHiddenList, "x4", "T1", &struct{}{}))
	// In slk's words: with no profile cached, an author is the name
	// the hide wrote in the rule's note, and their ID, as :suppressed
	// says (hiddenWho).
	if got := fetchPart(t, pageURL, "hidden"); got != `<div data-team="T1">`+
		`<i data-author="UBOT" data-channel="C2" data-who="Pilot (UBOT)" data-where="in #kiosk-ops"></i>`+
		`<i data-author="U9" data-channel="" data-who="Nadia (U9)" data-where="everywhere"></i></div>` {
		t.Errorf("hidden part %s", got)
	}
	app.refreshSuppressList()
	app.suppressList.Open()
	list := app.suppressList.View(160, 40)
	app.suppressList.Close()
	if !strings.Contains(list, "Nadia (U9)") || !strings.Contains(list, "in #kiosk-ops") {
		t.Errorf(":suppressed says otherwise:\n%s", list)
	}

	pageRun(t, app, onWorkspace(gui.ActionUnhide, "x5", "T1", &gui.Unhide{Author: "U9"}))
	pageRun(t, app, onWorkspace(gui.ActionUnhide, "x6", "T1", &gui.Unhide{Author: "U9"}))
	if got := pageOutcomeOf(t, pageURL, "x5"); got != "done " {
		t.Errorf("unhide: %q", got)
	}
	if got := pageOutcomeOf(t, pageURL, "x6"); got != "refused That person is no longer hidden in slk's list." {
		t.Errorf("unhide twice: %q", got)
	}
	if got := f.hidden.set.Rules(); len(got) != 1 || got[0].AuthorID != "UBOT" {
		t.Errorf("rules after unhide %+v", got)
	}
	if got := fetchPart(t, pageURL, "hidden"); strings.Contains(got, `data-author="U9"`) {
		t.Errorf("the hidden part still lists Nadia: %s", got)
	}
	if after := terminalOf(app); after != before {
		t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
	}
}

// A failure to save or remove a rule says slk's reason, and nothing
// changes.
func TestPageHideAuthor_FailureSaysWhy(t *testing.T) {
	app, f, pageURL := headerApp(t)
	pageRun(t, app, onThread(gui.ActionHideAuthor, "x1", "3.0", &gui.HideAuthor{}))
	f.hidden.err = errors.New("config.toml is read-only")
	pageRun(t, app, onChannel(gui.ActionHideAuthor, "x2", "4.0", &gui.HideAuthor{}))
	pageRun(t, app, onWorkspace(gui.ActionUnhide, "x3", "T1", &gui.Unhide{Author: "UBOT", Channel: "C2"}))
	if got := pageOutcomeOf(t, pageURL, "x2"); !strings.HasPrefix(got, "failed ") || len(got) <= len("failed ") {
		t.Errorf("hide: %q", got)
	}
	if got := pageOutcomeOf(t, pageURL, "x3"); got != "failed slk could not remove the rule: config.toml is read-only." {
		t.Errorf("unhide: %q", got)
	}
	if got := f.hidden.set.Rules(); len(got) != 1 || got[0].AuthorID != "UBOT" {
		t.Errorf("rules %+v", got)
	}
}

// A command from the page runs while slk is writing in the terminal and
// leaves what is typed there, the mode and the focus alone: none of them
// undoes anything there.
func TestPageCommands_LeaveTheTerminalsWriting(t *testing.T) {
	app, f, pageURL := headerApp(t)
	app.focusedPanel = PanelThread
	app.SetMode(ModeInsert)
	app.threadCompose.SetValue("half a reply")
	before := terminalOf(app)
	pageRun(t, app, onChannel(gui.ActionCommand, "w1", "", command(gui.CommandHuddle)))
	pageRun(t, app, onThread(gui.ActionCommand, "w2", "", command(gui.CommandAgent)))
	pageRun(t, app, onChannel(gui.ActionStar, "w3", "", &gui.Star{Starred: true}))
	for _, id := range []string{"w1", "w2", "w3"} {
		if got := pageOutcomeOf(t, pageURL, id); !strings.HasPrefix(got, "done") {
			t.Errorf("%s: %q", id, got)
		}
	}
	if after := terminalOf(app); after != before || len(f.clipboard) != 1 || !strings.Contains(f.clipboard[0], "C1") {
		t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v\nclipboard %v", before, after, f.clipboard)
	}
}

// The thread's commands say whether slk runs in a herdr pane, so the
// page's menu offers :agent and :retitle only where they can work: in
// herdr the entry says so, outside herdr (slk gui) it does not.
func TestPageCommands_SayWhetherSlkRunsInAHerdrPane(t *testing.T) {
	app, _, pageURL := headerApp(t)
	app.Update(threadPageNoopMsg{})
	if got := commandsData(t, pageURL, "thread"); !strings.Contains(got, `data-herdr="1"`) {
		t.Errorf("in herdr the thread's commands say %q; want data-herdr", got)
	}
	app.SetAgentReporter(nil, nil, nil, nil)
	app.Update(threadPageNoopMsg{})
	if got := commandsData(t, pageURL, "thread"); got == "" || strings.Contains(got, `data-herdr`) {
		t.Errorf("outside herdr the thread's commands say %q; want no data-herdr", got)
	}
}
