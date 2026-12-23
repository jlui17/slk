package gui

import (
	"encoding/json"
	"net/http"
	"strings"
	"sync"

	"github.com/gammons/slk/internal/emoji"
)

// standardEmojiNames is every standard emoji's character by its name, as
// JSON: what the page's boxes turn a typed, pasted or picked :name: into
// (richview.js). The workspace's own emoji are not in it: a box asks
// about those by name (CompleteEmojiNames), and their names stay names.
var standardEmojiNames = sync.OnceValue(func() []byte {
	codes := emoji.CodeMap()
	names := make(map[string]string, len(codes))
	for code, glyph := range codes {
		if name := strings.Trim(code, ":"); name != "" {
			names[name] = strings.TrimSpace(glyph)
		}
	}
	body, _ := json.Marshal(names)
	return body
})

// emojiNames answers GET emoji-names.
func emojiNames(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(standardEmojiNames())
}
