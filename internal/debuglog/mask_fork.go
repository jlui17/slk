package debuglog

import (
	"io"
	"log"

	"github.com/gammons/slk/internal/slacktoken"
)

// tokenMasked writes to w with each Slack token masked. A logger hands
// it one whole line a call, so no token is split across two.
//
// Only tokens are masked: the log is a file on the machine its paths
// name, and it is the file a bug report carries.
type tokenMasked struct{ w io.Writer }

// writeTokensMasked has both loggers Init set up, the package's and the
// standard one, write to w through tokenMasked.
func writeTokensMasked(w io.Writer) {
	logger.SetOutput(tokenMasked{w})
	log.SetOutput(tokenMasked{w})
}

func (m tokenMasked) Write(p []byte) (int, error) {
	if _, err := io.WriteString(m.w, slacktoken.Mask(string(p))); err != nil {
		return 0, err
	}
	return len(p), nil
}
