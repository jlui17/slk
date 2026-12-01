package thread

import (
	"strings"
	"testing"
)

// A selected continuation reply shows its long date and time after its
// first body row; unselected, only its margin time.
func TestThreadSelectedTimestamp_ContinuationShowsLong(t *testing.T) {
	m, _, _ := groupedThread(t)
	m.SelectByIndex(1) // b-two, which continues b-one
	rows := threadRows(m)
	if row := rows[threadRowWith(t, rows, "b-two")]; row != " 3:02 b-two  Tue Sep 29, 3:02 PM" {
		t.Errorf("selected continuation row = %q", row)
	}
	m.SelectByIndex(0)
	rows = threadRows(m)
	if row := rows[threadRowWith(t, rows, "b-two")]; row != " 3:02 b-two" {
		t.Errorf("unselected continuation row = %q", row)
	}
}

// A selected continuation whose first text row is empty (a reply with
// no text) draws the rows it draws unselected: no header row of its
// own.
func TestThreadSelectedTimestamp_EmptyContinuationAddsNoHeader(t *testing.T) {
	m, _, replies := groupedThread(t)
	empty := replies[1]
	empty.Text = ""
	m.UpdateMessageInPlace(empty)
	m.SelectByIndex(0)
	before := threadRows(m)
	m.SelectByIndex(1) // the empty reply, which continues b-one
	after := threadRows(m)
	if got, want := strings.Count(strings.Join(after, "\n"), "bob"), strings.Count(strings.Join(before, "\n"), "bob"); got != want {
		t.Errorf("selecting the empty continuation draws bob %d times, want %d:\n%s", got, want, strings.Join(after, "\n"))
	}
}

// A selected parent in compact mode, whose header shares the row with
// its text, draws its name once.
func TestThreadSelectedTimestamp_CompactParentNameOnce(t *testing.T) {
	m, _, _ := groupedThread(t)
	m.SetCompact(true)
	m.GoToTop()
	rows := threadRows(m)
	if n := strings.Count(strings.Join(rows, "\n"), "alice"); n != 1 {
		t.Errorf("selected compact parent draws alice %d times, want 1:\n%s", n, strings.Join(rows, "\n"))
	}
}
