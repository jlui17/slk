package ui

import (
	"context"
	"slices"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/slackurl"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/newmessagepicker"
	"github.com/gammons/slk/internal/ui/peerstatus"
	"github.com/gammons/slk/internal/ui/userprofile"
)

// People on the page: a person's card (K, or a click on a person's
// mention or an author's name), the New message picker (slk's Ctrl+N),
// and the direct message either opens. Each runs slk's own code for it:
// the card is K's dialog (userprofile) held for the page, the picker's
// order is the Ctrl+N picker's, and the open is openConversation with an
// answer that keeps slk's mode and focus (pageConversationOpened).

// pageProfile shows the card of the author of the message the page
// names, as K does for the selected message (openUserProfile), or of a
// person that message mentions, as a click on the mention does. A person
// the message neither wrote nor mentions is refused: a page shows the
// card of someone it shows. Nothing in the terminal changes.
func (a *App) pageProfile(act gui.Action) (tea.Cmd, pageOutcome) {
	user := act.Args.(*gui.ProfileOf).User
	msg, ok := a.pageMessage(act.Target)
	if !ok {
		return nil, refused("That message is no longer in the " + pageWhere(act.Target) + ".")
	}
	if user == "" {
		user = msg.UserID
		// A huddle announcement is stored under Slackbot; K shows
		// whoever started the huddle.
		if starter := messages.HuddleStarter(msg); starter != "" && msg.Subtype == core.SubtypeHuddleThread {
			user = starter
		}
		if !hasProfile(user) {
			return nil, refused(sentence(noProfileToast))
		}
	} else if !hasProfile(user) || (user != msg.UserID && !gui.MentionedPerson(msg, user)) {
		return nil, refused("That message does not mention that person, so slk shows no profile.")
	}
	return a.openPageProfile(act.ID, user), pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// openPageProfile is openUserProfileFor for the page's own card: seeded
// from slk's cached identity, showing the last fetch at once, and
// refreshed from Slack behind it, under the same 10 s.
func (a *App) openPageProfile(id, userID string) tea.Cmd {
	part := partOf[*profilePart](&a.threadPage)
	teamID := a.activeTeamID
	displayName, _ := a.userNames.Get(userID)
	card := userprofile.New()
	card.Open(userprofile.Seed{TeamID: teamID, UserID: userID, DisplayName: displayName, IsExternal: a.externalUsers[userID]})
	svc := a.profileSvc
	if cached, ok := svc.Cached(teamID, userID); ok {
		card.SetProfile(teamID, userID, cached)
	}
	part.card, part.id = card, id
	part.gen++
	return func() tea.Msg {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		profile, err := svc.Profile(ctx, teamID, userID)
		return pageProfileLoadedMsg{id: id, loaded: UserProfileLoadedMsg{TeamID: teamID, UserID: userID, Profile: profile, Err: err}}
	}
}

// pageProfileLoadedMsg is the fetch of the page's card id.
type pageProfileLoadedMsg struct {
	id     string
	loaded UserProfileLoadedMsg
}

// reducePageProfile fills the page's card as reduceUserProfile fills
// K's, when the card still shows the profile fetched.
func (a *App) reducePageProfile(m pageProfileLoadedMsg) tea.Cmd {
	part := partOf[*profilePart](&a.threadPage)
	if part == nil || part.card == nil || part.id != m.id {
		return nil
	}
	l := m.loaded
	if l.Err != nil {
		part.card.SetError(l.TeamID, l.UserID, l.Err)
	} else {
		part.card.SetProfile(l.TeamID, l.UserID, l.Profile)
	}
	part.gen++
	return nil
}

// pageCopyProfile copies the email or the huddle link of the person the
// page's card shows, as e and c copy them from K's card
// (copyProfileEmail, copyProfileHuddle): through slk's copy, with the
// terminal's toast. Pending until slk ran the copy, so the page says
// "Copied" only then. The email goes nowhere else.
func (a *App) pageCopyProfile(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.CopyProfile)
	card := partOf[*profilePart](&a.threadPage).card
	if card == nil {
		return nil, refused("slk no longer has that card. Open it again.")
	}
	if team, user := card.Target(); team != act.TeamID || user != args.User {
		return nil, refused("slk no longer has that card. Open it again.")
	}
	var write tea.Cmd
	var copied string
	switch args.What {
	case gui.CopyEmail:
		email := card.Email()
		if email == "" {
			return nil, refused("slk has no email for this person.")
		}
		write = tea.Batch(a.clipboardWrite(email), toastWithClear(a, "Copied email", 2*time.Second))
	case gui.CopyHuddle:
		if !card.HuddleLinkOffered() {
			return nil, refused("This person is not in a huddle slk has a link for.")
		}
		write = tea.Batch(a.clipboardWrite(card.HuddleURL()), toastWithClear(a, "Copied huddle link", 2*time.Second))
		copied = card.HuddleURL() // the page copies it; the email the page takes from the card
	default:
		return nil, refused("slk does not copy that.")
	}
	key := copiedKey(act.ID)
	return tea.Sequence(write, func() tea.Msg { return pageCopiedMsg{key: key} }),
		pageOutcome{Outcome: gui.Outcome{State: gui.Pending, Copied: copied}, awaits: key}
}

