package main

import (
	"sync"
	"testing"

	"github.com/gammons/slk/internal/bootstrap"
	"github.com/gammons/slk/internal/slack/boot"
	"github.com/gammons/slk/internal/usernames"
)

// The reader's own name is known from the moment the workspace
// connects, whether or not a message of theirs is among those loaded:
// the header of a message they send shows it at once, not their user
// id. The users of the boot answer are only the authors of the opened
// conversation's messages; the reader is its `self`.
func TestApplyBootUsers_NamesTheReader(t *testing.T) {
	for _, tc := range []struct {
		name string
		self boot.Self
		want string
	}{
		{"display name", boot.Self{ID: "USELF", Name: "robin", Profile: boot.SelfProfile{DisplayName: "Robin", RealName: "Robin Vale"}}, "Robin"},
		{"real name when no display name is set", boot.Self{ID: "USELF", Name: "robin", Profile: boot.SelfProfile{RealName: "Robin Vale"}}, "Robin Vale"},
		{"handle when the profile names nobody", boot.Self{ID: "USELF", Name: "robin"}, "robin"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			wctx := &WorkspaceContext{
				UserNames:         usernames.NewStore(),
				UserNamesByHandle: map[string]string{},
				AvatarURLs:        &sync.Map{},
			}
			// Nobody the reader wrote is loaded: the only author is someone else.
			applyBootUsers(wctx, &bootstrap.Result{
				Self:  tc.self,
				Users: []boot.User{{ID: "U1", Name: "pat", Profile: boot.UserProfile{DisplayName: "Pat"}}},
			})
			if got, ok := wctx.UserNames.Get("USELF"); !ok || got != tc.want {
				t.Errorf("the reader's name in UserNames = %q (known %v), want %q", got, ok, tc.want)
			}
		})
	}
}
