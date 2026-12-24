package ui

import (
	"fmt"
	"strings"
	"unicode"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// pageOpenSearchResult is Enter on a result in slk's search
// (handleWorkspaceSearchMode's select), for the result the page's search
// opened: a message in the conversation slk shows is selected there
// (completePendingLinkNav), one in another conversation slk knows is
// reached by switching to it with the message pending, and one in a
// channel the user is not in is refused, where the terminal toasts. It
// keeps slk's focus where it is and its mode (threadPage.linkNav and
// KeepFocus); the terminal's search closes into normal mode and
// moves the focus to the messages.
//
// It is refused while slk is busy in the terminal (pageTerminalBusy),
// with the words opening a conversation from the list is refused with.
func (a *App) pageOpenSearchResult(act gui.Action) (tea.Cmd, pageOutcome) {
	if why := a.pageTerminalBusy(true); why != "" {
		return nil, refused(why)
	}
	if act.ChannelID == "" || act.MessageTS == "" {
		return nil, refused("Pick a result to open.")
	}
	done := pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	nav := &pendingLinkNav{Location: Location{
		TeamID:    ids.TeamID(a.activeTeamID),
		ChannelID: ids.ChannelID(act.ChannelID),
		MessageTS: ids.MessageTS(act.MessageTS),
		ThreadTS:  ids.ThreadTS(act.ThreadTS),
	}}
	a.threadPage.linkNav = nav
	if act.ChannelID == a.activeChannelID {
		a.pendingLinkNav = nav
		return a.completePendingLinkNav(a.activeChannelID, true), done
	}
	name, chType, ok := a.channels.Lookup(ids.ChannelID(act.ChannelID))
	if !ok {
		return nil, refused(fmt.Sprintf("You are not in #%s, so slk cannot open this message. Join it from Jump first.", act.Args.(*gui.OpenSearchResult).Name))
	}
	a.pendingLinkNav = nav
	cmd, _ := reduceChannels(a, ChannelSelectedMsg{ID: act.ChannelID, Name: name, Type: chType, KeepFocus: true})
	return cmd, done
}

// searchPart hands the store what the page's search runs: slk's search
// service for the active workspace. It renders nothing, and feeds again
// only when the workspace changes.
type searchPart struct {
	fed  bool
	team string
}

func (s *searchPart) forget() { s.fed = false }

func (s *searchPart) feed(a *App) {
	if s.fed && s.team == a.activeTeamID {
		return
	}
	s.fed, s.team = true, a.activeTeamID
	svc := a.searchSvc
	if svc == nil || a.activeTeamID == "" {
		a.threadPage.store.SetSearch(gui.Search{TeamID: a.activeTeamID})
		return
	}
	a.threadPage.store.SetSearch(gui.Search{
		TeamID:  a.activeTeamID,
		Clock24: messages.Clock24(),
		Run:     func(query string) gui.SearchFound { return pageSearchFound(query, svc.SearchWorkspace(query)) },
	})
}

// pageSearchFound is the answer slk's search service gave for query, as
// the page shows it: the terminal's results, with the words the
// terminal's search marks (workspaceHighlightTerms, HighlightSearchTerms)
// marked.
func pageSearchFound(query string, msg core.Msg) gui.SearchFound {
	m, ok := msg.(WorkspaceSearchResultsMsg)
	switch {
	case !ok:
		return gui.SearchFound{Err: "slk's search did not answer."}
	case m.Err != nil:
		return gui.SearchFound{Err: pageSafeText("Search failed: " + m.Err.Error())}
	}
	terms := workspaceHighlightTerms(query)
	found := gui.SearchFound{Total: m.Total, Hits: make([]gui.SearchHit, len(m.Items))}
	for i, it := range m.Items {
		found.Hits[i] = gui.SearchHit{
			ChannelID:   it.ChannelID,
			ChannelName: it.ChannelName,
			IsDM:        it.IsDM,
			UserName:    it.UserName,
			TS:          it.TS,
			ThreadTS:    it.ThreadTS,
			Text:        searchRuns(it.Text, terms),
		}
	}
	return found
}

// The marks pageSearchFound has the terminal's highlighter put around a
// match: control runes, which searchRuns takes out of the text first.
const (
	hitOpen  = "\x1e"
	hitClose = "\x1f"
)

// searchRuns is text in runs, those the terminal's search would light up
// marked. The page keeps the text's line breaks, where the terminal's
// two snippet lines flatten them.
func searchRuns(text string, terms []string) []gui.TextRun {
	clean := strings.Map(func(r rune) rune {
		if r != '\n' && unicode.IsControl(r) {
			return -1
		}
		return r
	}, text)
	marked := messages.HighlightSearchTerms(clean, terms, hitOpen, hitClose)
	var runs []gui.TextRun
	for marked != "" {
		before, rest, found := strings.Cut(marked, hitOpen)
		if before != "" {
			runs = append(runs, gui.TextRun{Text: before})
		}
		if !found {
			break
		}
		hit, after, _ := strings.Cut(rest, hitClose)
		if hit != "" {
			runs = append(runs, gui.TextRun{Text: hit, Hit: true})
		}
		marked = after
	}
	return runs
}
