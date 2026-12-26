package ui

import (
	"context"
	"strings"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// A session's options (docs/fork.md, "The session's options"): its
// model, effort, permission mode and where it runs, each a name from
// claudesession's tables. The reader chooses them per pinned thread in
// the panel's composer row; slk keeps the choice in the cache, so the
// thread starts with it in every slk and after a restart, and
// [claude_code] gives a thread with no choice its defaults. A choice made
// while the session runs changes it at once, through the claude host,
// and is kept once the host says claude took it; what slk draws is what
// the session really runs with, never what was asked. The page shows a
// choice on its chip, dim, from the press until slk answers, and a
// refusal there says what the option still is.

// SessionOptionsStore keeps each pinned thread's choice: *cache.DB.
// Each method may block, so slk calls them from commands.
type SessionOptionsStore interface {
	// SessionOptions is the thread's choice; ok is false with none.
	SessionOptions(workspaceID, channelID, threadTS string) (model, effort, mode, where, chrome, fast string, ok bool, err error)
	// SaveSessionOption keeps option of the thread's choice: only that
	// option changes in a kept row; a thread with none gets all four.
	SaveSessionOption(workspaceID, channelID, threadTS, option, model, effort, mode, where, chrome, fast string) error
}

// SetSessionOptionsStore installs where the choices are kept. Without
// one, a choice lasts as long as slk runs.
func (a *App) SetSessionOptionsStore(s SessionOptionsStore) { a.follows.store = s }

// defaultChoice is [claude_code]'s options, each unset one Claude Code's
// own (claudesession.DefaultOptions); Chrome, unset, is on where the
// claude host found it. A permission_mode of Bypass permissions is taken
// as it is, and refuses the start of a thread whose row shows it from
// here (bypassRefusal, threadpage_sessionbypass_fork.go).
func (f *follows) defaultChoice() claudesession.Options {
	o := f.cfg.Defaults
	if o.Chrome == "" && f.chrome {
		o.Chrome = "on"
	}
	for _, opt := range claudesession.AllOptions {
		if o.Get(opt) == "" {
			o = o.With(opt, claudesession.DefaultOptions.Get(opt))
		}
	}
	return o
}

// choiceOf is thread k's options as slk last read or set them, else the
// defaults.
func (f *follows) choiceOf(k pinned.Key) claudesession.Options {
	if o, ok := f.choice[k]; ok {
		return o
	}
	return f.defaultChoice()
}

// shownChoice is the options a new session of k starts with, which the
// new session's panel shows: the thread's kept choice, at the speed slk
// offers its model, in Bypass permissions only when the reader chose
// that for the new session (bypassChosen). A stopped session's own row
// is not this: it shows what its continue runs with (continueOptions),
// and a choice made on it changes that session's record alone. The one
// exception is a session that comes back: its row is the session's own
// with no new one to start beside it, so this is what it resumes with,
// Bypass permissions too, with where a new session runs as the thread's
// choice.
func (f *follows) shownChoice(k pinned.Key) claudesession.Options {
	o := f.choiceOf(k)
	if f.canContinue(k) && f.comesBack(k) { // threadpage_sessionlost_fork.go
		c, _ := f.continueOptions(k) // threadpage_sessionrecord_fork.go
		c.Where = o.Where
		return c
	}
	if o.Fast == "" { // options kept before fast mode was one, as recordOptions has it
		o.Fast = f.defaultChoice().Fast
	}
	if f.bypassChosen(k) { // threadpage_sessionbypass_fork.go
		o.Mode = claudesession.ModeBypass
	}
	o.Chrome = f.nextChrome(k, o) // threadpage_sessionchrome_fork.go
	return f.atOfferedSpeed(o)    // threadpage_sessionfast_fork.go
}

// readChoice is thread k's kept choice, read off the update loop when a
// start is pressed: the defaults when none is kept. Only k's own row is
// read, so another thread's choice never starts this one. A row that
// names Bypass permissions (slk writes none) is read as it is, and
// refuses the start (bypassRefusal, threadpage_sessionbypass_fork.go).
func readChoice(store SessionOptionsStore, k pinned.Key, defaults claudesession.Options) (claudesession.Options, error) {
	if store == nil {
		return defaults, nil
	}
	model, effort, mode, where, chrome, fast, ok, err := store.SessionOptions(k.Team, k.Channel, k.Thread)
	if err != nil || !ok {
		return defaults, err
	}
	if chrome == "" { // a row kept before Chrome was an option
		chrome = defaults.Chrome
	}
	if fast == "" { // a row kept before fast mode was one
		fast = defaults.Fast
	}
	return claudesession.Options{Model: model, Effort: effort, Mode: mode, Where: where, Chrome: chrome, Fast: fast}, nil
}

// worktreeOf is the worktree a start of thread k with o runs in, "" for
// the folder, or why the start is refused: slk makes the name from the
// key alone (claudesession.WorktreeName), never from the page.
func worktreeOf(k pinned.Key, o claudesession.Options) (name, why string) {
	if o.Where != "worktree" {
		return "", ""
	}
	name, err := claudesession.WorktreeName(k.Channel, k.Thread)
	if err != nil {
		return "", "This thread's key makes no worktree name slk can use, so nothing was started. Choose In the folder to start it there."
	}
	return name, ""
}

// optionsRefusal is why a start with o is refused: a value slk does not
// offer, from config.toml or the cache.
func optionsRefusal(o claudesession.Options) string {
	if err := o.Check(); err != nil {
		return "The thread's options are not ones slk offers (" + err.Error() + "; see [claude_code] in config.toml), so nothing was started."
	}
	return ""
}

// pageSetSessionOption is the reader's choice in the panel's composer
// row: one option, by name, for the panel the request names (For): a
// session's own row by that session's start, or the new session's. A
// name slk does not offer is refused without being repeated, and so is a
// panel the thread does not show, so a choice made as the panel changed
// lands nowhere. The two panels hold two choices. While the session
// runs, the host changes it, and the choice is kept once it did. A
// choice on a stopped session's own row changes that session's record
// alone, which is what its continue runs with; a choice in the new
// session's panel is kept for the thread's next new session alone and
// leaves the record as it is. Two are held, not kept: Bypass
// permissions, set only before a session starts and only for the panel
// it was chosen in (chooseBypass, threadpage_sessionbypass_fork.go), and
// Chrome on a thread that had a session, which is the next new session's
// alone and never Continue's (chooseNextChrome,
// threadpage_sessionchrome_fork.go).
func (a *App) pageSetSessionOption(act gui.Action) (tea.Cmd, pageOutcome) {
	k := pinnedKeyOf(act.Target)
	args := act.Args.(*gui.SessionOption)
	opt, name := claudesession.Option(args.Option), args.Value
	if err := claudesession.CheckOption(opt, name); err != nil {
		return nil, refused(capital(err.Error()) + ", so nothing changed.")
	}
	f := &a.follows
	if _, read := f.choice[k]; !read && !f.running(k) {
		return nil, refused("slk has not read this thread's options yet, so nothing changed. Show its Claude Code panel first.")
	}
	// The choice names the panel it was made in, and is for that panel
	// alone: the session's own row (own), or a new session's.
	panel := a.buildSessionPanel(sessionPanelFed{team: k.Team, ch: k.Channel, ts: k.Thread}, a.now())
	own := args.For != gui.SessionForNew
	if args.For == "" || (args.For != panel.For && (own || panel.New == nil)) {
		return nil, refused("The panel changed as you chose, so nothing changed. Look at it, then choose again.")
	}
	// Where a session runs, and a stopped one's Chrome, are set at its
	// start: its own row offers neither.
	if own && !f.running(k) && opt == claudesession.OptionWhere {
		return nil, refused("Where it runs is set when a session starts, so nothing changed.")
	}
	if own && !f.running(k) && opt == claudesession.OptionChrome && !f.comesBack(k) {
		return nil, refused("Chrome is set when a session starts, so nothing changed.")
	}
	if f.running(k) && opt == claudesession.OptionWhere {
		return nil, refused("Where it runs is set when a session starts: stop this one, choose, then start a new one.")
	}
	if f.running(k) && opt == claudesession.OptionChrome {
		return nil, refused("Chrome is set when a session starts: stop this one, choose, then start a new one.")
	}
	if f.running(k) && opt == claudesession.OptionMode && name == claudesession.ModeBypass {
		return nil, refused(bypassWhileRunning)
	}
	if opt == claudesession.OptionChrome && !f.chromeKnown {
		return a.chromeAsked("nothing changed.") // threadpage_sessionchrome_fork.go
	}
	if opt == claudesession.OptionChrome && name == "on" && !f.chrome {
		return nil, refused("Claude in Chrome is not set up on this Mac, so nothing changed.")
	}
	if opt == claudesession.OptionChrome && f.byKey[k] != nil && !f.comesBack(k) {
		return a.chooseNextChrome(k, name) // threadpage_sessionchrome_fork.go
	}
	if why := f.fastRefusal(k, opt, name, own); why != "" { // threadpage_sessionfast_fork.go
		return nil, refused(why)
	}
	delete(f.fastWentOff, k)
	if f.running(k) {
		if f.host == nil {
			return nil, refused(followNoHost)
		}
		id := act.ID
		host, key := f.host, sessionKey(k)
		return func() tea.Msg {
			ctx, cancel := context.WithTimeout(context.Background(), sessionHostTimeout)
			defer cancel()
			return sessionReplyMsg{id: id, key: k, op: "set", option: opt, name: name, err: host.Set(ctx, key, opt, name)}
		}, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: act.ID}
	}
	if opt == claudesession.OptionMode {
		if name == claudesession.ModeBypass {
			return a.chooseBypass(k, own)
		}
		f.bypassUnchosen(k, own)
	}
	off := a.fastOffWith(k, opt, name, own) // threadpage_sessionfast_fork.go: before the model changes
	if own {
		// The session's own row: its record alone, which is what its
		// continue runs with. The thread's choice, a new session's, is
		// not touched, and is kept as it stands where the store had none.
		kept := a.keepOwnRowOption(k, opt, name) // threadpage_sessionrecord_fork.go
		a.followChanged()
		return tea.Batch(kept, off), pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	}
	kept := a.keepChoice(act.ID, k, opt, name)
	return tea.Batch(kept, off), pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: act.ID}
}

