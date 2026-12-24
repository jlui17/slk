package blockkittest

import (
	"fmt"
	"strings"

	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// reportFolds are the folds of ContainerReport: each one's title, its
// subtitle and its items, a link and a sentence each.
var reportFolds = [...]struct {
	title, subtitle string
	items           [][2]string
}{
	{"Shipped: 4 kiosk fixes", "Merged since Monday", [][2]string{
		{"Receipt printer retry", "the kiosk tries the printer three times before it shows the paper-out screen."},
		{"Dock map tiles", "the map loads its tiles from the kiosk's own disk when the harbor network drops."},
		{"Card reader timeout", "a card left in the reader past a minute is given back with a tone."},
		{"Night dimming", "the screen dims at sunset by the harbor's clock, not the kiosk's."},
	}},
	{"In review: 3 changes", "Waiting on a second reader", [][2]string{
		{"Rental receipts by email", "a rider can ask for the receipt by email in place of paper."},
		{"Spanish and Mandarin screens", "the language is picked on the first screen and kept until the rental ends."},
		{"Low-battery warning", "a bike under a fifth of its charge shows amber on the dock map."},
	}},
	{"Blocked: 2 questions", "Needs an answer from the dock team", [][2]string{
		{"Pier 9 power", "the new kiosk needs an outlet the pier does not have yet."},
		{"Refund limit", "the kiosk refunds up to a day's rental, and nobody has said who approves more."},
	}},
}

// ContainerReport is the blocks of an app's long report as Slack sends
// them: three containers that fold and start shut, each holding a
// bulleted list of links with a sentence each, and a row of buttons
// under them.
func ContainerReport() []blockkit.Block {
	var folds []string
	for i, f := range reportFolds {
		var items []string
		for j, it := range f.items {
			items = append(items, fmt.Sprintf(`{"type":"rich_text_section","elements":[
				{"type":"link","url":"https://kiosk.example/changes/%d%d","text":%q},{"type":"text","text":%q}]}`, i+1, j+1, it[0], ": "+it[1]))
		}
		folds = append(folds, fmt.Sprintf(`{"type":"container","block_id":"fold%d","title":{"type":"plain_text","text":%q},
			"subtitle":{"type":"plain_text","text":%q},"is_collapsible":true,"default_collapsed":true,
			"child_blocks":[{"type":"rich_text","elements":[{"type":"rich_text_list","style":"bullet","elements":[%s]}]}]}`,
			i+1, f.title, f.subtitle, strings.Join(items, ",")))
	}
	return FromJSON(`[` + strings.Join(folds, ",") + `,
		{"type":"actions","block_id":"report","elements":[
			{"type":"button","action_id":"ack","text":{"type":"plain_text","text":"Mark as read"},"style":"primary"},
			{"type":"button","action_id":"mute","text":{"type":"plain_text","text":"Mute this report"}}]}]`)
}

// ContainerDigest is a container that does not fold, as wide as Slack's
// wide: an icon, a mrkdwn subtitle and a line under its header, holding
// a section of four fields and a context line.
func ContainerDigest() []blockkit.Block {
	return FromJSON(`[{"type":"container","block_id":"digest",
		"icon":{"type":"image","image_url":"https://kiosk.example/icons/harbor.png","alt_text":"Harbor"},
		"title":{"type":"plain_text","text":"Weekly digest"},
		"subtitle":{"type":"mrkdwn","text":"For *#kiosk-app*, the week of the regatta"},
		"width":"wide","has_header_divider":true,
		"child_blocks":[
			{"type":"section","fields":[
				{"type":"mrkdwn","text":"*Rentals*\n1,204"},{"type":"mrkdwn","text":"*New riders*\n86"},
				{"type":"mrkdwn","text":"*Kiosks down*\n1"},{"type":"mrkdwn","text":"*Open questions*\n2"}]},
			{"type":"context","elements":[{"type":"mrkdwn","text":"Sent every Friday at five."}]}]}]`)
}

// ContainerWithButton is a container that folds and starts open, holding
// a list, a section whose text mentions userID and links url, an image
// and a row with one button.
func ContainerWithButton(userID, url string) []blockkit.Block {
	return FromJSON(`[{"type":"container","block_id":"move",
		"title":{"type":"plain_text","text":"Pier 9 kiosk move"},"is_collapsible":true,
		"child_blocks":[
			{"type":"rich_text","elements":[{"type":"rich_text_list","style":"bullet","elements":[
				{"type":"rich_text_section","elements":[{"type":"text","text":"Unbolt the kiosk on Thursday"}]},
				{"type":"rich_text_section","elements":[{"type":"text","text":"Carry it to the new dock on Friday"}]}]}]},
			{"type":"section","block_id":"who","text":{"type":"mrkdwn","text":"<@` + userID + `> signs it off. The plan is <` + url + `|in the runbook>."}},
			{"type":"image","image_url":"https://kiosk.example/photos/pier9.png","alt_text":"The new dock at Pier 9"},
			{"type":"actions","block_id":"move-acts","elements":[
				{"type":"button","action_id":"approve","text":{"type":"plain_text","text":"Approve the move"},"style":"primary","value":"pier9"}]}]}]`)
}
