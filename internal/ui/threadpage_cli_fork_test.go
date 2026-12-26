package ui

import (
	"context"
	"errors"
	"maps"
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/messages"
)

// Invented content only: the bike shop's workspace "Tidewater Bikes",
// at tidewater.slack.com, and its people.

// cliService is groupsService whose user has not joined the channels of
// notJoined.
type cliService struct {
	*groupsService
	notJoined map[string]bool
}

func (s cliService) Member(_, channel string) bool { return !s.notJoined[channel] }

func newCLIService() cliService {
	return cliService{groupsService: newGroupsService(), notJoined: map[string]bool{}}
}

// cliApp is the page's App (pageApp) with svc's pins and groups loaded
// and T1 known as tidewater.slack.com.
func cliApp(t *testing.T, svc cliService) *App {
	t.Helper()
	a, _, _ := pageApp(t, nil)
	now := pinClock
	a.SetNowFunc(func() time.Time { return now })
	a.channelNames = map[string]string{"C1": "kiosk-app", "C2": "front-desk"}
	a.currentUserID = "USELF"
	a.workspaceDomains["T1"] = "tidewater"
	a.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	a.SetPinnedThreadService(svc)
	runPinned(a, reducePinnedOnly(a, loadPinnedThreadsFrom(svc, "T1")))
	a.Update(threadPageNoopMsg{})
	return a
}

// slackThread is a thread Slack has and slk has not pinned, posted min
// minutes before pinClock.
func slackThread(svc cliService, min int, text string) pinned.Key {
	k := pinKey(pinnedAgo(min))
	svc.threads[k] = CachedThread{Root: messages.MessageItem{TS: k.Thread, UserID: "UHUMAN", Text: text}}
	return k
}

// linkTo is the link "Copy link" gives for k's root.
func linkTo(k pinned.Key) string {
	return "https://tidewater.slack.com/archives/" + k.Channel + "/p" + strings.Replace(k.Thread, ".", "", 1)
}

// cliAsk sends req as slk gui's socket does, runs slk until nothing more
// comes back, and answers slk's reply.
func cliAsk(t *testing.T, a *App, req gui.CLIRequest) gui.CLIReply {
	t.Helper()
	reply := make(chan gui.CLIReply, 1)
	runPinned(a, reducePinnedOnly(a, CLIRequestMsg{Request: req, Reply: reply}))
	select {
	case r := <-reply:
		return r
	default:
		t.Fatalf("slk gave %+v no answer", req)
		return gui.CLIReply{}
	}
}

func pinLine(what string, k pinned.Key, group string) gui.CLIThread {
	return gui.CLIThread{What: what, Workspace: k.Team, Channel: k.Channel, Thread: k.Thread, Group: group}
}

