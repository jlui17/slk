package cache

import "fmt"

// RecordChannelVisitAt is RecordChannelVisit for a visit made at at
// (Unix seconds), stored so that it is the newest visit the cache
// holds: at, or one more than the newest stored when that is not
// earlier. last_visited is in whole seconds and the newest row is what
// a launch restores, so two visits inside one second, by one slk or by
// two, would tie and either could win. The column and its unit stay as
// upstream's and an older slk reads them as before. A stamp may so run
// a few seconds ahead of the clock after quick visits; an older slk's
// visit in those seconds is stamped by its own clock and sorts under
// them.
func (db *DB) RecordChannelVisitAt(workspaceID, channelID string, at int64) error {
	_, err := db.conn.Exec(`
		INSERT INTO channel_visits (workspace_id, channel_id, last_visited)
		VALUES (?, ?, MAX(?, 1 + COALESCE((SELECT MAX(last_visited) FROM channel_visits), 0)))
		ON CONFLICT(workspace_id, channel_id)
		DO UPDATE SET last_visited = excluded.last_visited`,
		workspaceID, channelID, at,
	)
	if err != nil {
		return fmt.Errorf("recording channel visit: %w", err)
	}
	return nil
}
