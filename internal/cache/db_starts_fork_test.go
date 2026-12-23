package cache

import (
	"database/sql"
	"database/sql/driver"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// Several slks start at once: a refresh restarts every pane, and the
// app comes up beside them. Each runs every migration (cache.New), so
// each migration must be safe by several slks at once. TestAcrossBinaries
// found these four with real builds; here each is one test of this
// tree's own New.

// startAtOnce starts n slks at once on dsn and answers each start's
// error, and how many came up with the search index off.
func startAtOnce(t *testing.T, dsn string, n int) (errs []error, searchOff int) {
	t.Helper()
	var wg sync.WaitGroup
	var mu sync.Mutex
	start := make(chan struct{})
	for range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			db, err := New(dsn)
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				errs = append(errs, err)
				return
			}
			if db.ftsDisabled {
				searchOff++
			}
			db.Close()
		}()
	}
	close(start)
	wg.Wait()
	return errs, searchOff
}

// madeCache is a cache file a slk started on and left, changed by change
// to what an older file lacks.
func madeCache(t *testing.T, name string, change ...string) string {
	t.Helper()
	dsn := filepath.Join(t.TempDir(), name)
	db, err := New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	for _, stmt := range change {
		if _, err := db.conn.Exec(stmt); err != nil {
			t.Fatalf("%s: %v", stmt, err)
		}
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	return dsn
}

const (
	startsAtOnce = 8  // slks started together
	startsRounds = 40 // files each test starts them on
)

// An upstream merge brings a column, and the next refresh starts every
// slk on a file that lacks it. Each looked for the column, saw none and
// added it, so every one after the first failed with "duplicate column
// name" and did not come up.
func TestNew_SlksStartingAtOnceAllAddAColumnTheFileLacks(t *testing.T) {
	for round := range startsRounds {
		dsn := madeCache(t, fmt.Sprintf("round-%d.db", round), `ALTER TABLE users DROP COLUMN huddle_expiration`)
		errs, _ := startAtOnce(t, dsn, startsAtOnce)
		if len(errs) > 0 {
			t.Fatalf("round %d: %d slks started at once on a cache that lacks a column upstream adds (users.huddle_expiration), and %d did not start: %v. The column is added by whichever slk gets there first; the others must take \"duplicate column name\" as done (addColumn in db_fork.go)",
				round+1, startsAtOnce, len(errs), errs[0])
		}
	}
}

// On a cache file that does not exist yet (a new machine, a new state
// volume, a deleted cache) every slk starting at once must come up.
// Beside the columns above, each switches the new file to WAL as it
// opens it, and SQLite refuses that at once, without waiting, while
// another connection is doing the same.
func TestNew_SlksStartingAtOnceOnANewFileAllStart(t *testing.T) {
	for round := range startsRounds {
		dsn := filepath.Join(t.TempDir(), fmt.Sprintf("round-%d.db", round))
		errs, _ := startAtOnce(t, dsn, startsAtOnce)
		if len(errs) > 0 {
			t.Fatalf("round %d: %d slks started at once on a new cache file, and %d did not start: %v. A start waits for another slk's write (busy_timeout), and must wait the same way while another slk makes the file (openWhenFree in db_fork.go)",
				round+1, startsAtOnce, len(errs), errs[0])
		}
	}
}

// busyAtFirst is a database driver whose first busy opens answer as
// SQLite does while another connection switches the file to WAL (every
// open when busy is negative), each after slow, and whose later ones
// are the real driver's. With other set, every open answers that error.
type busyAtFirst struct {
	real  driver.Driver
	busy  int
	slow  time.Duration
	other error
	opens int
}

func (d *busyAtFirst) Open(name string) (driver.Conn, error) {
	d.opens++
	time.Sleep(d.slow)
	if d.other != nil {
		return nil, d.other
	}
	if d.busy < 0 || d.opens <= d.busy {
		return nil, errors.New("database is locked (5) (SQLITE_BUSY)")
	}
	return d.real.Open(name)
}

// busyConn is a pool whose connections d opens, on a new cache file.
func busyConn(t *testing.T, d *busyAtFirst) *sql.DB {
	t.Helper()
	real, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { real.Close() })
	d.real = real.Driver()
	name := fmt.Sprintf("sqlite-busy-at-first-%p", d) // a name of its own: a second run registers again
	sql.Register(name, d)
	conn, err := sql.Open(name, appendPragmas(filepath.Join(t.TempDir(), "cache.db")))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	return conn
}

// openedWithin is openWhenFree's answer, and a failure when it has none
// after two seconds: a start must never hang on its cache file.
func openedWithin(t *testing.T, conn *sql.DB, wait time.Duration) error {
	t.Helper()
	done := make(chan error, 1)
	go func() { done <- openWhenFree(conn, wait) }()
	select {
	case err := <-done:
		return err
	case <-time.After(2 * time.Second):
		t.Fatalf("openWhenFree, told to wait %v, had not answered after 2s", wait)
		return nil
	}
}