// profileFed is what the profile part last fed: the card's version, and
// the live state the card reads at each feed, as K's dialog reads it at
// each frame (userProfileLive).
type profileFed struct {
	gen      uint64 // plus one; 0: none
	presence string
	status   peerstatus.Status
	minute   int64 // the local time's
}

// profilePart feeds the page's card: K's dialog, held for the page.
type profilePart struct {
	card *userprofile.Model
	id   string // the profile action it answers
	gen  uint64 // moves with card and id
	fed  profileFed
}

func (p *profilePart) forget() { p.fed = profileFed{} }

func (p *profilePart) feed(a *App) {
	if p.card != nil {
		if team, _ := p.card.Target(); team != a.activeTeamID {
			p.card, p.id = nil, "" // the card's workspace is no longer slk's: it closes
			p.gen++
		}
	}
	fed := profileFed{gen: p.gen + 1}
	var live userprofile.Live
	if p.card != nil {
		_, user := p.card.Target()
		live.Presence, _ = a.sidebar.PresenceByUser(user)
		live.Status, live.Now = a.presence.peers[user], a.now()
		fed.presence, fed.status, fed.minute = live.Presence, live.Status, live.Now.Unix()/60
	}
	if fed == p.fed {
		return
	}
	p.fed = fed
	if p.card == nil {
		a.threadPage.store.SetProfileCard(gui.Card{})
		return
	}
	team, user := p.card.Target()
	rows := p.card.Page(live)
	a.threadPage.store.SetProfileCard(gui.Card{
		ID: p.id, TeamID: team, UserID: user, Name: a.userNameFor(user),
		Heading: rows.Name, Presence: rows.Presence, Line2: rows.Line2, Title: rows.Title,
		Huddle: rows.Huddle, Status: rows.Status, DND: rows.DND, HuddleLink: rows.HuddleLink,
		LocalTime: rows.LocalTime, Email: rows.Email, Phone: rows.Phone,
		Loading: rows.Loading, Failed: pageSafeText(rows.Failed),
		SlackURL: slackurl.ProfileURL(a.activeWorkspaceDomain(), user),
	})
}

// pagePeopleList has the people part feed the New message picker's list:
// the page asks each time its picker opens, as Ctrl+N seeds slk's picker
// each time.
func (a *App) pagePeopleList(gui.Action) (tea.Cmd, pageOutcome) {
	partOf[*peoplePart](&a.threadPage).asked++
	return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// peopleFed is what the people part last fed.
type peopleFed struct {
	asked uint64 // the page's people-list actions
	team  string
}

// peoplePart feeds what the page's New message picker ranks, once a page
// has asked: nothing is read or copied before the picker first opens.
type peoplePart struct {
	asked uint64
	fed   peopleFed
}

// forget keeps asked, as the jump part does: a page that joins an emptied
// store after one asked is fed the list at once.
func (p *peoplePart) forget() { p.fed = peopleFed{} }

func (p *peoplePart) feed(a *App) {
	if p.asked == 0 {
		return
	}
	fed := peopleFed{asked: p.asked, team: a.activeTeamID}
	if fed == p.fed {
		return
	}
	p.fed = fed
	// The users Ctrl+N's picker holds, as it seeds them on each open. An
	// open picker in the terminal keeps the ones it was seeded with.
	if !a.newMessagePicker.IsVisible() {
		a.seedNewMessagePicker()
	}
	users, self := slices.Clone(a.newMessagePicker.Users()), a.currentUserID
	presence := make(map[string]string, len(users))
	for _, u := range users {
		if pr := a.sidebar.PresenceOf(u.ID); pr != "" {
			presence[u.ID] = pr
		}
	}
	a.threadPage.store.SetPeople(gui.People{TeamID: fed.team, Find: func(query string) []gui.Person {
		ranked := newmessagepicker.Rank(users, self, query)
		out := make([]gui.Person, len(ranked))
		for i, u := range ranked {
			out[i] = gui.Person{ID: u.ID, Name: u.DisplayName, Handle: u.Username, External: u.IsExternal, Presence: presence[u.ID]}
		}
		return out
	}})
}

// pageOpenDirectMessage is Enter in slk's Ctrl+N picker for the people
// the page names (openConversation), or m on slk's card for one: Slack
// opens the direct message or the group message, or finds it, and slk
// switches to it keeping its mode and focus (pageConversationOpened).
// Pending until slk has switched.
//
// The page names each person by slk's own name for them, and slk refuses
// when one is not that name now. It is refused while slk is busy in the
// terminal (the switch would carry its writing or its prompt to the
// other conversation), and while slk is still opening another
// conversation, which this open would cancel.
func (a *App) pageOpenDirectMessage(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.OpenDirectMessage)
	if why := a.refuseDirectMessage(args.Users, args.Names); why != "" {
		return nil, refused(why)
	}
	if why := a.pageTerminalBusy(true); why != "" {
		return nil, refused(why)
	}
	if a.openingConversation() {
		return nil, refused("slk is still opening another conversation. Try again in a moment.")
	}
	awaits := openedKey(act.ID)
	return pageCommandSteps(awaits, a.openConversation(slices.Clone(args.Users), msgPrefill{})),
		pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: awaits}
}

