package main

import (
	"bytes"
	"encoding/json"
	"net"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui"
)

// Invented content only: the bike shop's workspace "Tidewater Bikes",
// at tidewater.slack.com.

const (
	vanKeysLink = "https://tidewater.slack.com/archives/C0KIOSK01/p1765400000000100"
	printerLink = "https://tidewater.slack.com/archives/C0KIOSK01/p1765300000000200"
	tillLink    = "https://tidewater.slack.com/archives/C0FRONT01/p1765200000000300"
)

// fakeT3Slack is slk gui as the socket sees it: it answers each request
// with answer's reply, and keeps the requests.
type fakeT3Slack struct {
	recorder
	answer func(gui.CLIRequest) (gui.CLIReply, bool) // false: no answer
}

func (f *fakeT3Slack) send(m tea.Msg) {
	f.recorder.send(m)
	if req, ok := m.(ui.CLIRequestMsg); ok && f.answer != nil {
		if r, ok := f.answer(req.Request); ok {
			req.Reply <- r
		}
	}
}

func (f *fakeT3Slack) requests() []gui.CLIRequest {
	var out []gui.CLIRequest
	for _, m := range f.all() {
		out = append(out, m.(ui.CLIRequestMsg).Request)
	}
	return out
}

// runT3Slack starts the socket over app in a directory of its own and
// runs the command with args against it.
func runT3Slack(t *testing.T, app *fakeT3Slack, args ...string) (stdout, stderr string, exit int) {
	t.Helper()
	path := shortSocketPath(t)
	if app != nil {
		ln, err := startT3SlackSocket(path, app.send)
		if err != nil {
			t.Fatalf("starting the socket: %v", err)
		}
		t.Cleanup(func() { ln.Close() })
	}
	var out, errOut bytes.Buffer
	exit = t3slack{socket: path, out: &out, err: &errOut}.main(args)
	return out.String(), errOut.String(), exit
}

// answers is a fakeT3Slack that answers every request with r.
func answers(r gui.CLIReply) *fakeT3Slack {
	return &fakeT3Slack{answer: func(gui.CLIRequest) (gui.CLIReply, bool) { return r, true }}
}

func command(t *testing.T, name string) gui.CLICommand {
	t.Helper()
	c, ok := gui.CLICommandNamed(name)
	if !ok {
		t.Fatalf("t3slack has no command %s", name)
	}
	return c
}

// The socket is a file only its owner can use, in a directory only its
// owner can enter: slk makes the directory so, and the file.
func TestT3SlackSocket_IsItsOwnersAlone(t *testing.T) {
	path := filepath.Join(filepath.Dir(shortSocketPath(t)), "data", "gui.sock")
	ln, err := startT3SlackSocket(path, (&fakeT3Slack{}).send)
	if err != nil {
		t.Fatalf("starting the socket: %v", err)
	}
	defer ln.Close()
	info, err := os.Lstat(path)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Type() != os.ModeSocket || info.Mode().Perm() != 0o600 {
		t.Errorf("the socket's mode is %v; want a socket of mode 0600", info.Mode())
	}
	dir, err := os.Stat(filepath.Dir(path))
	if err != nil {
		t.Fatal(err)
	}
	if dir.Mode().Perm() != 0o700 {
		t.Errorf("the directory's mode is %04o; want 0700", dir.Mode().Perm())
	}
	ln.Close()
	if _, err := os.Lstat(path); !os.IsNotExist(err) {
		t.Errorf("the socket's file is still there once it is closed: %v", err)
	}
}

