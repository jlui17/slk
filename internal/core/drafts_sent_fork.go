package core

import "errors"

// ErrDraftSent is Save's answer when the draft it would have written
// to was sent from another device since slk last saw it: Slack refuses
// the write, nothing is saved, and slk no longer knows a draft of the
// conversation. The caller's next Save makes a new one.
var ErrDraftSent = errors.New("the draft was sent from another device")
