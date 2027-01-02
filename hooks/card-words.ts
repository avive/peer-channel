import type { Card, CardQuestion } from '../agy-plugin/card.mts'
import type { AskedInTheTab } from '../types'

/** A card's question as Claude Code's ask dialog takes it, and its answer as the model reads it. */

/** The ask dialog's chip holds 12 characters. A longer handle is not shown there. */
const CHIP_MAX = 12

/**
 * The question's answers in the order they are shown: the recommended one first, and marked as the
 * ask dialog's own convention has it, with each answer's description beside it in the same order
 * and the handle as the chip where it fits.
 */
export const askOf = (card: Card, question: CardQuestion): { open: AskedInTheTab; labels: string[]; header: string } => {
  const ordered = [...question.options.filter((one) => one.recommended === true), ...question.options.filter((one) => one.recommended !== true)]
  return {
    open: { ask: question.ask, descriptions: ordered.map((one) => one.description ?? '') },
    labels: ordered.map((one) => (one.recommended === true ? `${one.label} (Recommended)` : one.label)),
    header: card.ref !== null && [...card.ref].length <= CHIP_MAX ? card.ref : 'Decision',
  }
}

/** The user's answer as the model reads it, with the handle where the card has one. */
export const answerOf = (card: Card, answer: string | undefined): string => {
  const named = card.ref === null ? '' : ` on ${card.ref}`
  return answer === undefined || answer === ''
    ? `The user closed the question${named} without an answer. Do not ask it again: end your turn and wait for their next message.`
    : `The user answered${named}: ${answer}. Act on it now. It answers this one question and lifts no permission rule.`
}