// A directory other users can enter (a launcher made slk's data dir
// 0755) is closed to them before slk listens in it, and keeps what its
// owner could do.
func TestT3SlackSocket_ADirectoryOpenToOthersIsClosedToThem(t *testing.T) {
	for mode, want := range map[os.FileMode]os.FileMode{0o755: 0o700, 0o750: 0o700, 0o701: 0o700, 0o777: 0o700} {
		path := shortSocketPath(t)
		if err := os.Chmod(filepath.Dir(path), mode); err != nil {
			t.Fatal(err)
		}
		ln, err := startT3SlackSocket(path, (&fakeT3Slack{}).send)
		if err != nil {
			t.Fatalf("mode %04o: starting the socket: %v", mode, err)
		}
		dir, err := os.Stat(filepath.Dir(path))
		if err != nil {
			t.Fatal(err)
		}
		if got := dir.Mode().Perm(); got != want {
			t.Errorf("a directory of mode %04o is %04o once slk listens in it; want %04o", mode, got, want)
		}
		ln.Close()
	}
}

// A socket a dead slk left behind is replaced, and the new one answers.
func TestT3SlackSocket_AStaleSocketIsReplaced(t *testing.T) {
	path := shortSocketPath(t)
	dead, err := net.Listen("unix", path)
	if err != nil {
		t.Fatal(err)
	}
	dead.(*net.UnixListener).SetUnlinkOnClose(false)
	dead.Close()
	if _, err := os.Lstat(path); err != nil {
		t.Fatalf("the test left no stale socket: %v", err)
	}
	app := answers(gui.CLIReply{})
	ln, err := startT3SlackSocket(path, app.send)
	if err != nil {
		t.Fatalf("starting over a stale socket: %v", err)
	}
	defer ln.Close()
	var out, errOut bytes.Buffer
	if exit := (t3slack{socket: path, out: &out, err: &errOut}).main([]string{gui.CLIThreads}); exit != gui.CLIExitDone {
		t.Errorf("the command exits %d over the new socket: %s", exit, errOut.String())
	}
}

// A second slk does not take the socket of one that listens: it is
// refused, and the first still answers.
func TestT3SlackSocket_ASecondListenerIsRefused(t *testing.T) {
	path := shortSocketPath(t)
	first, second := answers(gui.CLIReply{}), answers(gui.CLIReply{})
	ln, err := startT3SlackSocket(path, first.send)
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	if other, err := startT3SlackSocket(path, second.send); err == nil {
		other.Close()
		t.Fatal("a second slk took the socket")
	}
	var out, errOut bytes.Buffer
	if exit := (t3slack{socket: path, out: &out, err: &errOut}).main([]string{gui.CLIThreads}); exit != gui.CLIExitDone {
		t.Errorf("the command exits %d after the second slk tried: %s", exit, errOut.String())
	}
	if len(first.requests()) != 1 || len(second.requests()) != 0 {
		t.Errorf("the first slk took %d requests and the second %d; want 1 and 0", len(first.requests()), len(second.requests()))
	}
}

// A file at the socket's path that is no socket is left as it is.
func TestT3SlackSocket_AFileThatIsNoSocketIsLeftAlone(t *testing.T) {
	path := shortSocketPath(t)
	if err := os.WriteFile(path, []byte("kept"), 0o600); err != nil {
		t.Fatal(err)
	}
	if ln, err := startT3SlackSocket(path, (&fakeT3Slack{}).send); err == nil {
		ln.Close()
		t.Fatal("slk listens over a file that is no socket")
	}
	if b, err := os.ReadFile(path); err != nil || string(b) != "kept" {
		t.Errorf("the file is now %q, %v", b, err)
	}
}

