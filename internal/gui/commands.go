package gui

import (
	"crypto/rand"
	"fmt"
	"net/http"
	"os"
	"strings"
	"sync"
)

// slk's own commands on the page (header.js): the menus on the two
// headers, the star on the conversation's, and the keys slk has for them.

// ActionCommand runs one of slk's own commands, by name, through slk's
// own code for it. Only the names below run; slk refuses any other.
const ActionCommand = "command"

// The commands the page runs, by the name the page sends.
const (
	CommandAgent   = "agent"       // :agent, mark or unmark the open thread as the agent's thread
	CommandRetitle = "retitle"     // :retitle, name the herdr tab from the open thread
	CommandReload  = "reload"      // ctrl+r and :reload, reconnect to Slack
	CommandHuddle  = "huddle"      // H and :huddle, copy the conversation's huddle link
	CommandSave    = "save-thread" // S, save the open thread as a Markdown file
)

// Command is a command's own field: its name.
type Command struct {
	Name string `json:"name"`
	// Marked is, for :agent, whether the menu showed the thread marked:
	// the command is a toggle, so slk runs it only while the mark is
	// still what the user saw.
	Marked bool `json:"marked"`
}

// ActionStar stars or unstars the conversation slk shows, as a click on
// the star in slk's header does.
const ActionStar = "star"

// Star is a star's own field: the state the page asks for.
type Star struct {
	Starred bool `json:"starred"`
}

// ActionHideAuthor hides the author of the message the action names, in
// its conversation or everywhere in the workspace: the answer to
// :suppress's question.
const ActionHideAuthor = "hide-author"

// HideAuthor is a hide's own field: where.
type HideAuthor struct {
	Everywhere bool `json:"everywhere"`
}

// ActionHiddenList asks slk for its list of hidden people (:suppressed),
// which the hidden part then carries.
const ActionHiddenList = "hidden-list"

// ActionUnhide removes one rule from that list, as Backspace on it in
// :suppressed does. It names the rule by its author and conversation ("",
// everywhere).
const ActionUnhide = "unhide-author"

// Unhide is an unhide's own fields. The rule's conversation is "in": an
// action's "channel" is its target's.
type Unhide struct {
	Author  string `json:"author"`
	Channel string `json:"in"`
}

// Commands is what the headers' controls need: where the commands apply
// and the state they show.
type Commands struct {
	TeamID string
	// Workspace is the workspace's name, for "Everywhere in <name>".
	Workspace string
	// ChannelID is the conversation slk shows ("" for none), Where how
	// slk names it in a hide ("in #general"), Starred its star.
	ChannelID    string
	ChannelWhere string
	Starred      bool
	// ThreadChannelID and ThreadTS are the thread open in slk, ThreadWhere
	// its conversation as a hide names it, and AgentMarked whether
	// :agent marked it. Herdr says slk runs in a herdr pane, where
	// :agent and :retitle can work: elsewhere (slk gui) they only refuse,
	// and the thread's menu leaves them out.
	ThreadChannelID string
	ThreadTS        string
	ThreadWhere     string
	AgentMarked     bool
	Herdr           bool
	// Saved is the thread file slk saved last for the page, "" for none:
	// its id under saved/ and its name.
	SavedID, SavedName string
}

const partCommands = "commands"

// SetCommands renders c into the commands part and keeps it when it
// differs from the one held.
func (s *Store) SetCommands(c Commands) {
	emptied := s.since()
	s.keep(emptied, s.render(partCommands, "the commands", func() (string, map[string]imageRef) { return renderCommands(c), nil }))
}

// renderCommands is the commands part: data for the page's script, never
// shown as it is. Each column's entry names the place it is for, as
// slk.place names a column.
func renderCommands(c Commands) string {
	var b strings.Builder
	fmt.Fprintf(&b, `<div data-workspace="%s"`, esc(c.Workspace))
	if c.SavedID != "" {
		fmt.Fprintf(&b, ` data-saved="%s" data-saved-name="%s"`, esc(c.SavedID), esc(c.SavedName))
	}
	b.WriteString(`>`)
	if c.ChannelID != "" {
		fmt.Fprintf(&b, `<i data-col="channel" data-place="%s" data-where="%s"%s></i>`,
			esc(c.TeamID+" "+c.ChannelID+"/"), esc(c.ChannelWhere), dataFlag(c.Starred, "starred"))
	}
	if c.ThreadTS != "" {
		fmt.Fprintf(&b, `<i data-col="thread" data-place="%s" data-where="%s"%s%s></i>`,
			esc(c.TeamID+" "+c.ThreadChannelID+"/"+c.ThreadTS), esc(c.ThreadWhere), dataFlag(c.AgentMarked, "agent"), dataFlag(c.Herdr, "herdr"))
	}
	b.WriteString(`</div>`)
	return b.String()
}

// dataFlag is a data attribute that is there when on.
func dataFlag(on bool, name string) string {
	if on {
		return ` data-` + name + `="1"`
	}
	return ""
}

// Hidden is slk's list of hidden people for the active workspace, as
// :suppressed lists them.
type Hidden struct {
	TeamID string
	Rules  []HiddenRule
}

// HiddenRule is one hidden person: who and where, in slk's words, and
// the author and conversation that name the rule.
type HiddenRule struct {
	Who, Where      string
	Author, Channel string
}

const partHidden = "hidden"

// SetHidden renders h into the hidden part and keeps it when it differs.
func (s *Store) SetHidden(h Hidden) {
	emptied := s.since()
	s.keep(emptied, s.render(partHidden, "the hidden people", func() (string, map[string]imageRef) { return renderHidden(h), nil }))
}

func renderHidden(h Hidden) string {
	var b strings.Builder
	fmt.Fprintf(&b, `<div data-team="%s">`, esc(h.TeamID))
	for _, r := range h.Rules {
		fmt.Fprintf(&b, `<i data-author="%s" data-channel="%s" data-who="%s" data-where="%s"></i>`, esc(r.Author), esc(r.Channel), esc(r.Who), esc(r.Where))
	}
	b.WriteString(`</div>`)
	return b.String()
}

// savedFiles is the thread files slk saved for the page, by id, which the
// page downloads from saved/<id>: slk may run where the browser cannot
// reach its files (in docker), so the page gets the file from slk. Only
// the newest few are kept.
type savedFiles struct {
	mu    sync.Mutex
	files []savedFile
}

type savedFile struct{ id, name, path string }

const savedKept = 8

// AddSaved offers the file slk saved at path to the page, under name,
// and returns its id under saved/.
func (s *Store) AddSaved(name, path string) string {
	f := &s.saved
	f.mu.Lock()
	defer f.mu.Unlock()
	id := rand.Text()
	f.files = append(f.files, savedFile{id: id, name: name, path: path})
	if len(f.files) > savedKept {
		f.files = f.files[len(f.files)-savedKept:]
	}
	return id
}

func (f *savedFiles) get(id string) (savedFile, bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, s := range f.files {
		if s.id == id {
			return s, true
		}
	}
	return savedFile{}, false
}

// serveSaved serves a file slk saved for the page, as a download.
// Any other id is not found, so the path serves nothing else of slk's
// machine.
func (s *Server) serveSaved(w http.ResponseWriter, r *http.Request) {
	f, ok := s.store.saved.get(r.PathValue("id"))
	if !ok {
		http.NotFound(w, r)
		return
	}
	body, err := os.ReadFile(f.path)
	if err != nil {
		http.Error(w, "slk could not read the file it saved.", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "text/markdown; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", f.name))
	_, _ = w.Write(body)
}
