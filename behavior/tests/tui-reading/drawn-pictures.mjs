// Two invented pictures for the "drawn" tests of tui-reading, as PNG
// bytes in base64, and how a test has the fake Slack serve them. slk
// draws a picture in the test's terminal as rows of half blocks (▀).

// 4 by 4 pixels, black and white rows in turn: a person's picture.
export const STRIPES = 'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEUlEQVR42mNgQAb/kQADThkA0m8X6YeaXdYAAAAASUVORK5CYII=';
// 64 by 64 pixels, blue above the diagonal and yellow below it: a
// picture in a message.
export const DIAGONAL = 'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAABHUlEQVR42tXP2Q0CQQwE0QmCIDb/KAiCSPgCCcSxOzuHx253SxXAq3LZrtIVaf39thVpvfDAS6868NFLDvzq9QZ2erGBo15poKqXGTjTaww09AIDbT37QFdPPTCi5x0Y1JMOjOsZB6b0dAOzeq4Bg55owKZnGTDrKQZW9PkDi/rkgXV95oCLPm3AS58z4KhPGPDVowfc9dCBCD1uIEgPGojTIwZC9eED0frYAYA+cACjjxqA6UMGkHr/AbDeeQCv9xxI0bsNZOl9BhL1DgO5+tWBdP3SAIPePkCiNw7w6C0DVPrpATb93AChfmKAUz86QKsfGmDW9wfI9Z0Bfn1rQEJ/OqCirw8I6SsDWvr9gJz+b0BR/x0Q1b8HdPXPHstr8hoFyBJOAAAAAElFTkSuQmCC';

const png = (w, base64) => w.slack.http(200, { 'Content-Type': 'image/png' }, Buffer.from(base64, 'base64'));

// withPictures gives everyone of a workspace's data a picture of their
// own address, which servePictures answers for.
export const withPictures = (workspace) => ({ ...workspace, users: workspace.users.map((u) => ({ ...u, slack: { profile: { image_72: `https://avatars.slack-edge.com/kiosk/${u.id}.png`, image_original: `https://avatars.slack-edge.com/kiosk/${u.id}.png` } } })) });

// servePictures has the fake Slack answer every person's picture with
// STRIPES and every file's address with DIAGONAL. Await it before slk
// starts.
export async function servePictures(w) {
  await w.slack.answer('avatars.slack-edge.com', () => png(w, STRIPES));
  await w.slack.answer('files.slack.com', () => png(w, DIAGONAL));
}
