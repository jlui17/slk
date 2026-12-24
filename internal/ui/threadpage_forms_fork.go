package ui

import (
	"cmp"
	"context"
	"slices"
	"strconv"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/appshortcuts"
)

// An app's form on the page. A form the app opens in answer to something
// the page did (a message shortcut, a press on its Home, a press of a
// message's button, a slash command) opens on the page, never in the
// terminal; one the terminal asked for stays in the terminal. Each is
// slk's own form model (appshortcuts.Form), so the page's form draws,
// checks, submits and closes as the terminal's does; the page holds what
// is typed until Submit sends every field as it shows it.

// pageForm is the form open on the page.
type pageForm struct {
	form                 *appshortcuts.Form
	teamID               string
	channelID, messageTS string // where it came from, for "Open in Slack"
	appName              string
}

// pageFormRun is a run the page asked for whose form, if the app opens
// one, echoes token: a message shortcut, or a press on an app's Home.
// id is the page's action awaiting it, "" for none.
type pageFormRun struct {
	token, teamID        string
	channelID, messageTS string
	appName              string
	// name is what a failed run is called: the shortcut's name, as the
	// terminal's toast says it, or the app's.
	name      string
	id        string
	abandoned bool
}

// maxPageFormRuns is how many runs are remembered; the oldest goes
// first, as the terminal's abandoned runs do.
const maxPageFormRuns = 8

// pageFormTokenLag is how long after the page's ask slk's call for it
// may make its client token: the call goes out as soon as the ask's
// command runs. A form whose token was made later was opened by another
// client of the user's, such as the Slack app.
const pageFormTokenLag = 2 * time.Second

// pageFormAsk is a press of a message's button or a slash command the
// page sent at, whose answer may be a form. slk's calls for those make
// their own client token, which the page cannot know, so a form whose
// token was made within the ask's window (or that carries none) is
// taken as its answer (pageFormAsked).
type pageFormAsk struct {
	id                           string // the page's request that asked
	teamID, channelID, messageTS string
	at                           time.Time
}

// pageFormWithin is how long after an ask a form is taken as its answer,
// and how long a run waits for its form, as the terminal's shortcut
// waits (appViewWait).
const pageFormWithin = appViewWait

// formPart feeds the page's form, and holds it and what may open one.
type formPart struct {
	open pageForm
	runs []pageFormRun
	ask  pageFormAsk
	// gen moves with every change to the form, so the feeder renders and
	// a submit drawn before the change is refused.
	gen uint64
	fed uint64 // gen+1 when last fed; 0: not fed
}

func (f *formPart) forget() { f.fed = 0 }

func (f *formPart) feed(a *App) {
	if f.fed == f.gen+1 {
		return
	}
	f.fed = f.gen + 1
	a.threadPage.store.SetForm(f.pageForm(a))
}

// pageForm is the open form as the page draws it.
func (f *formPart) pageForm(a *App) gui.Form {
	if f.open.form == nil {
		return gui.Form{}
	}
	pf, fields := f.open.form.Page()
	out := gui.Form{
		TeamID: f.open.teamID, ViewID: pf.ViewID, Gen: f.gen, AppName: f.open.appName, Title: pf.Title,
		Submit: pf.SubmitText, Close: pf.CloseText, Supported: pf.Supported, Sending: pf.Sending, FooterErr: pageSafeText(pf.FooterErr),
		UserNames: a.threadPanel.UserNames(), ChannelNames: a.threadPanel.ChannelNames(), UserGroups: a.userGroups, EmojiCustoms: a.emojiCustoms,
	}
	text := func(t appshortcuts.Text) gui.FormText { return gui.FormText{Mrkdwn: t.Type == "mrkdwn", Text: t.Text} }
	for _, b := range pf.Blocks {
		gb := gui.FormBlock{Type: b.Type, Field: b.Field}
		if b.Text != nil {
			t := text(*b.Text)
			gb.Text = &t
		}
		for _, t := range b.Fields {
			gb.Fields = append(gb.Fields, text(t))
		}
		for _, t := range b.Context {
			gb.Context = append(gb.Context, text(t))
		}
		out.Blocks = append(out.Blocks, gb)
	}
	for _, fl := range fields {
		gf := gui.FormField{
			Block: fl.BlockID, Action: fl.ActionID, Kind: fl.Kind, Label: fl.Label, Placeholder: fl.Placeholder,
			Optional: fl.Optional, Multiline: fl.Multiline, Value: fl.Value, Err: fl.Err,
		}
		for _, o := range fl.Options {
			gf.Options = append(gf.Options, gui.FormOption{Text: o.Text.Text, Value: o.Value})
		}
		out.Fields = append(out.Fields, gf)
	}
	return out
}

