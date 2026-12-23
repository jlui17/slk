package cache

import "testing"

// rawJSONOf is the stored raw_json of a message in C1.
func rawJSONOf(t *testing.T, db *DB, ts string) string {
	t.Helper()
	var raw string
	if err := db.conn.QueryRow(`SELECT raw_json FROM messages WHERE channel_id = 'C1' AND ts = ?`, ts).Scan(&raw); err != nil {
		t.Fatalf("reading %s: %v", ts, err)
	}
	return raw
}

func storeRaw(t *testing.T, db *DB, ts, raw string, deleted bool) {
	t.Helper()
	if err := db.UpsertMessage(Message{TS: ts, ChannelID: "C1", WorkspaceID: "T1", UserID: "U1", Text: "hi", RawJSON: raw, IsDeleted: deleted, CreatedAt: 1}); err != nil {
		t.Fatal(err)
	}
}

// MarkMessageEdited gives a cached message's raw_json an `edited`
// object and keeps everything else in it; Slack's own object stays as
// Slack sent it. A deleted message and one that is not cached are left
// alone.
func TestMarkMessageEdited(t *testing.T) {
	db := setupDBWithWorkspace(t)
	defer db.Close()
	for _, tc := range []struct{ name, ts, raw, want string }{
		{"no edited key", "1.000000", `{"text":"hi","blocks":[{"type":"rich_text"}]}`, `{"text":"hi","blocks":[{"type":"rich_text"}],"edited":{}}`},
		{"Slack's edited object", "2.000000", `{"text":"hi","edited":{"user":"U2","ts":"1700000005.000000"}}`, `{"text":"hi","edited":{"user":"U2","ts":"1700000005.000000"}}`},
		{"edited null", "3.000000", `{"text":"hi","edited":null}`, `{"text":"hi","edited":{}}`},
		{"not JSON", "4.000000", `{"text":"cut of`, `{"edited":{}}`},
		{"empty", "5.000000", ``, `{"edited":{}}`},
	} {
		storeRaw(t, db, tc.ts, tc.raw, false)
		if err := db.MarkMessageEdited("C1", tc.ts); err != nil {
			t.Errorf("%s: %v", tc.name, err)
		}
		if got := rawJSONOf(t, db, tc.ts); got != tc.want {
			t.Errorf("%s: raw_json = %s, want %s", tc.name, got, tc.want)
		}
	}

	const gone = `{"text":"gone"}`
	storeRaw(t, db, "6.000000", gone, true)
	if err := db.MarkMessageEdited("C1", "6.000000"); err != nil {
		t.Error(err)
	}
	if got := rawJSONOf(t, db, "6.000000"); got != gone {
		t.Errorf("a deleted message's raw_json = %s, want it left as %s", got, gone)
	}

	if err := db.MarkMessageEdited("C1", "7.000000"); err != nil {
		t.Error(err)
	}
	var n int
	if err := db.conn.QueryRow(`SELECT COUNT(*) FROM messages WHERE ts = '7.000000'`).Scan(&n); err != nil || n != 0 {
		t.Errorf("a message that is not cached: %d rows, err %v; want none made", n, err)
	}
}

// A message already stamped is not written again: Slack sends a
// message_changed event for every edit, and for an app's message that
// is every update of it.
func TestMarkMessageEdited_WritesOnlyTheFirstStamp(t *testing.T) {
	db := setupDBWithWorkspace(t)
	defer db.Close()
	storeRaw(t, db, "1.000000", `{"text":"hi","edited":{"user":"U2","ts":"1700000005.000000"}}`, false)
	storeRaw(t, db, "2.000000", `{"text":"hi"}`, false)
	written := func() (n int) {
		t.Helper()
		if err := db.conn.QueryRow(`SELECT total_changes()`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	before := written()
	for range 100 {
		for _, ts := range []string{"1.000000", "2.000000"} {
			if err := db.MarkMessageEdited("C1", ts); err != nil {
				t.Fatal(err)
			}
		}
	}
	if got := written() - before; got != 1 {
		t.Errorf("100 stamps each of a message Slack had stamped and one it had not wrote %d rows, want 1", got)
	}
}
