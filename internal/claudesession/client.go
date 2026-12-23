// Package claudesession is slk's side of the Claude Code sessions that
// follow pinned threads: a client for the claude host on the Mac
// (tools/claude-host/host.py, reached through the launch's bridge) and the
// transcript and state slk keeps of each session from the host's events.
package claudesession

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"sync"
	"time"
)

// Event is one line the host sends about a session: exactly one of
// Started, Line, Text, Note, Prompt, Answered, Options or Exit is set. N
// counts the session's own events from 1: a Hello names the last one slk
// has. An Event with Welcome set is the host's answer to a Hello, in its
// place among the events (Key empty).
type Event struct {
	Key     string   `json:"key"`
	Seq     uint64   `json:"seq"`
	N       uint64   `json:"n"`
	Welcome *Welcome `json:"-"`
	Started *Started `json:"started,omitempty"`
	// Prompt is a prompt that went in, from any slk (a start's first
	// message too); Answered an ask a slk answered.
	Prompt   *Prompt   `json:"prompt,omitempty"`
	Answered *Answered `json:"answered,omitempty"`
	// Note is the host's own words on the session: it interrupted an
	// ask nobody answered while no slk was attached.
	Note *string         `json:"note,omitempty"`
	Line json.RawMessage `json:"line,omitempty"`
	Text *string         `json:"text,omitempty"`
	Exit *Exit           `json:"exit,omitempty"`
	// Options is a change of an option claude took, as claude says it
	// took it: {"mode": "plan"}; Names, with it, names it as the tables
	// do (the name asked where claude's words are not one, as a full
	// model name); Late names what was asked when claude answered after
	// the host's wait.
	Options map[string]string `json:"options,omitempty"`
	Names   map[string]string `json:"names,omitempty"`
	Late    map[string]string `json:"late,omitempty"`
	// OptionWaiting says a change got no answer in the host's wait: the
	// option is not confirmed. OptionRefused is claude's late refusal.
	OptionWaiting *OptionWaiting `json:"option_waiting,omitempty"`
	OptionRefused *OptionRefused `json:"option_refused,omitempty"`
	// Models is the models claude listed to the session, by alias
	// (models.go): the host's, whichever session it came from.
	Models ModelList `json:"models,omitempty"`
}

// Prompt is a prompt the host put in.
type Prompt struct {
	Text string `json:"text"`
}

// Answered is the answer one slk gave an ask: allow, or deny with Text.
type Answered struct {
	RequestID string `json:"request_id"`
	Allow     bool   `json:"allow"`
	Text      string `json:"text"`
}

// OptionWaiting names the option whose change claude has not answered.
type OptionWaiting struct {
	Option string `json:"option"`
}

// OptionRefused is claude's late refusal of a change, in its words.
type OptionRefused struct {
	Option string `json:"option"`
	Error  string `json:"error"`
}

// Started says the host started claude for the session, in Folder, with
// Options (by name), in the worktree named Worktree ("" for none).
type Started struct {
	Folder    string            `json:"folder"`
	Options   map[string]string `json:"options"`
	Worktree  string            `json:"worktree"`
	SessionID string            `json:"session_id"`
	// Run names this run of the session (a start, a Continue): its
	// events' N count from 1.
	Run string `json:"run"`
}

// Since is what slk has of a session's events: the last one's N, in the
// run Run.
type Since struct {
	Run string `json:"run"`
	N   uint64 `json:"n"`
}

// Welcome is the host's answer to Hello: its id and code, and each
// session it runs or ended within 30 min. The events after each
// session's Since follow it on Events, then the live ones.
type Welcome struct {
	Protocol int    `json:"protocol"`
	HostID   string `json:"host_id"`
	Code     string `json:"code"`
	// Stale says host.py changed on disk since the host started: it
	// exits once no session runs, and the next dial runs the new code.
	Stale    bool          `json:"stale"`
	Sessions []HostSession `json:"sessions"`
	// Models is the host's list of what each alias means (models.go),
	// as it sent it: not yet checked.
	Models ModelList `json:"models"`
	// Stopped names each session a stop of the host that was asked for
	// ended (tools/claude-host.sh stop), this host's or one before it,
	// until a session starts for its key again: slk may not have been
	// attached to see the exit.
	Stopped []StoppedSession `json:"stopped"`
}

// StoppedSession is one session in a Welcome's Stopped.
type StoppedSession struct {
	Key       string `json:"key"`
	SessionID string `json:"session_id"`
}

