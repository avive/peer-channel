import type { Card } from '../agy-plugin/card.mts'
import type { WaitingCard } from '../types'

/**
 * How many rows the parts of the cards take on the board. The pane has to know it before it draws,
 * to choose the part that scrolls. An estimate: a row or two too many or too few does no harm.
 */

/** Wide characters take two cells. A few narrow symbols count as wide too: a little too tall is harmless here. */
const cells = (text: string): number => [...text].reduce((sum, one) => sum + (/[\u1100-\u115f\u2600-\u27bf\u2e80-\uffdf]/.test(one) || (one.codePointAt(0) ?? 0) >= 0x1f000 ? 2 : 1), 0)

/** The rows a text takes when it is wrapped at words. */
export const rowsOfText = (text: string, columns: number): number => {
  const width = Math.max(1, columns)
  let rows = 1
  let used = 0
  for (const word of text.split(' ').map(cells)) {
    if (used > 0 && used + 1 + word > width) {
      rows += 1
      used = 0
    }
    used += (used > 0 ? 1 : 0) + word
    while (used > width) {
      rows += 1
      used -= width
    }
  }
  return rows
}

/** The title and the sections in their frame. */
export const factsRows = (card: Card, columns: number): number =>
  2 +
  rowsOfText(card.title, columns - 4) +
  card.sections.reduce((sum, { heading, lines }) => sum + 1 + rowsOfText(heading, columns - 4) + lines.reduce((rows, { text }) => rows + rowsOfText(text, columns - 7), 0), 0)

/** Everything about the cards but the facts: the list, the question with its answers, and what became of the last ones. */
export const answersRows = (list: readonly WaitingCard[], up: WaitingCard | undefined, columns: number): number => {
  const asked = list.filter((one) => one.answer === null).length
  const question = up?.card.question ?? null
  const answers =
    question === null
      ? 0
      : 4 +
        rowsOfText(question.ask, columns) +
        question.options.reduce((sum, { label, description }) => sum + rowsOfText(`[x] ${label} (Recommended)`, columns) + (description === undefined ? 0 : rowsOfText(description, columns - 2)), 0)
  return (asked > 0 ? 1 : 0) + (asked > 1 ? asked : 0) + answers + (list.length - asked) * 2
}
