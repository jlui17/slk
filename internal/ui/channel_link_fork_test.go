package ui

import "testing"

// A link to a conversation or a profile is the active workspace's under
// its auth.test domain or a configured permalink alias, as a message
// link is (permalinkBelongsToActiveWorkspace).
func TestActiveWorkspaceSubdomainTakesPermalinkAliases(t *testing.T) {
	a := NewApp()
	a.activeTeamID = "T1"
	a.workspaceDomains["T1"] = "acme"
	a.permalinkDomains["T1"] = []string{"acme-archive"}
	a.workspaceDomains["T2"] = "other"
	for sub, want := range map[string]bool{"acme": true, "acme-archive": true, "other": false, "": false} {
		if got := a.isActiveWorkspaceSubdomain(sub); got != want {
			t.Errorf("isActiveWorkspaceSubdomain(%q) = %v, want %v", sub, got, want)
		}
	}
	if _, ok := a.routeProfileLink("https://acme-archive.slack.com/team/U1", HerdrNone); !ok {
		t.Error("a profile link under the alias did not open the card")
	}
}