// A pin of two threads slk has never shown reads each, pins it and puts
// it in the group, which the first makes and the second joins; the
// sidebar draws both under the group, and a toast tells the reader a
// shell did it. A second run changes nothing and writes nothing.
func TestCLIPin_PinsThreadsSlkHasNotShownAndGroupsThem(t *testing.T) {
	svc := newCLIService()
	k1 := slackThread(svc, 300, "who has the van keys?")
	k2 := slackThread(svc, 200, "the label printer jams")
	a := cliApp(t, svc)
	req := gui.CLIRequest{Op: gui.CLIPin, Links: []string{linkTo(k1), linkTo(k2)}, Group: "reviews"}

	got := cliAsk(t, a, req)
	want := []gui.CLIThread{pinLine(gui.CLIPinned, k1, "reviews"), pinLine(gui.CLIPinned, k2, "reviews")}
	if !slices.Equal(got.Threads, want) || len(got.NotDone) != 0 || got.Failed != "" || got.Incomplete != "" {
		t.Fatalf("the pin answered %+v; want the threads %+v and nothing else", got, want)
	}
	g1, g2 := svc.stored(k1).ThreadGroup, svc.stored(k2).ThreadGroup
	if g1 == 0 || g1 != g2 {
		t.Errorf("the store has the threads in groups %d and %d; want one group for both", g1, g2)
	}
	if groups := svc.listed("T1"); len(groups) != 1 || groups[0].Name != "reviews" {
		t.Errorf("the store's groups are %+v; want the one named reviews", groups)
	}
	html, _ := pinnedHTML(a)
	for _, want := range []string{`<bdi>reviews</bdi>`, "who has the van keys?", "the label printer jams"} {
		if !strings.Contains(html, want) {
			t.Errorf("the sidebar has no %q", want)
		}
	}
	toasts := a.threadPage.toasts.kept
	if len(toasts) == 0 || !strings.Contains(toasts[len(toasts)-1].Text, gui.CLIName) || !strings.Contains(toasts[len(toasts)-1].Text, gui.CLIPinCounts(got)) {
		t.Errorf("the page's toasts are %+v; want one that names %s and says %q", toasts, gui.CLIName, gui.CLIPinCounts(got))
	}

	writes, kept := len(svc.saved()), len(toasts)
	again := cliAsk(t, a, req)
	want = []gui.CLIThread{pinLine(gui.CLIAlreadyPinned, k1, "reviews"), pinLine(gui.CLIAlreadyPinned, k2, "reviews")}
	if !slices.Equal(again.Threads, want) || len(again.NotDone) != 0 {
		t.Errorf("a second run answered %+v; want %+v", again, want)
	}
	if n := len(svc.saved()); n != writes {
		t.Errorf("a second run made %d writes: %v", n-writes, svc.saved()[writes:])
	}
	if n := len(a.threadPage.toasts.kept); n != kept {
		t.Errorf("a second run, which changed nothing, showed a toast")
	}
}

// A group's name matches whatever its letter case, and the line says
// the group's own name.
func TestCLIPin_AGroupIsJoinedWhateverItsCase(t *testing.T) {
	svc := newCLIService()
	k1 := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	k2 := slackThread(svc, 200, "the label printer jams")
	a := cliApp(t, svc)
	cliAsk(t, a, gui.CLIRequest{Op: gui.CLIPin, Links: []string{linkTo(k1)}, Group: "Reviews"})
	got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIPin, Links: []string{linkTo(k2), linkTo(k1)}, Group: "  REVIEWS "})
	want := []gui.CLIThread{pinLine(gui.CLIPinned, k2, "Reviews"), pinLine(gui.CLIAlreadyPinned, k1, "Reviews")}
	if !slices.Equal(got.Threads, want) {
		t.Errorf("the pin answered %+v; want %+v", got.Threads, want)
	}
	if groups := svc.listed("T1"); len(groups) != 1 {
		t.Errorf("the store's groups are %+v; want one", groups)
	}
}

// A thread that is pinned and settled keeps every column of its pin but
// its group, and is still settled; with no group named it is left as it
// is.
func TestCLIPin_APinnedThreadKeepsItsStateAndOnlyItsGroupChanges(t *testing.T) {
	svc := newCLIService()
	k := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	settled := svc.pins[k]
	settled.SettledAt = pinClock.Add(-time.Hour)
	settled.TypedTitle = "Van keys"
	svc.pins[k] = settled
	a := cliApp(t, svc)

	if got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIPin, Links: []string{linkTo(k)}}); !slices.Equal(got.Threads, []gui.CLIThread{pinLine(gui.CLIAlreadyPinned, k, "")}) {
		t.Errorf("a pin with no group answered %+v; want already pinned", got)
	}
	if n := len(svc.saved()); n != 0 {
		t.Errorf("a pin of a pinned thread with no group made writes: %v", svc.saved())
	}
	got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIPin, Links: []string{linkTo(k)}, Group: "reviews"})
	if !slices.Equal(got.Threads, []gui.CLIThread{pinLine(gui.CLIGrouped, k, "reviews")}) {
		t.Errorf("the pin answered %+v; want grouped", got)
	}
	now := svc.stored(k)
	if now.ThreadGroup == 0 {
		t.Fatalf("the store has the thread in no group")
	}
	now.ThreadGroup = 0
	if now != settled {
		t.Errorf("the pin changed more than the group:\n was %+v\n now %+v", settled, now)
	}
	list := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIThreads})
	want := []gui.CLIThread{{State: gui.CLISettled, Workspace: "T1", Channel: "C1", Thread: k.Thread, Group: "reviews", Title: "Van keys"}}
	if !slices.Equal(list.Threads, want) {
		t.Errorf("the listing is %+v; want %+v", list.Threads, want)
	}
}