// openedKey is what an open-direct-message awaits.
func openedKey(id string) string { return "open " + id }

// refuseDirectMessage says why slk will not open a conversation with
// users, whom the page named by names, or "": each must be someone slk
// has a name for (userNameFor would give an unknown one's id, which a
// request could name too), named by that name.
func (a *App) refuseDirectMessage(users, names []string) string {
	switch {
	case len(users) == 0:
		return "Choose someone to message."
	case len(users) > newmessagepicker.MaxRecipients:
		return "A group message holds 8 people besides you at most."
	case len(names) != len(users):
		return "The page did not name everyone, so nothing was opened."
	}
	for i, id := range users {
		switch name, known := a.userNames.Get(id); {
		case id == "" || slices.Index(users, id) != i:
			return "Each person can be chosen once, so nothing was opened."
		case !known || name == "":
			return "slk does not know that person, so nothing was opened."
		case len(users) > 1 && id == a.currentUserID:
			return "You are in every group message already, so nothing was opened."
		case name != names[i]:
			return "slk calls that person " + name + ", not " + names[i] + ", so nothing was opened. Check who you chose."
		}
	}
	return ""
}

// pageConversationOpened is NewMessageOpenedMsg's arm in
// reduceNewMessagePicker for an open the page asked for (a picker's, a
// card's, or /msg from a page's box): the same steps, but slk's mode and
// focus stay as they were, where the terminal's arm enters INSERT mode in
// the conversation's box. The switch keeps focus too (pageCommandSteps),
// and the page's outcome is done once slk has switched
// (reducePageCommand). TestPageOpenDirectMessageMatchesTheTerminal holds
// the two arms together.
//
// The busy rule holds when the open lands, too: with the terminal busy,
// slk adds the conversation to its list and does not switch, and a /msg's
// text goes back to the box it was typed in.
func (a *App) pageConversationOpened(m NewMessageOpenedMsg, awaits string) tea.Cmd {
	p := &a.threadPage
	if !newMessageResultIsCurrent(a, m.RequestID) {
		p.settleOutcome(awaits, "slk was asked to open another conversation meanwhile, so it did not switch to this one.")
		return nil
	}
	a.newMessagePicker.Close()
	a.newMessageInFlightID = 0
	a.newMessageCancelled = false
	channelType := "dm"
	if len(m.UserIDs) > 1 {
		channelType = "group_dm"
	}
	if !m.AlreadyOpen {
		a.hydrateNewConversation(m.ChannelID, channelType, m.UserIDs)
	}
	if a.pageTerminalBusy(true) != "" {
		a.sidebar.KeepUntilVisited(m.ChannelID) // a new one has no read state, and the list hides it
		a.abandonMsgPrefill()
		p.settleSaying(awaits, "Opened the conversation with "+a.deriveConversationName(channelType, m.UserIDs)+
			". slk did not switch to it because you are busy in the terminal.")
		return nil
	}
	prefill := a.newMessagePrefill.text
	a.newMessagePrefill = msgPrefill{}
	var keptDraft tea.Cmd
	if prefill != "" && !a.compose.OfferDraft(a.activeTeamID, m.ChannelID, "", prefill) {
		keptDraft = func() tea.Msg {
			return ToastMsg{Text: "Kept your existing draft there; the /msg text was not added"}
		}
	}
	channelID := m.ChannelID
	emitSelected := func() tea.Msg {
		return ChannelSelectedMsg{ID: channelID, Type: channelType}
	}
	return tea.Batch(emitSelected, keptDraft)
}

// pageConversationFailed is NewMessageFailedMsg's arm for an open the
// page asked for: the terminal's own (the /msg text back in its box, the
// toast), and the page told Slack's reason.
func (a *App) pageConversationFailed(m NewMessageFailedMsg, awaits string) tea.Cmd {
	why := "slk was asked to open another conversation meanwhile, so it did not open this one."
	if newMessageResultIsCurrent(a, m.RequestID) {
		why = "Slack did not open the conversation."
		if m.Err != nil {
			why = "Slack did not open the conversation (" + strings.TrimSpace(slackSaid(m.Err)) + ")."
		}
	}
	cmd, _ := reduceNewMessagePicker(a, m)
	a.threadPage.settleOutcome(awaits, why)
	return cmd
}