// pageForms is the form part's state, nil before the page started.
func (a *App) pageForms() *formPart {
	return partOf[*formPart](&a.threadPage)
}

// notePageFormRun remembers a run the page asked for, by the client
// token its form will echo.
func (f *formPart) notePageFormRun(r pageFormRun) {
	f.runs = append(f.runs, r)
	f.runs = slices.Delete(f.runs, 0, max(len(f.runs)-maxPageFormRuns, 0))
}

// notePageFormAsk remembers a press or a slash command the page sent, so
// a form that answers it opens on the page.
func (a *App) notePageFormAsk(id, teamID, channelID, messageTS string) {
	if f := a.pageForms(); f != nil {
		f.ask = pageFormAsk{id: id, teamID: teamID, channelID: channelID, messageTS: messageTS, at: a.now()}
	}
}

// pageFormView takes a view_opened or view_updated that is the page's:
// the app's update of the page's form, or the form a run the page asked
// for opens. A form for a run the page gave up on is closed in Slack, as
// the terminal closes one for its abandoned runs. Every other view is
// the terminal's (applyAppView).
func (a *App) pageFormView(m AppViewMsg) (tea.Cmd, bool) {
	f := a.pageForms()
	if f == nil {
		return nil, false
	}
	v, err := appshortcuts.ParseView(m.View)
	if m.Updated {
		if err != nil || f.open.form == nil || m.TeamID != f.open.teamID || v.ID != f.open.form.ViewID() {
			return nil, false
		}
		// Form.Update keeps what slk holds in each field the update keeps;
		// the page keeps what is typed there by the same rule. The view
		// the form shows, sent again, is the same form: no new draw, and
		// slk's place, which the form is part of, stays where it is.
		nf := f.open.form.Update(v)
		if nf == f.open.form {
			return nil, true
		}
		f.open.form = nf
		f.gen++
		return nil, true
	}
	i := slices.IndexFunc(f.runs, func(r pageFormRun) bool { return r.token == m.ClientToken && r.teamID == m.TeamID })
	if i < 0 || m.ClientToken == "" {
		return nil, false
	}
	r := f.runs[i]
	f.runs = slices.Delete(f.runs, i, i+1)
	if err != nil {
		a.threadPage.settleOutcome(pageFormRunKey(r.token), "Could not read the form from "+r.appName+".")
		return nil, true
	}
	if r.abandoned {
		return a.closeAppViewCmd(m.TeamID, v.ID, v.RootViewID), true
	}
	a.threadPage.settleOutcome(pageFormRunKey(r.token), "")
	a.threadPage.tiedTo = r.id // the commit that opens it is the run's (threadpage_commit_fork.go)
	return a.openPageForm(m.TeamID, r.channelID, r.messageTS, r.appName, v), true
}

// pageFormAsked takes a form no one claimed by its token (applyAppView
// was about to say slk cannot show it) as the answer to the page's last
// press or slash command, when it arrives within pageFormWithin and its
// token was made as the ask was sent (pageFormTokenLag), or it carries
// none while slk still waits on the ask (its outcome Pending): the time
// alone ties nothing. The form settles the ask: it is its last move.
func (a *App) pageFormAsked(m AppViewMsg) (tea.Cmd, bool) {
	f := a.pageForms()
	if f == nil || f.ask.teamID == "" || m.Updated || m.TeamID != f.ask.teamID {
		return nil, false
	}
	at, now := f.ask.at, a.now()
	if now.Sub(at) > pageFormWithin {
		return nil, false
	}
	if m.ClientToken == "" && !a.threadPage.requestPending(f.ask.id) {
		return nil, false
	}
	if m.ClientToken != "" {
		ms, err := strconv.ParseInt(strings.TrimPrefix(m.ClientToken, "web-"), 10, 64)
		made := time.UnixMilli(ms)
		if err != nil || !strings.HasPrefix(m.ClientToken, "web-") || made.Before(at.Add(-time.Second)) || made.After(at.Add(pageFormTokenLag)) {
			return nil, false
		}
	}
	v, err := appshortcuts.ParseView(m.View)
	if err != nil {
		return nil, false
	}
	ask := f.ask
	f.ask = pageFormAsk{}
	a.threadPage.tiedTo = ask.id // the commit that opens it is the ask's (threadpage_commit_fork.go)
	a.threadPage.settleRequest(ask.id)
	// slk's view carries no app name: the page names the form by its
	// title alone.
	return a.openPageForm(m.TeamID, ask.channelID, ask.messageTS, "", v), true
}

