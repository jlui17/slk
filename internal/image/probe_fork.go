package image

import (
	"bytes"
	"io"
	"os"
	"time"

	"github.com/gammons/slk/internal/debuglog"
)

// ProbeTerminalVersion sends the XTVERSION query (CSI > 0 q) and
// returns the terminal's name/version reply (DCS > | text ST) verbatim,
// or "" when nothing came back before timeout. The upgrade path uses
// it to identify the terminal behind an identity-stripping mux: a
// transmit ack alone doesn't prove unicode-placeholder support, and
// the terminals known to lack it (see LacksUnicodePlaceholders) do
// answer XTVERSION. Inputs match ProbeKittyGraphics; must run before
// bubbletea takes over stdin.
func ProbeTerminalVersion(w io.Writer, r io.Reader, timeout time.Duration) string {
	if _, err := io.WriteString(w, "\x1b[>0q"); err != nil {
		return ""
	}

	start := time.Now()
	// name is read only after the probe reports a match: the poll path
	// runs scan on this goroutine, and the goroutine fallback's channel
	// receive orders the closure's write before the read.
	var name string
	scan := func(buf []byte) (matched, ok bool) {
		matched, text := scanForXTVersion(buf)
		if !matched {
			return false, false
		}
		name = text
		return true, true
	}

	if f, isFile := r.(*os.File); isFile {
		replied, collected, reason := pollProbe(int(f.Fd()), timeout, scan)
		debuglog.ImgRender("xtversion probe: ok=%v reason=%s elapsed_ms=%d reply=%q",
			replied, reason, time.Since(start).Milliseconds(), collected)
		if !replied {
			return ""
		}
		return name
	}

	// Test fallback for non-*os.File readers.
	if !probeViaGoroutineScan(r, timeout, scan) {
		return ""
	}
	return name
}

// scanForXTVersion returns (matched, text). matched is true once a
// complete XTVERSION report (DCS > | text ST) is present in buf; text
// is the name/version string between the markers.
func scanForXTVersion(buf []byte) (matched bool, text string) {
	i := bytes.Index(buf, []byte("\x1bP>|"))
	if i < 0 {
		return false, ""
	}
	tail := buf[i+4:]
	j := bytes.Index(tail, []byte("\x1b\\"))
	if j < 0 {
		return false, ""
	}
	return true, string(tail[:j])
}

// findCellReport returns the "H;W" of the first well-formed XTWINOPS
// cell-size report (CSI 6 ; H ; W t) in buf. The anchor "\x1b[6;" is
// not unique to the report: a modified-PageDown keystroke encodes as
// \x1b[6;2~ and can land in the raw-mode probe window. So an anchor
// whose body isn't two semicolon-separated numbers ending in 't' is
// skipped and the scan goes on, rather than ending the probe on the
// keystroke with a genuine reply sitting behind it. A body still
// arriving (digits and semicolons, no terminator yet) keeps waiting.
// A late DA1 reply from the sixel probe cannot anchor at all: it starts
// "\x1b[?".
func findCellReport(buf []byte) (body []byte, found bool) {
	for {
		i := bytes.Index(buf, []byte("\x1b[6;"))
		if i < 0 {
			return nil, false
		}
		tail := buf[i+4:]
		j := 0
		for j < len(tail) && (tail[j] == ';' || (tail[j] >= '0' && tail[j] <= '9')) {
			j++
		}
		if j == len(tail) {
			return nil, false
		}
		if tail[j] != 't' || bytes.Count(tail[:j], []byte(";")) != 1 {
			buf = tail[j:]
			continue
		}
		return tail[:j], true
	}
}

// kittyReplyMatchesID reports whether a kitty graphics reply's
// comma-separated key block (everything before the first ';') carries
// exactly the wanted i=<id> key. want must be the full "i=<id>" bytes
// so "i=999" never matches "i=9998". A reply with no i= key matches
// unconditionally — see scanForOK.
func kittyReplyMatchesID(reply, want []byte) bool {
	keys := reply
	if end := bytes.IndexByte(reply, ';'); end >= 0 {
		keys = reply[:end]
	}
	if !bytes.Contains(keys, []byte("i=")) {
		return true
	}
	for _, kv := range bytes.Split(keys, []byte(",")) {
		if bytes.Equal(kv, want) {
			return true
		}
	}
	return false
}