// What reaches the socket and is not one request of t3slack's is
// answered as not complete and never reaches slk: a line that is no
// JSON, a field t3slack does not send (an action of the page's), and a
// line longer than a request can be.
func TestT3SlackSocket_WhatIsNoRequestNeverReachesSlk(t *testing.T) {
	path := shortSocketPath(t)
	app := answers(gui.CLIReply{})
	ln, err := startT3SlackSocket(path, app.send)
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	for _, line := range []string{
		"open " + vanKeysLink + "\n",
		`{"op":"pin","links":["` + vanKeysLink + `"],"type":"unpin-thread"}` + "\n",
		`{"type":"reply","text":"hello"}` + "\n",
		`{"op":"pin","links":["` + strings.Repeat("x", maxT3SlackLine) + `"]}` + "\n",
		`{"op":"pin"} {"op":"threads"}` + "\n",
	} {
		conn, err := net.Dial("unix", path)
		if err != nil {
			t.Fatal(err)
		}
		conn.SetDeadline(time.Now().Add(5 * time.Second))
		go conn.Write([]byte(line)) // slk answers a line that is too long before it read all of it
		var reply gui.CLIReply
		if err := json.NewDecoder(conn).Decode(&reply); err != nil {
			t.Fatalf("%.60q: reading slk's answer: %v", line, err)
		}
		conn.Close()
		if reply.Incomplete == "" {
			t.Errorf("%.60q: slk answered %+v; want it not complete", line, reply)
		}
	}
	if got := app.requests(); len(got) != 0 {
		t.Errorf("%d of them reached slk: %+v", len(got), got)
	}
}

// With no T3Slack at the socket the command says so, prints nothing
// else and exits 4.
func TestT3Slack_NoAppIsExit4(t *testing.T) {
	for _, args := range [][]string{{gui.CLIThreads}, {gui.CLIPin, vanKeysLink}} {
		stdout, stderr, exit := runT3Slack(t, nil, args...)
		want := gui.CLIName + " " + args[0] + ": " + gui.CLINotRunningSays + "\n"
		if exit != gui.CLIExitNotRunning || stderr != want || stdout != "" {
			t.Errorf("%v: exit %d, stdout %q, stderr %q; want exit %d and %q", args, exit, stdout, stderr, gui.CLIExitNotRunning, want)
		}
	}
}

// When slk takes a request and does not answer in time, slk's socket
// says so and the command exits 5.
func TestT3Slack_NoAnswerInTimeIsExit5(t *testing.T) {
	within := t3slackAnswerWithin
	t3slackAnswerWithin = 50 * time.Millisecond
	t.Cleanup(func() { t3slackAnswerWithin = within })
	app := &fakeT3Slack{answer: func(gui.CLIRequest) (gui.CLIReply, bool) { return gui.CLIReply{}, false }}
	stdout, stderr, exit := runT3Slack(t, app, gui.CLIPin, vanKeysLink)
	want := gui.CLIName + " " + gui.CLIPin + ": " + gui.CLINoAnswerSays(command(t, gui.CLIPin)) + "\n"
	if exit != gui.CLIExitNoAnswer || stderr != want || stdout != "" {
		t.Errorf("exit %d, stdout %q, stderr %q; want exit %d and %q", exit, stdout, stderr, gui.CLIExitNoAnswer, want)
	}
	if len(app.requests()) != 1 {
		t.Errorf("slk took %d requests; want 1", len(app.requests()))
	}
}

