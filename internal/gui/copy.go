package gui

// ActionCopy copies from the message the action names to the clipboard,
// through slk's own copy: its text, as y copies it; its link, as Y does;
// or one code block or link in it, as c does. The page's own clipboard
// does not exist on its plain-http origin, so slk writes it. The outcome
// is done once slk has written it.
const ActionCopy = "copy"

// What a copy copies (Copy.What).
const (
	CopyText  = "text"
	CopyLink  = "link"
	CopyPiece = "piece"
)

// Copy is a copy's own fields.
type Copy struct {
	What string `json:"what"`
	// Piece is the code block or link to copy, by its place in the
	// pieces of the more part that Pieces names (More.PiecesDigest).
	Piece  int    `json:"piece"`
	Pieces string `json:"pieces"`
}
