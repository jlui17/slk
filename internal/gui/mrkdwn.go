package gui

import (
	"html"
	"regexp"
	"strconv"
	"strings"
	"unicode"

	"github.com/gammons/slk/internal/linkscheme"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/usergroups"
)

// slackUnescape undoes the three entities Slack writes into message text
// for the characters it reserves: &, < and >.
var slackUnescape = strings.NewReplacer("&lt;", "<", "&gt;", ">", "&amp;", "&")

var (
	// angleToken is one of Slack's <...> forms: a link, a mention, a
	// broadcast or a date.
	angleToken = regexp.MustCompile(`<([^<>\n]+)>`)
	// shortcode is an emoji name between colons.
	shortcode = regexp.MustCompile(`:([a-z0-9_+'\-]+(?:::skin-tone-[2-6](?:-[2-6])?)?):`)
	// placeholder marks a piece of a line already rendered (inline code,
	// a <...> token) while emphasis is worked out around it.
	placeholder = regexp.MustCompile("\x00([0-9]+)\x00")
)

// mrkdwn renders Slack mrkdwn as HTML: code blocks, quotes, inline code,
// bold, italic and strike, links, mentions and emoji shortcodes. The only
// tags in the result are its own; all of text arrives escaped.
func (r *renderer) mrkdwn(text string) string {
	// NUL marks a held piece in inline; message text never carries one.
	text = strings.ReplaceAll(text, "\x00", "")
	var b strings.Builder
	parts := strings.Split(text, "```")
	if len(parts)%2 == 0 {
		// An unclosed fence is text, as Slack draws it.
		parts[len(parts)-2] += "```" + parts[len(parts)-1]
		parts = parts[:len(parts)-1]
	}
	for i, part := range parts {
		if i%2 == 1 {
			b.WriteString(codeBlock(plainOfMrkdwn(strings.Trim(part, "\n"))))
			continue
		}
		if i > 0 {
			part = strings.TrimPrefix(part, "\n")
		}
		if i < len(parts)-1 {
			part = strings.TrimSuffix(part, "\n")
		}
		if part != "" {
			b.WriteString(r.mrkdwnLines(part))
		}
	}
	return b.String()
}

// mrkdwnLines renders text outside code blocks line by line: a run of
// plain lines as one paragraph, a run of lines that start with ">" as
// one quote. A quote has one level: the rest of its line is text, so
// ">> nested" quotes "> nested". A line that starts with ">>>" quotes
// it and every line after it, as Slack does.
func (r *renderer) mrkdwnLines(text string) string {
	var b strings.Builder
	var para, quote []string
	flush := func() {
		if len(para) > 0 {
			b.WriteString("<p>" + strings.Join(para, "<br>") + "</p>")
		}
		if len(quote) > 0 {
			b.WriteString("<blockquote>" + strings.Join(quote, "<br>") + "</blockquote>")
		}
		para, quote = nil, nil
	}
	rest := false // a ">>>" line came before: every line is quoted
	for _, line := range strings.Split(text, "\n") {
		if !rest {
			for _, marker := range []string{"&gt;&gt;&gt;", ">>>"} {
				if after, ok := strings.CutPrefix(line, marker); ok {
					line, rest = "&gt;"+after, true
					break
				}
			}
		}
		if body, quoted := unquote(line); quoted || rest {
			if len(para) > 0 {
				flush()
			}
			quote = append(quote, r.inline(body))
			continue
		}
		if len(quote) > 0 {
			flush()
		}
		para = append(para, r.inline(line))
	}
	flush()
	return b.String()
}

// unquote is line without its quote marker, and whether it had one:
// Slack sends ">" as "&gt;", and draws ">quoted" with no space as a
// quote too.
func unquote(line string) (string, bool) {
	for _, marker := range []string{"&gt; ", "&gt;", "> ", ">"} {
		if rest, ok := strings.CutPrefix(line, marker); ok {
			return rest, true
		}
	}
	return line, false
}

