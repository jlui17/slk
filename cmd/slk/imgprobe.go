package main

import (
	"os"
	"runtime"
	"time"

	"github.com/gammons/slk/internal/debuglog"
	imgpkg "github.com/gammons/slk/internal/image"
	"golang.org/x/term"
)

// withRawTerminal puts stdin in raw mode, runs fn, and restores on the
// way out (deferred, so a panicking probe cannot leave the terminal
// raw). Returns false without running fn when raw mode can't be
// entered — the caller learned nothing. probeName labels the debug log
// lines. Every interactive escape probe goes through here so the
// enter/restore handling can't drift between probes.
func withRawTerminal(probeName string, fn func()) bool {
	state, err := term.MakeRaw(int(os.Stdin.Fd()))
	if err != nil {
		debuglog.ImgRender("%s skipped: cannot enter raw mode: %v", probeName, err)
		return false
	}
	defer func() {
		if rerr := term.Restore(int(os.Stdin.Fd()), state); rerr != nil {
			debuglog.ImgRender("term restore after %s: %v", probeName, rerr)
		}
	}()
	fn()
	return true
}

// probeKittySupport interrogates the real terminal for working kitty
// graphics. probed is false when raw mode couldn't be entered and
// nothing was learned; ok is meaningful only when probed. Emulated
// placement probes with a query: WezTerm does not answer the upload
// ProbeKittyGraphics sends. Must run before bubbletea takes over stdin.
func probeKittySupport(placement imgpkg.KittyPlacement) (ok, probed bool) {
	probe := imgpkg.ProbeKittyGraphics
	if placement == imgpkg.KittyEmulated {
		probe = imgpkg.ProbeKittyQuery
	}
	probed = withRawTerminal("kitty probe", func() {
		ok = probe(os.Stdout, os.Stdin, 200*time.Millisecond)
	})
	return ok, probed
}

