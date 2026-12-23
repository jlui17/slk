package cache

import "fmt"

// KeepChannelSynced moves the channel's synced_at to the Unix second at
// when the stamp it has is from since or later, and leaves the stamp
// otherwise. It is for a message that arrives: the arrival says the
// cache is whole up to now only when it was whole at since, the instant
// from which the caller has had every message. A stamp from before is
// of a cache that may lack what was sent in between, and a channel with
// no stamp was never read.
func (db *DB) KeepChannelSynced(channelID string, at, since int64) error {
	_, err := db.conn.Exec(`UPDATE channels SET synced_at = ? WHERE id = ? AND synced_at >= ?`, at, channelID, since)
	if err != nil {
		return fmt.Errorf("keeping channel synced: %w", err)
	}
	return nil
}