// inline renders one line of mrkdwn: inline code and <...> tokens first,
// then emoji and emphasis on the escaped text around them.
func (r *renderer) inline(line string) string {
	var pieces []string
	hold := func(rendered string) string {
		pieces = append(pieces, rendered)
		return "\x00" + strconv.Itoa(len(pieces)-1) + "\x00"
	}
	var b strings.Builder
	rest := line
	for rest != "" {
		i := strings.IndexAny(rest, "`<")
		if i < 0 {
			b.WriteString(esc(slackUnescape.Replace(rest)))
			break
		}
		b.WriteString(esc(slackUnescape.Replace(rest[:i])))
		rest = rest[i:]
		if rest[0] == '`' {
			if j := strings.IndexByte(rest[1:], '`'); j > 0 {
				b.WriteString(hold("<code>" + esc(plainOfMrkdwn(rest[1:j+1])) + "</code>"))
				rest = rest[j+2:]
				continue
			}
		} else if inner, ok := angleAt(rest); ok {
			b.WriteString(hold(r.token(inner)))
			rest = rest[len(inner)+2:]
			continue
		}
		b.WriteString(esc(rest[:1]))
		rest = rest[1:]
	}
	s := shortcode.ReplaceAllStringFunc(b.String(), func(m string) string {
		return hold(r.emoji(m[1 : len(m)-1]))
	})
	s = emphasize(s, "*_~")
	// A held piece never holds a placeholder, so one pass restores all.
	return placeholder.ReplaceAllStringFunc(s, func(m string) string {
		if n, err := strconv.Atoi(m[1 : len(m)-1]); err == nil && n < len(pieces) {
			return pieces[n]
		}
		return ""
	})
}

// angleAt is the inside of the <...> form rest starts with, as
// angleToken matches one. It looks no further than the form's end or
// the next "<", so a line of unclosed forms costs time in proportion
// to its length.
func angleAt(rest string) (string, bool) {
	j := strings.IndexAny(rest[1:], "<>\n")
	if j <= 0 || rest[1+j] != '>' {
		return "", false
	}
	return rest[1 : 1+j], true
}

// token renders the inside of one <...> form.
func (r *renderer) token(inner string) string {
	target, label, _ := strings.Cut(inner, "|")
	label = slackUnescape.Replace(label)
	r.noteMention(target) // foldrules.go
	switch {
	case strings.HasPrefix(target, "@"):
		name := r.t.UserNames[target[1:]]
		if name == "" {
			name = strings.TrimPrefix(label, "@")
		}
		if name == "" {
			name = target[1:]
		}
		return personMention(target[1:], "@"+name) // people.go
	case strings.HasPrefix(target, "#"):
		known := r.t.ChannelNames[target[1:]]
		name := label
		if name == "" {
			name = known
		}
		if name == "" {
			name = target[1:]
		}
		return channelMention(target[1:], "#"+name, known)
	case strings.HasPrefix(target, "!subteam^"):
		return mention(usergroups.Display(r.t.UserGroups, target[len("!subteam^"):], label))
	case strings.HasPrefix(target, "!date^"):
		return esc(slackUnescape.Replace(messages.DateTokenIn("<"+inner+">", r.t.Now.Location())))
	case target == "!here" || target == "!channel" || target == "!everyone":
		return mention("@" + target[1:])
	case linkscheme.HasPrefix(target):
		target = slackUnescape.Replace(target)
		if label == "" {
			return bareLink(target, esc(strings.TrimPrefix(target, "mailto:")))
		}
		return link(target, esc(label))
	}
	if label != "" {
		return esc(label)
	}
	return esc(slackUnescape.Replace(target))
}

// mention is a person, a channel, a usergroup or a broadcast as a chip,
// one look for all of them.
func mention(label string) string {
	return `<span class="mention">` + esc(label) + `</span>`
}

// plainText is Block Kit plain_text: escaped, with its emoji shortcodes
// drawn, as Slack draws them.
func (r *renderer) plainText(s string) string {
	return shortcode.ReplaceAllStringFunc(esc(s), func(m string) string {
		return r.emoji(m[1 : len(m)-1])
	})
}

// plainOfMrkdwn is mrkdwn as the characters it shows, for code, where
// nothing is formatted: each <...> form becomes its label or target.
func plainOfMrkdwn(text string) string {
	text = angleToken.ReplaceAllStringFunc(text, func(m string) string {
		target, label, _ := strings.Cut(m[1:len(m)-1], "|")
		if label != "" {
			return label
		}
		return target
	})
	return slackUnescape.Replace(text)
}

// emphasis is the tag each of Slack's emphasis markers wraps its run in.
var emphasis = map[rune]string{'*': "strong", '_': "em", '~': "del"}

