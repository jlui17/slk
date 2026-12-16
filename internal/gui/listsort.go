package gui

import (
	"fmt"
	"strings"
)

// ActionDMOrder sets the order of the Direct Messages section, as the
// sort control on slk's sidebar header does: by recent activity, or by
// name. The page sends the order it asks for, not a flip, so two clicks
// that cross a change made in the terminal land where the reader meant.
const ActionDMOrder = "dm-order"

// DMOrder is ActionDMOrder's fields.
type DMOrder struct {
	Recent bool `json:"recent"`
}

// writeListSort writes the Direct Messages section's order control, after
// its header: the order it is in, as a word, on a button that asks for
// the other. Any other section ("" sort) gets nothing.
func writeListSort(b *strings.Builder, sort string) {
	var label, title string
	switch sort {
	case "recent":
		label, title = "Recent", "Ordered by recent activity. Click to order by name."
	case "az":
		label, title = "A–Z", "Ordered by name. Click to order by recent activity."
	default:
		return
	}
	fmt.Fprintf(b, `<button type="button" class="lsort" data-sort="%s" title="%s" aria-label="%s" tabindex="-1">%s</button>`, sort, title, title, label)
}
