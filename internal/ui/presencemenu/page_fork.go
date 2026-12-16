package presencemenu

import (
	"time"

	"github.com/gammons/slk/internal/core"
)

// PageRow is one row of the presence menu as slk's web page offers it:
// the rows Ctrl+S lists, in its order, each named by a kind the page
// sends back with the row's label.
type PageRow struct {
	Kind    string
	Label   string
	Current bool
	Minutes int                // a snooze's
	Recent  *core.RecentStatus // a recent status's
}

// pageKinds names each menu action for the page.
var pageKinds = map[core.PresenceAction]string{
	ActionSetActive:    "active",
	ActionSetAway:      "away",
	ActionSetWFH:       "wfh",
	ActionSetVacation:  "vacation",
	ActionSetCustom:    "set-status",
	ActionSetRecent:    "recent",
	ActionSnooze:       "snooze",
	ActionCustomSnooze: "snooze-custom",
	ActionClearStatus:  "clear-status",
	ActionEndDND:       "end-dnd",
}

// PageRows is the rows Ctrl+S would open with for this state, through
// the menu's own buildItems, so the page offers exactly what the
// terminal does. dndEnabled and dndEnd are read as OpenWith reads them.
func PageRows(presence string, dndEnabled bool, dndEnd, now time.Time, statusText, statusEmoji, statusName string, recent []core.RecentStatus) []PageRow {
	dndActive := dndEnabled && (dndEnd.IsZero() || now.Before(dndEnd))
	items := buildItems(presence, dndActive, now, statusText, statusEmoji, statusName, recent)
	rows := make([]PageRow, len(items))
	for i, it := range items {
		rows[i] = PageRow{Kind: pageKinds[it.action], Label: it.label, Current: it.current, Minutes: it.minutes, Recent: it.recent}
	}
	return rows
}

// PageAction is the menu action of a page kind.
func PageAction(kind string) (core.PresenceAction, bool) {
	for a, k := range pageKinds {
		if k == kind {
			return a, true
		}
	}
	return 0, false
}