// emphasize wraps each run between a pair of markers of kinds in its
// tag, by the terminal renderer's rule (replaceDelimitedRuns): an opener
// does not follow a letter or digit; its closer is the next marker of
// the same kind, unless a zero-width space guards it; the run is empty
// or touches a space on an inner side, or the closer comes before a
// letter or digit, and the opener stays a literal character. Each
// marker's next closer is worked out once, in one pass from the end,
// so a line costs time in proportion to its length. A run's inside
// takes the other kinds.
func emphasize(s string, kinds string) string {
	if !strings.ContainsAny(s, kinds) {
		return s
	}
	runes := []rune(s)
	// closer[k][i] is the first closer of kind k at i or after it.
	closer := map[rune][]int{}
	for _, k := range kinds {
		next := make([]int, len(runes)+1)
		next[len(runes)] = len(runes)
		for i := len(runes) - 1; i >= 0; i-- {
			next[i] = next[i+1]
			if runes[i] == k && i > 0 && runes[i-1] != '\u200b' {
				next[i] = i
			}
		}
		closer[k] = next
	}
	var b strings.Builder
	last := 0
	for i := 0; i < len(runes); i++ {
		d := runes[i]
		if !strings.ContainsRune(kinds, d) || i > 0 && wordRune(runes[i-1]) {
			continue
		}
		j := closer[d][i+1]
		if j == len(runes) || j == i+1 || unicode.IsSpace(runes[i+1]) || unicode.IsSpace(runes[j-1]) ||
			j+1 < len(runes) && wordRune(runes[j+1]) {
			continue
		}
		tag := emphasis[d]
		b.WriteString(string(runes[last:i]))
		b.WriteString("<" + tag + ">" + emphasize(string(runes[i+1:j]), strings.ReplaceAll(kinds, string(d), "")) + "</" + tag + ">")
		i, last = j, j+1
	}
	b.WriteString(string(runes[last:]))
	return b.String()
}

// wordRune reports whether r is part of a word, as the terminal renderer
// counts it: a letter or a digit.
func wordRune(r rune) bool {
	return unicode.IsLetter(r) || unicode.IsDigit(r)
}

// plainLine is the first line of mrkdwn as the characters it shows, for
// a one-line label such as an agent's task: inline draws it and only
// its text is kept, so a link reads as its label, a mention as its name
// and an emoji as itself. A marker left without its pair, as when slk
// cut the text inside a bold run, is dropped too; an underscore inside
// a word (some_name) stays, and code keeps every character.
func plainLine(text string) string {
	line, _, _ := strings.Cut(strings.TrimSpace(text), "\n")
	line, _ = unquote(line)
	var r renderer
	r.images = map[string]imageRef{}
	drawn := r.inline(strings.ReplaceAll(line, "\x00", ""))
	var b strings.Builder
	code := false
	for drawn != "" {
		i := strings.IndexByte(drawn, '<')
		if i < 0 {
			i = len(drawn)
		}
		if text := html.UnescapeString(drawn[:i]); code {
			b.WriteString(text)
		} else {
			b.WriteString(dropMarkers(text))
		}
		drawn = drawn[i:]
		if drawn == "" {
			break
		}
		// inline's tags are its own, their attributes escaped: the
		// first ">" ends the tag.
		j := strings.IndexByte(drawn, '>')
		switch tag := drawn[:j+1]; {
		case tag == "<code>":
			code = true
		case tag == "</code>":
			code = false
		case strings.HasPrefix(tag, "<img"):
			if m := altAttr.FindStringSubmatch(tag); m != nil {
				b.WriteString(html.UnescapeString(m[1]))
			}
		}
		drawn = drawn[j+1:]
	}
	return strings.Join(strings.Fields(b.String()), " ")
}

var altAttr = regexp.MustCompile(` alt="([^"]*)"`)

// dropMarkers is text without the emphasis and code markers inline left
// unpaired.
func dropMarkers(text string) string {
	rs := []rune(text)
	var b strings.Builder
	for i, c := range rs {
		switch c {
		case '*', '~', '`':
			continue
		case '_':
			if i == 0 || i == len(rs)-1 || !wordRune(rs[i-1]) || !wordRune(rs[i+1]) {
				continue
			}
		}
		b.WriteRune(c)
	}
	return b.String()
}

// codeBlock is code as a block of monospace text, one span per line,
// so a long line wraps under itself (page.css). Its text is one colour.
func codeBlock(code string) string {
	var b strings.Builder
	b.WriteString(`<div class="code"><pre>`)
	for _, l := range strings.Split(code, "\n") {
		if l == "" {
			l = "<br>" // an empty span would have no height
		} else {
			l = esc(l)
		}
		b.WriteString(`<span class="l">` + l + `</span>`)
	}
	b.WriteString(`</pre></div>`)
	return b.String()
}