// A pin sends the links, the group as the page takes a name, and the
// dry run; it prints a line per thread, the counts, each link not done
// on stderr, and exits 1 when there is one.
func TestT3SlackPin_SendsTheRequestAndPrintsSlksAnswer(t *testing.T) {
	reply := gui.CLIReply{
		Threads: []gui.CLIThread{
			{What: gui.CLIPinned, Workspace: "T0TIDE", Channel: "C0KIOSK01", Thread: "1765400000.000100", Group: "reviews"},
			{What: gui.CLIGrouped, Workspace: "T0TIDE", Channel: "C0KIOSK01", Thread: "1765300000.000200", Group: "reviews"},
		},
		NotDone: []gui.CLINotDone{{What: gui.CLINotPinned, Link: tillLink, Why: "Join #front-desk first."}},
	}
	app := answers(reply)
	stdout, stderr, exit := runT3Slack(t, app, gui.CLIPin, gui.CLIGroupFlag, " reviews ", vanKeysLink, gui.CLIDryRunFlag, printerLink, tillLink)
	group, _ := ui.CLIGroupName(" reviews ")
	want := []gui.CLIRequest{{Op: gui.CLIPin, Links: []string{vanKeysLink, printerLink, tillLink}, Group: group, DryRun: true}}
	if got := app.requests(); len(got) != 1 || !slices.Equal(got[0].Links, want[0].Links) || got[0].Op != want[0].Op || got[0].Group != want[0].Group || !got[0].DryRun {
		t.Errorf("slk was sent %+v; want %+v", got, want)
	}
	wantOut := strings.Join([]string{gui.CLIPinned, "T0TIDE", "C0KIOSK01", "1765400000.000100", "reviews"}, "\t") + "\n" +
		strings.Join([]string{gui.CLIGrouped, "T0TIDE", "C0KIOSK01", "1765300000.000200", "reviews"}, "\t") + "\n" +
		gui.CLIPinCounts(reply) + "\n"
	wantErr := gui.CLIName + " " + gui.CLIPin + ": " + gui.CLINotPinned + ": " + tillLink + ": Join #front-desk first.\n"
	if stdout != wantOut || stderr != wantErr || exit != gui.CLIExitNotDone {
		t.Errorf("exit %d\nstdout %q\n  want %q\nstderr %q\n  want %q", exit, stdout, wantOut, stderr, wantErr)
	}

	stdout, stderr, exit = runT3Slack(t, answers(gui.CLIReply{Threads: reply.Threads}), gui.CLIPin, "--group=reviews", vanKeysLink, printerLink)
	if exit != gui.CLIExitDone || stderr != "" || !strings.HasSuffix(stdout, gui.CLIPinCounts(gui.CLIReply{Threads: reply.Threads})+"\n") {
		t.Errorf("with every link done: exit %d, stdout %q, stderr %q", exit, stdout, stderr)
	}
}

// What slk refuses whole is said on stderr and is exit 1; what slk
// finds not complete is said with the command's help and is exit 2.
func TestT3Slack_SlksRefusalIsExit1AndItsNotCompleteExit2(t *testing.T) {
	stdout, stderr, exit := runT3Slack(t, answers(gui.CLIReply{Failed: "slk is still reading the pinned threads, so nothing was done."}), gui.CLIPin, vanKeysLink)
	want := gui.CLIName + " " + gui.CLIPin + ": slk is still reading the pinned threads, so nothing was done.\n"
	if exit != gui.CLIExitNotDone || stderr != want || stdout != "" {
		t.Errorf("a refusal: exit %d, stdout %q, stderr %q", exit, stdout, stderr)
	}
	stdout, stderr, exit = runT3Slack(t, answers(gui.CLIReply{Incomplete: gui.CLINotALink(vanKeysLink)}), gui.CLIPin, vanKeysLink)
	want = gui.CLIName + " " + gui.CLIPin + ": " + gui.CLINotALink(vanKeysLink) + "\n\n" + command(t, gui.CLIPin).Help()
	if exit != gui.CLIExitIncomplete || stderr != want || stdout != "" {
		t.Errorf("not complete: exit %d, stdout %q, stderr %q", exit, stdout, stderr)
	}
}