// A dry run says what a run would do and writes nothing: no pin, no
// group, no toast.
func TestCLIPin_ADryRunSaysThePlanAndWritesNothing(t *testing.T) {
	svc := newCLIService()
	isPinned := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	grouped := personPin(svc.fakePinnedService, 250, "order more inner tubes")
	fresh := slackThread(svc, 200, "the label printer jams")
	a := cliApp(t, svc)
	cliAsk(t, a, gui.CLIRequest{Op: gui.CLIPin, Links: []string{linkTo(grouped)}, Group: "Reviews"})
	writes, version, toasts := len(svc.saved()), svc.version, len(a.threadPage.toasts.kept)

	got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIPin, Links: []string{linkTo(fresh), linkTo(isPinned), linkTo(grouped)}, Group: "reviews", DryRun: true})
	want := []gui.CLIThread{
		pinLine(gui.CLIWouldPin, fresh, "Reviews"),
		pinLine(gui.CLIWouldGroup, isPinned, "Reviews"),
		pinLine(gui.CLIAlreadyPinned, grouped, "Reviews"),
	}
	if !slices.Equal(got.Threads, want) || len(got.NotDone) != 0 {
		t.Errorf("the dry run answered %+v; want %+v", got, want)
	}
	if n := len(svc.saved()); n != writes || svc.version != version {
		t.Errorf("the dry run wrote: %v", svc.saved()[writes:])
	}
	if _, ok := a.pinnedThread(fresh); ok {
		t.Errorf("the dry run pinned a thread")
	}
	if n := len(a.threadPage.toasts.kept); n != toasts {
		t.Errorf("the dry run showed a toast")
	}
}

// A link slk cannot pin is named with its reason, in the order given,
// and the other links are pinned: a workspace slk is not signed in to, a
// conversation the user has not joined (which slk does not read), and a
// link Slack has no message at.
func TestCLIPin_ALinkSlkCannotPinIsNamedAndTheOthersArePinned(t *testing.T) {
	svc := newCLIService()
	good := slackThread(svc, 300, "who has the van keys?")
	notJoined := pinned.Key{Team: "T1", Channel: "C2", Thread: pinnedAgo(250)}
	svc.threads[notJoined] = CachedThread{Root: messages.MessageItem{TS: notJoined.Thread, UserID: "UHUMAN", Text: "the till is short"}}
	svc.notJoined["C2"] = true
	gone := pinKey(pinnedAgo(200))
	elsewhere := "https://harbourside.slack.com/archives/C1/p1765400000000100"
	a := cliApp(t, svc)

	got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIPin, Links: []string{elsewhere, linkTo(notJoined), linkTo(good), linkTo(gone)}, Group: "reviews"})
	if want := []gui.CLIThread{pinLine(gui.CLIPinned, good, "reviews")}; !slices.Equal(got.Threads, want) {
		t.Errorf("the pin's threads are %+v; want %+v", got.Threads, want)
	}
	want := []gui.CLINotDone{
		{What: gui.CLINotPinned, Link: elsewhere, Why: cliNoWorkspace},
		{What: gui.CLINotPinned, Link: linkTo(notJoined), Why: pinNotMember("front-desk")},
		{What: gui.CLINotPinned, Link: linkTo(gone), Why: cliNoMessage},
	}
	if !slices.Equal(got.NotDone, want) {
		t.Errorf("the links not done are %+v; want %+v", got.NotDone, want)
	}
	if slices.Contains(svc.reads, notJoined) {
		t.Errorf("slk read a thread of a conversation the user has not joined")
	}
	if _, ok := svc.pins[notJoined]; ok {
		t.Errorf("slk pinned a thread of a conversation the user has not joined")
	}
}

