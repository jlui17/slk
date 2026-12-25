package gui

import (
	"fmt"
	"strings"

	"github.com/gammons/slk/internal/core/blocks"
)

// ActionAppHomeTab shows an app's direct message's Home or Messages tab,
// as m does in slk's terminal. Its target names the app's direct message.
const ActionAppHomeTab = "apphome-tab"

// AppHomeTab names the tab: "home" or "messages".
type AppHomeTab struct {
	Tab string `json:"tab"`
}

// ActionAppHomePress presses a button on an app's Home, or chooses an
// option of a select there, as Enter on it does in slk's terminal. Its
// target names the app's direct message.
const ActionAppHomePress = "apphome-press"

// AppHomePress names the control as the page drew it: the Home's view,
// the control's block and action ids, and Drawn, its HomeControl.Drawn,
// so slk presses nothing the app redrew since. Value is the option
// chosen in a select, "" for a button; Confirmed says the page asked a
// button's question and was answered yes.
type AppHomePress struct {
	View      string `json:"view"`
	Block     string `json:"block"`
	Action    string `json:"action"`
	Drawn     string `json:"drawn"`
	Value     string `json:"value"`
	Confirmed bool   `json:"confirmed"`
}

// AppHome is an app's Home tab as the page draws it, in the channel
// column in place of the app's direct message. The zero AppHome means
// slk does not show a Home, and its part is empty.
type AppHome struct {
	TeamID, ChannelID, ViewID, AppName string
	Loading                            bool
	// Messages says the app has a Messages tab, so the tabs show.
	Messages bool
	Blocks   []HomeBlock

	UserNames, ChannelNames, UserGroups map[string]string
	EmojiCustoms                        map[string]string
}

// HomeBlock is one block of the Home and the controls in it.
type HomeBlock struct {
	Block    blocks.Block
	Controls []HomeControl
}

// HomeControl is a button or a select on the Home.
type HomeControl struct {
	Block, Action, Type string
	// Supported says slk can act on it; another shows as needing Slack.
	Supported   bool
	Label       string
	Style       string // "primary", "danger" or ""
	URL         string // a link button's
	Options     []FormOption
	Chosen      int // the option a select shows, -1 for none
	Placeholder string
	Confirm     *HomeConfirm
	// Drawn is a digest of everything slk draws or sends for the control
	// (its label, value, url, style, options and question): a press
	// carries it back.
	Drawn string
}

// HomeConfirm is a button's question before it is pressed, in the app's
// words.
type HomeConfirm struct{ Title, Text, Yes, No string }

// AppTabs is the tab row over an app's direct message while it shows its
// Messages tab. The zero AppTabs draws none.
type AppTabs struct{ TeamID, ChannelID string }

const (
	partAppHome = "view-apphome"
	partAppTabs = "apptabs"
)

// SetAppHome renders h into the Home's part.
func (s *Store) SetAppHome(h AppHome) {
	emptied := s.since()
	s.keep(emptied, s.render(partAppHome, "the app's Home", func() (string, map[string]imageRef) { return renderAppHome(h) }))
}

// SetAppTabs renders t into the tab row's part.
func (s *Store) SetAppTabs(t AppTabs) {
	emptied := s.since()
	s.keep(emptied, s.render(partAppTabs, "the app's tabs", func() (string, map[string]imageRef) { return renderAppTabs(t, "messages"), nil }))
}

// renderAppTabs is the Home and Messages tabs, shown the one current.
func renderAppTabs(t AppTabs, current string) string {
	if t.ChannelID == "" {
		return ""
	}
	var b strings.Builder
	fmt.Fprintf(&b, `<nav class="apptabs" aria-label="Tabs" data-team="%s" data-channel="%s">`, esc(t.TeamID), esc(t.ChannelID))
	for _, tab := range [][2]string{{"home", "Home"}, {"messages", "Messages"}} {
		cur := ""
		if tab[0] == current {
			cur = ` aria-current="page"`
		}
		fmt.Fprintf(&b, `<button type="button" class="apptab" data-tab="%s"%s>%s</button>`, tab[0], cur, tab[1])
	}
	b.WriteString(`</nav>`)
	return b.String()
}