// The listing prints a line per thread with every field its help
// names, tab-separated, and text from Slack cannot move the terminal or
// a field: a title's escape sequence loses its escape, and its tab and
// line break are spaces.
func TestT3SlackThreads_PrintsEachThreadAndCleansItsTitle(t *testing.T) {
	reply := gui.CLIReply{Threads: []gui.CLIThread{
		{State: gui.CLINeeds, Workspace: "T0TIDE", Channel: "C0KIOSK01", Thread: "1765400000.000100", Group: "re\tviews", Title: "who has\tthe van keys?\n\x1b[2J\x1b]0;gone\x07\u202Eexe"},
		{State: gui.CLISettled, Workspace: "T0TIDE", Channel: "C0KIOSK01", Thread: "1765300000.000200", Title: "the label printer jams"},
	}}
	app := answers(reply)
	stdout, stderr, exit := runT3Slack(t, app, gui.CLIThreads)
	want := strings.Join([]string{gui.CLINeeds, "T0TIDE", "C0KIOSK01", "1765400000.000100", "re views", "who has the van keys? [2J]0;goneexe"}, "\t") + "\n" +
		strings.Join([]string{gui.CLISettled, "T0TIDE", "C0KIOSK01", "1765300000.000200", "", "the label printer jams"}, "\t") + "\n"
	if stdout != want || stderr != "" || exit != gui.CLIExitDone {
		t.Errorf("exit %d, stderr %q\nstdout %q\n  want %q", exit, stderr, stdout, want)
	}
	columns := len(command(t, gui.CLIThreads).Columns)
	for _, line := range strings.Split(strings.TrimSuffix(stdout, "\n"), "\n") {
		if n := strings.Count(line, "\t") + 1; n != columns {
			t.Errorf("the line %q has %d fields; its help names %d", line, n, columns)
		}
	}
	if got := app.requests(); len(got) != 1 || got[0].Op != gui.CLIThreads {
		t.Errorf("slk was sent %+v", got)
	}
}

// A reason from Slack's text is cleaned on stderr too.
func TestT3SlackPin_CleansTheReason(t *testing.T) {
	reply := gui.CLIReply{NotDone: []gui.CLINotDone{{What: gui.CLINotPinned, Link: vanKeysLink, Why: "Join #\x1b[31mred\nteam first."}}}
	_, stderr, _ := runT3Slack(t, answers(reply), gui.CLIPin, vanKeysLink)
	if strings.ContainsAny(stderr, "\x1b") || strings.Count(stderr, "\n") != 1 {
		t.Errorf("stderr is %q; want one line with no escape", stderr)
	}
}

// Help is printed at every level, on stdout, with exit 0 and nothing
// sent: for the command itself, and for each command, wherever -h or
// --help stands on the line.
func TestT3Slack_HelpAtEveryLevel(t *testing.T) {
	app := answers(gui.CLIReply{})
	for _, c := range []struct {
		args []string
		want string
	}{
		{[]string{"--help"}, gui.CLIHelp()},
		{[]string{"-h"}, gui.CLIHelp()},
		{[]string{gui.CLIPin, "--help"}, command(t, gui.CLIPin).Help()},
		{[]string{gui.CLIPin, gui.CLIGroupFlag, "reviews", vanKeysLink, "-h"}, command(t, gui.CLIPin).Help()},
		{[]string{gui.CLIThreads, "-h"}, command(t, gui.CLIThreads).Help()},
	} {
		stdout, stderr, exit := runT3Slack(t, app, c.args...)
		if stdout != c.want || stderr != "" || exit != gui.CLIExitDone {
			t.Errorf("%v: exit %d, stderr %q, stdout\n%s", c.args, exit, stderr, stdout)
		}
	}
	if n := len(app.requests()); n != 0 {
		t.Errorf("asking for help sent slk %d requests", n)
	}
}