// HostSession is one session in a Welcome. A running one has InTurn and
// its open asks' lines (Asks); an ended one its Exit. Lost counts the
// events after slk's Since that the host no longer kept.
type HostSession struct {
	Key       string            `json:"key"`
	Run       string            `json:"run"`
	SessionID string            `json:"session_id"`
	Folder    string            `json:"folder"`
	Worktree  string            `json:"worktree"`
	Options   map[string]string `json:"options"`
	StartedAt int64             `json:"started_at"`
	N         uint64            `json:"n"`
	InTurn    bool              `json:"in_turn"`
	Asks      []json.RawMessage `json:"asks"`
	Exit      *Exit             `json:"exit"`
	Lost      int               `json:"lost"`
}

// Exit is how claude ended: Code with no Signal, Signal when a signal
// ended it, ByStop when slk's stop did; Reason is the host's words and
// Stderr the last lines claude wrote there.
type Exit struct {
	Code   *int `json:"code"`
	Signal *int `json:"signal"`
	ByStop bool `json:"by_stop"`
	// ByHost says the host's own end stopped it (a signal, or the
	// shutdown request), not a client's stop: nobody ended the session.
	// ByRequest says that end was asked for (tools/claude-host.sh stop),
	// so slk does not continue the session by itself.
	ByHost    bool     `json:"by_host"`
	ByRequest bool     `json:"by_request"`
	Reason    string   `json:"reason"`
	Stderr    []string `json:"stderr"`
	// OutputHeld says a process claude started, outside its process
	// group, still held claude's output when the session ended and ran
	// on: the host did not signal that process.
	OutputHeld bool `json:"output_held"`
	// Words is slk's own sentence for a session it restored from its
	// cache (Restored), never the host's.
	Words string `json:"-"`
	// Gone says Claude Code no longer has the session, as the host said
	// when slk asked it to resume: nothing continues it.
	Gone bool `json:"-"`
}

// RefusedError is the host's refusal of a request, in its words.
type RefusedError struct{ Reason string }

func (e RefusedError) Error() string { return "the claude host refused: " + e.Reason }

// ErrClosed is a request on a client whose connection ended.
var ErrClosed = errors.New("the connection to the claude host is closed")

// maxLine bounds one line from the host: a tool's result can be large.
const maxLine = 32 << 20

type reply struct {
	ok  bool
	err string
	raw []byte // the whole line, for a reply that carries more (about)
}

// Client is one connection to the host. Its requests may be sent from
// any goroutine; Events delivers the host's events in order and is
// closed when the connection ends.
type Client struct {
	conn    net.Conn
	mu      sync.Mutex
	nextID  int
	pending map[int]chan reply
	hellos  map[int]bool // the pending requests that are hellos
	closed  bool
	events  chan Event
}

// Dial connects to the host at addr and sends token.
func Dial(addr, token string, timeout time.Duration) (*Client, error) {
	conn, err := net.DialTimeout("tcp", addr, timeout)
	if err != nil {
		return nil, fmt.Errorf("reach the claude host: %w", err)
	}
	return NewClient(conn, token)
}

// NewClient sends token on conn and reads the host's lines from it.
func NewClient(conn net.Conn, token string) (*Client, error) {
	hello, _ := json.Marshal(map[string]string{"token": token})
	if _, err := conn.Write(append(hello, '\n')); err != nil {
		conn.Close()
		return nil, fmt.Errorf("greet the claude host: %w", err)
	}
	c := &Client{conn: conn, pending: map[int]chan reply{}, hellos: map[int]bool{}, events: make(chan Event, 1024)}
	go c.read()
	return c, nil
}

func (c *Client) read() {
	sc := bufio.NewScanner(c.conn)
	sc.Buffer(make([]byte, 64<<10), maxLine)
	for sc.Scan() {
		var head struct {
			Reply *int   `json:"reply"`
			OK    bool   `json:"ok"`
			Error string `json:"error"`
		}
		if json.Unmarshal(sc.Bytes(), &head) != nil {
			continue
		}
		if head.Reply != nil {
			c.mu.Lock()
			ch := c.pending[*head.Reply]
			delete(c.pending, *head.Reply)
			hello := c.hellos[*head.Reply]
			delete(c.hellos, *head.Reply)
			c.mu.Unlock()
			// A welcome goes on Events where the host sent it: before the
			// replay that follows it.
			var w Welcome
			if hello && head.OK && json.Unmarshal(sc.Bytes(), &w) == nil {
				c.events <- Event{Welcome: &w}
			}
			if ch != nil {
				ch <- reply{ok: head.OK, err: head.Error, raw: append([]byte(nil), sc.Bytes()...)}
			}
			continue
		}
		var e Event
		if json.Unmarshal(sc.Bytes(), &e) != nil || e.Key == "" {
			continue
		}
		c.events <- e
	}
	c.mu.Lock()
	c.closed = true
	for id, ch := range c.pending {
		close(ch)
		delete(c.pending, id)
	}
	c.mu.Unlock()
	c.conn.Close()
	close(c.events)
}

