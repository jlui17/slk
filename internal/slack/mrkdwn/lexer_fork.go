package mrkdwn

import (
	"sync"

	"github.com/okneniz/parsec"
	"github.com/okneniz/parsec/tokens"
)

// The parser builds its token parsers anew each time it tries a rule,
// and tokens.Exact formats an error message for each one it builds: a
// third of a parse's time went to that. A token parser keeps no state,
// so one built per argument serves every call.
var (
	punctParsers  sync.Map // rune -> parserRune
	punctSParsers sync.Map // rune -> parserString
	wordParsers   sync.Map // string -> parserString
	anyWordParser = parsec.Cast(tokens.OfKind(lexer, kindWord), toString)
)

func cachedPunct(r rune) parserRune {
	if p, ok := punctParsers.Load(r); ok {
		return p.(parserRune)
	}
	p := parsec.Cast(tokens.Exact(lexer, kindPunctuation, lexeme(string(r))), toRune)
	punctParsers.Store(r, p)
	return p
}

func cachedPunctS(r rune) parserString {
	if p, ok := punctSParsers.Load(r); ok {
		return p.(parserString)
	}
	p := parsec.Cast(tokens.Exact(lexer, kindPunctuation, lexeme(string(r))), toString)
	punctSParsers.Store(r, p)
	return p
}

func cachedWord(s string) parserString {
	if p, ok := wordParsers.Load(s); ok {
		return p.(parserString)
	}
	p := parsec.Cast(tokens.Exact(lexer, kindWord, lexeme(s)), toString)
	wordParsers.Store(s, p)
	return p
}
