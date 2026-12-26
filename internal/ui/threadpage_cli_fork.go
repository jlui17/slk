package ui

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/slackurl"
)

// t3slack, a command from a shell (docs/fork.md, "t3slack: the app from
// a shell"). slk gui's socket hands each request to the update loop as a
// CLIRequestMsg and waits for the one reply. A request names a command
// of gui.CLICommands and no action of the page's: a pin is done here
// with the page's own two actions, the picker's pin and the sidebar's
// "New group", through the page's reducer (reducePageAction), so each
// passes the checks the page's passes and answers when the store did.

// CLIRequestMsg is one request from a shell. Reply takes slk's one
// answer and must have room for it: slk never waits to send.
type CLIRequestMsg struct {
	Request gui.CLIRequest
	Reply   chan<- gui.CLIReply
}

// cliRuns is every page action a command may run. Each sends nothing to
// Slack and ends nothing: an unpin, which stops the thread's session for
// good, is not among them.
var cliRuns = map[string]bool{gui.ActionPinThreadInPlace: true, gui.ActionNewThreadGroup: true}

const (
	// cliPinsWaiting is how many pins may wait their turn behind the one
	// that runs.
	cliPinsWaiting = 8
	// cliPinBound is how long a pin may take before slk gives up on it,
	// so one that is stuck does not hold the next. The command stopped
	// waiting long before (gui.CLIAnswerWithin).
	cliPinBound = 2 * time.Minute
)

// What slk says of a link or a request it does nothing for.
const (
	cliNoWorkspace    = "slk is not signed in to that link's workspace, so nothing was pinned."
	cliOtherWorkspace = "That thread is in another workspace than the one T3Slack shows, so nothing was pinned."
	cliNoMessage      = "Slack has no message at that link, so nothing was pinned."
	cliLostOutcome    = "slk lost track of that change, so whether it was made is not known."
	cliRunsNoMore     = "A command from a shell pins and groups threads and does nothing else, so nothing was done."
	cliBusy           = "T3Slack is busy with other pins from a shell, so nothing was done. Run it again in a moment."
	cliGaveUp         = "T3Slack gave up on the run, which took too long, before it came to this link, so it was not pinned. Run it again."
	cliUnsettled      = "T3Slack ended the run while that change was being saved, so whether it was made is not known."
	cliNoPins         = "slk keeps no pinned threads here, so nothing was done."
)

func cliReadFailed(err error) string {
	return fmt.Sprintf("slk could not read that thread from Slack (%v), so nothing was pinned.", err)
}

// cliStates is where a pinned thread sits, in a listing's word.
var cliStates = map[pinned.Group]string{
	pinned.Needs:   gui.CLINeeds,
	pinned.List:    gui.CLIList,
	pinned.Working: gui.CLIWorking,
	pinned.Snoozed: gui.CLISnoozed,
	pinned.Settled: gui.CLISettled,
}

// pageCLI is the commands a shell sent.
type pageCLI struct {
	// pins is the pins slk took and has not answered, oldest first: the
	// first runs, a link at a time.
	pins []*cliPin
	// ran numbers the page actions slk ran for them.
	ran uint64
	// kept is how many outcomes of those actions slk keeps now: each is
	// kept over the page's own (noteOutcome), until its link read it.
	kept int
	// stepDue says a cliStepMsg is on its way.
	stepDue bool
	// folds is how many folds wait for the read of their link's thread
	// (threadpage_clifold_fork.go).
	folds int
}

// cliPin is one pin a shell asked for.
type cliPin struct {
	began   time.Time
	group   string // the thread group's name as the page takes it, "" for none
	dryRun  bool
	reply   chan<- gui.CLIReply
	links   []cliLink
	at      int  // the link it is at
	reading bool // a read of that link's thread is out
}