// A read Slack refuses is the link's reason.
func TestCLIPin_AReadSlackRefusesIsTheLinksReason(t *testing.T) {
	svc := newCLIService()
	k := pinKey(pinnedAgo(300))
	a := cliApp(t, svc)
	a.SetPinnedThreadService(failingReads{svc})
	got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIPin, Links: []string{linkTo(k)}})
	want := []gui.CLINotDone{{What: gui.CLINotPinned, Link: linkTo(k), Why: cliReadFailed(errors.New("thread_not_found"))}}
	if !slices.Equal(got.NotDone, want) || len(got.Threads) != 0 {
		t.Errorf("the pin answered %+v; want the link not done: %+v", got, want)
	}
}

// failingReads is cliService whose every read from Slack fails.
type failingReads struct{ cliService }

func (failingReads) ReadThread(context.Context, pinned.Key) (CachedThread, error) {
	return CachedThread{}, errors.New("thread_not_found")
}

// A link to a reply pins the thread the reply is in: the link names it
// (thread_ts), or the reply as slk reads it does. Two links to one
// thread make one line.
func TestCLIPin_ALinkToAReplyPinsItsThread(t *testing.T) {
	svc := newCLIService()
	root := slackThread(svc, 300, "who has the van keys?")
	reply := pinKey(pinnedAgo(290))
	svc.threads[reply] = CachedThread{Root: messages.MessageItem{TS: reply.Thread, ThreadTS: root.Thread, UserID: "UHUMAN", Text: "on the hook by the till"}}
	a := cliApp(t, svc)

	bare := linkTo(reply) // a reply's link with its query cut off
	full := bare + "?thread_ts=" + root.Thread + "&cid=C1"
	got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIPin, Links: []string{bare, full, linkTo(root)}})
	if want := []gui.CLIThread{pinLine(gui.CLIPinned, root, "")}; !slices.Equal(got.Threads, want) || len(got.NotDone) != 0 {
		t.Errorf("the pin answered %+v; want the one thread %+v", got, want)
	}
	if _, ok := svc.pins[reply]; ok {
		t.Errorf("slk pinned the reply as a thread of its own")
	}
}

// More links than the page keeps outcomes for are each pinned and
// grouped.
func TestCLIPin_MoreLinksThanThePageKeepsOutcomes(t *testing.T) {
	svc := newCLIService()
	var links []string
	var keys []pinned.Key
	for i := range pageOutcomesKept + 4 {
		k := slackThread(svc, 300+i, "a thread")
		keys, links = append(keys, k), append(links, linkTo(k))
	}
	a := cliApp(t, svc)
	got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIPin, Links: links, Group: "reviews"})
	if len(got.Threads) != len(keys) || len(got.NotDone) != 0 {
		t.Fatalf("the pin answered %d threads and %+v not done; want %d threads", len(got.Threads), got.NotDone, len(keys))
	}
	for i, k := range keys {
		if got.Threads[i] != pinLine(gui.CLIPinned, k, "reviews") || svc.stored(k).ThreadGroup == 0 {
			t.Errorf("thread %d: the line is %+v and the store's group %d", i, got.Threads[i], svc.stored(k).ThreadGroup)
		}
	}
}

