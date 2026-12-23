package cache

import (
	"strings"
	"testing"
)

// Text he typed and has not sent is not in the cache: a draft lives in
// a composer's memory and at Slack, and two slks meet only there.
// internal/ui's check of two slks (sendwalk_twoslks_fork_test.go) rests
// on that. A table or column that holds unsent text would be a second
// place two slks write, with its own orders to check.
func TestCacheHoldsNoUnsentText(t *testing.T) {
	db, err := New(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	rows, err := db.conn.Query(`SELECT m.name, p.name FROM sqlite_master m, pragma_table_info(m.name) p WHERE m.type = 'table'`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	n := 0
	for rows.Next() {
		var table, column string
		if err := rows.Scan(&table, &column); err != nil {
			t.Fatal(err)
		}
		n++
		for _, word := range []string{"draft", "unsent", "compose", "outbox", "pending_send"} {
			if strings.Contains(table, word) || strings.Contains(column, word) {
				t.Errorf("the cache has %s.%s, which by its name holds text he has not sent. Two slks on one cache would both write it: give it an every-order check of two slks on one cache, as internal/ui/pinnedthreads_twoslks_fork_test.go is for pinned threads, and name the column in the cases of internal/ui/sendwalk_twoslks_fork_test.go. If it holds no unsent text, rename it or add it to this test as the exception, with why.", table, column)
			}
		}
	}
	if n < 50 {
		t.Fatalf("read %d columns of the cache, which is too few to have read its tables", n)
	}
}