// pageFormHomeClick opens on the page the form an app opened in answer
// to a press on its Home that came from the page (openHomeModal).
func (a *App) pageFormHomeClick(m AppViewMsg, c homeClick, v appshortcuts.View) tea.Cmd {
	// The commit that opens it is the press's (threadpage_commit_fork.go),
	// and the press settles in it, its last move.
	a.threadPage.tiedTo = c.pageID
	a.threadPage.settleRequest(c.pageID)
	return a.openPageForm(m.TeamID, c.channelID, "", c.appName, v)
}

// openPageForm shows v on the page. A form already open there gives way
// and is closed in Slack, as a second view replaces the first in the
// terminal's form.
func (a *App) openPageForm(teamID, channelID, messageTS, appName string, v appshortcuts.View) tea.Cmd {
	f := a.pageForms()
	var closeOld tea.Cmd
	if old := f.open; old.form != nil && old.form.ViewID() != v.ID && old.form.ViewID() != v.RootViewID {
		closeOld = a.closeAppViewCmd(old.teamID, old.form.ViewID(), old.form.RootViewID())
	}
	f.open = pageForm{form: appshortcuts.NewForm(v), teamID: teamID, channelID: channelID, messageTS: messageTS, appName: appName}
	f.gen++
	return closeOld
}

// pageOpenForm is the page's form an action names, or why slk will not
// act on it: the form must still be the one open on the page.
func (a *App) pageOpenForm(team, view string) (*pageForm, string) {
	f := a.pageForms()
	switch {
	case f == nil || f.open.form == nil:
		return nil, "That form is no longer open, so nothing was sent."
	case team != f.open.teamID || view != f.open.form.ViewID():
		return nil, "The app replaced that form, so nothing was sent. Look at the form again."
	}
	return &f.open, ""
}

// pageFormSubmit is the form's Submit: the page's values go into slk's
// form for it, the terminal form's checks run (ctrl+s), and slk submits
// what the form holds, as the terminal's form submits (submitAppForm).
// The page must have drawn the form as slk holds it (Gen): an update
// from the app since is refused, so a submit never sends values for
// fields the page did not show.
func (a *App) pageFormSubmit(act gui.Action) (tea.Cmd, pageOutcome) {
	sub := act.Args.(*gui.FormSubmit)
	open, why := a.pageOpenForm(act.TeamID, sub.View)
	if why != "" {
		return nil, refused(why)
	}
	parts, f := a.pageForms(), open.form
	switch {
	case sub.Gen != parts.gen:
		return nil, refused("The form changed since the page drew it, so nothing was sent. Look at it again, then submit.")
	case f.Sending():
		return nil, refused("The form is being sent. Wait for the app's answer.")
	case f.SubmitText() == "":
		return nil, refused("This form has no Submit, so nothing was sent.")
	}
	values := make([]appshortcuts.PageValue, len(sub.Values))
	for i, v := range sub.Values {
		values[i] = appshortcuts.PageValue{BlockID: v.Block, ActionID: v.Action, Value: v.Value}
	}
	if err := f.SetPageValues(values); err != nil {
		return nil, refused("The page's form did not match slk's (" + err.Error() + "), so nothing was sent.")
	}
	parts.gen++
	if !f.Validate() {
		return nil, refused("Some fields need a look. Nothing was sent.")
	}
	key := pageFormSubmitKey(act.ID)
	return a.pageFormSubmitCmd(open, key), pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: key}
}

// pageFormSubmitCmd is submitAppForm for the page's form: the same
// views.submit with the form's state, under a fresh client token.
func (a *App) pageFormSubmitCmd(open *pageForm, key string) tea.Cmd {
	open.form.SetSending()
	svc, teamID, viewID, token, state := a.appShortcuts.svc, open.teamID, open.form.ViewID(), a.clientToken(), open.form.State()
	return func() tea.Msg {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		res, err := svc.Submit(ctx, teamID, viewID, token, state)
		return pageFormSubmittedMsg{key: key, viewID: viewID, result: res, err: err}
	}
}

func pageFormSubmitKey(id string) string { return "form-submit " + id }
func pageFormRunKey(token string) string { return "form-run " + token }