// keepChoice sets k's option to name and writes that option to the
// store; the action id settles once it is written, and a write that
// fails puts the option back as it was (keepFailed). Bypass permissions
// is never kept, whoever names it (a late answer of the host's).
func (a *App) keepChoice(id string, k pinned.Key, opt claudesession.Option, name string) tea.Cmd {
	f := &a.follows
	if opt == claudesession.OptionMode && name == claudesession.ModeBypass {
		return nil
	}
	if f.choice == nil {
		f.choice = map[pinned.Key]claudesession.Options{}
	}
	was := f.choiceOf(k)
	o := was.With(opt, name)
	f.choice[k] = o
	if f.changes == nil {
		f.changes = map[pinned.Key]uint64{}
	}
	f.changes[k]++
	a.followChanged()
	store, chrome := f.store, f.keptChrome(k, opt, o) // threadpage_sessionchrome_fork.go
	return func() tea.Msg {
		var err error
		if store != nil {
			err = store.SaveSessionOption(k.Team, k.Channel, k.Thread, string(opt), o.Model, o.Effort, o.Mode, o.Where, chrome, o.Fast)
		}
		return sessionReplyMsg{id: id, key: k, op: "keep", option: opt, name: name, opts: was, err: err}
	}
}

// keepFailed puts back the option a failed write had changed, unless
// the reader changed it again since, and says so.
func (a *App) keepFailed(m sessionReplyMsg) {
	f := &a.follows
	if o, ok := f.choice[m.key]; ok && o.Get(m.option) == m.name {
		f.choice[m.key] = o.With(m.option, m.opts.Get(m.option))
		a.followChanged()
	}
	a.threadPage.settleOutcome(m.id, "slk could not keep the choice ("+m.err.Error()+"), so the row shows the kept one again.")
}

