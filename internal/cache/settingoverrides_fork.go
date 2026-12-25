package cache

// The settings the reader changed in the page's Settings (docs/fork.md,
// "Settings"): one row for each, the value as text. A setting with no
// row has its default. The cache checks nothing: internal/settings holds
// the list of settings and what each may be, and reads these rows on
// each lookup, so every slk on the cache sees a write at its next one. A
// table of its own that no older slk reads.
func (db *DB) migrateSettingOverrides() error {
	_, err := db.conn.Exec(`
		CREATE TABLE IF NOT EXISTS setting_overrides (
			key TEXT PRIMARY KEY,
			value TEXT NOT NULL
		)`)
	return err
}

// SettingOverrides is every changed setting's value, by key.
func (db *DB) SettingOverrides() (map[string]string, error) {
	rows, err := db.conn.Query(`SELECT key, value FROM setting_overrides`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]string{}
	for rows.Next() {
		var key, value string
		if err := rows.Scan(&key, &value); err != nil {
			return nil, err
		}
		out[key] = value
	}
	return out, rows.Err()
}

// SetSettingOverride keeps value as key's; the last write wins.
func (db *DB) SetSettingOverride(key, value string) error {
	_, err := db.conn.Exec(`
		INSERT INTO setting_overrides (key, value) VALUES (?, ?)
		ON CONFLICT (key) DO UPDATE SET value = excluded.value`, key, value)
	return err
}

// ResetSettingOverride forgets key's value, so the setting has its
// default again.
func (db *DB) ResetSettingOverride(key string) error {
	_, err := db.conn.Exec(`DELETE FROM setting_overrides WHERE key = ?`, key)
	return err
}
