package main

import (
	"testing"

	"github.com/gammons/slk/internal/cache"
)

// Every publish to the shared name store copies the whole map, so a
// pass over a page of messages publishes the names it learned from the
// cache once (userNameFill), however many there are: here three users
// mentioned in text and two in a huddle room, none of them in the
// store yet.
func TestLoadCachedMessages_PublishesMentionAndHuddleNamesOnce(t *testing.T) {
	db := newTestDB(t)
	for _, id := range []string{"UA", "UB", "UC", "UD", "UE"} {
		if err := db.UpsertUser(cache.User{ID: id, WorkspaceID: "T1", Name: id, DisplayName: "name of " + id}); err != nil {
			t.Fatal(err)
		}
	}
	rows := []cache.Message{
		{TS: "1.000001", ChannelID: "C1", WorkspaceID: "T1", UserID: "UAUTHOR", Text: "hi <@UA>"},
		{TS: "1.000002", ChannelID: "C1", WorkspaceID: "T1", UserID: "UAUTHOR", Text: "hi <@UB> and <@UC>"},
		{TS: "1.000003", ChannelID: "C1", WorkspaceID: "T1", UserID: "UAUTHOR", Subtype: "huddle_thread",
			RawJSON: `{"ts":"1.000003","subtype":"huddle_thread","room":{"id":"R1","created_by":"UD","participants":["UD","UE"]}}`},
	}
	if err := db.UpsertMessages(rows); err != nil {
		t.Fatal(err)
	}
	names := newUserNameStore(map[string]string{"UAUTHOR": "Author"})
	before := names.Version()

	if got := loadCachedMessages(db, "USELF", "C1", names, "3:04 PM", nil); len(got) != 3 {
		t.Fatalf("loaded %d messages, want 3", len(got))
	}

	if n := names.Version() - before; n != 1 {
		t.Errorf("the name store was copied %d times in one pass, want 1", n)
	}
	for _, id := range []string{"UA", "UB", "UC", "UD", "UE"} {
		if name, _ := names.Get(id); name != "name of "+id {
			t.Errorf("%s = %q, want its cached name", id, name)
		}
	}
}