// rereadChoices reads again, off the update loop, every thread's options
// slk holds: the pins' version moved, so another slk (or this one) may
// have changed them. One line where the version's move is taken.
func (a *App) rereadChoices() tea.Cmd {
	f := &a.follows
	if f.store == nil || len(f.choice) == 0 {
		return nil
	}
	keys := make([]pinned.Key, 0, len(f.choice))
	began := map[pinned.Key]uint64{}
	for k := range f.choice {
		keys = append(keys, k)
		began[k] = f.changes[k]
	}
	store, defaults := f.store, f.defaultChoice()
	return func() tea.Msg {
		all := map[pinned.Key]claudesession.Options{}
		for _, k := range keys {
			if o, err := readChoice(store, k, defaults); err == nil {
				all[k] = o
			}
		}
		return sessionReplyMsg{op: "reread", all: all, began: began}
	}
}

// sessionOptionReplied takes the host's answer to a set: the choice is
// kept once claude took it. One line in sessionReplied.
func (a *App) sessionOptionReplied(m sessionReplyMsg) (tea.Cmd, bool) {
	switch {
	case m.op == "set" && m.err == nil:
		return a.keepChoice(m.id, m.key, m.option, m.name), true
	case m.op == "read":
		if m.err != nil {
			a.threadPage.settleOutcome(m.id, "slk could not read the thread's options: "+m.err.Error()+".")
			return nil, true
		}
		f := &a.follows
		f.chrome, f.chromeKnown = m.chrome, true
		a.modelsListed(m.models) // threadpage_sessionmodels_fork.go
		if _, known := f.choice[m.key]; !known {
			if f.choice == nil {
				f.choice = map[pinned.Key]claudesession.Options{}
			}
			f.choice[m.key] = m.opts
			a.followChanged()
		}
		a.threadPage.settleOutcome(m.id, "")
		return nil, true
	case m.op == "keep" && m.err != nil:
		a.keepFailed(m)
		return nil, true
	case m.op == "about":
		// An about that failed leaves what slk knew.
		if f := &a.follows; m.err == nil && (!f.chromeKnown || f.chrome != m.chrome) {
			f.chrome, f.chromeKnown = m.chrome, true
			a.followChanged()
		}
		return nil, true
	case m.op == "reread":
		f, changed := &a.follows, false
		for k, o := range m.all {
			// A choice made here since the read began is newer than it.
			if f.changes[k] != m.began[k] {
				continue
			}
			if was, ok := f.choice[k]; ok && was != o {
				f.choice[k], changed = o, true
			}
		}
		if changed {
			a.followChanged()
		}
		return nil, true
	}
	return nil, false
}

