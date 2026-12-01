package image

import (
	"bufio"
	"bytes"
	"fmt"
	"io"
	"os"
	"time"

	"github.com/gammons/slk/internal/debuglog"
)

// ProbeKittyGraphics sends a tiny image upload with response requested
// and waits up to timeout for the OK reply. Returns true if the
// terminal acknowledges. Used at startup to downgrade ProtoKitty when
// the terminal claims kitty support but doesn't actually deliver
// (e.g., iTerm2's limited kitty implementation, or zellij / tmux with
// allow-passthrough=off swallowing the probe escape).
//
// Inputs:
//
//	w:       terminal writer (typically os.Stdout)
//	r:       terminal reader (typically os.Stdin in raw mode)
//	timeout: how long to wait for the reply
//
// Implementation note (issue #50): the production path uses pollProbe
// (poll(2) + read(2), see probe_unix.go) so the function is fully
// synchronous and spawns no goroutine. Earlier implementations spawned
// a goroutine that kept reading from r forever after the select-on-
// timeout returned. That leaked goroutine then raced bubbletea's input
// loop for every byte the user typed, discarding ~95% of keystrokes
// (most aren't 0x1b) and making slk unresponsive whenever the probe
// timed out -- which is exactly when the user is in zellij or in tmux
// with allow-passthrough=off, because the multiplexer swallows the
// probe escape and no reply ever arrives.
//
// The poll-based path needs r to be an *os.File (any Go file with a
// real fd works: os.Stdin, os.Pipe). For non-*os.File readers
// (blockingReader in tests), this falls back to the goroutine-based
// probe; that path may leak a goroutine on timeout but tests exit
// immediately so it doesn't matter.
func ProbeKittyGraphics(w io.Writer, r io.Reader, timeout time.Duration) bool {
	header := fmt.Sprintf("a=T,f=100,t=d,i=%d,q=0", kittyProbeID)
	return probeKitty(w, r, timeout, fmt.Sprintf("\x1b_G%s;%s\x1b\\", header, kittyProbePNG))
}

// ProbeKittyQuery is ProbeKittyGraphics with a query (a=q) instead of
// an upload: the terminal checks the image and answers, but stores
// and draws nothing. It is the probe for KittyEmulated. WezTerm
// answers a query, while it stays silent on ProbeKittyGraphics' a=T:
// it answers a transmit only when the transmit carries an image number
// (I=), and never answers a successful placement.
func ProbeKittyQuery(w io.Writer, r io.Reader, timeout time.Duration) bool {
	header := fmt.Sprintf("a=q,f=100,t=d,i=%d", kittyProbeID)
	return probeKitty(w, r, timeout, fmt.Sprintf("\x1b_G%s;%s\x1b\\", header, kittyProbePNG))
}

// kittyProbePNG is a minimal valid 1x1 PNG, base64-encoded.
const kittyProbePNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+P+/HgAFhAJ/wlseKgAAAABJRU5ErkJggg=="

// kittyProbeID is the image ID both probes use.
const kittyProbeID = 9999

// probeKitty writes seq and waits up to timeout for a kitty graphics
// reply carrying OK. See ProbeKittyGraphics for why the poll path
// exists.
func probeKitty(w io.Writer, r io.Reader, timeout time.Duration, seq string) bool {
	if err := writeKittySequence(w, seq); err != nil {
		return false
	}

	start := time.Now()
	scan := func(buf []byte) (bool, bool) { return scanForOK(buf, kittyProbeID) }

	if f, ok := r.(*os.File); ok {
		ok, collected, reason := pollProbe(int(f.Fd()), timeout, scan)
		debuglog.ImgRender("png probe: ok=%v reason=%s elapsed_ms=%d reply=%q",
			ok, reason, time.Since(start).Milliseconds(), collected)
		return ok
	}

	// Test fallback for non-*os.File readers.
	return probeViaGoroutineScan(r, timeout, scan)
}

// ProbeSixel sends a Primary Device Attributes query (CSI c) and reports
// whether the reply advertises sixel graphics — attribute 4 in the
// DA1 response, e.g. `\e[?62;1;4;6;22c` from xterm -ti vt340.
//
// This is the same runtime check img2sixel / chafa use, and it is the
// only reliable one: the set of sixel-capable terminals is open-ended
// (foot, xterm, mlterm, WezTerm, contour, DomTerm, toyterm, …) and
// several of them share a generic TERM value, so a TERM allowlist
// silently downgrades them to the half-block mosaic (issue #116).
//
// Every terminal answers DA1, including ones with no sixel support, so
// unlike the kitty probe a timeout here means "no reply at all" (a
// multiplexer swallowed it, or stdin isn't really the terminal) rather
// than "no sixel". Both outcomes are reported as false.
//
// Inputs match ProbeKittyGraphics: w is the terminal writer, r the
// terminal reader in raw mode, timeout the reply deadline. Must run
// before bubbletea takes over stdin.
func ProbeSixel(w io.Writer, r io.Reader, timeout time.Duration) bool {
	if _, err := io.WriteString(w, "\x1b[c"); err != nil {
		return false
	}

	start := time.Now()

	if f, ok := r.(*os.File); ok {
		ok, collected, reason := pollProbe(int(f.Fd()), timeout, scanForSixelDA)
		debuglog.ImgRender("sixel probe: ok=%v reason=%s elapsed_ms=%d reply=%q",
			ok, reason, time.Since(start).Milliseconds(), collected)
		return ok
	}

	// Test fallback for non-*os.File readers.
	return probeViaGoroutineScan(r, timeout, scanForSixelDA)
}