// cliLink is one link of a pin, and where slk stands with it.
type cliLink struct {
	link string
	at   slackurl.Permalink
	// key is its thread, once keyed: the one the link names, or the one
	// the reply it names is in.
	key   pinned.Key
	keyed bool
	// read is the thread as slk read it for this pin, nil for none, and
	// readErr why the read failed. followed says key came from a read: the
	// link named a reply.
	read     *CachedThread
	readErr  error
	followed bool
	same     bool   // an earlier link of the pin names its thread
	what     string // what happened, or would
	group    string // the group it is in after the pin, or would be
	// pin and toGroup are the ids of the page actions slk ran for it, ""
	// for one it did not run.
	pin, toGroup string
	why          string // why it was not pinned
	notGrouped   string // why it was pinned and not put in the group
}

// cliStepMsg has the pin that runs go on.
type cliStepMsg struct{}

// cliReadMsg is the thread k as slk read it for the pin op.
type cliReadMsg struct {
	op  *cliPin
	key pinned.Key
	th  CachedThread
	err error
}

func cliAnswer(to chan<- gui.CLIReply, r gui.CLIReply) {
	select {
	case to <- r:
	default:
	}
}

// reduceCLIRequest takes a request from a shell: a listing is answered
// at once, a pin when its last link is done (cliStep).
func (a *App) reduceCLIRequest(m CLIRequestMsg) tea.Cmd {
	switch m.Request.Op {
	case gui.CLIThreads:
		cliAnswer(m.Reply, a.cliThreads())
	case gui.CLIPin:
		if r, ok := a.cliTakePin(m); !ok {
			cliAnswer(m.Reply, r)
		}
	case gui.CLIFold:
		return a.cliTakeFold(m) // threadpage_clifold_fork.go
	case gui.CLIFoldRules:
		cliAnswer(m.Reply, a.cliFoldRules())
	case gui.CLIFoldOff, gui.CLIFoldOn:
		cliAnswer(m.Reply, a.cliFoldTurn(m.Request))
	case "":
		cliAnswer(m.Reply, gui.CLIReply{Incomplete: gui.CLINoCommand})
	default:
		cliAnswer(m.Reply, gui.CLIReply{Incomplete: gui.CLIUnknownCommand(m.Request.Op)})
	}
	return nil
}

// cliRefuse says why slk does nothing for a command about the pinned
// threads, or "": the active workspace's pins are loaded.
func (a *App) cliRefuse() string {
	switch {
	case a.pinnedThreads.svc == nil:
		return cliNoPins
	case !a.pinnedActive():
		return pinnedRefusal(a.pinnedNotLoaded())
	}
	return ""
}

// cliThreads is the listing: every pinned thread of the active
// workspace, in key order.
func (a *App) cliThreads() gui.CLIReply {
	if why := a.cliRefuse(); why != "" {
		return gui.CLIReply{Failed: why}
	}
	now := a.now()
	_, list := a.pinnedThreadList()
	var r gui.CLIReply
	for _, t := range list {
		r.Threads = append(r.Threads, gui.CLIThread{
			State:     cliStates[pinned.GroupOf(t, now)],
			Workspace: t.Team, Channel: t.Channel, Thread: t.Thread,
			Group: a.cliGroupOf(t.Pin),
			Title: t.Facts.Title,
		})
	}
	return r
}

// cliGroupOf is the name of the thread group pin is in, "" for none.
func (a *App) cliGroupOf(pin pinned.Pin) string {
	return a.pinnedGroupName(a.pinnedKnownGroup(pin).ThreadGroup)
}

