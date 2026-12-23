package main

import (
	"github.com/gammons/slk/internal/bootstrap"
	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/slack/boot"
)

// nameBootSelf adds the reader's own name to names, the batch
// applyBootUsers puts in wctx.UserNames. The boot answer's users are
// only the authors of the opened conversation's messages, so without
// this the reader has no name until a message of theirs is loaded, and
// a message they send is headed by their user id. The name is picked
// as bootUserDisplayName picks one, so it cannot disagree with the
// reader's entry among those users. A Result with no self (a test's)
// names nobody.
func nameBootSelf(names map[string]string, self boot.Self) {
	if self.ID == "" {
		return
	}
	names[self.ID] = bootUserDisplayName(boot.User{Name: self.Name, Profile: boot.UserProfile{
		DisplayName: self.Profile.DisplayName,
		RealName:    self.Profile.RealName,
	}})
}

// hydrateBootSelf writes the reader's users row when he has none, as
// hydrateFirstSight writes one for each of the boot answer's users, and
// by the same code: he goes through it as the one user of a Result.
//
// A name in wctx.UserNames goes with a row. A named author is not
// looked up again (the socket handler asks CheckFresh, which leaves a
// user with no row alone), and the picture of an author with no row is
// never fetched (backfillAvatar leaves him to that lookup). The reader
// named by nameBootSelf had no row, so no picture was drawn beside a
// message he sent until a restart loaded it among the conversation's
// messages, with him among its users.
//
// The row carries what the boot answer says of him, the address of his
// picture included. With none (he never uploaded one) the first draw of
// a message of his fetches it from users.info, as for anyone else.
func hydrateBootSelf(db *cache.DB, workspaceID string, self boot.Self) {
	if self.ID == "" {
		return
	}
	hydrateFirstSight(db, workspaceID, &bootstrap.Result{Users: []boot.User{{
		ID: self.ID, Name: self.Name, TeamID: self.TeamID, RealName: self.RealName,
		Profile: boot.UserProfile{
			DisplayName:      self.Profile.DisplayName,
			RealName:         self.Profile.RealName,
			ImageOriginal:    self.Profile.ImageOriginal,
			StatusText:       self.Profile.StatusText,
			StatusEmoji:      self.Profile.StatusEmoji,
			StatusExpiration: self.Profile.StatusExpiration,
		},
	}}})
}