// ProbeCellSize asks the terminal for its cell size in pixels with the
// XTWINOPS query CSI 16 t, answered CSI 6 ; height ; width t. It is how
// the cell size is learnt where TIOCGWINSZ reports none: on Windows,
// which has no such call at all (Windows Terminal answers this query),
// and on a unix terminal that leaves the pixel fields zero. A terminal
// that does not support the query ignores it, so a timeout means "no
// answer" and ok is false.
//
// Inputs and timing match ProbeSixel: run in raw mode before bubbletea
// starts reading.
func ProbeCellSize(w io.Writer, r io.Reader, timeout time.Duration) (pxW, pxH int, ok bool) {
	if _, err := io.WriteString(w, "\x1b[16t"); err != nil {
		return 0, 0, false
	}
	var got []byte
	scan := func(buf []byte) (bool, bool) {
		matched, ok := scanForCellSize(buf)
		if matched {
			got = append(got[:0], buf...)
		}
		return matched, ok
	}

	start := time.Now()
	var replied bool
	if f, isFile := r.(*os.File); isFile {
		var collected []byte
		var reason string
		replied, collected, reason = pollProbe(int(f.Fd()), timeout, scan)
		debuglog.ImgRender("cell size probe: ok=%v reason=%s elapsed_ms=%d reply=%q",
			replied, reason, time.Since(start).Milliseconds(), collected)
	} else {
		// Test fallback for non-*os.File readers.
		replied = probeViaGoroutineScan(r, timeout, scan)
	}
	if !replied {
		return 0, 0, false
	}
	pxW, pxH, ok = parseCellSize(got)
	return pxW, pxH, ok
}

// scanForCellSize returns (matched, ok): matched once a complete reply
// to CSI 16 t (CSI 6 ; H ; W t) is in buf, ok when it carries a usable
// size. Other replies the terminal sends meanwhile are skipped over.
func scanForCellSize(buf []byte) (matched, ok bool) {
	if _, found := findCellSize(buf); !found {
		return false, false
	}
	_, _, ok = parseCellSize(buf)
	return true, ok
}

// parseCellSize extracts (width, height) from the first complete
// CSI 6 ; H ; W t in buf. ok is false when there is none or either value
// is not a positive number of pixels.
func parseCellSize(buf []byte) (pxW, pxH int, ok bool) {
	body, found := findCellSize(buf)
	if !found {
		return 0, 0, false
	}
	parts := bytes.Split(body, []byte(";"))
	if len(parts) != 2 {
		return 0, 0, false
	}
	h, okH := atoi(string(parts[0]))
	w, okW := atoi(string(parts[1]))
	if !okH || !okW {
		return 0, 0, false
	}
	return w, h, true
}

// findCellSize returns the "H;W" of the first well-formed
// CSI 6 ; H ; W t in buf.
func findCellSize(buf []byte) (body []byte, found bool) {
	return findCellReport(buf) // fork: probe_fork.go
}

// ProbeDECRQM asks the terminal for a DEC private mode's current state
// with DECRQM (CSI ? mode $ p) and returns the value its DECRPM
// (CSI ? mode ; value $ y) reports: 0 not recognized, 1 set, 2 reset,
// 3 permanently set, 4 permanently reset. ok is false when the terminal
// stays silent (a multiplexer swallowed the query) or answers "not
// recognized". Unlike bubbletea's own mode report, which the app also
// synthesizes to force the renderer's width method, this is the
// terminal's own answer.
//
// Inputs and timing match ProbeSixel: run in raw mode before bubbletea
// starts reading.
func ProbeDECRQM(w io.Writer, r io.Reader, mode int, timeout time.Duration) (value int, ok bool) {
	if _, err := fmt.Fprintf(w, "\x1b[?%d$p", mode); err != nil {
		return 0, false
	}

	var got []byte
	scan := func(buf []byte) (bool, bool) {
		found := scanForModeReport(buf, mode)
		if found {
			got = append(got[:0], buf...)
		}
		return found, found
	}

	start := time.Now()
	var replied bool
	if f, isFile := r.(*os.File); isFile {
		var collected []byte
		var reason string
		replied, collected, reason = pollProbe(int(f.Fd()), timeout, scan)
		debuglog.ImgRender("DECRQM %d probe: replied=%v reason=%s elapsed_ms=%d reply=%q",
			mode, replied, reason, time.Since(start).Milliseconds(), collected)
	} else {
		// Test fallback for non-*os.File readers.
		replied = probeViaGoroutineScan(r, timeout, scan)
	}
	if !replied {
		return 0, false
	}
	return parseModeReport(got, mode)
}

