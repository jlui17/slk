package ui

import (
	"fmt"
	"hash/fnv"
	"strings"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/slackurl"
	"github.com/gammons/slk/internal/ui/messages"
)

// pageMessageMore answers the page's More menu for the message the
// action names, in the more part under the action's id: what c, O,
// alt+o, L and x would offer for that message selected in its pane, each
// read by the same function the key reads. Nothing goes to Slack.
func (a *App) pageMessageMore(act gui.Action) (tea.Cmd, pageOutcome) {
	msg, ok := a.pageMessage(act.Target)
	if !ok {
		return nil, refused("That message is no longer in the " + pageWhere(act.Target) + ".")
	}
	if strings.HasPrefix(msg.TS, "local:") {
		return nil, refused("This message is still being sent. Try again once it shows its time.")
	}
	m := gui.More{ID: act.ID, MessageTS: msg.TS, Own: a.isOwnMessage(msg)}
	pieces := messages.Copyables(msg)
	m.PiecesDigest = piecesDigest(pieces)
	// The rows of c's picker: a code block's own, the links' laid out
	// together as the picker lays them out.
	var links []messages.Link
	for _, c := range pieces {
		if c.Kind == messages.CopyableLink {
			links = append(links, c.Link)
		}
	}
	items := a.linkPickerItems(links)
	for _, c := range pieces {
		if c.Kind == messages.CopyableCodeBlock {
			item := codeBlockPickerItem(c.CodeBlock)
			m.Pieces = append(m.Pieces, gui.Piece{Code: true, Label: item.Label, Text: item.Display, Detail: item.Detail})
			continue
		}
		m.Pieces = append(m.Pieces, gui.Piece{Label: items[0].Label, Text: c.Text})
		items = items[1:]
	}
	m.HerdrTab, m.HerdrPane = a.herdrTabOpener != nil, a.herdrPaneOpener != nil
	for _, l := range herdrLinksOf(a, msg) {
		pl, _ := slackurl.Parse(l.URL)
		name, chType, _ := a.channels.Lookup(pl.ChannelID)
		m.Links = append(m.Links, gui.MoreLink{URL: l.URL, Where: channelDisplayName(name, chType)})
	}
	for _, g := range a.buildReactionGroups(msg.Reactions) {
		m.Reactions = append(m.Reactions, gui.Reacted{Emoji: g.Emoji, Names: g.Users, Count: g.Count})
	}
	if m.Own {
		for _, p := range messages.RemovablePreviews(msg) {
			m.Previews = append(m.Previews, gui.Preview{ID: p.AttachmentID, URL: p.URL, Label: p.Label()})
		}
	}
	more := partOf[*morePart](&a.threadPage)
	more.answer = m
	more.gen++
	return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// herdrLinksOf is the links O and alt+o offer for msg once slk runs in
// herdr (openLinksOfSelectedIn): those that open in slk, and none of
// slk's own slack:// links.
func herdrLinksOf(a *App, msg messages.MessageItem) []messages.Link {
	var out []messages.Link
	for _, l := range messages.MessageLinks(msg) {
		if a.linkOpensInApp(l.URL) && !isSlackSchemeLink(l.URL) {
			out = append(out, l)
		}
	}
	return out
}

// piecesDigest names a message's pieces for c (messages.Copyables): a
// copy of piece i is refused once they differ from the ones the page
// was shown.
func piecesDigest(pieces []messages.Copyable) string {
	h := fnv.New64a()
	for _, c := range pieces {
		fmt.Fprintf(h, "%d\x00%s\x00", c.Kind, c.Text)
	}
	return fmt.Sprintf("%016x", h.Sum64())
}

// morePart feeds the more part: slk's answer to the page's last
// message-more.
type morePart struct {
	answer gui.More
	gen    uint64 // moves with answer
	fed    uint64 // the gen it last fed, plus one; 0: none
}

func (m *morePart) forget() { m.fed = 0 }

func (m *morePart) feed(a *App) {
	if m.fed == m.gen+1 {
		return
	}
	m.fed = m.gen + 1
	a.threadPage.store.SetMore(m.answer)
}
