package gui

import (
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/usergroups"
)

// richText renders a rich_text block's elements: sections, lists, quotes
// and preformatted text. An element kind it does not know shows its text.
func (r *renderer) richText(elems []slack.RichTextElement) string {
	var b strings.Builder
	r.writeRichText(&b, elems)
	return b.String()
}

// writeRichText is richText into b, which a nested list shares, so each
// level adds its own markup without copying what it holds.
func (r *renderer) writeRichText(b *strings.Builder, elems []slack.RichTextElement) {
	afterBlock := false // a skipped breaks-only section leaves it as it was
	offsets := blocks.ListOffsets(elems)
	for _, e := range elems {
		switch v := e.(type) {
		case *slack.RichTextSection:
			inline := trimLastNewline(v.Elements)
			if afterBlock {
				if inline = trimFirstNewlines(inline); len(inline) == 0 {
					continue
				}
			}
			b.WriteString(`<p>` + r.richInline(inline) + `</p>`)
		case *slack.RichTextList:
			tag, numbers := "ul", ""
			if v.Style == slack.RTEListOrdered {
				tag = "ol"
				numbers = orderedListType(v.Indent)
				if offset := offsets[v]; offset > 0 {
					numbers += fmt.Sprintf(` start="%d"`, offset+1)
				}
			}
			fmt.Fprintf(b, `<%s class="indent%d"%s>`, tag, max(0, min(v.Indent, 6)), numbers)
			for _, item := range v.Elements {
				b.WriteString(`<li>`)
				r.writeRichText(b, []slack.RichTextElement{item})
				b.WriteString(`</li>`)
			}
			b.WriteString(`</` + tag + `>`)
		case *slack.RichTextQuote:
			b.WriteString(`<blockquote>` + r.richInline(trimLastNewline(v.Elements)) + `</blockquote>`)
		case *slack.RichTextPreformatted:
			var code strings.Builder
			for _, el := range v.Elements {
				code.WriteString(r.plainOfRich(el))
			}
			b.WriteString(codeBlock(strings.TrimSuffix(code.String(), "\n")))
		case *slack.RichTextUnknown:
			b.WriteString(`<p>` + esc(textOfJSON(v.Raw)) + `</p>`)
		default:
			b.WriteString(noDraw(esc(string(e.RichTextElementType()))))
		}
		afterBlock = followsBlock(e)
	}
}

// orderedListType is the type attribute of an ordered list at indent:
// Slack's app numbers the levels 1., a., i. and round again.
func orderedListType(indent int) string {
	return []string{"", ` type="a"`, ` type="i"`}[max(0, indent)%3]
}

// trimLastNewline drops the newline Slack ends a section with, which the
// paragraph break already draws.
func trimLastNewline(elems []slack.RichTextSectionElement) []slack.RichTextSectionElement {
	if n := len(elems); n > 0 {
		if t, ok := elems[n-1].(*slack.RichTextSectionTextElement); ok && strings.HasSuffix(t.Text, "\n") {
			trimmed := *t
			trimmed.Text = strings.TrimSuffix(t.Text, "\n")
			return append(elems[:n-1:n-1], &trimmed)
		}
	}
	return elems
}

// followsBlock reports whether e is a list, quote or code block: the
// line breaks Slack starts the next section with would only widen the
// gap the page already draws after it.
func followsBlock(e slack.RichTextElement) bool {
	switch e.(type) {
	case *slack.RichTextList, *slack.RichTextQuote, *slack.RichTextPreformatted:
		return true
	}
	return false
}

// trimFirstNewlines drops the line breaks a section starts with, and the
// text runs that held nothing else.
func trimFirstNewlines(elems []slack.RichTextSectionElement) []slack.RichTextSectionElement {
	for len(elems) > 0 {
		t, ok := elems[0].(*slack.RichTextSectionTextElement)
		if !ok {
			return elems
		}
		rest := strings.TrimLeft(t.Text, "\n")
		if rest != "" {
			trimmed := *t
			trimmed.Text = rest
			return append([]slack.RichTextSectionElement{&trimmed}, elems[1:]...)
		}
		elems = elems[1:]
	}
	return elems
}

