// Every turning arc turns in step. An arc starts to turn when it is
// drawn, and a row, the header's line and the session's chip are drawn
// at different times, so three threads that say "Working" would turn at
// three angles. Each arc's turn is put at the document's own start.
document.addEventListener('animationstart', (e) => {
  if (!e.animationName.endsWith('-spin')) return;
  for (const a of e.target.getAnimations()) if (a.animationName === e.animationName) a.startTime = 0;
});
