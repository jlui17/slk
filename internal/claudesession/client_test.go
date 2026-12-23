package claudesession

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"net"
	"testing"
	"time"
)

// fakeHost plays the host on the other end of a pipe: it reads the
// token, then answers each request with reply(req).
type fakeHost struct {
	conn  net.Conn
	r     *bufio.Reader
	token string
}

func newPair(t *testing.T) (*Client, *fakeHost) {
	t.Helper()
	a, b := net.Pipe()
	h := &fakeHost{conn: b, r: bufio.NewReader(b)}
	got := make(chan string, 1)
	go func() {
		line, _ := h.r.ReadBytes('\n')
		var hello map[string]string
		json.Unmarshal(line, &hello)
		got <- hello["token"]
	}()
	c, err := NewClient(a, "secret-token")
	if err != nil {
		t.Fatal(err)
	}
	if tok := <-got; tok != "secret-token" {
		t.Fatalf("token %q", tok)
	}
	t.Cleanup(func() { c.Close(); b.Close() })
	return c, h
}

func (h *fakeHost) next(t *testing.T) map[string]any {
	t.Helper()
	line, err := h.r.ReadBytes('\n')
	if err != nil {
		t.Errorf("read request: %v", err)
		return nil
	}
	var req map[string]any
	if err := json.Unmarshal(line, &req); err != nil {
		t.Errorf("request %q: %v", line, err)
	}
	return req
}

func (h *fakeHost) send(v any) {
	b, _ := json.Marshal(v)
	h.conn.Write(append(b, '\n'))
}

func ctx(t *testing.T) context.Context {
	c, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	t.Cleanup(cancel)
	return c
}

