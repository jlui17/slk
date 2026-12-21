package styles

import (
	"testing"

	"github.com/gammons/slk/internal/core"
)

// The repo's colour rule (CLAUDE.md): a colour that carries meaning
// (presence, state) is blue against yellow or orange, never red against
// green. A stock theme that sets no role of its own draws online in its
// primary (blue in the default, nord) and the new-messages line in its
// warning (yellow), where it drew them in accent (green) and error (red).
func TestColorRule_OnlineIsPrimaryAndNewMessagesIsWarning(t *testing.T) {
	t.Cleanup(func() { Apply("dark", core.Theme{}) })
	for key, th := range builtinThemes {
		if th.Colors.ThemeRoles != (ThemeRoles{}) {
			continue // a theme that sets its own roles (coffee)
		}
		Apply(key, core.Theme{})
		if !sameColor(Online, Primary) || !sameColor(PresenceOnline.GetForeground(), Primary) {
			t.Errorf("%s: online is %v, want primary %v", key, Online, Primary)
		}
		if !sameColor(NewMessages, Warning) {
			t.Errorf("%s: the new-messages line is %v, want warning %v", key, NewMessages, Warning)
		}
	}
}