// A group write the store refuses leaves the thread pinned, says so and
// why, and the next link is still done.
func TestCLIPin_AGroupTheStoreRefusesIsSaidNotGrouped(t *testing.T) {
	svc := newCLIService()
	k := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	a := cliApp(t, svc)
	svc.fail = errors.New("the disk is full")
	got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIPin, Links: []string{linkTo(k)}, Group: "reviews"})
	if want := []gui.CLIThread{pinLine(gui.CLIAlreadyPinned, k, "")}; !slices.Equal(got.Threads, want) {
		t.Errorf("the pin's threads are %+v; want %+v", got.Threads, want)
	}
	if len(got.NotDone) != 1 || got.NotDone[0].What != gui.CLINotGrouped || got.NotDone[0].Link != linkTo(k) || !strings.Contains(got.NotDone[0].Why, "the disk is full") {
		t.Errorf("the links not done are %+v; want the link not grouped, with the store's reason", got.NotDone)
	}
}

// A request that is not complete changes nothing and says what it
// lacks: no link, a link that is not one, a group's name the page would
// refuse, and a command slk has not.
func TestCLI_ARequestThatIsNotCompleteChangesNothing(t *testing.T) {
	svc := newCLIService()
	k := slackThread(svc, 300, "who has the van keys?")
	a := cliApp(t, svc)
	notALink := "https://tidewater.slack.com/archives/C1"
	_, badName := CLIGroupName("dock\tyard")
	for _, c := range []struct {
		req  gui.CLIRequest
		want string
	}{
		{gui.CLIRequest{Op: gui.CLIPin}, gui.CLINoLink},
		{gui.CLIRequest{Op: gui.CLIPin, Links: []string{linkTo(k), notALink}}, gui.CLINotALink(notALink)},
		{gui.CLIRequest{Op: gui.CLIPin, Links: []string{linkTo(k)}, Group: "dock\tyard"}, badName},
		{gui.CLIRequest{Op: "unpin", Links: []string{linkTo(k)}}, gui.CLIUnknownCommand("unpin")},
		{gui.CLIRequest{}, gui.CLINoCommand},
	} {
		got := cliAsk(t, a, c.req)
		if got.Incomplete != c.want || len(got.Threads) != 0 {
			t.Errorf("%+v answered %+v; want it incomplete: %q", c.req, got, c.want)
		}
	}
	if len(svc.saved()) != 0 || len(svc.pins) != 0 {
		t.Errorf("a request that was not complete wrote: %v", svc.saved())
	}
}

// A command changes pins and groups and nothing else: the page actions
// it may run are the pin and the group, and it runs no other, whoever
// asks.
func TestCLI_RunsNoPageActionButThePinAndTheGroup(t *testing.T) {
	got := slices.Sorted(maps.Keys(cliRuns))
	if want := []string{gui.ActionNewThreadGroup, gui.ActionPinThreadInPlace}; !slices.Equal(got, want) {
		t.Errorf("a command may run %v; want %v and no more", got, want)
	}
	svc := newCLIService()
	k := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	a := cliApp(t, svc)
	for typ := range pageActions {
		if cliRuns[typ] {
			continue
		}
		id, cmd := a.cliRun(typ, k, nil)
		runPinned(a, cmd)
		if o, ok := a.threadPage.outcomeOf(id); !ok || o.State != gui.Refused {
			t.Errorf("%s: the outcome is %+v; want it refused", typ, o)
		}
	}
	if _, ok := a.pinnedThread(k); !ok || len(svc.saved()) != 0 {
		t.Errorf("an action a command may not run changed the pins: %v", svc.saved())
	}
}

// The listing is every pinned thread of the workspace slk shows, with
// where it sits, its group and its title.
func TestCLIThreads_ListsThePinnedThreads(t *testing.T) {
	svc := newCLIService()
	k1 := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	k2 := personPin(svc.fakePinnedService, 200, "the label printer jams")
	snoozed := svc.pins[k2]
	snoozed.UntilWoken = true
	svc.pins[k2] = snoozed
	a := cliApp(t, svc)
	cliAsk(t, a, gui.CLIRequest{Op: gui.CLIPin, Links: []string{linkTo(k1)}, Group: "reviews"})
	got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIThreads})
	want := []gui.CLIThread{
		{State: gui.CLIList, Workspace: "T1", Channel: "C1", Thread: k1.Thread, Group: "reviews", Title: "who has the van keys?"},
		{State: gui.CLISnoozed, Workspace: "T1", Channel: "C1", Thread: k2.Thread, Title: "the label printer jams"},
	}
	if !slices.Equal(got.Threads, want) {
		t.Errorf("the listing is\n%+v; want\n%+v", got.Threads, want)
	}
}

