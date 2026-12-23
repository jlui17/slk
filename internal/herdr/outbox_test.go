package herdr

import (
	"fmt"
	"reflect"
	"testing"
	"time"
)

// seqsRise fails for every request in lines, taken in the order herdr
// received them, whose seq is not above the one before it: herdr drops
// such a request and answers ok.
func seqsRise(t *testing.T, lines []string) {
	t.Helper()
	var last int64
	var lastMethod string
	for i, line := range lines {
		seq := seqOf(t, line)
		if seq == 0 {
			continue
		}
		method, _ := decode(t, line)
		if seq <= last {
			t.Errorf("request %d, %s with seq %d, reached herdr after %s with seq %d", i, method, seq, lastMethod, last)
		}
		last, lastMethod = seq, method
	}
}

// TestSeqsRiseInTheOrderHerdrReceives: a row and then a change of place,
// reported one right after the other with no wait between. The requests
// reach herdr in the order they were reported, each with a seq above the
// one before it.
func TestSeqsRiseInTheOrderHerdrReceives(t *testing.T) {
	sock := testSocketPath(t)
	_, rec := startServer(t, "unix", sock)
	r := newClient("unix", sock, "pane-1", "tab-1")

	const rounds = 20
	for i := 0; i < rounds; i++ {
		r.Report("slack-claude", "@Claude", "#agents thread", "idle", "")
		r.ReportResume([]string{"slk", fmt.Sprintf("link-%d", i)}, "#agents")
	}
	lines := waitLines(t, rec, 3*rounds)

	seqsRise(t, lines)
	want := []string{"pane.report_agent", "pane.report_metadata", "pane.report_agent_session"}
	for i, line := range lines {
		if method, _ := decode(t, line); method != want[i%3] {
			t.Fatalf("request %d is %s, want %s: the requests arrive in the order they were reported", i, method, want[i%3])
		}
	}
}

// TestTabLabelTokenKeepsSeqOrder: the token NameTab writes is a
// pane.report_metadata with a seq of the same pane, so it waits its turn
// behind the reports already on their way. Sent past them, it made herdr
// drop the metadata it overtook.
func TestTabLabelTokenKeepsSeqOrder(t *testing.T) {
	sock := testSocketPath(t)
	_, rec := startServer(t, "unix", sock)
	// The tab already carries the label, so NameTab is one tab.get and
	// then the token write.
	rec.setTabLabel("fix retries")
	rec.setMethodDelay("pane.report_agent", 50*time.Millisecond)
	r := newClient("unix", sock, "pane-1", "tab-1")

	r.Report("slack-claude", "@Claude", "#agents thread", "idle", "")
	r.NameTab("fix retries")
	// pane.report_agent, pane.report_metadata, tab.get and the token.
	lines := waitLines(t, rec, 4)

	seqsRise(t, lines)
	if got := rec.getTokens()[tabLabelToken]; got != "fix retries" {
		t.Errorf("token = %q, want the label", got)
	}
}

// TestQuitBehindASlowHerdrStillReleases: the reader quits while reports
// wait behind a herdr that takes 300 ms to answer each. The release goes
// out behind the one request already on the wire, inside the second
// Close waits, and the reports that had not left are dropped: the release
// takes the row they were about. Waiting its turn behind all of them, the
// release missed the second, and herdr kept the row and its resume
// command for a slk that had quit.
func TestQuitBehindASlowHerdrStillReleases(t *testing.T) {
	sock := testSocketPath(t)
	_, rec := startServer(t, "unix", sock)
	rec.setMethodDelay("pane.report_agent", 300*time.Millisecond)
	rec.setMethodDelay("pane.report_metadata", 300*time.Millisecond)
	r := newClient("unix", sock, "pane-1", "tab-1")

	r.ReportResume([]string{"slk", "link"}, "#general")
	r.Report("slack-claude", "@Claude", "#general thread", "idle", "")
	waitLines(t, rec, 1) // the first of the four is on the wire
	r.Close(time.Second)

	var methods []string
	for _, line := range rec.snapshot() {
		method, _ := decode(t, line)
		methods = append(methods, method)
	}
	if want := []string{"pane.report_agent", "pane.release_agent"}; !reflect.DeepEqual(methods, want) {
		t.Errorf("when Close returned herdr had heard %q, want %q: the request on the wire, then the release", methods, want)
	}
}
