package mrkdwn

import (
	"strings"

	slk "github.com/slack-go/slack"
)

// mergeSectionElementsLinear is upstream's mergeSectionElements in time
// linear in the text: upstream adds each text to the run before it with
// +=, which copies the run each time, so a line of n words took time
// quadratic in n. It merges the same elements into the same values;
// TestLinearMergesMatchUpstream compares the two. Convert uses it;
// upstream's stays for Merge's other callers.
func mergeSectionElementsLinear(elements ...slk.RichTextSectionElement) []slk.RichTextSectionElement {
	var f inlineFold
	for _, e := range elements {
		f.add(e)
	}
	return f.done()
}

// inlineFold merges section elements as they come: a text into the text
// before it when their styles match, a skin-tone emoji into the emoji
// before it.
type inlineFold struct {
	out []slk.RichTextSectionElement
	// When out ends in a text, the texts merged into it so far, its own
	// first. It is written into a copy of that element once the run
	// ends.
	texts []string
}

func (f *inlineFold) add(e slk.RichTextSectionElement) {
	if len(f.out) > 0 {
		switch t := e.(type) {
		case *slk.RichTextSectionTextElement:
			if len(f.texts) > 0 && sameStyle(t.Style, f.out[len(f.out)-1].(*slk.RichTextSectionTextElement).Style) {
				f.texts = append(f.texts, t.Text)
				return
			}
		case *slk.RichTextSectionEmojiElement:
			if prev, ok := f.out[len(f.out)-1].(*slk.RichTextSectionEmojiElement); ok && strings.HasPrefix(t.Name, "skin-tone-") {
				copied := copy(prev)
				copied.Name += "::" + t.Name
				f.out[len(f.out)-1] = copied
				return
			}
		}
	}
	f.closeText()
	f.out = append(f.out, e)
	if t, ok := e.(*slk.RichTextSectionTextElement); ok {
		f.texts = append(f.texts, t.Text)
	}
}

func (f *inlineFold) closeText() {
	if len(f.texts) > 1 {
		copied := copy(f.out[len(f.out)-1].(*slk.RichTextSectionTextElement))
		copied.Text = strings.Join(f.texts, "")
		f.out[len(f.out)-1] = copied
	}
	f.texts = f.texts[:0]
}

func (f *inlineFold) done() []slk.RichTextSectionElement {
	f.closeText()
	return f.out
}

// sameStyle is mergeSectionElements' test for two texts to merge.
func sameStyle(a, b *slk.RichTextSectionTextStyle) bool {
	return a == b || a != nil && b != nil && *a == *b
}

// mergeLinear is upstream's Merge in time linear in its elements:
// upstream copies a run's elements into a new slice for each element
// it adds, so n neighbouring sections, list items or quote lines took
// time quadratic in n. A run of one element comes back as it came, as
// in upstream; TestLinearMergesMatchUpstream compares the two. Convert
// uses it; blockkit's drawing paths still call upstream's Merge.
func mergeLinear(elements []slk.RichTextElement) []slk.RichTextElement {
	var out []slk.RichTextElement
	var run struct {
		n     int // elements in the run that ends out
		fold  inlineFold
		items []slk.RichTextElement
	}
	closeRun := func() {
		if run.n < 2 {
			return
		}
		switch first := out[len(out)-1].(type) {
		case *slk.RichTextSection:
			copied := copy(first)
			copied.Elements = run.fold.done()
			out[len(out)-1] = copied
		case *slk.RichTextQuote:
			copied := copy(first)
			copied.Elements = run.fold.done()
			out[len(out)-1] = copied
		case *slk.RichTextList:
			copied := copy(first)
			copied.Elements = run.items
			out[len(out)-1] = copied
		}
	}
	for _, rte := range elements {
		if len(out) > 0 {
			prev := out[len(out)-1]
			switch t := rte.(type) {
			case *slk.RichTextSection:
				if prevm, ok := prev.(*slk.RichTextSection); ok {
					if run.n == 1 {
						run.fold = inlineFold{}
						for _, e := range prevm.Elements {
							run.fold.add(e)
						}
					}
					for _, e := range t.Elements {
						run.fold.add(e)
					}
					run.n++
					continue
				}
			case *slk.RichTextList:
				if prevm, ok := prev.(*slk.RichTextList); ok && prevm.Style == t.Style && prevm.Border == t.Border && prevm.Indent == t.Indent {
					if run.n == 1 {
						run.items = append([]slk.RichTextElement{}, prevm.Elements...)
					}
					run.items = append(run.items, t.Elements...)
					run.n++
					continue
				}
			case *slk.RichTextQuote:
				if prevm, ok := prev.(*slk.RichTextQuote); ok && prevm.Border == t.Border {
					if run.n == 1 {
						run.fold = inlineFold{}
						for _, e := range prevm.Elements {
							run.fold.add(e)
						}
					}
					run.fold.add(slk.NewRichTextSectionTextElement("\n", nil))
					for _, e := range t.Elements {
						run.fold.add(e)
					}
					run.n++
					continue
				}
			}
		}
		closeRun()
		out = append(out, rte)
		run.n = 1
	}
	closeRun()
	return out
}
