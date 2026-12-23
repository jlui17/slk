package herdr

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"time"

	"github.com/gammons/slk/internal/debuglog"
)

// watchRetryDelay paces reconnects after the subscription connection
// drops (herdr restart, transient socket error).
const watchRetryDelay = 5 * time.Second

// watchPollInterval paces the location polls that back up the event
// stream (see WatchFocus). Each poll costs two fresh connections in every
// slk pane, each through the host bridge's relay when slk runs in docker,
// so the poll is slow: events carry every focus change herdr 0.9.5 was
// seen to make, and the poll only bounds how long one made with no event
// goes unseen.
const watchPollInterval = 30 * time.Second

type subscribeParams struct {
	Subscriptions []subscription `json:"subscriptions"`
}

type subscription struct {
	Type string `json:"type"`
}

// paneLocation is where a pane currently sits and the two focus
// dimensions that decide whether the user is looking at it. Both are kept
// because focus events move one at a time.
type paneLocation struct {
	tabID       string
	workspaceID string
	wsFocused   bool
	tabFocused  bool
}

// viewed reports herdr's notion of the pane being looked at: its tab is
// the active tab of the focused workspace.
func (l paneLocation) viewed() bool { return l.wsFocused && l.tabFocused }

// WatchFocus invokes onViewChange (on the watcher's goroutine) with the
// pane's viewed state — whether its tab is the focused workspace's active
// tab — once at startup and on every transition after. Two consumers
// need it: herdr marks the pane's agent entry seen while it is viewed,
// wiping the unseen indicator even if the tracked thread is still unread,
// so the unviewed edge is the cue to re-assert it; and slk treats
// viewedness as the user having actually seen what the pane renders.
//
// onConnected (also on the watcher's goroutine, nil to skip) fires each
// time the subscription is established, the initial connection included.
// A reconnect means the server was restarting or unreachable, so any
// report sent in the gap is gone; the signal lets the UI republish the
// sidebar's current state instead of leaving it to the next organic
// report.
//
// One limit is inherent: herdr also treats a focused terminal window as
// part of being viewed, but publishes no event for terminal focus, so a
// seen-wipe caused purely by the user returning to the terminal window
// passes unnoticed until the next tab or workspace focus change.
//
// Viewedness is read from an events.subscribe stream, so a change lands
// the instant herdr sends its event. herdr 0.9.5 sends tab_focused /
// workspace_focused for the user navigating its TUI and for API-driven
// focus, but not when a close or a create moves focus: closing the
// active tab (`herdr tab close`, `herdr pane close` of its last pane, or
// its shell exiting) or the focused workspace, or creating a focused
// workspace, sends only tab_closed, pane_closed, pane_exited,
// workspace_closed or workspace_created. The watcher re-reads the pane's
// location on each of those. It also re-reads it every pollInterval, a
// backstop for any focus change herdr makes with no event at all (herdr
// 0.9.0 sent none for TUI navigation).
//
// Runs a persistent connection with reconnects until Close, and is
// nil-safe.
func (r *Client) WatchFocus(onViewChange func(viewed bool), onConnected func()) {
	if r == nil {
		return
	}
	report := func(viewed bool) {
		debuglog.Notify("herdr: viewed=%v", viewed)
		onViewChange(viewed)
	}
	// In r.wg so Close waits for the watcher: it writes to the pane-id
	// cache, whose DB the caller closes after Close returns.
	r.wg.Add(1)
	go func() {
		defer r.wg.Done()
		for {
			r.watchFocusOnce(report, onConnected)
			select {
			case <-r.stop:
				return
			case <-time.After(r.retryDelay):
			}
		}
	}()
}

