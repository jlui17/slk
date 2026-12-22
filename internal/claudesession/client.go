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
// Started, Line, Text, Options or Exit is set.
type Event struct {
	Key     string          `json:"key"`
	Seq     uint64          `json:"seq"`
	Started *Started        `json:"started,omitempty"`
	Line    json.RawMessage `json:"line,omitempty"`
	Text    *string         `json:"text,omitempty"`
	Exit    *Exit           `json:"exit,omitempty"`
	// Options is a change of an option claude took, as claude says it
	// took it: {"mode": "plan"}; Late, with it, names what was asked when
	// claude answered after the host's wait.
	Options map[string]string `json:"options,omitempty"`
	Late    map[string]string `json:"late,omitempty"`
	// OptionWaiting says a change got no answer in the host's wait: the
	// option is not confirmed. OptionRefused is claude's late refusal.
	OptionWaiting *OptionWaiting `json:"option_waiting,omitempty"`
	OptionRefused *OptionRefused `json:"option_refused,omitempty"`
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
	Folder   string            `json:"folder"`
	Options  map[string]string `json:"options"`
	Worktree string            `json:"worktree"`
}

// Exit is how claude ended: Code with no Signal, Signal when a signal
// ended it, ByStop when slk's stop did; Reason is the host's words and
// Stderr the last lines claude wrote there.
type Exit struct {
	Code   *int     `json:"code"`
	Signal *int     `json:"signal"`
	ByStop bool     `json:"by_stop"`
	Reason string   `json:"reason"`
	Stderr []string `json:"stderr"`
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
	c := &Client{conn: conn, pending: map[int]chan reply{}, events: make(chan Event, 1024)}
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
			c.mu.Unlock()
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

// Close ends the connection. The host stops every session when slk's
// last connection closes.
func (c *Client) Close() error { return c.conn.Close() }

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
// opts names the session's options, and worktree the worktree's name
// when opts.Where is "worktree".
func (c *Client) Start(ctx context.Context, key string, argv []string, folder, first string, opts Options, worktree string) error {
	req := map[string]any{"key": key, "argv": argv, "folder": folder, "first_message": first, "options": opts.Map()}
	if worktree != "" {
		req["worktree"] = worktree
	}
	return c.request(ctx, "start", req)
}

// About asks the host what this Mac offers: whether it has Claude in
// Chrome's extension host.
func (c *Client) About(ctx context.Context) (chrome bool, err error) {
	var got struct {
		Chrome bool `json:"chrome"`
	}
	err = c.requestInto(ctx, "about", map[string]any{}, &got)
	return got.Chrome, err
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
