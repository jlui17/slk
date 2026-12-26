## Images keep no decoded raster

Upstream keeps every drawn inline image's decoded RGBA at full
cell-pixel size for the rest of the session: in the fetcher's decoded
memo and, for kitty, again as the kitty renderer's source. A 69×20-cell
image at a 17×37 cell is 3.5 MB, against the 400 MiB `GOMEMLIMIT`
`run-docker.sh` sets. The fork keeps neither once the image is
prerendered: the fetch worker stores a decoded entry only when it did
not prerender, both readers (`imgrender.RenderBlock`, blockkit's
`fetchOrPlaceholder`) try `Prerendered` first, and the kitty paths that
own their key render through `KittyRenderer.RenderSource`, which lets
the source go once the render is built.

Heap kept per image, 20 photos of 1280×800 at 69×20 cells: kitty 5.54 →
2.07 MB, halfblock 3.54 → 0.07 MB. The same steps through a thread of
105 images left a pane at 254 MiB, against 408 MiB before.
`TestFetcher_PrerenderedFetchKeepsNoDecodedRaster` and
`TestRenderBlock_PrerenderedImageRendersWithoutDecodedCopy` pin it.

**What stays is the kitty PNG payload**, about 2 MB per image (`payloads`
in `kitty.go`). The registry sends an image again once 48 MiB of uploads
went out after it (`registry_fork.go`), and that re-send uploads the
kept payload. Avatars still set their source with `SetSource`, since
another goroutine may set the same key.

No cap on the payloads: an evicted payload means a fetch and an encode
again when the image is next drawn, a placeholder for about 100ms, and
since this change a pane sits well under its memory limit. Revisit if
an image-heavy pane nears `GOMEMLIMIT`.
