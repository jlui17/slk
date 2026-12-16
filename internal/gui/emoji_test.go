package gui

import (
	"encoding/json"
	"net/http"
	"net/url"
	"reflect"
	"regexp"
	"strings"
	"testing"
)

// searchEmoji is the picker's search for q, as the page asks for it.
func searchEmoji(t *testing.T, srv *Server, q string) (int, emojiFound) {
	t.Helper()
	resp, body := get(t, srv.URL()+"emoji?q="+url.QueryEscape(q))
	var found emojiFound
	if resp.StatusCode == http.StatusOK {
		if err := json.Unmarshal([]byte(body), &found); err != nil {
			t.Fatalf("search %q: %v\n%s", q, err, body)
		}
	}
	return resp.StatusCode, found
}

func names(found emojiFound) []string {
	out := make([]string, len(found.Emoji))
	for i, e := range found.Emoji {
		out[i] = e.Name
	}
	return out
}

// The picker has nothing to search until slk feeds it, which it does
// only once the page asks: the list costs nothing before.
func TestEmojiSearchWaitsForTheList(t *testing.T) {
	store, srv := serveTest(t, nil)
	if code, _ := searchEmoji(t, srv, ""); code != http.StatusNotFound {
		t.Fatalf("search before the list: %d, want 404", code)
	}
	store.SetEmoji(EmojiList{})
	if code, found := searchEmoji(t, srv, "tada"); code != http.StatusOK || len(found.Emoji) == 0 || found.Emoji[0].Name != "tada" {
		t.Errorf("search after the list: %d %v", code, names(found))
	}
}

// With nothing typed the picker lists the emoji the user uses most
// first, then the rest by name, and says how many lead.
func TestEmojiSearchPutsTheUsersOwnFirst(t *testing.T) {
	store, srv := serveTest(t, nil)
	store.SetEmoji(EmojiList{Used: []string{"tada", "+1"}})
	_, found := searchEmoji(t, srv, "")
	if got := names(found); len(got) != emojiResults || got[0] != "tada" || got[1] != "+1" || found.Used != 2 {
		t.Fatalf("empty search: %d emoji, used %d, first %v", len(got), found.Used, got[:3])
	}
	if got := names(found)[2:5]; !reflect.DeepEqual(got, []string{"-1", "100", "1234"}) {
		t.Errorf("after the user's own: %v, want the rest by name", got)
	}
	// An alias reacts under the name Slack records, as the terminal's
	// picker sends it, and counts as used when that name is.
	_, found = searchEmoji(t, srv, "thumbsup")
	if e := found.Emoji[0]; e.Name != "thumbsup" || e.React != "+1" || e.HTML != "👍" || found.Used != 1 {
		t.Errorf("thumbsup: %+v used %d", e, found.Used)
	}
}

// A custom emoji draws as its image through slk's server, which serves
// it only once a search has shown it; its own name is what Slack
// records it under.
func TestEmojiSearchCustomEmojiLoadThroughSlk(t *testing.T) {
	const src = "https://emoji.slack-edge.com/T1/partyparrot/1.gif"
	images := &fakeImages{remote: map[string][]byte{src: pngBytes}, cached: map[string][]byte{}}
	store, srv := serveTest(t, images)
	store.SetEmoji(EmojiList{Customs: map[string]string{"partyparrot": src, "pp": "alias:partyparrot"}})

	_, found := searchEmoji(t, srv, "p")
	byName := map[string]EmojiFound{}
	for _, e := range found.Emoji {
		byName[e.Name] = e
	}
	parrot, alias := byName["partyparrot"], byName["pp"]
	id := regexp.MustCompile(`src="img/([^"]+)"`).FindStringSubmatch(parrot.HTML)
	if id == nil || parrot.React != "partyparrot" || alias.React != "pp" || !strings.Contains(alias.HTML, `src="img/`+id[1]+`"`) {
		t.Fatalf("partyparrot %+v, pp %+v", parrot, alias)
	}
	if strings.Contains(parrot.HTML, "slack-edge") {
		t.Errorf("the page holds the emoji's URL: %s", parrot.HTML)
	}
	if resp, body := get(t, srv.URL()+"img/"+id[1]); resp.StatusCode != http.StatusOK || body != string(pngBytes) {
		t.Errorf("the emoji's image: %d %q", resp.StatusCode, body)
	}
	if images.fetched[0].URL != src || images.fetched[0].Gated {
		t.Errorf("fetches %+v, want the emoji's URL, ungated as a reaction's is", images.fetched)
	}
}

// An image no search showed is not served: the path fetches nothing
// else.
func TestEmojiSearchServesOnlyImagesItShowed(t *testing.T) {
	const src = "https://emoji.slack-edge.com/T1/shipit/1.png"
	images := &fakeImages{remote: map[string][]byte{src: pngBytes}, cached: map[string][]byte{}}
	store, srv := serveTest(t, images)
	store.SetEmoji(EmojiList{Customs: map[string]string{"shipit": src}})
	searchEmoji(t, srv, "tada")
	if resp, _ := get(t, srv.URL()+"img/"+urlKey(src)); resp.StatusCode != http.StatusNotFound || len(images.fetched) != 0 {
		t.Errorf("an image no search showed: %d, fetches %+v", resp.StatusCode, images.fetched)
	}
}

// When the last page leaves, the list goes with the other parts: a page
// that comes back asks for it again.
func TestEmojiSearchEndsWithTheLastReader(t *testing.T) {
	store, srv := serveTest(t, nil)
	store.SetEmoji(EmojiList{})
	store.leave()
	store.join()
	if code, _ := searchEmoji(t, srv, ""); code != http.StatusNotFound {
		t.Errorf("search after the reader left: %d, want 404", code)
	}
	if store.emoji != nil {
		t.Errorf("the store still holds the emoji list after the last reader left")
	}
}

// The images a search showed stay served for that search and the one
// before (two typed fast may be answered out of order), and no longer:
// typing in the picker does not grow what the store holds.
func TestEmojiSearchHoldsTheImagesOfTheLastTwoSearches(t *testing.T) {
	store, srv := serveTest(t, nil)
	customs := map[string]string{}
	for _, n := range []string{"alpha", "bravo", "charlie", "delta"} {
		customs[n] = "https://emoji.slack-edge.com/T1/" + n + "/1.png"
	}
	store.SetEmoji(EmojiList{Customs: customs})
	held := func() int {
		store.mu.Lock()
		defer store.mu.Unlock()
		return len(store.parts[partEmoji].images)
	}
	for _, q := range []string{"alpha", "bravo", "charlie", "delta"} {
		searchEmoji(t, srv, q)
	}
	store.mu.Lock()
	images := store.parts[partEmoji].images
	_, charlie := images[urlKey(customs["charlie"])]
	_, delta := images[urlKey(customs["delta"])]
	store.mu.Unlock()
	if n := held(); n != 2 || !charlie || !delta {
		t.Errorf("after four searches the store holds %d images (charlie %v, delta %v), want the last two searches'", n, charlie, delta)
	}
}

// Every list slk feeds moves the emoji part, so a page with its picker
// open searches again, even when nothing in it changed.
func TestSetEmojiAlwaysMovesThePart(t *testing.T) {
	store, _ := serveTest(t, nil)
	store.SetEmoji(EmojiList{})
	_, v1, _ := store.Part(partEmoji)
	store.SetEmoji(EmojiList{})
	if _, v2, _ := store.Part(partEmoji); v2 == v1 {
		t.Errorf("the emoji part stayed at version %d", v1)
	}
}
