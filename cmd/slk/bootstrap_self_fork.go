package main

import "github.com/gammons/slk/internal/slack/boot"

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