// scanForModeReport reports whether a complete DECRPM answer for mode
// (CSI ? mode ; value $ y) is in buf. Other replies the terminal sends
// meanwhile are skipped over.
func scanForModeReport(buf []byte, mode int) bool {
	_, ok := findModeReport(buf, mode)
	return ok
}

// parseModeReport extracts the value from the first complete DECRPM
// answer for mode in buf. ok is false when there is none.
func parseModeReport(buf []byte, mode int) (value int, ok bool) {
	return findModeReport(buf, mode)
}

// findModeReport returns the value of the first complete DECRPM answer
// for mode (CSI ? mode ; value $ y) in buf. ok is false when there is
// none.
func findModeReport(buf []byte, mode int) (value int, ok bool) {
	prefix := fmt.Sprintf("\x1b[?%d;", mode)
	i := bytes.Index(buf, []byte(prefix))
	if i < 0 {
		return 0, false
	}
	tail := buf[i+len(prefix):]
	j := bytes.IndexByte(tail, '$')
	if j < 0 || j+1 >= len(tail) || tail[j+1] != 'y' {
		return 0, false
	}
	// A value of 0 (not recognized) is a real answer, unlike the
	// size-oriented atoi, so parse the digits directly.
	digits := tail[:j]
	if len(digits) == 0 {
		return 0, false
	}
	v := 0
	for _, c := range digits {
		if c < '0' || c > '9' {
			return 0, false
		}
		v = v*10 + int(c-'0')
	}
	return v, true
}

// probeViaGoroutineScan is the generic goroutine-based probe used for
// non-*os.File readers (tests only). It reads byte by byte, re-running
// scan over everything collected so far, and stops once scan reports a
// match.
func probeViaGoroutineScan(r io.Reader, timeout time.Duration, scan func([]byte) (bool, bool)) bool {
	ch := make(chan bool, 1)
	go func() {
		br := bufio.NewReader(r)
		var collected []byte
		for {
			b, err := br.ReadByte()
			if err != nil {
				ch <- false
				return
			}
			collected = append(collected, b)
			if matched, ok := scan(collected); matched {
				ch <- ok
				return
			}
		}
	}()
	select {
	case ok := <-ch:
		return ok
	case <-time.After(timeout):
		return false
	}
}

// scanForSixelDA returns (matched, ok). matched is true once a complete
// DA1 reply (CSI ? … c) is present in buf; ok is true when that reply
// lists attribute 4 (sixel graphics). Attributes are semicolon-
// separated and must match exactly — "14" or "24" are unrelated
// capabilities, so a substring test would be wrong.
func scanForSixelDA(buf []byte) (matched, ok bool) {
	i := bytes.Index(buf, []byte("\x1b[?"))
	if i < 0 {
		return false, false
	}
	tail := buf[i+3:] // skip past \x1b[?
	j := bytes.IndexByte(tail, 'c')
	if j < 0 {
		return false, false
	}
	for _, attr := range bytes.Split(tail[:j], []byte(";")) {
		if bytes.Equal(attr, []byte("4")) {
			return true, true
		}
	}
	return true, false
}

// scanForOK returns (matched, ok). matched is true once a complete
// kitty graphics response (\x1b_G ... \x1b\\) addressed to wantID is
// present in buf; ok is true when that reply's payload contains ";OK".
// A complete reply echoing a DIFFERENT id is skipped, not judged: it
// is a stale answer to an earlier probe still sitting in the input
// buffer (a slow terminal can reply after the earlier probe's timeout
// already returned), and consuming it as this probe's answer is how a
// probe sequence reaches the wrong protocol verdict. A reply echoing
// no id at all is judged on its own ;OK — there is nothing to
// disambiguate on, and a minimal implementation may omit the echo.
func scanForOK(buf []byte, wantID int) (matched, ok bool) {
	want := []byte(fmt.Sprintf("i=%d", wantID))
	for {
		i := bytes.Index(buf, []byte("\x1b_G"))
		if i < 0 {
			return false, false
		}
		tail := buf[i+3:] // skip past \x1b_G
		j := bytes.Index(tail, []byte("\x1b\\"))
		if j < 0 {
			return false, false
		}
		reply := tail[:j]
		if kittyReplyMatchesID(reply, want) {
			return true, bytes.Contains(reply, []byte(";OK"))
		}
		buf = tail[j+2:] // stale reply for another id: skip past it
	}
}
