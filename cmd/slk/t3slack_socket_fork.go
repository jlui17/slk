package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui"
)

// slk gui's socket for t3slack (docs/fork.md, "t3slack: the app from a
// shell"): a socket file in slk's data dir, of mode 0600 in a directory
// slk makes 0700, so only the user slk gui runs as can reach it, and no
// network port. One connection carries one request and one reply, a
// JSON line each (gui.CLIRequest, gui.CLIReply). It is built as
// upstream's control socket is (control_socket.go).

// t3slackSocketFile is the socket's name in slk's data dir.
const t3slackSocketFile = "gui.sock"

// maxT3SlackLine bounds one request: a few hundred links.
const maxT3SlackLine = 64 << 10

// maxT3SlackReply bounds one reply: every pinned thread with its title.
const maxT3SlackReply = 4 << 20

// t3slackAnswerWithin is how long the socket waits for slk's answer to
// a request before it tells the command there is none yet.
var t3slackAnswerWithin = gui.CLIAnswerWithin

func t3slackSocketPath() string { return filepath.Join(xdgData(), t3slackSocketFile) }

// startT3SlackSocket listens on path and hands each request to the
// program as a ui.CLIRequestMsg. It closes the directory to other users
// first, and refuses a path that holds anything but a socket nothing
// answers on, and a socket another slk answers on.
func startT3SlackSocket(path string, send func(tea.Msg)) (io.Closer, error) {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, fmt.Errorf("making the socket's directory: %w", err)
	}
	// The directory is slk's data dir, which a launcher or an older slk
	// may have made wider than 0700: slk closes it to other users, and
	// listens in none it cannot close.
	info, err := os.Stat(dir)
	if err != nil {
		return nil, fmt.Errorf("checking the socket's directory: %w", err)
	}
	if perm := info.Mode().Perm(); perm&0o077 != 0 {
		if err := os.Chmod(dir, perm&^0o077); err != nil {
			return nil, fmt.Errorf("%s is open to other users (mode %04o) and cannot be closed to them: %w", dir, perm, err)
		}
	}
	lock, err := os.OpenFile(path+".lock", os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, fmt.Errorf("opening the socket's lock: %w", err)
	}
	defer lock.Close()
	if err := lockFile(lock); err != nil {
		return nil, fmt.Errorf("locking the socket: %w", err)
	}
	defer func() { _ = unlockFile(lock) }()

	if conn, err := net.DialTimeout("unix", path, 500*time.Millisecond); err == nil {
		conn.Close()
		return nil, fmt.Errorf("another slk gui answers on %s", path)
	}
	if err := removeStaleSocket(path); err != nil {
		return nil, err
	}
	ln, err := net.Listen("unix", path)
	if err != nil {
		return nil, fmt.Errorf("listening on the socket: %w", err)
	}
	if err := os.Chmod(path, 0o600); err != nil {
		ln.Close()
		return nil, fmt.Errorf("restricting the socket: %w", err)
	}
	go serveT3SlackSocket(ln, send)
	return ln, nil
}

func serveT3SlackSocket(ln net.Listener, send func(tea.Msg)) {
	for {
		conn, err := ln.Accept()
		if err != nil {
			if errors.Is(err, net.ErrClosed) {
				return
			}
			debuglog.General("t3slack socket accept: %v", err)
			continue
		}
		go handleT3SlackConn(conn, send)
	}
}

// handleT3SlackConn takes one request and writes slk's one reply. Only
// a line that is one gui.CLIRequest, and nothing more, reaches slk.
func handleT3SlackConn(conn net.Conn, send func(tea.Msg)) {
	defer conn.Close()
	_ = conn.SetReadDeadline(time.Now().Add(5 * time.Second))
	var reply gui.CLIReply
	if req, err := readT3SlackRequest(conn); err != nil {
		reply.Incomplete = "slk gui took no request: " + err.Error()
	} else {
		answer := make(chan gui.CLIReply, 1)
		go send(ui.CLIRequestMsg{Request: req, Reply: answer})
		select {
		case reply = <-answer:
		case <-time.After(t3slackAnswerWithin):
			reply.TimedOut = true
		}
	}
	_ = conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
	_ = json.NewEncoder(conn).Encode(reply)
}

// readT3SlackRequest reads the one request of a connection: a line of
// at most maxT3SlackLine bytes that is one JSON object with the fields
// of gui.CLIRequest and no other.
func readT3SlackRequest(r io.Reader) (gui.CLIRequest, error) {
	var req gui.CLIRequest
	line, err := bufio.NewReader(io.LimitReader(r, maxT3SlackLine+1)).ReadBytes('\n')
	if len(line) > maxT3SlackLine {
		return req, fmt.Errorf("it is longer than %d bytes", maxT3SlackLine)
	}
	if err != nil && !errors.Is(err, io.EOF) {
		return req, err
	}
	dec := json.NewDecoder(bytes.NewReader(line))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&req); err != nil {
		return gui.CLIRequest{}, errors.New("it is not a request of t3slack's")
	}
	if dec.More() {
		return gui.CLIRequest{}, errors.New("it holds more than one request")
	}
	return req, nil
}

var (
	errT3SlackNotRunning = errors.New("no slk gui answers on the socket")
	errT3SlackNoAnswer   = errors.New("slk gui did not answer in time")
)

// askT3Slack sends req to the slk gui that listens on path and answers
// its reply.
func askT3Slack(path string, req gui.CLIRequest) (gui.CLIReply, error) {
	var reply gui.CLIReply
	conn, err := net.DialTimeout("unix", path, 2*time.Second)
	if err != nil {
		return reply, errT3SlackNotRunning
	}
	defer conn.Close()
	// slk's socket answers within t3slackAnswerWithin, with a reply that
	// says so when slk itself has none yet; the rest is for the two
	// lines to cross.
	_ = conn.SetDeadline(time.Now().Add(t3slackAnswerWithin + 10*time.Second))
	if err := json.NewEncoder(conn).Encode(req); err != nil {
		return reply, fmt.Errorf("sending the request: %w", err)
	}
	line, err := bufio.NewReader(io.LimitReader(conn, maxT3SlackReply)).ReadBytes('\n')
	var timeout net.Error
	switch {
	case errors.As(err, &timeout) && timeout.Timeout():
		return reply, errT3SlackNoAnswer
	case err != nil:
		return reply, fmt.Errorf("reading the reply: %w", err)
	}
	if err := json.Unmarshal(line, &reply); err != nil {
		return gui.CLIReply{}, fmt.Errorf("reading the reply: %w", err)
	}
	return reply, nil
}
