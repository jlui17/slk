package main

import (
	"strings"

	"github.com/gammons/slk/internal/ui"
)

// askThreadsPagePeople asks the workspace's resolver for the people a
// page of the Threads view names, who started each thread and who
// replied last, and returns the page as it came. A Threads row can name
// someone slk met in no conversation it showed, and until the resolver
// answers, the row shows that person's id, as a message from an author
// slk has no name for does. The resolver asks Slack only for those it
// has no fresh name for, once each.
func askThreadsPagePeople(r *userResolver, loaded ui.ThreadsListLoadedMsg) ui.ThreadsListLoadedMsg {
	for _, s := range loaded.Summaries {
		for _, id := range []string{s.ParentUserID, s.LastReplyBy} {
			// A bot with no user is named by core.BotAuthorID: its
			// bot_id, then the name it posted under when it gave one.
			if botID, username, posted := strings.Cut(id, "/"); posted || isBareBotID(id) {
				r.RequestBot(botID, username)
			} else {
				r.Request(id)
			}
		}
	}
	return loaded
}