// sessionOptionsPanel fills the composer row of v: the options the
// session runs with, or with none running choice: what his message or
// Continue starts it again with, else the thread's choice for its next
// session; each with its menu, the choice checked. defaultMode is the
// mode a new session starts in with no choice of his.
func sessionOptionsPanel(v gui.SessionPanel, t *claudesession.Transcript, choice claudesession.Options, chrome, chromeKnown bool, models claudesession.ModelList, defaultMode string) gui.SessionPanel {
	// A session that comes back is this session still, not the next one:
	// the row shows what it starts again with. So is one slk has not
	// heard about from the claude host yet, and a stopped one slk can
	// continue (again), which resumes where it ran and with the Chrome
	// setting it ran with: both are set, as while it runs.
	again := v.Stopped != nil && v.Message == gui.SessionMessageResumes
	v.OptionsNext = !v.Running && !v.ComesBack && !v.Connecting && !v.Prestart && !again // before a session nothing says one is next
	v.Choice = choice.String()
	model := "" // the model the row shows, whose level the effort's row follows
	for _, row := range []struct {
		opt       claudesession.Option
		noun, key string
	}{{claudesession.OptionModel, "Model", "m"}, {claudesession.OptionEffort, "Effort", ""}, {claudesession.OptionFast, "Speed", ""}, {claudesession.OptionMode, "Mode", "p"}, {claudesession.OptionWhere, "Where", "W"}, {claudesession.OptionChrome, "Chrome", "b"}} {
		shown := choice.Get(row.opt)
		if v.Running && t.Options.Get(row.opt) != "" {
			shown = t.Options.Get(row.opt)
		}
		if row.opt == claudesession.OptionModel {
			model = shown
		}
		// Bypass permissions, chosen or running, has its warning beside it.
		bypass := row.opt == claudesession.OptionMode && shown == claudesession.ModeBypass
		r := gui.SessionOptionRow{Option: string(row.opt), Noun: row.noun, Key: row.key, Value: claudesession.LabelOf(row.opt, shown), Name: shown, Warn: bypass}
		if row.opt == claudesession.OptionModel {
			r.Value = modelLabel(models, shown, choice.Model) // threadpage_sessionmodels_fork.go
		}
		// The mode's chip is left out of the box while the mode is the one
		// a new session starts in with no choice of his (defaultMode:
		// [claude_code]'s permission_mode, else Claude Code's own). Never
		// Bypass permissions, which is seen wherever it is chosen, also
		// where the config names it; not a name that is no mode slk offers
		// (a mistake in the config, which the chip then shows); and not a
		// mode claude has not confirmed, which the chip says.
		r.AtDefault = row.opt == claudesession.OptionMode && shown == defaultMode && !bypass && claudesession.CheckOption(row.opt, shown) == nil
		if v.Running && t.Unconfirmed[row.opt] {
			r.Value, r.AtDefault = "not confirmed", false
		}
		// The effort is in the model's button and menu, as in T3 Code:
		// the button says it after the model. With none named it says the
		// level the row's model runs at then, once a session said it
		// (level); while slk does not know it, the button names no level.
		level := ""
		if row.opt == claudesession.OptionEffort {
			level = models.EffortOf(model)
			named := shown != claudesession.DefaultOptions.Effort
			r.In, r.Said = string(claudesession.OptionModel), named || level != ""
			switch {
			case r.Value == "not confirmed":
				r.Value, r.Said = "effort not confirmed", true
			case !named && level != "":
				r.Value = claudesession.LabelOf(row.opt, level)
			}
		}
		// Fast mode is in the model's too, under its two lists: offered
		// only for a model Claude Code lists with it, set at start.
		if row.opt == claudesession.OptionFast {
			if r, shows := fastRow(r, v.Running, t, choice, models); shows { // threadpage_sessionfast_fork.go
				v.Options = append(v.Options, r)
			}
			continue
		}
		// Chrome: what claude offers while it runs, set at start; with no
		// extension on this Mac, not available; before the host said, checking.
		if row.opt == claudesession.OptionChrome {
			r, fixed := chromeRow(r, v.Running, t, chrome, chromeKnown)
			if again && !fixed {
				r.Fixed, fixed = true, true
			}
			if fixed {
				v.Options = append(v.Options, r)
				continue
			}
		}
		// Where is set when the session starts: while it runs, the row
		// names the worktree it runs in, and offers no menu.
		if row.opt == claudesession.OptionWhere && (v.Running || v.ComesBack || again) {
			r.Fixed = true
			if t.Worktree != "" {
				r.Value = "Worktree " + t.Worktree
			}
			v.Options = append(v.Options, r)
			continue
		}
		for _, c := range menuChoices(row.opt, models, level) { // threadpage_sessionmodels_fork.go
			isBypass := row.opt == claudesession.OptionMode && c.name == claudesession.ModeBypass
			// A running session is never changed to Bypass permissions: its
			// menu lists it only when that is what runs, and then as chosen
			// (the thread's kept choice never is it).
			if isBypass && v.Running && !bypass {
				continue
			}
			chosen := c.name == choice.Get(row.opt) || (c.also != "" && c.also == choice.Get(row.opt))
			if v.Running && bypass {
				chosen = isBypass
			}
			r.Choices = append(r.Choices, gui.SessionOptionChoice{Name: c.name, Label: c.label, Tag: c.tag, Chosen: chosen, Warn: isBypass})
		}
		v.Options = append(v.Options, r)
	}
	return v
}

