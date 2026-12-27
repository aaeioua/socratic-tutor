/** A page number that was pressed, and how far down the window it is. */
export type Pressed = { button: HTMLElement; top: number };

const MARGIN = 8;

export function pressedNow(button: HTMLElement): Pressed {
  return { button, top: button.getBoundingClientRect().top };
}

/** What scrolls the Thread that a page number is in. */
export function scrollerOf({ button }: Pressed) {
  return button.closest("[data-thread-scroller]");
}

/** Scrolls the Thread so that the page number is where it was. A Thread is held at its end, so what opens under it moves it up. */
export function putBack(pressed: Pressed) {
  const scroller = scrollerOf(pressed);
  if (scroller) scroller.scrollTop += pressedNow(pressed.button).top - pressed.top;
}

/** Takes the place that the page number has now as its own, because the Learner has scrolled. */
export function follow(pressed: Pressed) {
  pressed.top = pressedNow(pressed.button).top;
}

/** Scrolls the Thread until what opened under the page number is in view, or the page number is at the top. */
export function reveal(pressed: Pressed, opened: HTMLElement) {
  const scroller = scrollerOf(pressed);
  if (!scroller) return;
  const view = scroller.getBoundingClientRect();
  const hidden = opened.getBoundingClientRect().bottom + MARGIN - view.bottom;
  const room = pressedNow(pressed.button).top - MARGIN - view.top;
  if (hidden > 0 && room > 0) scroller.scrollTop += Math.min(hidden, room);
  follow(pressed);
}