// cliTakePin queues the pin m asks for, or answers why slk does not
// take it: it is not complete (the command checked the same before it
// sent), or slk cannot pin now.
func (a *App) cliTakePin(m CLIRequestMsg) (gui.CLIReply, bool) {
	c, req := &a.threadPage.cli, m.Request
	op := &cliPin{began: a.now(), dryRun: req.DryRun, reply: m.Reply}
	if len(req.Links) == 0 {
		return gui.CLIReply{Incomplete: gui.CLINoLink}, false
	}
	for _, link := range req.Links {
		at, ok := gui.CLILink(link)
		if !ok {
			return gui.CLIReply{Incomplete: gui.CLINotALink(link)}, false
		}
		op.links = append(op.links, cliLink{link: link, at: at})
	}
	if req.Group != "" {
		name, lacks := CLIGroupName(req.Group)
		if lacks != "" {
			return gui.CLIReply{Incomplete: lacks}, false
		}
		op.group = name
	}
	if why := a.cliRefusePin(op); why != "" {
		return gui.CLIReply{Failed: why}, false
	}
	if len(c.pins) > cliPinsWaiting {
		return gui.CLIReply{Failed: cliBusy}, false
	}
	c.pins = append(c.pins, op)
	return gui.CLIReply{}, true
}

// CLIGroupName is raw as a thread group's name, by the page's rule
// (pinned.ThreadGroupName), or what a name that breaks it lacks. The
// command asks before it sends, and slk again when it takes the request.
func CLIGroupName(raw string) (name, lacks string) {
	name, err := pinned.ThreadGroupName(raw)
	if err != nil {
		return "", pinnedRefusal(err)
	}
	return name, ""
}

// cliRefusePin says why slk does nothing more of op, or "".
func (a *App) cliRefusePin(op *cliPin) string {
	switch why := a.cliRefuse(); {
	case why != "":
		return why
	case op.group != "" && a.pinnedGroupService() == nil:
		return refuseNoGroups
	case a.now().Sub(op.began) > cliPinBound:
		return cliGaveUp
	}
	return ""
}

// cliDue is cmd, the commands of the update that just ran, with a
// cliStepMsg when the pin that runs can go on: it waits for no read, no
// write of its last link's and no read of the pins the store's change
// led to. App.Update calls it (pageAnswers).
func (a *App) cliDue(cmd tea.Cmd) tea.Cmd {
	c := &a.threadPage.cli
	if len(c.pins) == 0 || c.stepDue {
		return cmd
	}
	if op := c.pins[0]; a.cliRefusePin(op) == "" && a.cliWaits(op) {
		return cmd
	}
	c.stepDue = true
	return tea.Batch(cmd, func() tea.Msg { return cliStepMsg{} })
}

// cliWaits says op cannot go on yet. A link is decided from the pins and
// groups as the store has them, so not while slk reads them again.
func (a *App) cliWaits(op *cliPin) bool {
	p := &a.pinnedThreads
	if op.reading || p.reloading || p.reloadDue {
		return true
	}
	if op.at == len(op.links) {
		return false
	}
	l := op.links[op.at]
	for _, id := range []string{l.pin, l.toGroup} {
		if o, ok := a.threadPage.outcomeOf(id); ok && o.State == gui.Pending {
			return true
		}
	}
	return false
}

// outcomeOf is where the action id stands, while slk keeps it.
func (p *threadPage) outcomeOf(id string) (gui.Outcome, bool) {
	i := slices.IndexFunc(p.outcomes, func(o pageOutcome) bool { return o.ID == id })
	if id == "" || i < 0 {
		return gui.Outcome{}, false
	}
	return p.outcomes[i].Outcome, true
}

// cliStep has the pins go on, the oldest first, each until it waits.
func (a *App) cliStep() tea.Cmd {
	c := &a.threadPage.cli
	c.stepDue = false
	var cmds []tea.Cmd
	for len(c.pins) > 0 {
		cmd, done := a.cliPinStep(c.pins[0])
		cmds = append(cmds, cmd)
		if !done {
			break
		}
		c.pins = c.pins[1:]
	}
	return tea.Batch(cmds...)
}