// pageFormSubmittedMsg is Slack's answer to the page's submit.
type pageFormSubmittedMsg struct {
	key, viewID string
	result      appshortcuts.SubmitResult
	err         error
}

// settleForm ends a submit as the terminal's form does
// (appShortcutSubmittedMsg): the form closes when Slack took it, and
// shows the app's errors under its fields, or Slack's under the form,
// when it did not. It also ends a run that waited past its time.
func (p *threadPage) settleForm(msg tea.Msg) {
	f := partOf[*formPart](p)
	switch m := msg.(type) {
	case pageFormSubmittedMsg:
		open := f.open.form
		if open == nil || open.ViewID() != m.viewID {
			p.settleOutcome(m.key, "")
			return
		}
		switch {
		case m.err != nil:
			open.SetSubmitError(m.err.Error(), nil)
			p.settleOutcome(m.key, "Slack did not take the form ("+slackSaid(m.err)+").")
		case len(m.result.FieldErrors) > 0:
			// The app's words, where the form shows them: under the
			// fields it names, or under the form for a field it lacks.
			where := "under the form"
			if open.SetSubmitError(m.result.Error, m.result.FieldErrors) {
				where = "under its fields"
			}
			p.settleOutcome(m.key, "The app did not take the form. Look "+where+".")
		case m.result.Error != "":
			// Slack's refusal, with no field named: its code, as an
			// error's, which the form shows under itself too.
			open.SetSubmitError(m.result.Error, nil)
			p.settleOutcome(m.key, "Slack did not take the form ("+m.result.Error+").")
		default:
			f.open = pageForm{}
			p.settleOutcome(m.key, "")
		}
		f.gen++
	case pageFormRunFailedMsg:
		if i := slices.IndexFunc(f.runs, func(r pageFormRun) bool { return r.token == m.token }); i >= 0 {
			f.runs[i].abandoned = true
			name := cmp.Or(f.runs[i].name, f.runs[i].appName)
			p.settleOutcome(pageFormRunKey(m.token), sentence(name+" failed: "+m.err.Error()))
		}
	case pageFormRunTimeoutMsg:
		if i := slices.IndexFunc(f.runs, func(r pageFormRun) bool { return r.token == m.token && !r.abandoned }); i >= 0 {
			f.runs[i].abandoned = true
			p.settleOutcome(pageFormRunKey(m.token), f.runs[i].appName+" did not open a form.")
		}
	}
}

// pageFormRunFailedMsg and pageFormRunTimeoutMsg end a run the page
// asked for, as appShortcutRunFailedMsg and appShortcutTimeoutMsg end
// the terminal's.
type pageFormRunFailedMsg struct {
	token string
	err   error
}

type pageFormRunTimeoutMsg struct{ token string }

// pageFormClose is the form's Cancel: the form closes on the page and in
// Slack, as Esc closes the terminal's (dismissAppShortcuts). A form
// being sent waits for Slack's answer, as the terminal's does.
func (a *App) pageFormClose(act gui.Action) (tea.Cmd, pageOutcome) {
	open, why := a.pageOpenForm(act.TeamID, act.Args.(*gui.FormClose).View)
	if why != "" {
		return nil, refused(why)
	}
	if open.form.Sending() {
		return nil, refused("The form is being sent. Wait for the app's answer.")
	}
	cmd := a.closeAppViewCmd(open.teamID, open.form.ViewID(), open.form.RootViewID())
	f := a.pageForms()
	f.open = pageForm{}
	f.gen++
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageFormOpenInSlack is o on a form slk cannot draw: the form closes,
// in Slack too, and the message it came from opens in the browser (for a
// form from an app's Home or a command, the conversation).
func (a *App) pageFormOpenInSlack(act gui.Action) (tea.Cmd, pageOutcome) {
	open, why := a.pageOpenForm(act.TeamID, act.Args.(*gui.FormClose).View)
	if why != "" {
		return nil, refused(why)
	}
	if pf, _ := open.form.Page(); pf.Supported {
		return nil, refused("slk can show this form, so it stays here.")
	}
	where := a.openMessageInBrowser(open.channelID, open.messageTS)
	if open.messageTS == "" {
		where = a.openURLCmd("https://app.slack.com/client/" + open.teamID + "/" + open.channelID)
	}
	cmd := tea.Batch(a.closeAppViewCmd(open.teamID, open.form.ViewID(), open.form.RootViewID()), where)
	f := a.pageForms()
	f.open = pageForm{}
	f.gen++
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}