// A command that is not complete says what it lacks in one line, then
// that level's help, on stderr, exits 2 and sends slk nothing.
func TestT3Slack_ACommandThatIsNotCompleteSaysWhatItLacksThenItsHelp(t *testing.T) {
	app := answers(gui.CLIReply{})
	pin, threads := command(t, gui.CLIPin), command(t, gui.CLIThreads)
	top := func(lacks string) string { return gui.CLIName + ": " + lacks + "\n\n" + gui.CLIHelp() }
	of := func(c gui.CLICommand, lacks string) string {
		return gui.CLIName + " " + c.Name + ": " + lacks + "\n\n" + c.Help()
	}
	notALink := "https://tidewater.slack.com/archives/C0KIOSK01"
	_, badName := ui.CLIGroupName("dock\tyard")
	for _, c := range []struct {
		args []string
		want string
	}{
		{nil, top(gui.CLINoCommand)},
		{[]string{"unpin", vanKeysLink}, top(gui.CLIUnknownCommand("unpin"))},
		{[]string{"--json"}, top(gui.CLIUnknownOption("--json"))},
		{[]string{gui.CLITestAppFlag, gui.CLIThreads}, top(gui.CLINoTestApp)},
		{[]string{gui.CLIPin}, of(pin, gui.CLINoLink)},
		{[]string{gui.CLIPin, gui.CLIGroupFlag, "reviews"}, of(pin, gui.CLINoLink)},
		{[]string{gui.CLIPin, vanKeysLink, gui.CLIGroupFlag}, of(pin, gui.CLINoGroup)},
		{[]string{gui.CLIPin, gui.CLIGroupFlag, "", vanKeysLink}, of(pin, gui.CLINoGroup)},
		{[]string{gui.CLIPin, gui.CLIGroupFlag, gui.CLIDryRunFlag, vanKeysLink}, of(pin, gui.CLINoGroup)},
		{[]string{gui.CLIPin, gui.CLIGroupFlag, "dock\tyard", vanKeysLink}, of(pin, badName)},
		{[]string{gui.CLIPin, gui.CLIGroupFlag, "reviews", vanKeysLink, notALink}, of(pin, gui.CLINotALink(notALink))},
		{[]string{gui.CLIPin, "--unpin", vanKeysLink}, of(pin, gui.CLIUnknownOption("--unpin"))},
		{[]string{gui.CLIPin, gui.CLIDryRunFlag + "=yes", vanKeysLink}, of(pin, gui.CLIUnknownOption(gui.CLIDryRunFlag+"=yes"))},
		{[]string{gui.CLIThreads, vanKeysLink}, of(threads, gui.CLINoArgument(vanKeysLink))},
		{[]string{gui.CLIThreads, gui.CLIDryRunFlag}, of(threads, gui.CLIUnknownOption(gui.CLIDryRunFlag))},
	} {
		stdout, stderr, exit := runT3Slack(t, app, c.args...)
		if stdout != "" || stderr != c.want || exit != gui.CLIExitIncomplete {
			t.Errorf("%q: exit %d, stdout %q, stderr\n%s\nwant\n%s", c.args, exit, stdout, stderr, strings.SplitN(c.want, "\n", 2)[0])
		}
	}
	if n := len(app.requests()); n != 0 {
		t.Errorf("commands that were not complete sent slk %d requests", n)
	}
}

// Every command of the table runs, and prints every field its help
// names.
func TestT3Slack_EveryCommandOfTheTableRuns(t *testing.T) {
	for _, c := range gui.CLICommands {
		if t3slackRuns[c.Name] == nil {
			t.Errorf("%s is in the help and does not run", c.Name)
		}
		for _, col := range c.Columns {
			if t3slackFields[col] == nil && t3slackRuleFields[col] == nil {
				t.Errorf("%s: its help names the field %q, which no line prints", c.Name, col)
			}
		}
	}
	if len(t3slackRuns) != len(gui.CLICommands) {
		t.Errorf("%d commands run and the help lists %d", len(t3slackRuns), len(gui.CLICommands))
	}
}

// --skill prints the skill, which the slk-herdr plugin ships the same.
func TestT3Slack_SkillIsThePluginsSkill(t *testing.T) {
	stdout, stderr, exit := runT3Slack(t, nil, gui.CLISkillFlag)
	if exit != gui.CLIExitDone || stderr != "" || stdout != t3slackSkill {
		t.Errorf("--skill: exit %d, stderr %q, and stdout is the skill: %v", exit, stderr, stdout == t3slackSkill)
	}
	plugin, err := os.ReadFile(filepath.Join("..", "..", "plugins", "slk-herdr", "skills", "t3slack", "SKILL.md"))
	if err != nil {
		t.Fatal(err)
	}
	if string(plugin) != t3slackSkill {
		t.Errorf("the plugin's skill and the one --skill prints differ; make them the same")
	}
	if !strings.HasPrefix(t3slackSkill, "---\nname: "+gui.CLIName+"\n") {
		t.Errorf("the skill does not start with its name")
	}
}