// cliPinStep does op's links from the one it is at until one waits, and
// answers op after the last. A run slk can do no more of (the reader
// left the workspace, it took too long) is answered there: what it
// pinned, and each link left with the reason. done says op is answered.
func (a *App) cliPinStep(op *cliPin) (cmd tea.Cmd, done bool) {
	if why := a.cliRefusePin(op); why != "" {
		for i := op.at; i < len(op.links); i++ {
			switch l := &op.links[i]; {
			case l.pin != "" || l.toGroup != "":
				a.cliRan(op, l)
			case l.what == "" && l.why == "" && !l.same:
				l.why = why
			}
		}
		a.cliEnd(op)
		return nil, true
	}
	if a.cliWaits(op) {
		return nil, false
	}
	var cmds []tea.Cmd
	for ; op.at < len(op.links); op.at++ {
		l := &op.links[op.at]
		if l.pin != "" || l.toGroup != "" {
			a.cliRan(op, l)
			continue
		}
		cmd, waits := a.cliLinkStep(op, l)
		cmds = append(cmds, cmd)
		if waits {
			return tea.Batch(cmds...), false
		}
	}
	a.cliEnd(op)
	return tea.Batch(cmds...), true
}

// cliEnd answers op, and tells the page with one toast when the run
// changed something: a shell's pin shows no notice of its own (cliRun).
func (a *App) cliEnd(op *cliPin) {
	r := a.cliPinReply(op)
	if slices.ContainsFunc(r.Threads, func(t gui.CLIThread) bool { return t.What == gui.CLIPinned || t.What == gui.CLIGrouped }) {
		a.threadPage.toasts.say(gui.CLIName + ": " + gui.CLIPinCounts(r) + ".")
	}
	cliAnswer(op.reply, r)
}

// cliLinkStep goes on with l, the link op is at: it finds l's thread,
// reads it when slk shows nothing of it, says what a pin does to it, and
// for a run that is no dry run does it. waits says l waits for a read or
// for the store.
func (a *App) cliLinkStep(op *cliPin, l *cliLink) (cmd tea.Cmd, waits bool) {
	if !l.keyed {
		l.key, l.why = a.cliKey(l.at)
		l.keyed = true
	}
	if l.why != "" {
		return nil, false
	}
	k := l.key
	if slices.ContainsFunc(op.links[:op.at], func(o cliLink) bool { return o.why == "" && o.key == k }) {
		l.same = true
		return nil, false
	}
	t, isPinned := a.pinnedThread(k)
	if !isPinned {
		if !a.pinnedThreads.svc.Member(k.Team, k.Channel) {
			name, _ := a.pinnedChannel(k.Channel)
			l.why = pinNotMember(name)
			return nil, false
		}
		if _, shown := a.shownRoot(k); !shown && l.read == nil {
			op.reading = true
			return a.cliReadThread(op, k), true
		}
		if l.read != nil {
			switch root := l.read.Root; {
			case l.readErr != nil:
				l.why = cliReadFailed(l.readErr)
			case root.TS == "":
				l.why = cliNoMessage
			case root.ThreadTS != "" && root.ThreadTS != root.TS && !l.followed:
				l.key.Thread, l.read, l.followed = root.ThreadTS, nil, true
				return a.cliLinkStep(op, l)
			}
		}
		if l.why == "" {
			l.why = a.refusePin(k)
		}
		if l.why != "" {
			return nil, false
		}
	}
	was := ""
	if isPinned {
		was = a.cliGroupOf(t.Pin)
	}
	toGroup := op.group != "" && !strings.EqualFold(was, op.group)
	switch {
	case !isPinned:
		l.what = gui.CLIPinned
	case toGroup:
		l.what = gui.CLIGrouped
	default:
		l.what = gui.CLIAlreadyPinned
	}
	l.group = was
	if op.dryRun {
		l.what = cliWould(l.what)
		if op.group != "" {
			l.group = a.cliGroupNamed(op.group)
		}
		return nil, false
	}
	var cmds []tea.Cmd
	if !isPinned {
		l.pin, cmd = a.cliRun(gui.ActionPinThreadInPlace, k, &struct{}{})
		cmds = append(cmds, cmd)
		if o, _ := a.threadPage.outcomeOf(l.pin); o.State == gui.Refused {
			toGroup = false
		}
	}
	if toGroup {
		l.toGroup, cmd = a.cliRun(gui.ActionNewThreadGroup, k, &gui.NewThreadGroup{Name: op.group})
		cmds = append(cmds, cmd)
	}
	return tea.Batch(cmds...), l.pin != "" || l.toGroup != ""
}