// A pin from a shell shows no notice in the sidebar and keeps no Undo:
// the notice of the reader's own last move stays as it was, with its
// Undo, and the moves kept for Undo are his alone.
func TestCLIPin_LeavesTheReadersNoticeAndItsUndo(t *testing.T) {
	svc := newCLIService()
	his := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	isPinned := personPin(svc.fakePinnedService, 250, "order more inner tubes")
	fresh := slackThread(svc, 200, "the label printer jams")
	a := cliApp(t, svc)
	runPinned(a, a.reducePageAction(pageActionMsg(a, withID(pinnedAct(gui.ActionSettleThread, his, &struct{}{}), "his-settle")).act))
	p := &a.threadPage.pinned
	if p.notice == nil || !p.notice.Undo {
		t.Fatalf("his settle left the notice %+v; want one with Undo", p.notice)
	}
	notice, gen, moves := *p.notice, p.noticeGen, len(a.pinnedThreads.moves)

	got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIPin, Links: []string{linkTo(fresh), linkTo(isPinned)}, Group: "reviews"})
	if want := []gui.CLIThread{pinLine(gui.CLIPinned, fresh, "reviews"), pinLine(gui.CLIGrouped, isPinned, "reviews")}; !slices.Equal(got.Threads, want) {
		t.Fatalf("the pin answered %+v; want %+v", got, want)
	}
	if p.notice == nil || *p.notice != notice || p.noticeGen != gen {
		t.Errorf("after the shell's pin the notice is %+v (generation %d); want his, as it was: %+v (generation %d)", p.notice, p.noticeGen, notice, gen)
	}
	if n := len(a.pinnedThreads.moves); n != moves {
		t.Errorf("the shell's pin left %d moves kept for Undo; want his %d and no more", n, moves)
	}
	if _, err := a.undoPinnedMove(notice.ID); err != nil {
		t.Errorf("his Undo after the shell's pin: %v", err)
	}
}

// A run of more links than the page keeps outcomes costs the page none
// of its own: each press's outcome is still there after it, none of the
// shell's is, and the shell's ids are not among the ids slk remembers.
func TestCLIPin_CostsThePageNoOutcomeAndNoID(t *testing.T) {
	svc := newCLIService()
	var links []string
	for i := range pageOutcomesKept + 4 {
		links = append(links, linkTo(slackThread(svc, 300+i, "a thread")))
	}
	a := cliApp(t, svc)
	p := &a.threadPage
	var presses []string
	for i := range pageOutcomesKept {
		id := "press-" + string(rune('a'+i))
		presses = append(presses, id)
		p.noteOutcome(pageOutcome{Outcome: gui.Outcome{ID: id, State: gui.Done}})
	}
	taken := slices.Clone(p.taken)

	got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIPin, Links: links, Group: "reviews"})
	if len(got.Threads) != len(links) || len(got.NotDone) != 0 {
		t.Fatalf("the pin answered %d threads and %+v not done; want %d threads", len(got.Threads), got.NotDone, len(links))
	}
	var kept []string
	for _, o := range p.outcomes {
		kept = append(kept, o.ID)
	}
	if !slices.Equal(kept, presses) {
		t.Errorf("after the run the page's outcomes are %v; want its own %v", kept, presses)
	}
	if !slices.Equal(p.taken, taken) || p.took(gui.CLIName+"-1") {
		t.Errorf("after the run slk remembers the ids %v; want %v", p.taken, taken)
	}
}