func capital(s string) string {
	if s == "" {
		return s
	}
	return strings.ToUpper(s[:1]) + s[1:]
}

// pageReadSessionOptions reads the thread's kept options, off the update
// loop, so its panel shows them before its first session: the page asks
// as the reader shows the panel of a thread with no session. Options
// slk already holds (read before, or chosen since) are not read again.
func (a *App) pageReadSessionOptions(act gui.Action) (tea.Cmd, pageOutcome) {
	k := pinnedKeyOf(act.Target)
	f := &a.follows
	switch {
	case !a.followHost():
		return nil, refused(followNoHost)
	case !a.sessionConfigured():
		return nil, refused(sessionUnset)
	}
	if _, known := f.choice[k]; known {
		return a.askAboutAgain(), pageOutcome{Outcome: gui.Outcome{State: gui.Done}} // threadpage_sessionchrome_fork.go
	}
	// The host says first whether this Mac has Claude in Chrome: the
	// default, with [claude_code] chrome unset, is on where it has.
	id, store, host, cfgChrome := act.ID, f.store, f.host, f.cfg.Defaults.Chrome
	f2 := *f
	return func() tea.Msg {
		ctx, cancel := context.WithTimeout(context.Background(), sessionHostTimeout)
		defer cancel()
		chrome, models, err := host.About(ctx)
		if err != nil {
			return sessionReplyMsg{id: id, key: k, op: "read", err: err}
		}
		f2.chrome, f2.cfg.Defaults.Chrome = chrome, cfgChrome
		opts, err := readChoice(store, k, f2.defaultChoice())
		return sessionReplyMsg{id: id, key: k, op: "read", opts: opts, chrome: chrome, models: models, err: err}
	}, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: id}
}

