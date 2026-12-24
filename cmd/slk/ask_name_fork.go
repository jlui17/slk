package main

import "strings"

// askNameIn is CallsIn.AskName: the author is asked for in teamID's
// workspace, and not at all once that workspace is gone.
func askNameIn(router *workspaceRouter) func(teamID, authorID string) {
	return func(teamID, authorID string) {
		if wctx := router.ByID(teamID); wctx != nil {
			askName(wctx.UserResolver, authorID)
		}
	}
}

// askName asks r for the author of messages authorID, as a fetched
// message asks for its author (messageAuthor): a person by users.info,
// a bot (core.BotAuthorID, or a bare bot_id) by bots.info. The answer
// reaches the UI as a ui.UserResolvedMsg. An author r has a fresh name
// for, or is already asking for, costs nothing.
func askName(r *userResolver, authorID string) {
	if botID, username, posted := strings.Cut(authorID, "/"); posted || isBareBotID(authorID) {
		r.RequestBot(botID, username)
		return
	}
	r.Request(authorID)
}
