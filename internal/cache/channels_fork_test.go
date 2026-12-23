package cache

import "testing"

// KeepChannelSynced moves a stamp from since or later, and leaves an
// older one and a channel never stamped.
func TestKeepChannelSynced(t *testing.T) {
	const since, at = 1700000100, 1700000200
	for _, c := range []struct {
		what        string
		stamp, want int64
	}{
		{"never stamped", 0, 0},
		{"stamped before since", since - 1, since - 1},
		{"stamped at since", since, at},
		{"stamped after since", since + 50, at},
	} {
		t.Run(c.what, func(t *testing.T) {
			db := setupDBWithWorkspace(t)
			defer db.Close()
			if err := db.UpsertChannel(Channel{ID: "C1", WorkspaceID: "T1", Name: "general", Type: "channel"}); err != nil {
				t.Fatal(err)
			}
			if err := db.SetChannelSyncedAt("C1", c.stamp); err != nil {
				t.Fatal(err)
			}
			if err := db.KeepChannelSynced("C1", at, since); err != nil {
				t.Fatal(err)
			}
			if got := db.GetChannelSyncedAt("C1"); got != c.want {
				t.Errorf("synced_at = %d, want %d", got, c.want)
			}
		})
	}
}