// askAbout asks the host, as slk connects to it, whether this Mac has
// Claude in Chrome. A read of a thread's options asks too, but the page
// reads only a thread with no session: after a restart of slk a thread's
// options come from its session's record, and without this its row said
// Chrome was not available and a new session there started without it.
// One line in sessionWelcomed.
func (a *App) askAbout() tea.Cmd {
	host := a.follows.host
	if host == nil {
		return nil
	}
	return func() tea.Msg {
		ctx, cancel := context.WithTimeout(context.Background(), sessionHostTimeout)
		defer cancel()
		chrome, _, err := host.About(ctx)
		return sessionReplyMsg{op: "about", chrome: chrome, err: err}
	}
}

// sessionPrestart is the panel of the open pinned thread with no
// session: the box, which his first message starts the session from, in
// the words it has while a session waits for him, and once slk has read
// the thread's options, the row of them. None where slk cannot run a
// session (sessionConfigured), or for a thread with no row in the
// sidebar: one listed there without a pin has it, and its start pins it
// first (threadpage_sessionpin_fork.go).
func (a *App) sessionPrestart(v gui.SessionPanel) gui.SessionPanel {
	k := pinned.Key{Team: v.TeamID, Channel: v.ChannelID, Thread: v.ThreadTS}
	if !a.sessionConfigured() || !a.inSidebar(k) { // unpinnedthreads_fork.go
		return v
	}
	v.Prestart, v.Folder, v.Message, v.Placeholder = true, a.follows.cfg.Folder, gui.SessionMessageStarts, sessionPlaceholder(pinned.StateFollowing)
	v.For = gui.SessionForNew
	if _, read := a.follows.choice[k]; !read {
		v.Loading = true
		return v
	}
	v.OptionsNote = a.follows.fastWentOff[k]
	v = sessionOptionsPanel(v, nil, a.follows.shownChoice(k), a.follows.chrome, a.follows.chromeKnown, a.follows.models, a.follows.defaultChoice().Mode)
	return a.follows.bypassToChoose(k, v) // threadpage_sessionbypass_fork.go
}

