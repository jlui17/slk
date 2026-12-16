package gui

import (
	"encoding/json"
	"fmt"
	"html"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/debuglog"
)

// ActionProfile asks slk for a person's profile, for the page's card:
// the author of the message the target names (User empty), as slk's K
// shows the selected message's author, or a person that message
// mentions (User), as a click on the mention shows them. slk answers in
// the profile part under the action's id, then again once Slack's
// answer to the fetch comes.
const ActionProfile = "profile"

// ProfileOf is a profile's own field: the person a mention names, empty
// for the message's author.
type ProfileOf struct {
	User string `json:"user"`
}

// ActionCopyProfile copies the email or the huddle link of the person
// the page's card shows, through slk's copy, as e and c do on slk's K
// card. The target names the workspace.
const ActionCopyProfile = "copy-profile"

// What a copy-profile copies (CopyProfile.What).
const (
	CopyEmail  = "email"
	CopyHuddle = "huddle"
)

// CopyProfile is a copy-profile's own fields.
type CopyProfile struct {
	User string `json:"user"`
	What string `json:"what"`
}

// ActionPeopleList asks slk for the people the page's New message picker
// offers: slk takes them as its Ctrl+N picker takes them each time it
// opens. The target names the workspace.
const ActionPeopleList = "people-list"

// ActionOpenDirectMessage opens the direct message with one person, or
// the group message with several, as Enter in slk's Ctrl+N picker does:
// Slack opens it (or finds it), and slk switches to it. The target names
// the workspace.
const ActionOpenDirectMessage = "open-direct-message"

// OpenDirectMessage is an open-direct-message's own fields: the people,
// by id, and the names the page showed them by, which slk checks are
// still its own names for them.
type OpenDirectMessage struct {
	Users []string `json:"users"`
	Names []string `json:"names"`
}

// personMention is an @person mention: the mention's chip, as a button
// that opens the person's card (people.js).
func personMention(id, label string) string {
	return `<button type="button" class="mention" data-user="` + esc(id) + `">` + esc(label) + `</button>`
}

// drawnPerson finds a person mention in a message's HTML: its user id,
// escaped.
var drawnPerson = regexp.MustCompile(`<button type="button" class="mention" data-user="([^"]*)">`)

// MentionedPerson reports whether m, drawn as the page draws it, shows a
// mention of the person id. slk shows the card only for a person the
// page drew as a mention in the message it names, or its author.
func MentionedPerson(m core.MessageItem, id string) (ok bool) {
	defer func() {
		// The part drew this message under Store.render's recover; a
		// message it could not draw mentions nobody.
		if p := recover(); p != nil {
			debuglog.Notify("thread page: find a person mention: %v", p)
			ok = false
		}
	}()
	r := &renderer{t: Thread{Now: time.Now()}, images: map[string]imageRef{}}
	for _, found := range drawnPerson.FindAllStringSubmatch(r.message(m, false), -1) {
		if html.UnescapeString(found[1]) == id {
			return true
		}
	}
	return false
}

// Card is a person's profile as the page's card shows it: the rows of
// slk's K card, in words.
type Card struct {
	ID     string // the profile action's, so only the page that asked opens it
	TeamID string
	UserID string
	// Name is slk's own name for the person: what Message names them by.
	Name string
	// Heading is the card's title: the profile's display name, else its
	// real name, else its handle.
	Heading  string
	Presence string // "active", "away", or "" when unknown
	Line2    string // "@handle · pronouns", and APP, external, deactivated
	Title    string
	// Huddle, Status and DND are the status rows, "" for none;
	// HuddleLink says slk can copy the huddle's link.
	Huddle, Status, DND string
	HuddleLink          bool
	LocalTime           string
	Email, Phone        string
	Loading             bool
	Failed              string // why the fetch failed
	// SlackURL is the person's profile in Slack's web app.
	SlackURL string
}

const partProfile = "profile"

// SetProfileCard renders c into the profile part and keeps it when it
// differs from the one held. The zero Card empties it: no card is open.
func (s *Store) SetProfileCard(c Card) {
	emptied := s.since()
	s.keep(emptied, s.render(partProfile, "the profile", func() (string, map[string]imageRef) { return renderCard(c), nil }))
}