// watchFocusOnce runs one subscription connection to exhaustion: resolve
// where the pane currently sits and whether it is viewed, subscribe, then
// fold the event stream into that viewed flag. Returns on any error, and
// the caller reconnects.
func (r *Client) watchFocusOnce(onViewChange func(viewed bool), onConnected func()) {
	// Resolved per connection rather than read from the launch
	// environment: herdr can move a pane to another tab or workspace, and
	// a stale tab id silently mistracks focus forever. Re-resolving also
	// re-seeds viewed, so a focus change missed while disconnected can't
	// leave the fold inverted.
	loc, err := r.locate()
	if err != nil {
		debuglog.Notify("herdr: focus watch locate: %v", err)
		return
	}

	conn, err := net.DialTimeout(r.network, r.addr, sendTimeout)
	if err != nil {
		debuglog.Notify("herdr: focus watch dial: %v", err)
		return
	}
	r.mu.Lock()
	select {
	case <-r.stop:
		r.mu.Unlock()
		conn.Close()
		return
	default:
	}
	r.watchConn = conn
	r.mu.Unlock()
	defer func() {
		r.mu.Lock()
		r.watchConn = nil
		r.mu.Unlock()
		conn.Close()
	}()

	// One scanner for the whole connection, ack included: a second one
	// would start with an empty buffer and lose whatever the first had
	// already read past the ack -- silently eating the first event.
	scanner := bufio.NewScanner(conn)
	if err := r.subscribeFocus(conn, scanner); err != nil {
		debuglog.Notify("herdr: focus watch subscribe: %v", err)
		return
	}
	if onConnected != nil {
		onConnected()
	}
	// The resolved state, before any event: a consumer that gates on
	// viewedness needs it from the start, not from the first transition.
	onViewChange(loc.viewed())

	// The stream is read on its own goroutine so this one can poll;
	// everything that touches loc or calls onViewChange stays here.
	done := make(chan struct{})
	defer close(done)
	events := make(chan watchEvent)
	go func() {
		defer close(events)
		for scanner.Scan() {
			var ev struct {
				Data watchEvent `json:"data"`
			}
			if err := json.Unmarshal(scanner.Bytes(), &ev); err != nil {
				continue
			}
			select {
			case events <- ev.Data:
			case <-done:
				return
			}
		}
	}()

	ticker := time.NewTicker(r.pollInterval)
	defer ticker.Stop()
	for {
		was := loc.viewed()
		select {
		case <-r.stop:
			return
		case ev, ok := <-events:
			if !ok {
				return
			}
			next, err := r.fold(loc, ev)
			if err != nil {
				debuglog.Notify("herdr: focus watch relocate: %v", err)
				return
			}
			loc = next
		case <-ticker.C:
			fresh, err := r.locate()
			if err != nil {
				debuglog.Notify("herdr: focus watch poll: %v", err)
				continue
			}
			loc = fresh
		}
		if was != loc.viewed() {
			onViewChange(loc.viewed())
		}
	}
}

// watchEvent is the data of one subscription event: the fields that
// tab_focused, workspace_focused, and pane_moved carry between them.
type watchEvent struct {
	Type        string `json:"type"`
	TabID       string `json:"tab_id"`
	WorkspaceID string `json:"workspace_id"`
	PreviousID  string `json:"previous_pane_id"`
	Pane        Pane   `json:"pane"`
}

// fold applies one event to where the pane sits and whether it is
// viewed, returning loc unchanged for events about other panes or
// workspaces. Only the events that re-resolve the location can fail: a
// pane_moved for this pane, and the closes and creates that move focus
// without a focus event.
func (r *Client) fold(loc paneLocation, d watchEvent) (paneLocation, error) {
	switch d.Type {
	case "tab_focused":
		// Another workspace's tab focus doesn't change which tab is
		// focused within ours; herdr keeps a focused tab per workspace.
		if d.WorkspaceID != loc.workspaceID {
			return loc, nil
		}
		loc.tabFocused = d.TabID == loc.tabID
	case "workspace_focused":
		loc.wsFocused = d.WorkspaceID == loc.workspaceID
	case "tab_closed", "pane_exited", "pane_closed", "workspace_closed", "workspace_created":
		// Focus may have moved with no focus event, to anywhere: a
		// closed tab hands it to a sibling, a closed workspace to
		// another workspace, and a created one can take it.
		return r.locate()
	case "pane_moved":
		// Matched by the terminal id first (stable within a server
		// run, which is as long as an event stream lives): a cross-workspace
		// move assigns a new public pane id, so after one move the id
		// comparisons alone would miss every later move. They stay as
		// the fallback for an event without a terminal id. The terminal
		// match must be positive — with no terminal id known, an empty
		// event terminal id "matching" the empty tracked one would
		// adopt every other pane's move.
		id := r.identity()
		if (id.TerminalID == "" || d.Pane.TerminalID != id.TerminalID) &&
			d.PreviousID != id.PaneID && d.Pane.PaneID != id.PaneID {
			return loc, nil
		}
		// The pane landed somewhere else: adopt the new coordinates
		// and re-read whether that location is viewed, rather than
		// folding further events against the tab it left.
		r.adopt(d.Pane)
		return r.locate()
	}
	return loc, nil
}

// locate reads the pane's current coordinates, adopts them as the
// client's identity, and returns where the pane sits and whether that
// tab is the focused workspace's active tab.
func (r *Client) locate() (paneLocation, error) {
	pane, unknown, err := r.fetchPane()
	if err != nil {
		return paneLocation{}, err
	}
	if pane.TabID == "" || pane.WorkspaceID == "" {
		return paneLocation{}, fmt.Errorf("pane %s has no tab or workspace", pane.PaneID)
	}
	r.adopt(pane)
	r.persistPaneID(pane.PaneID)
	if unknown {
		// herdr refused what was reported under the id it did not know,
		// the first row of a slk relaunched in a moved pane included, so
		// the row goes again under the id the pane was found by. Not
		// once Close has begun: the release is the last word on the row.
		r.mu.Lock()
		select {
		case <-r.stop:
		default:
			if r.row.Agent != "" {
				r.sendRow()
			}
		}
		r.mu.Unlock()
	}
	loc := paneLocation{
		tabID:       pane.TabID,
		workspaceID: pane.WorkspaceID,
	}
	var ws struct {
		Workspace struct {
			Focused     bool   `json:"focused"`
			ActiveTabID string `json:"active_tab_id"`
		} `json:"workspace"`
	}
	if err := r.call("workspace.get", workspaceGetParams{WorkspaceID: loc.workspaceID}, sendTimeout, &ws); err != nil {
		return paneLocation{}, err
	}
	loc.wsFocused = ws.Workspace.Focused
	loc.tabFocused = ws.Workspace.ActiveTabID == loc.tabID
	return loc, nil
}

