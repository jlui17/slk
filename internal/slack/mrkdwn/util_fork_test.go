package mrkdwn

import (
	"encoding/json"
	"math/rand/v2"
	"strings"
	"testing"
	"time"

	slk "github.com/slack-go/slack"
)

// randomInline is a run of section elements with every case the merges
// tell apart: texts with no style, a style shared by pointer, an equal
// style at another pointer and the zero style, emoji with and without
// a skin tone, and elements that never merge.
func randomInline(r *rand.Rand) []slk.RichTextSectionElement {
	bold := &slk.RichTextSectionTextStyle{Bold: true}
	styles := []*slk.RichTextSectionTextStyle{nil, bold, bold, {Bold: true}, {}, {Italic: true}}
	n := r.IntN(6)
	var out []slk.RichTextSectionElement
	for range n {
		switch r.IntN(6) {
		case 0, 1, 2:
			out = append(out, slk.NewRichTextSectionTextElement([]string{"a", "", "bc", "\n"}[r.IntN(4)], styles[r.IntN(len(styles))]))
		case 3:
			out = append(out, &slk.RichTextSectionEmojiElement{Type: slk.RTSEEmoji, Name: []string{"smile", "skin-tone-2", "skin-tone-3"}[r.IntN(3)], Style: styles[r.IntN(len(styles))]})
		case 4:
			out = append(out, slk.NewRichTextSectionLinkElement("https://example.com", "x", styles[r.IntN(len(styles))]))
		default:
			out = append(out, slk.NewRichTextSectionBroadcastElement("here"))
		}
	}
	return out
}

func randomBlockElements(r *rand.Rand) []slk.RichTextElement {
	n := r.IntN(8)
	var out []slk.RichTextElement
	for range n {
		switch r.IntN(5) {
		case 0, 1:
			out = append(out, slk.NewRichTextSection(randomInline(r)...))
		case 2:
			out = append(out, &slk.RichTextList{Type: slk.RTEList, Elements: []slk.RichTextElement{slk.NewRichTextSection(randomInline(r)...)},
				Style: []slk.RichTextListElementType{slk.RTEListBullet, slk.RTEListOrdered}[r.IntN(2)], Indent: r.IntN(2), Border: r.IntN(2), Offset: r.IntN(2)})
		case 3:
			out = append(out, &slk.RichTextQuote{Type: slk.RTEQuote, Elements: randomInline(r), Border: r.IntN(2)})
		default:
			out = append(out, &slk.RichTextPreformatted{Type: slk.RTEPreformatted, Elements: randomInline(r)})
		}
	}
	return out
}

func jsonOf(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// The linear merges give the values upstream's mergeSectionElements and
// Merge give, and leave their input as it was, as upstream's do.
func TestLinearMergesMatchUpstream(t *testing.T) {
	t.Parallel()
	r := rand.New(rand.NewPCG(3, 4))
	for range 100000 {
		in := randomInline(r)
		before := jsonOf(t, in)
		want := jsonOf(t, mergeSectionElements(in...))
		if got := jsonOf(t, mergeSectionElementsLinear(in...)); got != want {
			t.Fatalf("mergeSectionElements(%s)\n got %s\nwant %s", before, got, want)
		}
		if after := jsonOf(t, in); after != before {
			t.Fatalf("mergeSectionElementsLinear changed its input\n%s\n%s", before, after)
		}

		blk := randomBlockElements(r)
		before = jsonOf(t, blk)
		want = jsonOf(t, Merge(blk))
		if got := jsonOf(t, mergeLinear(blk)); got != want {
			t.Fatalf("Merge(%s)\n got %s\nwant %s", before, got, want)
		}
		if after := jsonOf(t, blk); after != before {
			t.Fatalf("mergeLinear changed its input\n%s\n%s", before, after)
		}
	}
}

// Merging n lines of styled text, or n list items, takes time linear in
// n: upstream's merges took over four seconds for 40 KB of "*a* b\n"
// and one to two for the others.
func TestMergesTakeTimeLinearInTheElements(t *testing.T) {
	for _, unit := range []string{"*a* b\n", "word ", "- a\n", "> *a* b\n", "a\n"} {
		text := repeatTo(unit, 40000)
		took, done := convertWithin(text, 20*time.Second)
		if !done {
			t.Fatalf("%q: not converted after %v", unit, took)
		}
		t.Logf("%q x 40 KB: %v of CPU", strings.TrimSpace(unit), took)
		if took > time.Second {
			t.Errorf("%q x 40 KB took %v of CPU, want at most 1s", unit, took)
		}
	}
}
