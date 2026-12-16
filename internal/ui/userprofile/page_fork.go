package userprofile

import (
	"strings"

	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/peerstatus"
)

// PageCard is what the dialog shows, as words for the thread page's
// card: the same rows, read by the same rules, with no styling.
type PageCard struct {
	Name     string // the title row's name (headerName)
	Presence string // live.Presence when it is "active" or "away", else ""
	Line2    string // "@handle · pronouns  APP  external  deactivated"
	Title    string
	// Huddle, Status and DND are the status block's rows, "" for one the
	// dialog leaves out. HuddleLink says the huddle link may be copied
	// (HuddleLinkOffered).
	Huddle, Status, DND string
	HuddleLink          bool
	// LocalTime, Email and Phone are the details' rows.
	LocalTime, Email, Phone string
	// Loading says the fetch has not answered; Failed is its error line.
	Loading bool
	Failed  string
}

// Page is the dialog as the page shows it, for live: the rows layout
// draws, without the box. It records live as a frame does, so
// HuddleLinkOffered answers for what the page shows.
func (m *Model) Page(live Live) PageCard {
	m.lastLive = live
	c := PageCard{Name: m.headerName(), Line2: m.line2Text()}
	if live.Presence == "active" || live.Presence == "away" {
		c.Presence = live.Presence
	}
	st, now := live.Status, live.Now
	if st.InHuddle(now) {
		c.Huddle = peerstatus.HuddleGlyph + " In a huddle"
		c.HuddleLink = m.HuddleLinkOffered()
	}
	if st.HasStatus(now) {
		c.Status = strings.TrimSpace(st.StatusGlyph(now) + " " + st.Text)
	}
	if st.InDND(now) {
		c.DND = peerstatus.DNDGlyph + " Do not disturb"
		if !st.DNDEnd.IsZero() {
			c.DND += " until " + st.DNDEnd.In(now.Location()).Format(messages.TimestampLayout())
		}
	}
	switch m.state {
	case stateLoading:
		c.Loading = true
		return c
	case stateFailed:
		c.Failed = errorLine(m.err)
		return c
	}
	c.Title = m.profile.Title
	if m.profile.TZ != "" {
		c.LocalTime = formatLocalTime(now, m.profile.TZOffset, m.profile.TZAbbrev)
	}
	c.Email, c.Phone = m.profile.Email, m.profile.Phone
	return c
}
