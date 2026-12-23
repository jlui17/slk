package gui

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"io/fs"
	"os"
	"sync"
)

// The page knows when slk was updated under it (docs/fork.md, "The page
// says when it runs an older build"). A tab keeps the scripts and styles
// it loaded; after slk restarts on another build the tab reconnects by
// itself and draws the new slk's parts with them. So the frame names the
// build that served it (index.html, meta "build") and every commit event
// names the build that sends it: the page compares the two (stream.js).
//
// pageBuild is this slk's build: a hash of its own executable, so it
// changes with any rebuild that changed the program, whether an asset,
// the Go that renders a part, or code the page never sees, and stays the
// same across restarts of one build. Where the executable cannot be
// read it is a hash of the embedded assets, which a rebuild that changed
// only Go would not change.
//
// The program that runs, not the file at its path: a refresh puts the
// next build at that path while this one still serves. /proc/self/exe is
// the running program on Linux, where the app runs; elsewhere the path
// is read, and the server reads it as it starts (ServeAt), before a
// refresh can have replaced the file.
var pageBuild = sync.OnceValue(func() string {
	exe, _ := os.Executable()
	for _, p := range []string{"/proc/self/exe", exe} {
		f, err := os.Open(p)
		if err != nil {
			continue
		}
		id, err := buildOf(f)
		f.Close()
		if err == nil {
			return id
		}
	}
	h := sha256.New()
	_ = fs.WalkDir(assets, "assets", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		b, err := assets.ReadFile(p)
		h.Write([]byte(p))
		h.Write(b)
		return err
	})
	return hex.EncodeToString(h.Sum(nil))[:16]
})

// buildOf is the build a program's bytes name: 16 hex digits of their hash.
func buildOf(program io.Reader) (string, error) {
	h := sha256.New()
	if _, err := io.Copy(h, program); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil))[:16], nil
}
