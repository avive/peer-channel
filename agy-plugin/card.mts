/**
 * A decision card: what an agent sends, what is read of it, and the limits it keeps.
 *
 * Claude Code's mod and the channel's program both read cards with this file, so a card means the
 * same in all three harnesses. Like `peer.mts` it runs on bun and on Node as it is, and it imports
 * nothing, since the mod runs where there is no Node.
 *
 * A card is text that an agent wrote, shown to a person who decides on it. So nothing that the
 * person could not see is kept, and every field has a maximum.
 */

/** One bullet: its point, led by an emoji picked for what that point says. */
export type CardLine = { emoji: string; text: string }

export type CardSection = { heading: string; lines: CardLine[] }

export type CardOption = { label: string; description?: string; recommended?: boolean }

export type CardQuestion = { ask: string; options: CardOption[]; multi: boolean }

/** What a card shows: a thing to look at, in sections, and the decision asked on it. */
export type Card = {
  /** A short handle for the thing (`#372`, `slide 3`): the ask dialog's chip where it fits, and named with the answer. */
  ref: string | null
  title: string
  sections: CardSection[]
  question: CardQuestion | null
}

const REF_MAX = 40
const TITLE_MAX = 200
const SECTIONS_MAX = 12
const HEADING_MAX = 80
const LINES_MAX = 20
const LINE_MAX = 500
/** The most code points a line's emoji may run to: a symbol with its skin tone and presentation marks. */
const EMOJI_MAX = 4
const ASK_MAX = 500
/** The most the ask dialog of Claude Code holds: 2 to 4 answers. */
const OPTIONS_MAX = 4
const LABEL_MAX = 80
const DESCRIPTION_MAX = 300
/** The most a whole card may hold, in characters. It is drawn whole, and nobody reads more. */
export const CARD_MAX = 20_000

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * One line of visible text. Everything that is no letter, mark, digit, punctuation, symbol or
 * space becomes a space: control characters, line ends, and the ones that turn or hide text. The
 * two joiners stay, which emoji and some scripts are written with.
 */
const visible = (text: string): string =>
  text
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}\p{P}\p{S}\p{Zs}\u200c\u200d]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/**
 * Whether the value is one short line of visible characters as it stands. The handle and the
 * answers' labels come back to the agent as the user's answer, so they are refused, and not
 * mended, when they hold anything else.
 */
const isShortLine = (value: unknown, max: number): value is string => {
  if (typeof value !== 'string') return false
  const length = [...value.normalize('NFC')].length
  return length > 0 && length <= max && /^[\p{L}\p{M}\p{N}\p{P}\p{S}\p{Zs}]+$/u.test(value.normalize('NFC'))
}

/** The visible text of a field, or why it is refused. */
const textIn = (value: unknown, max: number, field: string): { text: string } | { refusal: string } => {
  const text = typeof value === 'string' ? visible(value) : ''
  if (text === '') return { refusal: `${field} is a text, and not empty` }
  const length = [...text].length
  return length <= max ? { text } : { refusal: `${field} has ${length} characters, and at most ${max} are shown. Say it in fewer words` }
}

function readSection(value: unknown, at: number): CardSection | string {
  const where = `section ${at + 1}`
  if (!isRecord(value) || !Array.isArray(value.lines) || value.lines.length === 0) return `${where} needs a heading and a list of lines, each { emoji, text }`
  const heading = textIn(value.heading, HEADING_MAX, `the heading of ${where}`)
  if ('refusal' in heading) return heading.refusal
  if (value.lines.length > LINES_MAX) return `${where} has ${value.lines.length} lines, and at most ${LINES_MAX} are shown`
  const lines: CardLine[] = []
  for (const [index, line] of value.lines.entries()) {
    const which = `line ${index + 1} of ${where}`
    if (!isRecord(line) || !isShortLine(line.emoji, EMOJI_MAX)) return `${which} needs { emoji, text }, with one emoji picked for that line`
    const text = textIn(line.text, LINE_MAX, which)
    if ('refusal' in text) return text.refusal
    lines.push({ emoji: line.emoji, text: text.text })
  }
  return { heading: heading.text, lines }
}

function readOption(value: unknown, at: number): CardOption | string {
  const which = `answer ${at + 1}`
  if (!isRecord(value) || !isShortLine(value.label, LABEL_MAX)) return `${which} needs a label of one line, up to ${LABEL_MAX} characters`
  if (value.recommended !== undefined && typeof value.recommended !== 'boolean') return `recommended of ${which} is true or false`
  const option: CardOption = { label: value.label }
  if (value.recommended === true) option.recommended = true
  if (value.description === undefined || value.description === '') return option
  const description = textIn(value.description, DESCRIPTION_MAX, `the description of ${which}`)
  if ('refusal' in description) return description.refusal
  return { ...option, description: description.text }
}