// Events is the host's events, in the order it sent them; closed when the
// connection ends.
func (c *Client) Events() <-chan Event { return c.events }

// Close ends the connection. The host's sessions run on.
func (c *Client) Close() error { return c.conn.Close() }

// Hello says what slk has of each session (since, by key) and returns the
// host's Welcome; the events slk missed follow on Events. A client says
// it first, before any request, or not at all.
func (c *Client) Hello(ctx context.Context, since map[string]Since) (Welcome, error) {
	var w Welcome
	err := c.requestInto(ctx, "hello", map[string]any{"since": since}, &w)
	return w, err
}

func (c *Client) request(ctx context.Context, op string, fields map[string]any) error {
	return c.requestInto(ctx, op, fields, nil)
}

// requestInto is request, and reads the reply's other fields into into.
func (c *Client) requestInto(ctx context.Context, op string, fields map[string]any, into any) error {
	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return ErrClosed
	}
	c.nextID++
	id := c.nextID
	ch := make(chan reply, 1)
	c.pending[id] = ch
	if op == "hello" {
		c.hellos[id] = true
	}
	fields["op"], fields["id"] = op, id
	line, err := json.Marshal(fields)
	if err == nil {
		_, err = c.conn.Write(append(line, '\n'))
	}
	c.mu.Unlock()
	if err != nil {
		c.mu.Lock()
		delete(c.pending, id)
		c.mu.Unlock()
		return fmt.Errorf("send to the claude host: %w", err)
	}
	select {
	case r, ok := <-ch:
		if !ok {
			return ErrClosed
		}
		if !r.ok {
			return RefusedError{Reason: r.err}
		}
		if into != nil {
			return json.Unmarshal(r.raw, into)
		}
		return nil
	case <-ctx.Done():
		c.mu.Lock()
		delete(c.pending, id)
		c.mu.Unlock()
		return fmt.Errorf("the claude host did not answer %s: %w", op, ctx.Err())
	}
}

// Start asks the host to start claude for key: argv's first word must be
// "claude", folder an existing absolute folder, first the first prompt,
// opts names the session's options, worktree the worktree's name when
// opts.Where is "worktree", and sessionID the conversation's id
// (NewSessionID), which the host passes as --session-id.
func (c *Client) Start(ctx context.Context, key string, argv []string, folder, first string, opts Options, worktree, sessionID string) error {
	req := map[string]any{"key": key, "argv": argv, "folder": folder, "first_message": first, "options": opts.Map(), "session_id": sessionID}
	if worktree != "" {
		req["worktree"] = worktree
	}
	return c.request(ctx, "start", req)
}

// Resume asks the host to continue the conversation sessionID for key
// (claude --resume), in folder or its worktree as it ran, with opts
// passed again; message, unless "", is its first prompt.
func (c *Client) Resume(ctx context.Context, key string, argv []string, folder, message string, opts Options, worktree, sessionID string) error {
	req := map[string]any{"key": key, "argv": argv, "folder": folder, "options": opts.Map(), "resume": sessionID}
	if message != "" {
		req["first_message"] = message
	}
	if worktree != "" {
		req["worktree"] = worktree
	}
	return c.request(ctx, "start", req)
}

// About asks the host what this Mac offers: whether it has Claude in
// Chrome's extension host, and the models Claude Code last listed to a
// session (models.go), checked.
func (c *Client) About(ctx context.Context) (chrome bool, models ModelList, err error) {
	var got struct {
		Chrome bool      `json:"chrome"`
		Models ModelList `json:"models"`
	}
	err = c.requestInto(ctx, "about", map[string]any{}, &got)
	return got.Chrome, got.Models.Checked(), err
}

// Set asks the host to change one option of key's running session to
// name. The host answers once claude took it, after its Options event.
func (c *Client) Set(ctx context.Context, key string, option Option, name string) error {
	return c.request(ctx, "set", map[string]any{"key": key, "option": string(option), "value": name})
}

// Send sends the reader's prompt to key's session.
func (c *Client) Send(ctx context.Context, key, text string) error {
	return c.request(ctx, "send", map[string]any{"key": key, "text": text})
}

// Interrupt ends the turn key's session is in.
func (c *Client) Interrupt(ctx context.Context, key string) error {
	return c.request(ctx, "interrupt", map[string]any{"key": key})
}

// Answer answers the permission ask requestID of key's session, if it is
// still open: allow, or deny with text as the reader's words.
func (c *Client) Answer(ctx context.Context, key, requestID string, allow bool, text string) error {
	return c.request(ctx, "answer", map[string]any{"key": key, "request_id": requestID, "allow": allow, "text": text})
}

// Stop ends key's session.
func (c *Client) Stop(ctx context.Context, key string) error {
	return c.request(ctx, "stop", map[string]any{"key": key})
}