// resolveImageCapabilities settles the image rendering protocol, the
// kitty placement mode and the cell pixel metrics by combining env
// detection with the interactive escape probes below. cfgProto and
// cfgPlacement are the configured image_protocol and kitty_placement.
// Must run before bubbletea takes over the terminal.
func resolveImageCapabilities(cfgProto, cfgPlacement string) (proto imgpkg.Protocol, placement imgpkg.KittyPlacement, pxW, pxH int) {
	termEnv := imgpkg.CaptureEnv()
	proto = imgpkg.Detect(termEnv, cfgProto)
	debuglog.ImgRender("image protocol detect: cfg=%q result=%s", cfgProto, proto)

	// noMuxTTY gates every optional escape probe below: never inside
	// tmux/zellij (tmux protocol policy lives in Detect's
	// client_termname path; zellij swallows the escapes, so each probe
	// would burn its full timeout for nothing), and only when stdin is
	// really the terminal.
	noMuxTTY := os.Getenv("TMUX") == "" && os.Getenv("ZELLIJ") == "" &&
		term.IsTerminal(int(os.Stdin.Fd()))
	// upgradeProbeAllowed is the single statement of when a 200ms
	// upgrade probe (kitty or sixel) may be spent from halfblock: auto
	// mode only — an explicit image_protocol stays what it says — on a
	// probeable terminal.
	upgradeProbeAllowed := imgpkg.IsAutoProtocol(cfgProto) && noMuxTTY

	// Kitty placement: who turns placeholder cells into pixels. On a
	// terminal with kitty graphics but no unicode placeholders (WezTerm)
	// slk paints direct placements itself, which needs a cell size the
	// terminal knows: WezTerm refuses images without one, and its last
	// stable release can crash. So the cell size is measured here,
	// before the kitty probe, and kept for image encoding below. Without
	// one, fall back to the protocol such a terminal had before
	// emulation existed (sixel in auto mode).
	placement = imgpkg.KittyNative
	if proto == imgpkg.ProtoKitty {
		placement = imgpkg.ChooseKittyPlacement(termEnv, cfgPlacement)
		if placement == imgpkg.KittyEmulated {
			var measured bool
			pxW, pxH, measured = startupCellPixels(proto)
			usable := measured && emulationAllowed(runtime.GOOS, cfgPlacement)
			proto, placement = emulatedPlacementIfMeasured(usable, imgpkg.IsAutoProtocol(cfgProto))
			switch {
			case !measured:
				debuglog.ImgRender("kitty emulated placement needs a measured cell size; using %s", proto)
			case !usable:
				debuglog.ImgRender("kitty emulated placement is not tried on %s unless set; using %s", runtime.GOOS, proto)
			}
		}
		debuglog.ImgRender("kitty placement: cfg=%q result=%s", cfgPlacement, placement)
	}

	// Optional: run kitty version probe if detected as kitty AND stdin is a TTY.
	// Must happen BEFORE bubbletea takes over the terminal.
	// kittyProbed records that the terminal already answered (or timed
	// out on) the kitty probe sequence this startup, so the upgrade
	// block below never re-runs the identical probes against a terminal
	// that just failed them — that would double the startup stall and
	// give a slow terminal's late round-one reply a second window to be
	// misread.
	kittyProbed := false
	if proto == imgpkg.ProtoKitty && term.IsTerminal(int(os.Stdin.Fd())) {
		ok, probed := probeKittySupport(placement)
		kittyProbed = probed
		if probed && !ok {
			debuglog.ImgRender("kitty probe failed, downgrading to halfblock")
			proto = imgpkg.ProtoHalfBlock
		}
	}

	// Kitty upgrade probe: Detect only recognizes kitty-capable
	// terminals it can name from the env, so a mux that strips the
	// outer terminal's identity but passes graphics escapes through
	// verbatim (a herdr pane in front of Ghostty: TERM=xterm-256color,
	// no TERM_PROGRAM) lands on halfblock even though kitty graphics
	// would work. Ask the terminal directly — the probe upload gets an
	// explicit ;OK reply, so a hit is authoritative. Runs before the
	// sixel probe because kitty is the preferred protocol (sharper
	// scaling, and emoji-as-images requires it). A terminal with no
	// kitty support ignores the probe, costing the 200ms timeout once
	// at startup. The upgrade keeps native placement: a terminal
	// without unicode placeholders is vetoed below.
	if proto == imgpkg.ProtoHalfBlock && upgradeProbeAllowed && !kittyProbed {
		if ok, probed := probeKittySupport(imgpkg.KittyNative); probed && ok {
			// A transmit ack alone doesn't prove the unicode-placeholder
			// placement the renderer depends on: WezTerm and iTerm2 ack
			// uploads but print the placeholder codepoints as literal
			// glyphs, and Detect's TERM_PROGRAM routing for them is
			// useless here — this path only runs when that identity was
			// stripped. Ask XTVERSION; a terminal naming itself as one
			// of those stays halfblock so the sixel probe below picks
			// the protocol that actually renders. No reply is no veto.
			var name string
			withRawTerminal("xtversion probe", func() {
				name = imgpkg.ProbeTerminalVersion(os.Stdout, os.Stdin, 200*time.Millisecond)
			})
			if imgpkg.LacksUnicodePlaceholders(name) {
				debuglog.ImgRender("kitty upgrade vetoed: %q acks transmits but lacks unicode placeholders", name)
			} else {
				debuglog.ImgRender("kitty upgrade probe succeeded, upgrading halfblock to kitty")
				proto = imgpkg.ProtoKitty
				placement = imgpkg.KittyNative
			}
		}
	}

	// Sixel capability probe (issue #116). Detect only knows the handful
	// of terminals it can name from $TERM / $TERM_PROGRAM, so plenty of
	// sixel-capable terminals (xterm -ti vt340, DomTerm, toyterm, foot
	// behind a generic TERM, …) land on halfblock and render the blocky
	// mosaic even though real pixels would work. Ask the terminal
	// directly via DA1 before settling for halfblock.
	//
	// Shares upgradeProbeAllowed with the kitty upgrade probe above —
	// one policy for when an upgrade probe may be spent.
	if proto == imgpkg.ProtoHalfBlock && upgradeProbeAllowed {
		withRawTerminal("sixel probe", func() {
			if imgpkg.ProbeSixel(os.Stdout, os.Stdin, 200*time.Millisecond) {
				debuglog.ImgRender("sixel probe succeeded, upgrading halfblock to sixel")
				proto = imgpkg.ProtoSixel
			}
		})
	}
	debuglog.ImgRender("image protocol: %s", proto)

	// Cell pixel metrics for sizing decisions: the pty's TIOCGWINSZ
	// pixel fields, else the terminal's own CSI 16t answer, else the
	// 8x16 fallback (startupCellPixels). Emulated kitty placement
	// measured them already, above.
	if pxW == 0 {
		pxW, pxH, _ = startupCellPixels(proto)
	}
	debuglog.ImgRender("cell pixels: %dx%d", pxW, pxH)

	return proto, placement, pxW, pxH
}