// startRefusal is why a start the page sent is refused: slk has not
// read the thread's options, they are not what the row showed when the
// reader pressed Start (args' Shown, the part's data-choice), or the row
// shows Bypass permissions and the reader did not choose it for this
// session (bypassRefusal, threadpage_sessionbypass_fork.go).
func (f *follows) startRefusal(k pinned.Key, args any) string {
	shown := ""
	if a, ok := args.(*gui.SessionStart); ok && a != nil {
		shown = a.Shown
	}
	_, read := f.choice[k]
	switch {
	case !read:
		return "slk has not read this thread's options yet, so nothing was started. Show its Claude Code panel first."
	case shown != f.shownChoice(k).String():
		return startChanged
	}
	return f.bypassRefusal(k)
}

// startOptions is what a start of k pressed now runs with: the options
// its row shows, Chrome off where the host found none (the row said "not
// available").
func (f *follows) startOptions(k pinned.Key) claudesession.Options {
	o := f.shownChoice(k)
	if !f.chrome {
		o.Chrome = "off"
	}
	return o
}

// startChanged refuses a start whose row is not the one the reader's
// press named, and one whose row changed between the press and Slack's
// link: a choice made in that wait is not ignored. One sentence for
// both, and the page says it of a start it refuses itself because the
// row was just drawn again (session.js).
const startChanged = "The thread's options changed as it started, so nothing was started. Look at them, then start again."

// sessionLateChoice keeps the choice a late answer says claude took (the
// set's own reply had said it was not answered). One line in
// claudeEvent.
func (a *App) sessionLateChoice(k pinned.Key, e claudesession.Event) tea.Cmd {
	var cmds []tea.Cmd
	for opt, name := range e.Late {
		if claudesession.CheckOption(claudesession.Option(opt), name) == nil {
			cmds = append(cmds, a.keepChoice("", k, claudesession.Option(opt), name))
		}
	}
	return tea.Batch(cmds...)
}

// chromeRow is the Chrome row: while the session runs, what claude
// offers (on only when its init lists the claude-in-chrome server);
// before the host said whether this Mac has Claude in Chrome (known),
// that slk is checking; with none on this Mac, not available. fixed says
// it has no menu.
func chromeRow(r gui.SessionOptionRow, running bool, t *claudesession.Transcript, available, known bool) (gui.SessionOptionRow, bool) {
	switch {
	case running:
		r.Fixed = true
		switch {
		case t.Options.Chrome != "on":
			r.Value = "Off"
		case !t.Init:
			r.Value = "Asked"
		case t.Chrome == "":
			r.Value = "Asked, not offered"
		case t.Chrome == "connected":
			r.Value = "On"
		default:
			r.Value = "On (" + t.Chrome + ")"
		}
		return r, true
	case !known:
		r.Fixed, r.Value, r.Note = true, "Checking…", "slk is asking the claude host whether this Mac has Claude in Chrome"
		return r, true
	case !available:
		r.Fixed, r.Value, r.Note = true, "Not available on this Mac", "Claude in Chrome's extension is not set up on this Mac"
		return r, true
	}
	return r, false
}
