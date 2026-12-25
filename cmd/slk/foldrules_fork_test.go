package main

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/foldrules"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui"
	"github.com/gammons/slk/internal/ui/sidebar"
)

// Invented content only: the bike shop's workspace "Tidewater Bikes",
// and an app that posts each review update under a name of its own.

// The rules are kept in the cache database: an slk started again on the
// same file has them, in the order they were made, each as it was left.
func TestFoldRules_AreThereAfterARestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "cache.db")
	open := func() (*cache.DB, *foldrules.Book) {
		db, err := cache.New(path)
		if err != nil {
			t.Fatal(err)
		}
		return db, foldrules.NewBook(db)
	}
	db, book := open()
	first, err := book.Save("T1", foldrules.Rule{Name: "Review updates", On: true, Where: foldrules.WhereChannel, ChannelID: "C0KIOSK01", SenderStarts: "Claude [reviewing", FromApp: true})
	if err != nil {
		t.Fatal(err)
	}
	second, err := book.Save("T1", foldrules.Rule{Name: "Deploy notices", On: true, Where: foldrules.WhereEverywhere, TextMatches: "^deployed [0-9a-f]{7}"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := book.SetOn("T1", second.Is.ID, false); err != nil {
		t.Fatal(err)
	}
	if _, err := book.Save("T2", foldrules.Rule{Name: "Another workspace's", Where: foldrules.WhereEverywhere, FromApp: true}); err != nil {
		t.Fatal(err)
	}
	db.Close()

	db, book = open()
	defer db.Close()
	rules, err := book.Rules("T1")
	if err != nil || len(rules) != 2 {
		t.Fatalf("after the restart slk keeps %+v, %v; want T1's two rules", rules, err)
	}
	wantSecond := *second.Is
	wantSecond.On = false
	if rules[0] != *first.Is || rules[1] != wantSecond {
		t.Errorf("after the restart the rules are\n%+v\nwant\n%+v\n%+v", rules, *first.Is, wantSecond)
	}
	if set := foldrules.Compile(rules); !set.Reaches(foldrules.Place{ChannelID: "C0KIOSK01"}) || set.Reaches(foldrules.Place{ChannelID: "C0FRONT01"}) {
		t.Error("the rules kept reach the wrong places: the one that is off reaches every channel")
	}
}

// reviewUpdate is a cached row of a message the review app posted under
// name: keyed on its bot_id, raw_json as Slack sent it.
func reviewUpdate(ts, threadTS, name, text string) cache.Message {
	raw, _ := json.Marshal(slack.Message{Msg: slack.Msg{BotID: "B0REVIEW", Username: name, Text: text, Timestamp: ts, ThreadTimestamp: threadTS}})
	return cache.Message{TS: ts, ChannelID: "C0KIOSK01", WorkspaceID: "T1", UserID: "B0REVIEW", Text: text, ThreadTS: threadTS, RawJSON: string(raw)}
}

// An app that names itself on each message ("Claude [reviewing PR
// 4127]") is read by the rules under that message's name, the one its
// row shows, and as from an app; a rule made like one of its messages
// matches its messages about every pull request, and no person's.
func TestFoldRules_AnAppsMessageIsReadUnderItsOwnName(t *testing.T) {
	db := newTestDB(t)
	// The store's name for the bot is the first one slk saw it post
	// under: it must not stand in for a message's own.
	fill := newUserNameFill(newUserNameStore(map[string]string{"B0REVIEW": "Claude [reviewing PR 4102]", "UNOOR": "Claude Monet"}))
	item := func(m cache.Message) (string, bool) {
		return gui.FoldSender(enrichCachedRow(db, "USELF", "C0KIOSK01", m, fill, "3:04 PM", "test", nil, nil))
	}
	name, fromApp := item(reviewUpdate("1765400060.000100", "1765400000.000100", "Claude [reviewing PR 4127]", "Round 1 is clean."))
	if name != "Claude [reviewing PR 4127]" || !fromApp {
		t.Fatalf("the rules read the sender as %q, from an app: %v; want the message's own name, from an app", name, fromApp)
	}
	rule, err := foldrules.Rule{Name: "Review updates", On: true, Where: foldrules.WhereEverywhere}.WithLike(name, fromApp).Checked()
	if err != nil {
		t.Fatal(err)
	}
	if rule.SenderStarts != "Claude [reviewing" || !rule.FromApp {
		t.Fatalf("the rule made like the message is %+v", rule)
	}
	set := foldrules.Compile([]foldrules.Rule{rule})
	matches := func(name string, fromApp bool) bool {
		_, ok := set.Match(foldrules.Place{ChannelID: "C0KIOSK01"}, foldrules.Message{Sender: name, FromApp: fromApp, Text: foldrules.TextOf("Round 2 is done.")})
		return ok
	}
	other, otherApp := item(reviewUpdate("1765400120.000100", "1765400000.000100", "Claude [reviewing PR 4131]", "Round 2 is done."))
	if !matches(other, otherApp) {
		t.Errorf("the rule does not match the app's message about another pull request (read as %q)", other)
	}
	person, personApp := item(cache.Message{TS: "1765400180.000100", ChannelID: "C0KIOSK01", WorkspaceID: "T1", UserID: "UNOOR", Text: "thanks"})
	if personApp || matches(person, personApp) || matches("Claude [reviewing PR 4127]", false) {
		t.Errorf("the rule matches a person (read as %q, from an app: %v)", person, personApp)
	}
}

// runningSlk is slk as `slk gui` runs it for a shell: a real App over
// a cache of the test's own, taking what the socket sends one message
// at a time and running the commands it answers with. Nothing of it
// reaches Slack: the one thread is in the cache.
type runningSlk struct {
	mu  sync.Mutex
	app *ui.App
}

func (s *runningSlk) send(m tea.Msg) {
	s.mu.Lock()
	_, cmd := s.app.Update(m)
	s.mu.Unlock()
	if cmd == nil {
		return
	}
	go func() {
		switch out := cmd().(type) {
		case nil:
		case tea.BatchMsg:
			for _, c := range out {
				if c != nil {
					c := c
					go func() {
						if m := c(); m != nil {
							s.send(m)
						}
					}()
				}
			}
		default:
			s.send(out)
		}
	}()
}

// The whole of it, from a shell's line to the cache and back: the real
// command, the real socket, a real App, the rules in a cache database
// in a directory of the test's own. A dry run says the rule and its
// count and keeps nothing; a run keeps the rule; the listing has it;
// fold-off turns it off; and an slk started again on the cache still
// has it, off.
func TestT3SlackFold_FromTheShellToTheCacheAndBack(t *testing.T) {
	path := filepath.Join(t.TempDir(), "cache.db")
	db, err := cache.New(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := db.UpsertWorkspace(cache.Workspace{ID: "T1", Name: "Tidewater Bikes"}); err != nil {
		t.Fatal(err)
	}
	if err := db.UpsertChannel(cache.Channel{ID: "C0KIOSK01", WorkspaceID: "T1", Name: "kiosk-app", Type: "channel"}); err != nil {
		t.Fatal(err)
	}
	const root = "1765400000.000100"
	rows := []cache.Message{{TS: root, ChannelID: "C0KIOSK01", WorkspaceID: "T1", UserID: "UNOOR", Text: "the rental totals are off by a day", ThreadTS: root}}
	for i, pr := range []int{4127, 4131, 4127, 4127} {
		text := fmt.Sprintf("From the reviewer of PR %d, for the author session. Round %d is done.", pr, i+1)
		if i == 2 {
			text = "<@USELF> the reviewer of PR 4127 needs a decision from you."
		}
		rows = append(rows, reviewUpdate(fmt.Sprintf("17654000%02d.000100", 10*(i+1)), root, fmt.Sprintf("Claude [reviewing PR %d]", pr), text))
	}
	rows = append(rows, cache.Message{TS: "1765400090.000100", ChannelID: "C0KIOSK01", WorkspaceID: "T1", UserID: "UNOOR", Text: "thanks, looking", ThreadTS: root})
	if err := db.UpsertMessages(rows); err != nil {
		t.Fatal(err)
	}

	app := ui.NewApp()
	app.Update(tea.WindowSizeMsg{Width: 120, Height: 40})
	app.Update(ui.WorkspaceSwitchedMsg{
		TeamID: "T1", TeamName: "Tidewater Bikes", Domain: "tidewater", UserID: "USELF",
		Channels:     []sidebar.ChannelItem{{ID: "C0KIOSK01", Name: "kiosk-app", Type: "channel"}},
		ChannelNames: map[string]string{"C0KIOSK01": "kiosk-app"},
	})
	router := newWorkspaceRouter()
	router.Add(&WorkspaceContext{TeamID: "T1"})
	app.SetPinnedThreadService(newPinnedThreadService(router, db, "3:04 PM"))
	wireFoldRules(app, db)

	socket := shortSocketPath(t)
	ln, err := startT3SlackSocket(socket, (&runningSlk{app: app}).send)
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	run := func(args ...string) (stdout string) {
		t.Helper()
		var out, errOut strings.Builder
		exit := t3slack{socket: socket, out: &out, err: &errOut}.main(args)
		t.Logf("$ %s %s\n%sexit %d\n%s", gui.CLIName, strings.Join(args, " "), out.String(), exit, errOut.String())
		if exit != gui.CLIExitDone || errOut.Len() != 0 {
			t.Fatalf("%v: exit %d, stderr %q", args, exit, errOut.String())
		}
		return out.String()
	}
	link := "https://tidewater.slack.com/archives/C0KIOSK01/p1765400010000100?thread_ts=" + root + "&cid=C0KIOSK01"
	says := "The sender's name starts with “Claude [reviewing” and it is from an app, in #kiosk-app."
	count := "matches 4 of 6 messages of that thread; 1 mentions you and stays whole\n"

	if got, want := run(gui.CLIFold, gui.CLIFoldNameFlag, "Review updates", gui.CLIFoldLikeFlag, gui.CLIDryRunFlag, link), "would add\t-\ton\tReview updates\t"+says+"\n"+count; got != want {
		t.Fatalf("the dry run printed\n%s\nwant\n%s", got, want)
	}
	if got := run(gui.CLIFoldRules); got != "" {
		t.Fatalf("after the dry run slk lists\n%s", got)
	}
	if kept, err := db.FoldRules("T1"); err != nil || len(kept) != 0 {
		t.Fatalf("after the dry run the cache keeps %v, %v", kept, err)
	}

	made := run(gui.CLIFold, gui.CLIFoldNameFlag, "Review updates", gui.CLIFoldLikeFlag, link)
	fields := strings.Split(strings.SplitN(made, "\n", 2)[0], "\t")
	if len(fields) != 5 || fields[0] != gui.CLIFoldAdded || !foldrules.ValidID(fields[1]) || fields[2] != gui.CLIFoldIsOn || fields[3] != "Review updates" || fields[4] != says || !strings.HasSuffix(made, "\n"+count) {
		t.Fatalf("the fold printed\n%s", made)
	}
	id := fields[1]
	line := id + "\ton\tReview updates\t" + says + "\n"
	if got := run(gui.CLIFoldRules); got != line {
		t.Errorf("the listing is\n%s\nwant\n%s", got, line)
	}
	if got, want := run(gui.CLIFoldOff, id), "turned off\t"+id+"\toff\tReview updates\t"+says+"\n"; got != want {
		t.Errorf("fold-off printed\n%s\nwant\n%s", got, want)
	}
	if got, want := run(gui.CLIFoldOff, id), "already off\t"+id+"\toff\tReview updates\t"+says+"\n"; got != want {
		t.Errorf("a second fold-off printed\n%s\nwant\n%s", got, want)
	}

	again, err := cache.New(path)
	if err != nil {
		t.Fatal(err)
	}
	defer again.Close()
	rules, err := foldrules.NewBook(again).Rules("T1")
	if err != nil || len(rules) != 1 || rules[0].ID != id || rules[0].On || rules[0].ChannelID != "C0KIOSK01" || rules[0].SenderStarts != "Claude [reviewing" || !rules[0].FromApp {
		t.Errorf("an slk started again on the cache keeps %+v, %v", rules, err)
	}
}

// slk gui's App is given the rules where it is given the cache.
func TestWireFoldRules_TheAppKeepsRulesInTheCache(t *testing.T) {
	db := newTestDB(t)
	app := ui.NewApp()
	app.Update(ui.WorkspaceSwitchedMsg{TeamID: "T1"})
	reply := make(chan gui.CLIReply, 1)
	ask := gui.CLIRequest{Op: gui.CLIFold, Rule: &foldrules.Rule{Name: "Deploy notices", Where: foldrules.WhereEverywhere, FromApp: true}}
	app.Update(ui.CLIRequestMsg{Request: gui.CLIRequest{Op: gui.CLIFoldRules}, Reply: reply})
	if r := <-reply; r.Failed == "" {
		t.Fatalf("an App that was given no rules answered %+v", r)
	}
	wireFoldRules(app, db)
	app.Update(ui.CLIRequestMsg{Request: ask, Reply: reply})
	if r := <-reply; len(r.Rules) != 1 || r.Rules[0].What != gui.CLIFoldAdded {
		t.Fatalf("the fold answered %+v", r)
	}
	if kept, err := db.FoldRules("T1"); err != nil || len(kept) != 1 || !strings.Contains(kept[0], `"name":"Deploy notices"`) {
		t.Errorf("the cache keeps %v, %v", kept, err)
	}
}
