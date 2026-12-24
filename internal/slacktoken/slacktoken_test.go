package slacktoken

import (
	"fmt"
	"math/rand"
	"strings"
	"testing"
)

// Every value here is invented: a prefix Slack uses, then letters drawn
// from a seeded generator.

var tokenPrefixes = []string{"xoxa", "xoxb", "xoxc", "xoxd", "xoxe", "xoxp", "xoxr", "xoxs", "xapp", "xoxe.xoxp"}

const lettersAndDigits = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"

// tokenAlphabets is the forms a token's body takes: an API token is
// letters, digits and dashes; the d cookie is base64, raw, as a URL
// carries it, or as JSON text does ("/" as "\/", "+" as "\u002b").
var tokenAlphabets = []struct {
	name string
	body func(r *rand.Rand) string
}{
	{"letters, digits and dashes", func(r *rand.Rand) string { return tokenBody(r, []string{"-"}, "") }},
	{"raw base64", func(r *rand.Rand) string { return tokenBody(r, []string{"/", "+"}, "=") }},
	{"URL-encoded base64", func(r *rand.Rand) string { return tokenBody(r, []string{"%2F", "%2B"}, "%3D") }},
	{"other percent escapes", func(r *rand.Rand) string { return tokenBody(r, []string{"%2f", "%2b", "%25", "%7E", "_"}, "%3d") }},
	{"base64 as JSON text carries it", func(r *rand.Rand) string { return tokenBody(r, []string{`\/`, `\u002b`, `\u002B`}, `\u003d`) }},
}

// tokenBody is 12 to 40 letters and digits with one of marks after about
// every fifth, and none to two of pad at its end.
func tokenBody(r *rand.Rand, marks []string, pad string) string {
	var b strings.Builder
	for n := 12 + r.Intn(29); n > 0; n-- {
		b.WriteByte(lettersAndDigits[r.Intn(len(lettersAndDigits))])
		if r.Intn(5) == 0 {
			b.WriteString(marks[r.Intn(len(marks))])
		}
	}
	return b.String() + strings.Repeat(pad, r.Intn(3))
}

// tokenSentences is an error's words around a token, %s.
var tokenSentences = []string{
	"bad %s end",
	"sending message: invalid_auth for %s, so nothing was sent.",
	"Cookie: d=%s; d-s=1700000000",
	"Cookie: d%%3D%s was refused",
	`Get "https://example.com/?token=%s&channel=C0GENERAL": context deadline exceeded`,
	"token (%s) was refused, said U0BEN.",
	"Slack did not take %s.",
	`{"ok":false,"error":"invalid_auth","token":"%s"}`,
}

// A token or cookie is masked whole, whatever its prefix and whichever
// form its body takes, and the words around it stay as they were.
func TestMaskCoversATokenWhole(t *testing.T) {
	r := rand.New(rand.NewSource(1))
	failed := 0
	for _, prefix := range tokenPrefixes {
		for _, alphabet := range tokenAlphabets {
			for _, sentence := range tokenSentences {
				for range 50 {
					token := prefix + "-" + alphabet.body(r)
					in, want := fmt.Sprintf(sentence, token), fmt.Sprintf(sentence, Masked)
					if got := Mask(in); got != want {
						if failed++; failed <= 12 {
							t.Errorf("%s, %s:\n in   %q\n got  %q\n want %q", prefix, alphabet.name, in, got, want)
						}
					}
				}
			}
		}
	}
	if failed > 0 {
		t.Errorf("%d of %d sentences kept part of a token or lost words", failed, len(tokenPrefixes)*len(tokenAlphabets)*len(tokenSentences)*50)
	}
}
