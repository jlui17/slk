package ui

import (
	"slices"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/slack/mrkdwn"
	"github.com/gammons/slk/internal/ui/messages"
)

// Pinned threads' user lookups. The store's UserInfo reads slk's cache,
// so it runs in a tea.Cmd, never in Update: a thread read from the cache
// or Slack waits for the users it names before slk takes it, and a user
// met in a live event is looked up with the next Cmd pinned threads
// answer with. Until then that user reads as unknown: a person, by id.

// pinnedUser is what the store's user lookup said of one user.
type pinnedUser struct {
	name      string
	isBot, ok bool
}

// pinnedUserInfo is the user lookup pinned threads use, from the users
// already looked up: unlike the tracked agent thread's, it is there
// whether or not slk runs in herdr. A user not looked up yet reads as
// unknown, and is looked up with the next Cmd (pinnedWantedUsers).
func (a *App) pinnedUserInfo(userID string) (string, bool, bool) {
	p := &a.pinnedThreads
	if p.svc == nil || userID == "" {
		return "", false, false
	}
	u, ok := p.users[userID]
	if !ok {
		if p.wantUsers == nil {
			p.wantUsers = map[string]struct{}{}
		}
		p.wantUsers[userID] = struct{}{}
		return "", false, false
	}
	return u.name, u.isBot, u.ok
}

// pinnedUsersMsg is users looked up off the update loop, and the message
// that waited for them (then, nil when none), which slk takes now.
type pinnedUsersMsg struct {
	users map[string]pinnedUser
	then  tea.Msg
}

// lookupPinnedUsers looks ids up off the update loop.
func (a *App) lookupPinnedUsers(ids []string, then tea.Msg) tea.Cmd {
	svc := a.pinnedThreads.svc
	return func() tea.Msg {
		users := make(map[string]pinnedUser, len(ids))
		for _, id := range ids {
			name, isBot, ok := svc.UserInfo(id)
			users[id] = pinnedUser{name: name, isBot: isBot, ok: ok}
		}
		return pinnedUsersMsg{users: users, then: then}
	}
}

// pinnedWantedUsers looks up the users pinned threads met since the last
// lookup; nil when there are none.
func (a *App) pinnedWantedUsers() tea.Cmd {
	p := &a.pinnedThreads
	if p.svc == nil || len(p.wantUsers) == 0 {
		return nil
	}
	ids := make([]string, 0, len(p.wantUsers))
	for id := range p.wantUsers {
		if _, known := p.users[id]; !known {
			ids = append(ids, id)
		}
	}
	p.wantUsers = nil
	if len(ids) == 0 {
		return nil
	}
	slices.Sort(ids)
	return a.lookupPinnedUsers(ids, nil)
}

// pinnedUnknownUsers is every user threads name (authors, mentions,
// reactions) that has not been looked up yet, in order.
func (a *App) pinnedUnknownUsers(threads ...CachedThread) []string {
	p := &a.pinnedThreads
	seen := map[string]bool{}
	var ids []string
	add := func(id string) {
		if _, known := p.users[id]; id != "" && !known && !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	for _, th := range threads {
		for _, m := range append([]messages.MessageItem{th.Root}, th.Replies...) {
			add(m.UserID)
			for _, id := range mrkdwn.MentionedUserIDs(m.Text) {
				add(id)
			}
			for _, r := range m.Reactions {
				for _, id := range r.UserIDs {
					add(id)
				}
			}
		}
	}
	return ids
}

// waitForPinnedUsers is the Cmd that looks up the users threads name and
// then hands slk msg again, or nil when every one is known.
func (a *App) waitForPinnedUsers(msg tea.Msg, threads ...CachedThread) tea.Cmd {
	if ids := a.pinnedUnknownUsers(threads...); len(ids) > 0 {
		return a.lookupPinnedUsers(ids, msg)
	}
	return nil
}

// pinnedUsersLooked keeps what a lookup said. A message that waited for
// it is taken now; else what slk read with those users unknown is put
// right where it can be: a newest message read as a person's whose
// author is a bot, and a mention named by its author's id.
func (a *App) pinnedUsersLooked(m pinnedUsersMsg) tea.Cmd {
	p := &a.pinnedThreads
	if p.users == nil {
		p.users = map[string]pinnedUser{}
	}
	for id, u := range m.users {
		p.users[id] = u
	}
	if m.then != nil {
		cmd, _ := reducePinnedMsg(a, m.then)
		return cmd
	}
	if !a.pinnedActive() {
		return nil
	}
	for id, u := range m.users {
		if !u.ok {
			continue
		}
		for _, e := range p.entries {
			for _, r := range e.replies {
				if r.mention != nil && r.mention.Name == id && u.name != "" {
					r.mention.Name = u.name
					p.changed()
				}
			}
		}
		if u.isBot {
			a.notePinnedUserResolved(p.team, id, true)
		}
	}
	return nil
}