// fetchPane resolves the pane's current record by its tracked public id,
// falling back on pane_not_found. The recovery that fires in practice is
// the cached id: public pane ids are the only pane handle herdr persists
// across a restart, so a cold start whose launch-env id predates a
// cross-workspace move (`herdr update --handoff` keeps the shell and its
// stale HERDR_PANE_ID alive while wiping the in-memory alias map)
// resolves only through the id a previous run remembered. The pane.list
// scan by terminal id is functional only mid-run (a restart re-mints
// every terminal id) and has no known trigger there either: the alias
// map resolves every stale id until restart, so pane.get shouldn't fail
// mid-run at all. It stays because that "shouldn't" is an unverified
// belief about alias semantics and an idle fallback costs nothing;
// confirming in herdr's source that pane.get cannot fail mid-run is
// what would make the scan deletable. unknown says herdr did not know the
// tracked id and the pane was found by a fallback.
func (r *Client) fetchPane() (pane Pane, unknown bool, err error) {
	id := r.identity()
	pane, err = r.getPane(id.PaneID)
	if err == nil {
		return pane, false, nil
	}
	var srvErr serverError
	if errors.As(err, &srvErr) && srvErr.code == "pane_not_found" {
		if id.TerminalID != "" {
			pane, scanErr := r.findPaneByTerminal(id.TerminalID)
			if scanErr == nil {
				return pane, true, nil
			}
			debuglog.Notify("herdr: terminal scan for %s: %v", id.TerminalID, scanErr)
		}
		if r.loadPaneID != nil {
			if cached, ok := r.loadPaneID(); ok && cached != id.PaneID {
				pane, cacheErr := r.getPane(cached)
				if cacheErr == nil {
					return pane, true, nil
				}
				debuglog.Notify("herdr: cached pane id %s: %v", cached, cacheErr)
			}
		}
	}
	return Pane{}, false, err
}

func (r *Client) getPane(paneID string) (Pane, error) {
	var parsed struct {
		Pane Pane `json:"pane"`
	}
	if err := r.call("pane.get", paneGetParams{PaneID: paneID}, sendTimeout, &parsed); err != nil {
		return Pane{}, err
	}
	return parsed.Pane, nil
}

func (r *Client) findPaneByTerminal(terminalID string) (Pane, error) {
	panes, err := r.listPanes(sendTimeout)
	if err != nil {
		return Pane{}, err
	}
	for _, pane := range panes {
		if pane.TerminalID == terminalID {
			return pane, nil
		}
	}
	return Pane{}, fmt.Errorf("no pane holds terminal %s", terminalID)
}

// subscribeFocus sends the subscription request and consumes the ack,
// which herdr answers with a subscription_started result before any
// event. Matching that type positively (rather than treating any
// non-error line as success) keeps a stray line from being mistaken for
// the ack and swallowed.
func (r *Client) subscribeFocus(conn net.Conn, scanner *bufio.Scanner) error {
	line, err := encodeRequest(request{
		ID:     fmt.Sprintf("slk:%d", nextSeq()),
		Method: "events.subscribe",
		Params: subscribeParams{Subscriptions: []subscription{
			{Type: "tab.focused"},
			{Type: "workspace.focused"},
			{Type: "pane.moved"},
			{Type: "tab.closed"},
			{Type: "pane.exited"},
			{Type: "pane.closed"},
			{Type: "workspace.closed"},
			{Type: "workspace.created"},
		}},
	})
	if err != nil {
		return err
	}
	conn.SetWriteDeadline(time.Now().Add(sendTimeout))
	if _, err := conn.Write(line); err != nil {
		return err
	}
	conn.SetReadDeadline(time.Now().Add(sendTimeout))
	if !scanner.Scan() {
		return fmt.Errorf("no subscribe ack: %w", scanner.Err())
	}
	result, err := parseResponse(scanner.Bytes())
	if err != nil {
		return fmt.Errorf("subscribe ack: %w", err)
	}
	var ack struct {
		Type string `json:"type"`
	}
	if err := json.Unmarshal(result, &ack); err != nil {
		return fmt.Errorf("undecodable subscribe ack: %w", err)
	}
	if ack.Type != "subscription_started" {
		return fmt.Errorf("unexpected subscribe ack %q", ack.Type)
	}
	// The events stream has no deadline: it is idle most of the time.
	return conn.SetReadDeadline(time.Time{})
}
