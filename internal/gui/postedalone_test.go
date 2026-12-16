package gui

import (
	"strings"
	"testing"
)

// Every action the page may post on its own is a real action, with its
// reason, and the page gets the list in its template.
func TestPostedAloneListsRealActions(t *testing.T) {
	for ty, why := range postedAlone {
		if _, ok := actionArgs[ty]; !ok {
			t.Errorf("postedAlone lists %q, which is no action (actionArgs)", ty)
		}
		if strings.TrimSpace(why) == "" {
			t.Errorf("postedAlone lists %q with no reason", ty)
		}
	}
	want := `<meta name="posted-alone" content="` + strings.Join(PostedAloneTypes(), " ") + ` ">`
	if !strings.Contains(string(indexPage(nil)), want) {
		t.Errorf("the page's template does not carry the list: want %s in it", want)
	}
}

// The page gets the actions that may move slk's place in its template,
// beside the posted-alone list, as slk set them.
func TestServerServesTheMoves(t *testing.T) {
	_, srv := serveTest(t, nil)
	srv.SetMoves([]string{"jump", "open-thread"})
	_, body := get(t, srv.URL())
	if want := `<meta name="moves" content="jump open-thread ">`; !strings.Contains(body, want) {
		t.Errorf("the page lacks %s:\n%.600s", want, body)
	}
}
