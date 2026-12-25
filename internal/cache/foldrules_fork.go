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
	if err != nil {
		return err
	}
	// place is where the reader put the rule among his workspace's
	// (PlaceFoldRules): 1 for the first. 0 is a rule with no place yet:
	// every row from before the column, every new one, and every one an
	// older slk writes, which names no place. Those read after the ones
	// that have a place, in the order made. So adding the column rewrites
	// no row and changes no order, and a new rule is last.
	return db.addColumnIfMissing("fold_rules", "place", `ALTER TABLE fold_rules ADD COLUMN place INTEGER NOT NULL DEFAULT 0`)
}

// FoldRules is every rule of the workspace as JSON, in the reader's
// order: those he gave a place by their place, then the rest, the
// oldest first.
func (db *DB) FoldRules(workspaceID string) ([]string, error) {
	rows, err := db.conn.Query(`
		SELECT rule FROM fold_rules WHERE workspace_id = ?
		ORDER BY place = 0, place, created_at, id`, workspaceID)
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
// a new row, which has no place yet and so is last, or the row of that
// id replaced whole, in the place it has. A new row is kept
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

// PlaceFoldRules gives the workspace's rules named ids the places 1, 2
// and on, in ids' order, and every other rule of the workspace no place,
// in one transaction: a reader of the rules sees the order before it or
// the order after it, and no two rules ever have one place. An id that
// names no row writes none. A rule that is not named is one its caller
// had not read (another slk made it, or placed it, since): it reads
// last, by the time it was made, whatever place it had.
func (db *DB) PlaceFoldRules(workspaceID string, ids []string) error {
	tx, err := db.conn.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`UPDATE fold_rules SET place = 0 WHERE workspace_id = ? AND place != 0`, workspaceID); err != nil {
		return err
	}
	for i, id := range ids {
		if _, err := tx.Exec(`UPDATE fold_rules SET place = ? WHERE workspace_id = ? AND id = ?`, i+1, workspaceID, id); err != nil {
			return err
		}
	}
	return tx.Commit()
}