// cliWould is what, as a dry run says it.
func cliWould(what string) string {
	switch what {
	case gui.CLIPinned:
		return gui.CLIWouldPin
	case gui.CLIGrouped:
		return gui.CLIWouldGroup
	}
	return what
}

// cliGroupNamed is the name of the workspace's group that name names,
// case ignored, as the store's write finds it; name when there is none.
func (a *App) cliGroupNamed(name string) string {
	for _, g := range a.pinnedThreads.groups {
		if strings.EqualFold(g.Name, name) {
			return g.Name
		}
	}
	return name
}

// cliKey is the thread the link at names, or why slk pins nothing for
// it: a thread of the workspace slk shows, the link's thread_ts when it
// has one, else its message, which the focused pane may know as a reply
// (pickedKey).
func (a *App) cliKey(at slackurl.Permalink) (pinned.Key, string) {
	team, ok := a.teamForPermalink(at)
	switch {
	case !ok:
		return pinned.Key{}, cliNoWorkspace
	case team != a.activeTeamID:
		return pinned.Key{}, cliOtherWorkspace
	}
	thread := string(at.ThreadTS)
	if thread == "" {
		thread = string(at.MessageTS)
	}
	return a.pickedKey(gui.Target{TeamID: team, ChannelID: string(at.ChannelID), ThreadTS: thread}), ""
}

// cliReadThread reads k for op as the picker's preview does: from the
// cache, and from Slack when the cache has no root. It marks nothing
// read.
func (a *App) cliReadThread(op *cliPin, k pinned.Key) tea.Cmd {
	svc := a.pinnedThreads.svc
	return func() tea.Msg {
		th, err := svc.CachedThread(k)
		if err != nil || th.Root.TS == "" {
			th, err = svc.ReadThread(context.Background(), k)
		}
		return cliReadMsg{op: op, key: k, th: th, err: err}
	}
}

// reduceCLIRead takes the read the pin that runs waits for.
func (a *App) reduceCLIRead(m cliReadMsg) {
	c := &a.threadPage.cli
	if len(c.pins) == 0 || c.pins[0] != m.op || !m.op.reading {
		return
	}
	m.op.reading = false
	if l := &m.op.links[m.op.at]; l.key == m.key {
		l.read, l.readErr = &m.th, m.err
	}
}

// read is k as the pin that runs read it for the link it is at.
func (c *pageCLI) read(k pinned.Key) (CachedThread, bool) {
	if len(c.pins) == 0 || c.pins[0].at == len(c.pins[0].links) {
		return CachedThread{}, false
	}
	if l := c.pins[0].links[c.pins[0].at]; l.read != nil && l.readErr == nil && l.key == k {
		return *l.read, true
	}
	return CachedThread{}, false
}

// readForPin is k as slk read it for a pin of it, when the screen shows
// nothing of it: the picker's preview, or the read of a command from a
// shell.
func (a *App) readForPin(k pinned.Key) (CachedThread, bool) {
	if g := partOf[*threadPreviewPart](&a.threadPage); g != nil && g.got == k {
		return g.th, true
	}
	return a.threadPage.cli.read(k)
}

