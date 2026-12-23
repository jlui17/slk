package cache

import "testing"

// A transaction takes the write lock as it begins (dsnPragmas), so a
// delete of no emoji begins none: it waited the busy timeout for a lock
// it had no use for and failed as locked.
func TestDeleteCustomEmoji_NoNamesTakesNoWriteLock(t *testing.T) {
	db := underAnotherWriter(t)
	wantNoWait(t, "DeleteCustomEmoji with no names", func() error {
		return db.DeleteCustomEmoji("T1", nil)
	})
}
