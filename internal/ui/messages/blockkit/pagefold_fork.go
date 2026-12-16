package blockkit

// PageCardFold is the rule a long card folds by: it folds when its body
// runs to minBodyLines lines of text or more, and folded it shows its
// first previewLines. The thread page folds its cards by the same
// numbers (internal/gui/assets/plans.js).
func PageCardFold() (minBodyLines, previewLines int) {
	return foldMinBodyLines, foldPreviewLines
}
