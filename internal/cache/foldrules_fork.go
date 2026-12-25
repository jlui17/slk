package cache

// The rules of Folded messages (docs/fork.md, "Folded messages"): one
// row for each rule the reader made, the rule as JSON. The cache checks
// nothing: internal/foldrules checks a rule before it is written and
// again when it is read, and leaves out a row it does not take. A table
// of its own that no older slk reads. The rules are the reader's own and
// Slack holds no copy, so a cache that is deleted takes them with it, as
// it takes the settings and the pinned threads.
func (db *DB) migrateFoldRules() error {
	_, err := db.conn.Exec(`
		CREATE TABLE IF NOT EXISTS fold_rules (
			workspace_id TEXT NOT NULL,
			id TEXT NOT NULL,
			created_at INTEGER NOT NULL,
			rule TEXT NOT NULL,
			PRIMARY KEY (workspace_id, id)
		)`)
	return err
}

// FoldRules is every rule of the workspace as JSON, the oldest first.
func (db *DB) FoldRules(workspaceID string) ([]string, error) {
	rows, err := db.conn.Query(`
		SELECT rule FROM fold_rules WHERE workspace_id = ?
		ORDER BY created_at, id`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var rule string
		if err := rows.Scan(&rule); err != nil {
			return nil, err
		}
		out = append(out, rule)
	}
	return out, rows.Err()
}

// PutFoldRule keeps rule as the workspace's rule id, made at createdAt:
// a new row, or the row of that id replaced whole. A new row is kept
// only while the workspace has fewer than most rows, and kept says
// whether it was. The count and the write are one statement, so two
// slks on one cache (the app and a pane) cannot both take the last
// place. Every row of the workspace counts, one slk does not take as a
// rule included.
func (db *DB) PutFoldRule(workspaceID, id string, createdAt int64, rule string, most int) (kept bool, err error) {
	res, err := db.conn.Exec(`
		INSERT INTO fold_rules (workspace_id, id, created_at, rule)
		SELECT ?1, ?2, ?3, ?4
		WHERE (SELECT COUNT(*) FROM fold_rules WHERE workspace_id = ?1) < ?5
			OR EXISTS (SELECT 1 FROM fold_rules WHERE workspace_id = ?1 AND id = ?2)
		ON CONFLICT (workspace_id, id) DO UPDATE SET created_at = excluded.created_at, rule = excluded.rule`,
		workspaceID, id, createdAt, rule, most)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n > 0, err
}

// DeleteFoldRule forgets the workspace's rule id.
func (db *DB) DeleteFoldRule(workspaceID, id string) error {
	_, err := db.conn.Exec(`DELETE FROM fold_rules WHERE workspace_id = ? AND id = ?`, workspaceID, id)
	return err
}