// renderAppHome is the Home's part: a header naming the app, with the
// tabs when the app has a Messages tab, then its blocks as a message's
// blocks draw, each button or select a row the page's keys move
// between. Every string came from the app and is escaped.
func renderAppHome(h AppHome) (string, map[string]imageRef) {
	if h.ChannelID == "" {
		return "", nil
	}
	r := &renderer{t: Thread{
		TeamID: h.TeamID, UserNames: h.UserNames, ChannelNames: h.ChannelNames, UserGroups: h.UserGroups, EmojiCustoms: h.EmojiCustoms,
	}, images: map[string]imageRef{}}
	var b strings.Builder
	fmt.Fprintf(&b, `<div class="vw home" data-view="apphome" data-team="%s" data-channel="%s" data-home-view="%s">`, esc(h.TeamID), esc(h.ChannelID), esc(h.ViewID))
	fmt.Fprintf(&b, `<header class="head-in" data-title="%s"><span class="chan">%s</span>`, esc(h.AppName), esc(h.AppName))
	if h.Messages {
		b.WriteString(renderAppTabs(AppTabs{h.TeamID, h.ChannelID}, "home"))
	}
	b.WriteString(`</header><div class="hbody">`)
	switch {
	case h.Loading:
		b.WriteString(`<p class="empty">Loading ` + esc(h.AppName) + `'s Home…</p>`)
	case h.ViewID == "":
		b.WriteString(`<p class="empty">` + esc(h.AppName) + ` has not set up a Home.</p>`)
	}
	for _, hb := range h.Blocks {
		bl := hb.Block
		switch v := bl.(type) {
		case blocks.ActionsBlock:
			bl = nil // its controls are rows of their own
		case blocks.SectionBlock:
			if _, ok := v.Accessory.(blocks.ImageAccessory); !ok {
				v.Accessory = nil
			}
			bl = v
		}
		if bl != nil {
			b.WriteString(`<div class="hblock">` + r.blocks([]blocks.Block{bl}) + `</div>`)
		}
		for _, c := range hb.Controls {
			b.WriteString(r.homeControl(c))
		}
	}
	b.WriteString(`</div></div>`)
	return b.String(), r.images
}

// homeControl is one control as a row: a button with its label, a link
// button with the mark of a link, a select with its options, or one slk
// cannot act on, which says so.
func (r *renderer) homeControl(c HomeControl) string {
	var b strings.Builder
	kind := "button"
	switch {
	case !c.Supported:
		kind = "needs-slack"
	case c.Type == "static_select":
		kind = "select"
	case c.URL != "":
		kind = "link"
	}
	fmt.Fprintf(&b, `<div class="vrow hrow" data-key="%s/%s" data-block="%s" data-action="%s" data-kind="%s" data-drawn="%s"`, esc(c.Block), esc(c.Action), esc(c.Block), esc(c.Action), kind, esc(c.Drawn))
	if q := c.Confirm; q != nil {
		fmt.Fprintf(&b, ` data-ask-title="%s" data-ask-text="%s" data-ask-yes="%s"`, esc(q.Title), esc(q.Text), esc(q.Yes))
	}
	b.WriteString(`>`)
	label := r.plainText(c.Label)
	if label == "" {
		label = esc(strings.ReplaceAll(c.Type, "_", " ")) // a control with no words of its own: a datepicker
	}
	switch kind {
	case "select":
		b.WriteString(`<select class="hsel" aria-label="` + esc(c.Placeholder) + `">`)
		if c.Chosen < 0 {
			b.WriteString(`<option value="" disabled selected>` + esc(c.Placeholder) + `</option>`)
		}
		for i, o := range c.Options {
			sel := ""
			if i == c.Chosen {
				sel = " selected"
			}
			b.WriteString(`<option value="` + esc(o.Value) + `"` + sel + `>` + esc(o.Text) + `</option>`)
		}
		b.WriteString(`</select>`)
	case "needs-slack":
		b.WriteString(`<span class="btn hbtn" role="button" aria-disabled="true">` + label + `</span><span class="hnote">needs Slack</span>`)
	default:
		cls := "btn hbtn"
		switch c.Style {
		case "primary":
			cls += " main"
		case "danger":
			cls += " warn"
		}
		b.WriteString(`<span class="` + cls + `" role="button">` + label)
		if kind == "link" {
			b.WriteString(` <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5H3.5v9h9V10M9 3.5h3.5V7M12.5 3.5 7 9"/></svg>`)
		}
		b.WriteString(`</span>`)
		if kind == "link" {
			b.WriteString(`<span class="hnote">` + esc(c.URL) + `</span>`)
		}
	}
	b.WriteString(`</div>`)
	return b.String()
}