// tripped is cliService that calls trip as slk reads at from the cache.
type tripped struct {
	cliService
	at   pinned.Key
	trip func()
}

func (s tripped) CachedThread(k pinned.Key) (CachedThread, error) {
	if k == s.at {
		s.trip()
	}
	return s.cliService.CachedThread(k)
}

// A run slk gives up on after two minutes answers what it pinned, names
// each link it did not come to with the reason, and shows its toast: the
// first thread is pinned and in the group, the others are not pinned.
func TestCLIPin_ARunSlkGivesUpOnSaysWhatItPinned(t *testing.T) {
	svc := newCLIService()
	k1 := slackThread(svc, 300, "who has the van keys?")
	k2 := slackThread(svc, 250, "order more inner tubes")
	k3 := slackThread(svc, 200, "the label printer jams")
	a := cliApp(t, svc)
	now := pinClock
	a.SetNowFunc(func() time.Time { return now })
	a.SetPinnedThreadService(tripped{cliService: svc, at: k2, trip: func() { now = pinClock.Add(cliPinBound + time.Second) }})

	got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIPin, Links: []string{linkTo(k1), linkTo(k2), linkTo(k3)}, Group: "reviews"})
	if want := []gui.CLIThread{pinLine(gui.CLIPinned, k1, "reviews")}; !slices.Equal(got.Threads, want) || got.Failed != "" {
		t.Errorf("the run answered the threads %+v and failed with %q; want %+v and no failure of the whole", got.Threads, got.Failed, want)
	}
	want := []gui.CLINotDone{
		{What: gui.CLINotPinned, Link: linkTo(k2), Why: cliGaveUp},
		{What: gui.CLINotPinned, Link: linkTo(k3), Why: cliGaveUp},
	}
	if !slices.Equal(got.NotDone, want) {
		t.Errorf("the links not done are %+v; want %+v", got.NotDone, want)
	}
	if _, ok := svc.pins[k2]; ok {
		t.Errorf("slk pinned a link after it gave up")
	}
	toasts := a.threadPage.toasts.kept
	if len(toasts) == 0 || !strings.Contains(toasts[len(toasts)-1].Text, gui.CLIPinCounts(got)) {
		t.Errorf("the page's toasts are %+v; want one that says %q", toasts, gui.CLIPinCounts(got))
	}
	if n := len(a.threadPage.cli.pins); n != 0 {
		t.Errorf("%d pins still wait after slk gave up on the one", n)
	}
}

// A run during which the reader switches workspace answers what it
// pinned before, with the group it put it in, and names the links left.
func TestCLIPin_ARunCutByASwitchOfWorkspaceSaysWhatItPinned(t *testing.T) {
	svc := newCLIService()
	k1 := slackThread(svc, 300, "who has the van keys?")
	k2 := slackThread(svc, 250, "order more inner tubes")
	a := cliApp(t, svc)
	a.SetPinnedThreadService(tripped{cliService: svc, at: k2, trip: func() {
		a.activeTeamID = "T2"
		a.applyActiveConnState()
	}})

	got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIPin, Links: []string{linkTo(k1), linkTo(k2)}, Group: "reviews"})
	if want := []gui.CLIThread{pinLine(gui.CLIPinned, k1, "reviews")}; !slices.Equal(got.Threads, want) || got.Failed != "" {
		t.Errorf("the run answered the threads %+v and failed with %q; want %+v and no failure of the whole", got.Threads, got.Failed, want)
	}
	if len(got.NotDone) != 1 || got.NotDone[0].What != gui.CLINotPinned || got.NotDone[0].Link != linkTo(k2) || got.NotDone[0].Why == "" {
		t.Errorf("the links not done are %+v; want the second link, not pinned, with a reason", got.NotDone)
	}
	if _, ok := svc.pins[k2]; ok {
		t.Errorf("slk pinned a link of the workspace the reader left")
	}
}

