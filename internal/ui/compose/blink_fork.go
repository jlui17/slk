package compose

import "time"

// CursorBlinkSpeed is how long the box's cursor stays on, then off; 0
// keeps bubbles' 530 ms. Tests that run every command in turn shorten it,
// since each blink they run otherwise holds them 530 ms.
var CursorBlinkSpeed time.Duration