function readQuestion(value: unknown): CardQuestion | string {
  if (!isRecord(value)) return 'question is an object { ask, options, multi }'
  const ask = textIn(value.ask, ASK_MAX, 'question.ask')
  if ('refusal' in ask) return ask.refusal
  if (!Array.isArray(value.options) || value.options.length < 2 || value.options.length > OPTIONS_MAX) return `question.options holds 2 to ${OPTIONS_MAX} answers`
  const options: CardOption[] = []
  for (const [index, one] of value.options.entries()) {
    const option = readOption(one, index)
    if (typeof option === 'string') return option
    options.push(option)
  }
  if (new Set(options.map((option) => option.label)).size < options.length) return 'two answers have the same label'
  if (options.filter((option) => option.recommended === true).length > 1) return 'at most one answer is recommended'
  if (value.multi !== undefined && typeof value.multi !== 'boolean') return 'question.multi is true or false'
  return { ask: ask.text, options, multi: value.multi === true }
}

/** Reads a card as an agent sent it: the card, or one sentence on what is wrong with it, with no full stop. */
export function readCard(input: unknown): Card | string {
  if (!isRecord(input)) return 'a card is an object with title, sections and question'
  if (JSON.stringify(input).length > CARD_MAX) return `the card is over the ${CARD_MAX} characters a card may hold`
  if (input.ref !== undefined && input.ref !== null && !isShortLine(input.ref, REF_MAX)) return `ref is one line of up to ${REF_MAX} characters, or left out`
  const title = textIn(input.title, TITLE_MAX, 'title')
  if ('refusal' in title) return title.refusal
  if (!Array.isArray(input.sections) || input.sections.length === 0) return 'sections is a list of { heading, lines }, and not empty'
  if (input.sections.length > SECTIONS_MAX) return `the card has ${input.sections.length} sections, and at most ${SECTIONS_MAX} are shown`
  const sections: CardSection[] = []
  for (const [index, value] of input.sections.entries()) {
    const section = readSection(value, index)
    if (typeof section === 'string') return section
    sections.push(section)
  }
  const question = input.question === undefined || input.question === null ? null : readQuestion(input.question)
  return typeof question === 'string' ? question : { ref: typeof input.ref === 'string' ? input.ref : null, title: title.text, sections, question }
}

/** The fields of a card as a tool's input schema states them, for a model in any harness. */
export const CARD_FIELDS = {
  ref: {
    type: 'string',
    maxLength: REF_MAX,
    description: 'A short handle for the thing decided, such as #372, slide 3 or PR 41. Leave it out when there is none.',
  },
  title: { type: 'string', maxLength: TITLE_MAX, description: 'What the card is about, in one line.' },
  sections: {
    type: 'array',
    minItems: 1,
    maxItems: SECTIONS_MAX,
    description: 'The body of the card, drawn in this order. Name each section by what the thing needs, for example Use case, Bug, Fix, Impact or Cost.',
    items: {
      type: 'object',
      properties: {
        heading: { type: 'string', maxLength: HEADING_MAX, description: 'A few words.' },
        lines: {
          type: 'array',
          minItems: 1,
          maxItems: LINES_MAX,
          description: 'The bullets under the heading, one short point each.',
          items: {
            type: 'object',
            properties: {
              emoji: { type: 'string', description: 'One emoji, drawn as the bullet of this line and picked for what the line says: 🖱️ a click, 💥 a failure, 📍 a file and line, 🧪 a test, ⏱️ a time.' },
              text: { type: 'string', maxLength: LINE_MAX, description: 'The point, in plain words.' },
            },
            required: ['emoji', 'text'],
          },
        },
      },
      required: ['heading', 'lines'],
    },
  },
}

/** The fields of a card's question, as `CARD_FIELDS` states the others. */
export const QUESTION_FIELDS = {
  ask: { type: 'string', maxLength: ASK_MAX, description: 'The question, in one line that ends in a question mark.' },
  options: {
    type: 'array',
    minItems: 2,
    maxItems: OPTIONS_MAX,
    description: 'The answers to choose from. The user can always type one of their own.',
    items: {
      type: 'object',
      properties: {
        label: { type: 'string', maxLength: LABEL_MAX, description: 'The answer, in a few words.' },
        description: { type: 'string', maxLength: DESCRIPTION_MAX, description: 'One line on what the answer means or costs.' },
        recommended: { type: 'boolean', description: 'True on the one answer you recommend.' },
      },
      required: ['label'],
    },
  },
  multi: { type: 'boolean', description: 'True when the user may pick more than one answer.' },
}