// cliRun runs the page action typ on k for a command, as the page's own
// (reducePageAction), and answers the id its outcome is kept under. An
// action a command may not run (cliRuns) is refused.
//
// The move is the shell's, not the reader's: it shows no notice in the
// sidebar and keeps no Undo, so the notice of the reader's own last
// move and the moves kept for his Undo stay as they were. The run's one
// toast says what a shell did (cliEnd). Its outcome is kept over the
// page's own, so it costs the page none (noteOutcome).
func (a *App) cliRun(typ string, k pinned.Key, args any) (id string, cmd tea.Cmd) {
	p := &a.threadPage
	p.cli.ran++
	p.cli.kept++
	id = fmt.Sprintf("%s-%d", gui.CLIName, p.cli.ran)
	if !cliRuns[typ] {
		p.noteOutcome(pageOutcome{Outcome: gui.Outcome{ID: id, State: gui.Refused, Reason: cliRunsNoMore}})
		return id, nil
	}
	pins := &a.pinnedThreads
	notice, gen, moves, last := p.pinned.notice, p.pinned.noticeGen, pins.moves, pins.lastMove
	cmd = a.reducePageAction(gui.Action{
		Type: typ, ID: id, PlaceCounter: p.placeCounter(),
		Target: gui.Target{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread},
		Args:   args,
	})
	p.pinned.notice, p.pinned.noticeGen, pins.moves, pins.lastMove = notice, gen, moves, last
	return id, cmd
}

// cliRan takes the outcomes of the actions slk ran for l: a pin the
// page's rules or the store refused is why l was not pinned, and a group
// it refused why l was not grouped. An outcome still pending (the run
// ended first) is not known. Read, the outcomes are the shell's alone,
// so slk forgets them and their ids (cliTook).
func (a *App) cliRan(op *cliPin, l *cliLink) {
	pin, pinned := a.cliTook(l.pin)
	toGroup, grouped := a.cliTook(l.toGroup)
	switch {
	case pinned && pin.State != gui.Done:
		l.why = pin.Reason
	case grouped && toGroup.State != gui.Done:
		l.notGrouped = toGroup.Reason
		if l.what == gui.CLIGrouped {
			l.what = gui.CLIAlreadyPinned
		}
	case grouped:
		l.group = a.cliGroupNamed(op.group)
	}
}

// cliTook answers where the action id that slk ran for a command stands
// (ran is false for no action), and forgets it: its outcome leaves the
// page's list and its id the ids slk remembers, as if the page had sent
// one fewer.
func (a *App) cliTook(id string) (o gui.Outcome, ran bool) {
	if id == "" {
		return gui.Outcome{}, false
	}
	p := &a.threadPage
	o, ok := p.outcomeOf(id)
	switch {
	case !ok:
		o = gui.Outcome{State: gui.Failed, Reason: cliLostOutcome}
	case o.State == gui.Pending:
		o.Reason = cliUnsettled
	}
	p.cli.kept--
	if i := slices.IndexFunc(p.outcomes, func(o pageOutcome) bool { return o.ID == id }); i >= 0 {
		p.outcomes = slices.Delete(p.outcomes, i, i+1)
		p.outcomesGen++
	}
	if i := slices.Index(p.taken, id); i >= 0 {
		p.taken = slices.Delete(p.taken, i, i+1)
		delete(p.takenSet, id)
	}
	return o, true
}

// cliPinReply is slk's answer to op: a line per thread, with the group
// the thread is in after the pin (a dry run: would be in), and each link
// slk did not do.
func (a *App) cliPinReply(op *cliPin) gui.CLIReply {
	var r gui.CLIReply
	for _, l := range op.links {
		switch {
		case l.same:
			continue
		case l.why != "":
			r.NotDone = append(r.NotDone, gui.CLINotDone{What: gui.CLINotPinned, Link: l.link, Why: l.why})
			continue
		}
		r.Threads = append(r.Threads, gui.CLIThread{What: l.what, Workspace: l.key.Team, Channel: l.key.Channel, Thread: l.key.Thread, Group: l.group})
		if l.notGrouped != "" {
			r.NotDone = append(r.NotDone, gui.CLINotDone{What: gui.CLINotGrouped, Link: l.link, Why: l.notGrouped})
		}
	}
	return r
}