// A link to a workspace slk is signed in to and does not show is named
// with that reason, and slk does not switch to it.
func TestCLIPin_ALinkToAWorkspaceSlkDoesNotShowIsNotPinned(t *testing.T) {
	svc := newCLIService()
	a := cliApp(t, svc)
	a.workspaceDomains["T2"] = "harbourside"
	elsewhere := "https://harbourside.slack.com/archives/C1/p1765400000000100"
	got := cliAsk(t, a, gui.CLIRequest{Op: gui.CLIPin, Links: []string{elsewhere}})
	if want := []gui.CLINotDone{{What: gui.CLINotPinned, Link: elsewhere, Why: cliOtherWorkspace}}; !slices.Equal(got.NotDone, want) || len(got.Threads) != 0 {
		t.Errorf("the pin answered %+v; want the link not pinned: %+v", got, want)
	}
	if a.activeTeamID != "T1" || len(svc.pins) != 0 {
		t.Errorf("slk shows %s and has the pins %v; want T1 and none", a.activeTeamID, svc.pins)
	}
}

// Behind the pin that runs, cliPinsWaiting pins wait their turn; one
// more is refused at once, and the ones that wait are each answered.
func TestCLIPin_OnlySoManyPinsWait(t *testing.T) {
	svc := newCLIService()
	a := cliApp(t, svc)
	var replies []chan gui.CLIReply
	var cmds []tea.Cmd
	ask := func(i int) chan gui.CLIReply {
		reply := make(chan gui.CLIReply, 1)
		k := slackThread(svc, 300+i, "a thread")
		cmds = append(cmds, reducePinnedOnly(a, CLIRequestMsg{Request: gui.CLIRequest{Op: gui.CLIPin, Links: []string{linkTo(k)}}, Reply: reply}))
		return reply
	}
	for i := range 1 + cliPinsWaiting {
		replies = append(replies, ask(i))
	}
	for i, reply := range replies {
		if len(reply) != 0 {
			t.Fatalf("pin %d was answered before it ran: %+v", i, <-reply)
		}
	}
	select {
	case r := <-ask(len(replies)):
		if r.Failed != cliBusy {
			t.Errorf("one pin more than may wait answered %+v; want it refused: %q", r, cliBusy)
		}
	default:
		t.Errorf("one pin more than may wait was taken")
	}
	runPinned(a, tea.Batch(cmds...))
	for i, reply := range replies {
		select {
		case r := <-reply:
			if len(r.Threads) != 1 || r.Threads[0].What != gui.CLIPinned {
				t.Errorf("pin %d answered %+v; want its thread pinned", i, r)
			}
		default:
			t.Errorf("pin %d that waited got no answer", i)
		}
	}
}

// A read whose root is a reply lets nobody pin that reply as a thread:
// while a shell's pin holds such a read, between its arrival and the
// pin's next step, the page's pin of the reply's key is refused.
func TestRefusePin_AReadWhoseRootIsAReplyPinsNothing(t *testing.T) {
	svc := newCLIService()
	root := slackThread(svc, 300, "who has the van keys?")
	reply := pinKey(pinnedAgo(290))
	a := cliApp(t, svc)
	held := func(th CachedThread) {
		a.threadPage.cli.pins = []*cliPin{{began: a.now(), links: []cliLink{{link: linkTo(reply), key: reply, keyed: true, read: &th}}}}
	}
	held(CachedThread{Root: messages.MessageItem{TS: reply.Thread, ThreadTS: root.Thread, UserID: "UHUMAN", Text: "on the hook by the till"}})
	if why := a.refusePin(reply); why == "" {
		t.Errorf("slk would pin a reply as a thread of its own")
	}
	held(CachedThread{Root: messages.MessageItem{TS: reply.Thread, ThreadTS: reply.Thread, UserID: "UHUMAN", Text: "a root that names itself"}})
	if why := a.refusePin(reply); why != "" {
		t.Errorf("a root whose thread is its own is refused: %s", why)
	}
}
