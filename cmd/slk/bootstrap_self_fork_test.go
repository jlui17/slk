package main

import (
	"fmt"
	"sync"
	"testing"
	"time"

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

// The reader sends a message in a conversation that holds none of his
// own, so he is not among the boot answer's users. His picture is drawn
// beside it in the running slk, as a freshly started one draws it: the
// first draw of the message asks for the picture (lazyAvatar), and it
// arrives, from the address the boot answer gave or, for a reader who
// never uploaded one, from users.info.
func TestBootSelf_TheReadersPictureIsDrawnBesideAMessageHeSends(t *testing.T) {
	img := avatarPNGServer(t)
	for _, tc := range []struct {
		name      string
		profile   boot.SelfProfile
		usersInfo int
	}{
		{"a picture he uploaded", boot.SelfProfile{DisplayName: "Robin", ImageOriginal: img.URL + "/original"}, 0},
		{"no picture uploaded", boot.SelfProfile{DisplayName: "Robin"}, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			srv, hits := usersInfoServer(t, map[string]string{"USELF": fmt.Sprintf(`{"image_72":"%s/72"}`, img.URL)})
			db := newTestDB(t)
			avc, ready := newReadyAvatarCache(t)
			wctx := &WorkspaceContext{
				UserNames:         usernames.NewStore(),
				UserNamesByHandle: map[string]string{},
				AvatarURLs:        &sync.Map{},
				UserResolver:      newUserResolver("T1", newTestClient(t, srv), db, avc, nil, nil, nil),
			}
			// What a connect does with the boot answer. The only author
			// loaded is someone else.
			res := &bootstrap.Result{
				Self:  boot.Self{ID: "USELF", Name: "robin", TeamID: "T1", Profile: tc.profile},
				Users: []boot.User{{ID: "U1", Name: "pat", Profile: boot.UserProfile{DisplayName: "Pat"}}},
			}
			applyBootUsers(wctx, res)
			hydrateFirstSight(db, "T1", res)
			if u, err := db.GetUser("USELF"); err != nil || u.DisplayName != "Robin" || u.AvatarURL != tc.profile.ImageOriginal {
				t.Fatalf("the reader's users row after a connect = %q with picture %q, err %v; want Robin with %q", u.DisplayName, u.AvatarURL, err, tc.profile.ImageOriginal)
			}

			// The first draw of the message he sent.
			if drawn := lazyAvatar(wctx, avc, "USELF"); drawn != "" {
				t.Fatalf("a picture before any was fetched: %q", drawn)
			}
			select {
			case id := <-ready:
				if id != "USELF" {
					t.Fatalf("a picture arrived for %q, want the reader's", id)
				}
			case <-time.After(3 * time.Second):
				t.Fatal("the reader's picture never arrived: no draw of his message shows it until slk is started again")
			}
			if lazyAvatar(wctx, avc, "USELF") == "" {
				t.Error("the next draw of his message has no picture")
			}
			if n := hits.get("USELF"); n != tc.usersInfo {
				t.Errorf("users.info asked for the reader %d times, want %d", n, tc.usersInfo)
			}
		})
	}
}