// richInline renders a run of inline elements: styled text, links,
// mentions, emoji, dates.
func (r *renderer) richInline(elems []slack.RichTextSectionElement) string {
	var b strings.Builder
	for _, e := range elems {
		switch v := e.(type) {
		case *slack.RichTextSectionTextElement:
			b.WriteString(styled(strings.ReplaceAll(esc(v.Text), "\n", "<br>"), v.Style))
		case *slack.RichTextSectionLinkElement:
			// The link is the innermost mark, so the marks around it
			// do not take its colour.
			if v.Text == "" {
				b.WriteString(styled(bareLink(v.URL, esc(strings.TrimPrefix(v.URL, "mailto:"))), v.Style))
			} else {
				b.WriteString(styled(link(v.URL, esc(v.Text)), v.Style))
			}
		case *slack.RichTextSectionUserElement:
			b.WriteString(r.token("@" + v.UserID))
		case *slack.RichTextSectionChannelElement:
			b.WriteString(r.token("#" + v.ChannelID))
		case *slack.RichTextSectionUserGroupElement:
			b.WriteString(r.token("!subteam^" + v.UsergroupID))
		case *slack.RichTextSectionBroadcastElement:
			b.WriteString(r.token("!" + v.Range))
		case *slack.RichTextSectionTeamElement:
			b.WriteString(mention(r.plainOfRich(v)))
		case *slack.RichTextSectionEmojiElement:
			b.WriteString(r.richEmoji(v))
		case *slack.RichTextSectionUnknownElement:
			var mention struct{ URL, Text string }
			_ = json.Unmarshal([]byte(v.Raw), &mention)
			if mention.URL != "" {
				label := mention.Text
				if label == "" {
					label = mention.URL
				}
				b.WriteString(link(mention.URL, esc(label)))
			} else {
				b.WriteString(esc(textOfJSON(v.Raw)))
			}
		default:
			b.WriteString(esc(r.plainOfRich(e)))
		}
	}
	return b.String()
}

func styled(h string, s *slack.RichTextSectionTextStyle) string {
	if s == nil {
		return h
	}
	if s.Code {
		h = "<code>" + h + "</code>"
	}
	if s.Strike {
		h = "<del>" + h + "</del>"
	}
	if s.Italic {
		h = "<em>" + h + "</em>"
	}
	if s.Bold {
		h = "<strong>" + h + "</strong>"
	}
	return h
}

// richEmoji is an emoji element: its unicode codepoints when Slack sent
// them, else its name looked up as a shortcode.
func (r *renderer) richEmoji(e *slack.RichTextSectionEmojiElement) string {
	if e.Unicode == "" && e.SkinTone > 0 {
		return r.emoji(e.Name + "::skin-tone-" + strconv.Itoa(e.SkinTone))
	}
	if e.Unicode != "" {
		var rs []rune
		for _, hex := range strings.Split(e.Unicode, "-") {
			cp, err := strconv.ParseUint(hex, 16, 32)
			if err != nil {
				return r.emoji(e.Name)
			}
			rs = append(rs, rune(cp))
		}
		return esc(string(rs))
	}
	return r.emoji(e.Name)
}

// plainOfRich is an inline element as the plain characters it shows, for
// preformatted text and for kinds richInline has no arm for: a mention
// by the name it shows elsewhere.
func (r *renderer) plainOfRich(e slack.RichTextSectionElement) string {
	switch v := e.(type) {
	case *slack.RichTextSectionTextElement:
		return v.Text
	case *slack.RichTextSectionLinkElement:
		if v.Text != "" {
			return v.Text
		}
		return v.URL
	case *slack.RichTextSectionUserElement:
		if name := r.t.UserNames[v.UserID]; name != "" {
			return "@" + name
		}
		return "@" + v.UserID
	case *slack.RichTextSectionChannelElement:
		if name := r.t.ChannelNames[v.ChannelID]; name != "" {
			return "#" + name
		}
		return "#" + v.ChannelID
	case *slack.RichTextSectionUserGroupElement:
		return usergroups.Display(r.t.UserGroups, v.UsergroupID, "")
	case *slack.RichTextSectionBroadcastElement:
		return "@" + v.Range
	case *slack.RichTextSectionTeamElement:
		// slk has no team names; the ID at least keeps the mention.
		return "@" + v.TeamID
	case *slack.RichTextSectionEmojiElement:
		return ":" + v.Name + ":"
	case *slack.RichTextSectionDateElement:
		if v.Fallback != nil {
			return *v.Fallback
		}
		return time.Unix(int64(v.Timestamp), 0).Format("Jan 2, 2006 3:04 PM")
	case *slack.RichTextSectionColorElement:
		return v.Value
	case *slack.RichTextSectionUnknownElement:
		return textOfJSON(v.Raw)
	}
	return ""
}

// textOfJSON is every "text" string in a raw JSON element, the element's
// own first and then its children's by key: the plain text of an element
// kind slk does not know.
func textOfJSON(raw string) string {
	var v any
	if json.Unmarshal([]byte(raw), &v) != nil {
		return ""
	}
	var b strings.Builder
	var walk func(any)
	walk = func(v any) {
		switch v := v.(type) {
		case map[string]any:
			if s, ok := v["text"].(string); ok {
				b.WriteString(s)
			}
			for _, k := range slices.Sorted(maps.Keys(v)) {
				if k != "text" {
					walk(v[k])
				}
			}
		case []any:
			for _, c := range v {
				walk(c)
			}
		}
	}
	walk(v)
	return b.String()
}