// The wait itself, with no race to win: the file is busy for a
// connection's first three opens, and openWhenFree leaves a connection
// that works.
func TestOpenWhenFree_WaitsWhileTheFileIsBusy(t *testing.T) {
	d := &busyAtFirst{busy: 3}
	conn := busyConn(t, d)
	if err := openedWithin(t, conn, newFileWait); err != nil {
		t.Fatalf("the file was busy for %d opens, and openWhenFree answered %v; want it to go on until the open after those", d.busy, err)
	}
	if d.opens != d.busy+1 {
		t.Fatalf("the file was busy for %d opens, and openWhenFree opened it %d times; want it to go on until the open after those", d.busy, d.opens)
	}
	if _, err := conn.Exec(`SELECT 1`); err != nil || d.opens != d.busy+1 {
		t.Fatalf("the first statement after openWhenFree: %v, after %d opens; want it made on the connection openWhenFree left", err, d.opens)
	}
}

// A file that stays busy does not hold the start for ever: after the
// wait openWhenFree answers the busy error, having asked more than once.
func TestOpenWhenFree_GivesUpOnAFileBusyForGood(t *testing.T) {
	d := &busyAtFirst{busy: -1}
	err := openedWithin(t, busyConn(t, d), 50*time.Millisecond)
	if err == nil || !strings.Contains(err.Error(), "SQLITE_BUSY") {
		t.Fatalf("the file was busy for good, and openWhenFree answered %v; want the busy error", err)
	}
	if d.opens < 2 {
		t.Fatalf("the file was busy for good, and openWhenFree opened it %d times in 50ms; want it to ask again until the wait is over", d.opens)
	}
}

// Only a busy file is waited on: any other error is the start's, at
// once.
func TestOpenWhenFree_AnOtherErrorIsAnsweredAtOnce(t *testing.T) {
	other := errors.New("unable to open database file: out of memory (14)")
	d := &busyAtFirst{other: other}
	err := openedWithin(t, busyConn(t, d), time.Minute)
	if !errors.Is(err, other) || d.opens != 1 {
		t.Fatalf("the open failed with an error that is not busy, and openWhenFree answered %v after %d opens; want that error after one", err, d.opens)
	}
}

// On a file another process keeps locked, the connection itself waits
// busy_timeout before it answers busy. That wait is the whole wait:
// openWhenFree asks once and answers the error, where a second ask (or
// the first migration's) would wait as long again.
func TestOpenWhenFree_OneWaitOnAFileThatStaysLocked(t *testing.T) {
	d := &busyAtFirst{busy: -1, slow: 60 * time.Millisecond}
	err := openedWithin(t, busyConn(t, d), 20*time.Millisecond)
	if err == nil || d.opens != 1 {
		t.Fatalf("the open waited out the whole wait and answered busy, and openWhenFree answered %v after %d opens; want the busy error after one", err, d.opens)
	}
}

// New answers the error of opening the file and runs no migration on a
// file it could not open.
func TestNew_AnswersTheErrorOfOpeningTheFile(t *testing.T) {
	_, err := New(filepath.Join(t.TempDir(), "no-such-folder", "cache.db"))
	if err == nil || !strings.HasPrefix(err.Error(), "opening database: ") {
		t.Fatalf("New on a file in a folder that is not there answered %v; want openWhenFree's error, as \"opening database: ...\", with no migration run", err)
	}
}

// The search index is made once. Each slk looked for it, saw none and
// made it; every one after the first failed, and searched by LIKE (whole
// substrings, no word prefixes) until its next start, with no word to
// the reader.
func TestNew_SlksStartingAtOnceAllSearchByTheIndex(t *testing.T) {
	for round := range startsRounds {
		dsn := madeCache(t, fmt.Sprintf("round-%d.db", round),
			`DROP TRIGGER messages_fts_ai`, `DROP TRIGGER messages_fts_au`, `DROP TRIGGER messages_fts_ad`, `DROP TABLE messages_fts`)
		errs, searchOff := startAtOnce(t, dsn, startsAtOnce)
		if len(errs) > 0 {
			t.Fatalf("round %d: a start failed: %v", round+1, errs[0])
		}
		if searchOff > 0 {
			t.Fatalf("round %d: %d slks started at once on a cache with no search index, and %d came up searching by LIKE: each must take the index another slk made meanwhile as made (migrateSearch)",
				round+1, startsAtOnce, searchOff)
		}
	}
}

// A cache file from before upstream's has_unread column: the fork's
// migration made its index on that column before upstream's migration
// added the column, so the start failed with "no such column".
func TestNew_StartsOnAFileFromBeforeAColumnTheForkIndexes(t *testing.T) {
	dsn := madeCache(t, "before-has-unread.db", `DROP INDEX idx_channels_unread`, `ALTER TABLE channels DROP COLUMN has_unread`)
	db, err := New(dsn)
	if err != nil {
		t.Fatalf("a start on a cache from before channels.has_unread: %v. The fork's migration (migrateFork) may name a column upstream adds only after upstream's migration has added it: its call in DB.migrate comes after the column adds", err)
	}
	defer db.Close()
	var indexed int
	if err := db.conn.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = 'idx_channels_unread'`).Scan(&indexed); err != nil || indexed != 1 {
		t.Fatalf("idx_channels_unread after the start: %d %v; want it made", indexed, err)
	}
}