func TestClient_RequestsCarryTheirFieldsAndTakeTheHostsAnswer(t *testing.T) {
	c, h := newPair(t)
	done := make(chan error, 1)
	go func() {
		done <- c.Start(ctx(t), "T/C/1.2", []string{"claude", "--name", "x"}, "/work", "first", Options{Model: "opus", Effort: "high", Mode: "plan", Where: "worktree", Chrome: "on"}, "slack-c-12", "0f8fad5b-d9cb-469f-a165-70867728950e")
	}()
	req := h.next(t)
	if req["op"] != "start" || req["key"] != "T/C/1.2" || req["folder"] != "/work" || req["first_message"] != "first" || req["session_id"] != "0f8fad5b-d9cb-469f-a165-70867728950e" || req["resume"] != nil {
		t.Errorf("start request %v", req)
	}
	if argv, _ := json.Marshal(req["argv"]); string(argv) != `["claude","--name","x"]` {
		t.Errorf("argv %s", argv)
	}
	if opts, _ := json.Marshal(req["options"]); string(opts) != `{"chrome":"on","effort":"high","mode":"plan","model":"opus","where":"worktree"}` || req["worktree"] != "slack-c-12" {
		t.Errorf("options %s", opts)
	}
	// An event before the reply arrives in order on Events.
	h.send(map[string]any{"key": "T/C/1.2", "seq": 1, "started": map[string]any{"folder": "/work"}})
	h.send(map[string]any{"reply": req["id"], "ok": true})
	if err := <-done; err != nil {
		t.Fatalf("start: %v", err)
	}
	e := <-c.Events()
	if e.Started == nil || e.Started.Folder != "/work" || e.Seq != 1 {
		t.Errorf("event %+v", e)
	}

	go func() { done <- c.Answer(ctx(t), "T/C/1.2", "perm_1", false, "no") }()
	req = h.next(t)
	if req["op"] != "answer" || req["request_id"] != "perm_1" || req["allow"] != false || req["text"] != "no" {
		t.Errorf("answer request %v", req)
	}
	h.send(map[string]any{"reply": req["id"], "ok": false, "error": "no open permission ask perm_1"})
	var refused RefusedError
	if err := <-done; !errors.As(err, &refused) || refused.Reason != "no open permission ask perm_1" {
		t.Errorf("answer: %v", err)
	}

	go func() { done <- c.Set(ctx(t), "T/C/1.2", OptionMode, "acceptEdits") }()
	req = h.next(t)
	if req["op"] != "set" || req["key"] != "T/C/1.2" || req["option"] != "mode" || req["value"] != "acceptEdits" || len(req) != 5 {
		t.Errorf("set request %v", req)
	}
	h.send(map[string]any{"key": "T/C/1.2", "seq": 2, "options": map[string]any{"mode": "acceptEdits"}})
	h.send(map[string]any{"reply": req["id"], "ok": true})
	if err := <-done; err != nil {
		t.Fatalf("set: %v", err)
	}
	if e := <-c.Events(); e.Options["mode"] != "acceptEdits" || e.Seq != 2 {
		t.Errorf("options event %+v", e)
	}

	// about: the host's answer carries what this Mac offers.
	// Of the models it lists, the client keeps an alias slk offers with an
	// id of letters, digits, dots and dashes, and nothing else.
	type about struct {
		chrome bool
		models ModelList
		err    error
	}
	got := make(chan about, 1)
	go func() { c, m, err := c.About(ctx(t)); got <- about{c, m, err} }()
	req = h.next(t)
	if req["op"] != "about" {
		t.Errorf("about request %v", req)
	}
	h.send(map[string]any{"reply": req["id"], "ok": true, "chrome": true, "models": map[string]any{
		"opus": map[string]any{"id": "claude-opus-5-6"}, "sonnet": map[string]any{"id": "<b>sonnet</b>", "fast": true}, "gpt": map[string]any{"id": "claude-opus-5-6"},
		"fable": map[string]any{"id": "claude-fable-5-2", "fast": true}}})
	if a := <-got; !a.chrome || a.err != nil || len(a.models) != 2 || a.models["opus"] != (ModelInfo{ID: "claude-opus-5-6"}) || a.models["fable"] != (ModelInfo{ID: "claude-fable-5-2", Fast: true}) {
		t.Errorf("about: %+v", a)
	}

	for op, call := range map[string]func() error{
		"send":      func() error { return c.Send(ctx(t), "T/C/1.2", "hi") },
		"interrupt": func() error { return c.Interrupt(ctx(t), "T/C/1.2") },
		"stop":      func() error { return c.Stop(ctx(t), "T/C/1.2") },
	} {
		go func() { done <- call() }()
		req = h.next(t)
		if req["op"] != op || req["key"] != "T/C/1.2" {
			t.Errorf("%s request %v", op, req)
		}
		h.send(map[string]any{"reply": req["id"], "ok": true})
		if err := <-done; err != nil {
			t.Errorf("%s: %v", op, err)
		}
	}
}

func TestClient_ALostHostEndsEventsAndEveryWaitingRequest(t *testing.T) {
	c, h := newPair(t)
	done := make(chan error, 1)
	go func() { done <- c.Stop(ctx(t), "T/C/1.2") }()
	h.next(t)
	h.conn.Close()
	if err := <-done; !errors.Is(err, ErrClosed) {
		t.Errorf("stop on a lost host: %v", err)
	}
	if _, open := <-c.Events(); open {
		t.Error("Events still open")
	}
	if err := c.Send(ctx(t), "T/C/1.2", "x"); !errors.Is(err, ErrClosed) {
		t.Errorf("send after the loss: %v", err)
	}
}

func TestClient_AHostThatDoesNotAnswerTimesOut(t *testing.T) {
	c, h := newPair(t)
	short, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	go h.next(t)
	if err := c.Interrupt(short, "T/C/1.2"); !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("interrupt: %v", err)
	}
}

func TestClient_IgnoresLinesItCannotRead(t *testing.T) {
	c, h := newPair(t)
	go func() {
		h.conn.Write([]byte("not json\n{\"seq\":3}\n"))
		h.send(map[string]any{"key": "T/C/1.2", "seq": 4, "text": "plain"})
	}()
	e := <-c.Events()
	if e.Seq != 4 || e.Text == nil || *e.Text != "plain" {
		t.Errorf("event %+v", e)
	}
}
