package messages

import (
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"
)

const wrapSQL = "SELECT j.id, j.payload FROM jobs j JOIN job_locks l ON l.job_id = j.id WHERE j.state = 'queued' AND l.owner IS NULL LIMIT 50 FOR UPDATE;"

// A code line longer than its block breaks at the last space that fits,
// and no row starts with that space, at the widths the first build
// broke mid-word or left a space leading: the channel pane at 200 (132
// cells of code), the thread at 120 (100) and the channel in the
// 260-wide split (121).
func TestCodeWrapsAtSpaces(t *testing.T) {
	for _, limit := range []int{132, 100, 121} {
		rows := wrapCodeLine(wrapSQL, limit)
		if len(rows) < 2 {
			t.Fatalf("limit %d: the line did not wrap", limit)
		}
		if got := strings.Join(rows, " "); got != wrapSQL {
			t.Errorf("limit %d: rows %q do not join back with one space at each break", limit, rows)
		}
		for i, r := range rows {
			if ansi.StringWidth(r) > limit {
				t.Errorf("limit %d: row %d is %d cells", limit, i, ansi.StringWidth(r))
			}
			if strings.HasPrefix(r, " ") {
				t.Errorf("limit %d: row %d starts with a space: %q", limit, i, r)
			}
		}
		// The break is at the last space that fits: the next word would
		// not fit on the row.
		for i := 0; i < len(rows)-1; i++ {
			next, _, _ := strings.Cut(rows[i+1], " ")
			if ansi.StringWidth(rows[i])+1+ansi.StringWidth(next) <= limit {
				t.Errorf("limit %d: row %d breaks early, %q fits after it", limit, i, next)
			}
		}
	}
}

func TestCodeWrapHardBreaksASpacelessRun(t *testing.T) {
	got := wrapCodeLine("ab "+strings.Repeat("x", 50), 20)
	want := []string{"ab", strings.Repeat("x", 20), strings.Repeat("x", 20), strings.Repeat("x", 10)}
	if strings.Join(got, "|") != strings.Join(want, "|") {
		t.Errorf("rows %q, want %q", got, want)
	}
}

func TestCodeWrapKeepsLeadingIndentation(t *testing.T) {
	got := wrapCodeLine("        return fetch(alpha, beta, gamma)", 24)
	want := []string{"        return", "fetch(alpha, beta,", "gamma)"}
	if strings.Join(got, "|") != strings.Join(want, "|") {
		t.Errorf("rows %q, want %q", got, want)
	}
	// The only spaces that fit are the indentation: the line hard-breaks
	// rather than leave a row of nothing but its indent.
	got = wrapCodeLine("        "+strings.Repeat("x", 26), 20)
	want = []string{"        " + strings.Repeat("x", 12), strings.Repeat("x", 14)}
	if strings.Join(got, "|") != strings.Join(want, "|") {
		t.Errorf("rows %q, want %q", got, want)
	}
}

// Trailing spaces past the limit leave no empty last row.
func TestCodeWrapDropsAnEmptyLastRow(t *testing.T) {
	if got := wrapCodeLine("abc def"+strings.Repeat(" ", 10), 10); len(got) != 1 || strings.TrimRight(got[0], " ") != "abc def" {
		t.Errorf("rows %q, want one row holding abc def", got)
	}
}

// The highlighter's colours survive the break: the rows strip to the
// plain rows.
func TestCodeWrapKeepsColours(t *testing.T) {
	styled := "\x1b[38;2;1;2;3mSELECT\x1b[39m j.id \x1b[38;2;1;2;3mFROM\x1b[39m jobs"
	got := wrapCodeLine(styled, 12)
	var plain []string
	for _, r := range got {
		plain = append(plain, ansi.Strip(r))
	}
	if strings.Join(plain, "|") != "SELECT j.id|FROM jobs" {
		t.Errorf("rows %q", plain)
	}
	if !strings.Contains(got[1], "\x1b[38;2;1;2;3m") {
		t.Errorf("second row lost its colour: %q", got[1])
	}
}

// A wrapped block in a pane draws its rows broken at spaces, and its
// copy label still copies the source line.
func TestWrappedCodeBlockCopiesItsSource(t *testing.T) {
	const width = 160 // 133 cells of code: the 136-cell line wraps
	m := New([]MessageItem{{TS: "1.0", UserName: "alice", Text: "```\n" + wrapSQL + "\n```"}}, "general")
	rows := strings.Split(ansi.Strip(m.View(24, width)), "\n")
	y, x := rowWithText(t, rows, copyLabelText)
	first, _ := rowWithText(t, rows, "SELECT")
	if !strings.HasSuffix(strings.TrimRight(rows[first], " │"), " FOR") {
		t.Errorf("first code row does not break at a space: %q", rows[first])
	}
	if next := strings.TrimLeft(rows[first+1], " ▌"); !strings.HasPrefix(next, "UPDATE;") {
		t.Errorf("second code row %q, want it to start at the next word", next)
	}
	if got, ok := m.CodeBlockAt(y, x+1); !ok || got != wrapSQL {
		t.Errorf("copy label copied %q, %v; want the source line", got, ok)
	}
}
