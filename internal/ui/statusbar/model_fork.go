package statusbar

import (
	"fmt"
	"image/color"
	"time"

	"charm.land/lipgloss/v2"

	"github.com/gammons/slk/internal/slacktoken"
	"github.com/gammons/slk/internal/ui/styles"
)

// SetBootSyncing marks everything on screen for the active workspace as
// cache-served while its network bootstrap is still in flight. Distinct
// from SetSyncing, which covers one channel's background verify fetch;
// the right-side "cached · syncing" pill shows while either is set.
func (m *Model) SetBootSyncing(v bool) {
	if m.bootSyncing != v {
		m.bootSyncing = v
		m.dirty()
	}
}

func (m Model) syncPill() string {
	if !m.syncing && !m.bootSyncing {
		return ""
	}
	return lipgloss.NewStyle().
		Foreground(styles.TextMuted).
		Background(styles.StatusBarBackground).
		Render("◌ cached · syncing")
}

// Syncing reports whether the "cached · syncing" pill is up.
func (m Model) Syncing() bool { return m.syncing || m.bootSyncing }

// ConnectionState is the connection segment's current state.
func (m Model) ConnectionState() ConnectionState { return m.connState }

// SetReconnectWait switches the connection segment to the reconnect
// countdown. retryAt is the redial deadline; attempt is the 1-based
// retry number (rendered from the second attempt on).
func (m *Model) SetReconnectWait(retryAt time.Time, attempt int) {
	m.connState = StateReconnecting
	m.retryAt = retryAt
	m.attempt = attempt
	m.dirty()
}

// TickReconnect marks the bar dirty so the countdown re-renders, and
// reports whether the segment is still in the reconnect wait — false
// tells the caller to stop its tick chain.
func (m *Model) TickReconnect() bool {
	if m.connState != StateReconnecting {
		return false
	}
	m.dirty()
	return true
}

// formatReconnect renders the reconnect-wait segment: a countdown to
// the redial deadline, plus the attempt number once the first quick
// retry has already failed. A past deadline means the redial is in
// flight ("hello" hasn't arrived yet), rendered without a countdown.
func formatReconnect(retryAt time.Time, attempt int) string {
	label := "⟳ Reconnecting"
	if d := time.Until(retryAt); d > 0 {
		secs := int(d.Round(time.Second) / time.Second)
		if secs < 1 {
			secs = 1
		}
		label = fmt.Sprintf("⟳ Reconnecting in %ds", secs)
	}
	if attempt > 1 {
		label += fmt.Sprintf(" (try %d)", attempt)
	}
	return label
}

// ReconnectTickMsg is the once-a-second tick that refreshes the
// reconnect countdown segment. App starts the chain on the first
// reconnect-wait ConnectionStateMsg and reschedules from the tick
// handler while the segment remains in StateReconnecting.
type ReconnectTickMsg struct{}

// SetWarningToast shows s in the toast slot in the warning color, for a
// toast that reports something went wrong; s carries a "!" so the color
// is never the only sign.
func (m *Model) SetWarningToast(s string) {
	s = slacktoken.Mask(s) // as SetToast keeps it, so the two still match
	m.warnToast = s
	m.SetToast(s)
}

func (m Model) toastColor() color.Color {
	if m.toast == m.warnToast {
		return styles.Warning
	}
	return styles.Primary // blue against the warning's yellow, never green
}

// Toast is the toast now in the slot, "" for none: what the thread page
// says when a command it ran did not run, as the terminal says it.
func (m Model) Toast() string { return m.toast }
