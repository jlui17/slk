package thread

import "testing"

// NewLineTS names the reply the "── new ──" landmark is drawn above, and
// "" when the pane draws none.
func TestNewLineTS_IsTheLandmarksReply(t *testing.T) {
	m, replies := landmarkThread(t)
	if got := m.NewLineTS(); got != "" {
		t.Errorf("with no boundary the New line is above %q", got)
	}
	m.SetLastReadTS(replies[1].TS)
	if got := m.NewLineTS(); got != replies[2].TS {
		t.Errorf("read through %s: the New line is above %q; want %q", replies[1].TS, got, replies[2].TS)
	}
	m.SetLastReadTS(replies[3].TS)
	if got := m.NewLineTS(); got != "" {
		t.Errorf("every reply read: the New line is above %q", got)
	}
}
