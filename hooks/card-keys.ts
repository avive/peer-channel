import type { ListedCard } from '../types'

/** The keyboard on the peer board, as rules with nothing of the engine in them. */

/** The controls of a card in the order in which the arrows walk them, as the ask dialog has them. */
export const controlsOf = (one: ListedCard): string[] => [
  ...(one.card.question?.options ?? []).map((_, index) => `answer:${one.id}:${index}`),
  `own:${one.id}`,
  ...(one.card.question?.multi ? [`submit:${one.id}`] : []),
  `close:${one.id}`,
]

/** Whether the element of this key is a control of the cards, and not a session's row. */
export const isOfTheCards = (element: string): boolean => /^(answer|own|submit|close|open|again|remove):/.test(element)

/** The rows of the cards: a press on one may change the buttons above it. */
const A_CARDS_ROW = /^(open|again|remove):/

/**
 * Where the engine's focus ring stands, as far as the mod heard: on which control, and whether the
 * user put it there for the card that is open. `elsewhere` is a session's row or the pane's close mark.
 *
 * The engine keeps the ring at a place among the pane's buttons, not on a control, and says nothing
 * when the buttons change under it. So the controls of the open card are the pane's first buttons.
 */
export type Ring = { on: string; isPlaced: boolean } | 'elsewhere' | undefined

/** Another card came up: the ring stands at the same place on it. On its first answer it is where a new card starts. */
export const ringOnNext = (ring: Ring, before: ListedCard | undefined, up: ListedCard): Ring => {
  // Where a card comes up over the sessions' rows, the ring's place is now one of the card's, and nobody put it there.
  if (ring === undefined || ring === 'elsewhere') return undefined
  // It was put on this card before the card was noticed here.
  if (controlsOf(up).includes(ring.on)) return ring
  const at = before === undefined ? -1 : controlsOf(before).indexOf(ring.on)
  const on = controlsOf(up)[at]
  return on === undefined ? undefined : { on, isPlaced: at === 0 }
}

/** The ring once Enter was pressed on it: nowhere known after a press on a row, which may have changed the buttons above it. */
export const ringAfterAPress = (ring: Ring): Ring => (typeof ring === 'object' && A_CARDS_ROW.test(ring.on) ? undefined : ring)

/** What a key does on the board: nothing, what the engine does with it, a step to another control, or a check. */
export type KeyAct = 'nothing' | 'engine' | 'next' | 'previous' | { check: number }

export const keyAct = (key: 'up' | 'down' | 'return' | 'space', ring: Ring, up: ListedCard | undefined): KeyAct => {
  // With no open card, or with the ring on nothing of the cards, the pane's keys are the engine's.
  if (up === undefined || ring === 'elsewhere') return 'engine'
  const controls = controlsOf(up)
  const at = ring === undefined ? -1 : controls.indexOf(ring.on)
  switch (key) {
    case 'up':
      return at === 0 ? 'nothing' : 'previous'
    case 'down':
      return at >= 0 && at === controls.length - 1 ? 'nothing' : 'next'
    case 'return':
      // Until the user has moved the ring on this card, Enter was meant for the card before.
      return ring?.isPlaced === true && (at >= 0 || A_CARDS_ROW.test(ring.on)) ? 'engine' : 'nothing'
    case 'space':
      // In the text field it is a space.
      return up.card.question?.multi === true && at >= 0 && at < up.card.question.options.length ? { check: at } : 'engine'
  }
}