// renderCard is the profile part: the card's heading and rows. The page
// adds its buttons. Every string from Slack is escaped.
func renderCard(c Card) string {
	if c.ID == "" {
		return ""
	}
	var b strings.Builder
	fmt.Fprintf(&b, `<div class="pcard" data-id="%s" data-team="%s" data-user="%s" data-name="%s" data-email="%t" data-huddle="%t" data-url="%s">`,
		esc(c.ID), esc(c.TeamID), esc(c.UserID), esc(c.Name), c.Email != "", c.HuddleLink, esc(c.SlackURL))
	b.WriteString(`<div class="pc-head"><h2 class="pc-name">` + esc(c.Heading) + `</h2>`)
	if c.Presence != "" {
		shape := svgAway
		if c.Presence == "active" {
			shape = svgActive
		}
		fmt.Fprintf(&b, `<span class="pc-pres">%s<span>%s</span></span>`, shape, esc(presenceWord(c.Presence)))
	}
	b.WriteString(`</div>`)
	row := func(class, text string) {
		if text != "" {
			b.WriteString(`<p class="` + class + `">` + esc(text) + `</p>`)
		}
	}
	row("pc-sub", c.Line2)
	row("pc-title", c.Title)
	if c.Huddle != "" || c.Status != "" || c.DND != "" {
		b.WriteString(`<div class="pc-status">`)
		row("pc-row", c.Huddle)
		row("pc-row", c.Status)
		row("pc-row", c.DND)
		b.WriteString(`</div>`)
	}
	switch {
	case c.Loading:
		b.WriteString(`<p class="pc-wait">Loading profile…</p>`)
	case c.Failed != "":
		b.WriteString(`<p class="pc-wait">` + esc(c.Failed) + `</p>`)
	default:
		b.WriteString(`<dl class="pc-details">`)
		detail := func(label, value string) {
			if value != "" {
				b.WriteString(`<dt>` + label + `</dt><dd>` + esc(value) + `</dd>`)
			}
		}
		detail("Local time", c.LocalTime)
		detail("Email", c.Email)
		detail("Phone", c.Phone)
		b.WriteString(`</dl>`)
	}
	b.WriteString(`</div>`)
	return b.String()
}

// presenceWord is the word beside the presence shape, as slk's card
// writes it.
func presenceWord(p string) string {
	if p == "active" {
		return "Active"
	}
	return "Away"
}

// People is what the page's New message picker searches: the people
// slk's Ctrl+N picker offers in the active workspace.
type People struct {
	TeamID string
	// Find is the picker's list for query, in its order. It runs on the
	// server's goroutines and reads nothing of slk's but a copy.
	Find func(query string) []Person
}

// Person is one person the picker offers.
type Person struct {
	ID string
	// Name is slk's name for them, which the picker shows and the open
	// names them by; Handle their handle when it differs.
	Name, Handle string
	External     bool
	Presence     string // active, away or dnd: the list's shape
}

// partPeople is the picker's list: a new version tells an open picker to
// search again. The page shows nothing of it.
const partPeople = "people"

// peopleIndex is the People slk last fed, and its version.
type peopleIndex struct {
	People
	gen uint64
}

// SetPeople makes p what the page's New message picker searches and
// moves the people part, so an open picker searches again.
func (s *Store) SetPeople(p People) {
	emptied := s.since()
	s.mu.Lock()
	idx := &peopleIndex{People: p}
	if old := s.finder.people; old != nil {
		idx.gen = old.gen + 1
	}
	if s.emptied == emptied && s.readers > 0 {
		s.finder.people = idx
	}
	s.mu.Unlock()
	s.keep(emptied, rendered{name: partPeople, html: fmt.Sprintf(`<i data-team="%s" data-gen="%d"></i>`, esc(p.TeamID), idx.gen)})
}

// peopleIndex is what the picker searches, or nil when slk has fed none
// since the last reader left.
func (s *Store) peopleIndex() *peopleIndex {
	s.mu.Lock()
	defer s.mu.Unlock()
	if p, ok := s.parts[partPeople]; !ok || p.html == "" {
		return nil
	}
	return s.finder.people
}

// personShown is a row as the picker shows it.
type personShown struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	HTML string `json:"html"`
}

// peopleResults is how many rows one answer holds at most.
const peopleResults = 200

// peopleSearch answers the picker's search for ?q= as JSON, in the
// picker's order. 404 until the page's people-list action has slk feed a
// list.
func (s *Server) peopleSearch(w http.ResponseWriter, r *http.Request) {
	idx := s.store.peopleIndex()
	if idx == nil || idx.Find == nil {
		http.NotFound(w, r)
		return
	}
	people := idx.Find(r.URL.Query().Get("q"))
	out := struct {
		Team string        `json:"team"`
		Rows []personShown `json:"rows"`
	}{Team: idx.TeamID, Rows: make([]personShown, 0, min(len(people), peopleResults))}
	for _, p := range people[:min(len(people), peopleResults)] {
		out.Rows = append(out.Rows, personShown{ID: p.ID, Name: p.Name, HTML: renderPerson(p)})
	}
	body, _ := json.Marshal(out)
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(body)
}

// renderPerson is a picker row's inside: the list's presence shape, the
// name, the handle when it differs, and "external" for a guest from
// another organisation, as slk's picker marks one.
func renderPerson(p Person) string {
	var b strings.Builder
	if p.Presence == "" {
		b.WriteString(`<span class="g" aria-hidden="true"></span>`) // unknown: no shape, rather than away's
	} else {
		b.WriteString(rowShape(ListRow{Type: "dm", Presence: p.Presence}))
	}
	b.WriteString(`<span class="nm">` + esc(p.Name) + `</span>`)
	if p.Handle != "" && p.Handle != p.Name {
		b.WriteString(`<span class="sec">@` + esc(p.Handle) + `</span>`)
	}
	if p.External {
		b.WriteString(`<span class="why">external</span>`)
	}
	return b.String()
}
