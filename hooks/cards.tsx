import { atom, read, update } from 'claude-code'
import type { EngineInterface, On } from 'claude-code'

import { CARD_FIELDS, QUESTION_FIELDS, readCard } from '../agy-plugin/card.mts'
import type { Card } from '../agy-plugin/card.mts'
import type { ListedCard, WaitingCard } from '../types'
import { isOfTheCards, keyAct, ringAfterAPress, ringOnNext } from './card-keys'
import type { Ring } from './card-keys'
import { answerOf, askOf } from './card-words'
import { aBoardIsOnShow, askOnTheBoard, everyCard, forgetCard, giveAnswer, sayABoardIsOnShow, sendAnswer, sendAnswerAgain, takeCardBack, takeCardFiles, thisAsker } from './cards-store'
import { channelsFolder } from './channel'
import { ago, shortName } from './peers-now'

/**
 * Decision cards: an agent asks the user to decide something on a card, and the user answers it on
 * the peer board, beside the cards of their other agents, or in the asking session's own tab when
 * no board is on show.
 *
 * A Claude Code session asks with the tool `card_show`, whose call waits for the answer. An agy
 * conversation and a Codex session ask through the channel's program, and get the answer as a
 * message. `peers-pane.tsx` places what this file draws, and what is stored is in `cards-store.ts`.
 */

const CARD_TOOL = 'mcp__peer-channel__card_show'
/** The board, which is the pane of `peers-pane.tsx`. */
const PEERS_PANE = 'peers-pane'
/** The file in the channel's folder that is there while the cards are off. The channel's program then sends none. */
const CARDS_OFF = 'cards-off'
/** The boards' sign of life is written at one look in so many. */
const SAYS_SO_EVERY = 3
/** A press this soon after another card came up by itself was meant for the card before it. */
const NOT_MEANT_MS = 700

const cards = atom({ plugin: 'peer-channel', key: 'cards' } as const, [], { shape: 'cards-1' })
const openCard = atom({ plugin: 'peer-channel', key: 'openCard' } as const, null, { shape: 'open-1' })
const checked = atom({ plugin: 'peer-channel', key: 'checked' } as const, { id: '', labels: [] }, { shape: 'checked-1' })
const askedInTheTab = atom({ plugin: 'peer-channel', key: 'askedInTheTab' } as const, null)
const cardPlace = { plugin: 'peer-channel', key: 'cardPlace' } as const

type Elements = ReturnType<EngineInterface['ui']['resolve']>

const DESCRIPTION =
  "Asks the user to decide something, on a card. Use it instead of AskUserQuestion when you need a decision of the user's: they see it on their peer board, beside the questions of their other agents, and answer it there. With no board on show the question opens in this conversation. Put the facts in the card's sections, each a heading with short bullets, and not in the question. Ask one decision per card, with 2 to 4 answers, and mark the one you recommend. The call waits for the answer and returns it: act on it then. Without a question the card only shows its facts in the conversation."

const SCHEMA = {
  type: 'object',
  properties: {
    ...CARD_FIELDS,
    question: {
      type: 'object',
      description: "The one decision asked of the user. The call waits for their answer.",
      properties: {
        ...QUESTION_FIELDS,
        where: {
          type: 'string',
          enum: ['tab'],
          description: 'Leave it out. "tab" opens the question in this conversation also while a peer board is on show: use it only once the user has said that they want this session\'s cards here.',
        },
      },
      required: ['ask', 'options'],
    },
  },
  required: ['title', 'sections'],
}

/** The title and the sections in their frame, at full height. The question and its answers are drawn apart. */
const drawCard = ({ Box, Text }: Pick<Elements, 'Box' | 'Text'>, card: Card) => (
  <Box flexDirection="column" borderStyle="round" borderDimColor paddingX={1}>
    <Text weight="bold" color="claude" wrap="wrap">
      {card.title}
    </Text>
    {card.sections.map(({ heading, lines }) => (
      <Box flexDirection="column" marginTop={1}>
        <Text weight="bold" color="suggestion">
          {heading.toUpperCase()}
        </Text>
        {lines.map(({ emoji, text }) => (
          <Box flexDirection="row">
            <Box width={3} flexShrink={0}>
              <Text>{emoji}</Text>
            </Box>
            <Box flexGrow={1} flexShrink={1}>
              <Text wrap="wrap">{text}</Text>
            </Box>
          </Box>
        ))}
      </Box>
    ))}
  </Box>
)

/** The card that is open on the board: the one the user chose, else the oldest that has no answer. */
const openOf = (list: readonly ListedCard[], chosen: string | null): ListedCard | undefined => {
  const asked = list.filter((one) => one.answer === null)
  return asked.find((one) => one.id === chosen) ?? asked[0]
}

/** Every card on the board, and the one that is open. */
export async function cardsNow($: EngineInterface): Promise<{ all: readonly ListedCard[]; up: ListedCard | undefined }> {
  const all = await read($, cards)
  return { all, up: openOf(all, await read($, openCard)) }
}

/** Which card was open at the last look, and when another one last came up by itself. */
let upNow: string | undefined
let cameUpAt = 0
/** The last card that was open, and where the keyboard's ring stood on it. */
let lastUp: ListedCard | undefined
let ring: Ring
/** What stands in the field for the user's own words. A question with several answers sends it with the checked ones. */
let typed = { id: '', text: '' }

/** Another card may be up now. The ring, which the engine leaves at its place, is then on that card's control there. */
const cameUp = (up: ListedCard | undefined): void => {
  if (up !== undefined && up.id !== lastUp?.id) ring = ringOnNext(ring, lastUp, up)
  if (up !== undefined) lastUp = up
  upNow = up?.id
}

async function look($: EngineInterface): Promise<void> {
  const list = await everyCard($)
  if (list === undefined) return
  if (JSON.stringify(list) !== JSON.stringify(await read($, cards))) await update($, cards, () => list)
  const { up } = await cardsNow($)
  if (up !== undefined && up.id !== upNow) cameUpAt = await $.clock.now()
  cameUp(up)
}

let looks = 0

/** One look of a board that is on show, which the pane takes every second: new cards, and what became of the others. */
export async function lookAtTheCards($: EngineInterface): Promise<void> {
  if (looks % SAYS_SO_EVERY === 0) await sayABoardIsOnShow($)
  looks += 1
  await takeCardFiles($)
  await look($)
}

async function openOne($: EngineInterface, id: string): Promise<void> {
  cameUp((await read($, cards)).find((one) => one.id === id))
  // The rows of the cards stand after the controls, and the cards differ in how many they have.
  ring = undefined
  await update($, openCard, () => id)
}

/** The user's press. The card's id was fixed when the button was drawn, so the press can't land on another card. */
async function give($: EngineInterface, id: string, text: string | null, ownId: string | undefined): Promise<void> {
  if (id !== upNow || (await $.clock.now()) - cameUpAt < NOT_MEANT_MS) return
  try {
    const answered = await giveAnswer($, id, text)
    if (answered === undefined) $.ui.toast('This card was answered or taken back in the meantime.')
    await look($)
    if (answered !== undefined && answered.from.kind !== 'claude') {
      await sendAnswer($, answered, ownId)
      await look($)
    }
  } catch {
    $.ui.toast('Your answer was not saved. Press it again.')
  }
}

async function toggle($: EngineInterface, id: string, label: string): Promise<void> {
  await update($, checked, (now) => {
    const labels = now.id === id ? now.labels : []
    return { id, labels: labels.includes(label) ? labels.filter((one) => one !== label) : [...labels, label] }
  })
}

/** What became of an answer, for its line on the board. */
const fateOf = (one: ListedCard): { text: string; isLost: boolean; canGoAgain: boolean } => {
  if (one.arrivedAt !== null) return { text: 'arrived', isLost: false, canGoAgain: false }
  if (one.delivery !== null && 'failed' in one.delivery) return { text: `not arrived: ${one.delivery.failed}`, isLost: true, canGoAgain: true }
  if (one.isGone && one.delivery !== null) return { text: 'not taken yet: the session is off the peer channel, and gets it when it is back', isLost: true, canGoAgain: false }
  if (one.isGone) return { text: 'not arrived: the session is gone', isLost: true, canGoAgain: false }
  return { text: 'sent, not taken yet', isLost: false, canGoAgain: false }
}

/**
 * The cards as the board shows them, in three parts for the pane to place: a row for each card, the
 * facts of the open one, and its question and answers with what became of the last ones. The pane
 * places them, since only its own tree can hold the part that scrolls. `ownId` is this session's id
 * on the channel, from which an answer to agy or Codex goes out.
 */
export async function drawTheCards($: EngineInterface, { Box, Button, Input, Text }: Elements, isAtKeys: boolean, ownId: string | undefined) {
  const { all, up } = await cardsNow($)
  const picked = await read($, checked)
  const now = await $.clock.now()
  const asked = all.filter((one) => one.answer === null)
  const given = all.filter((one) => one.answer !== null)
  const question = up?.card.question ?? null
  const choices = up !== undefined && question !== null ? askOf(up.card, question) : null
  const labels = up !== undefined && picked.id === up.id ? picked.labels : []
  const several = (own: string): string => [...(choices?.labels ?? []).filter((label) => labels.includes(label)), own.trim()].filter((part) => part !== '').join(', ')

  const list = (
    <Box flexDirection="column">
      {asked.length > 0 && (
        <Text bold color="error">
          {asked.length === 1 ? '1 card waits for you' : `${asked.length} cards wait for you`}
        </Text>
      )}
      {asked.length > 1 &&
        asked.map((one) => (
          <Button key={`open:${one.id}`} plain onPress={() => openOne($, one.id)}>
            <Text wrap="truncate-end">
              <Text color="claude">{one.id === up?.id ? '▸ ' : '  '}</Text>
              <Text bold={one.id === up?.id}>{shortName(one.from.name)}</Text>
              <Text dimColor> {ago(one.askedAt, now)} </Text>
              {one.card.title}
            </Text>
          </Button>
        ))}
    </Box>
  )

  const facts =
    up === undefined ? (
      <Box />
    ) : (
      <Box key={`facts:${up.id}`} flexDirection="column">
        <Text dimColor>
          {up.from.name} asks · {ago(up.askedAt, now)}
          {up.card.ref === null ? '' : ` · ${up.card.ref}`}
        </Text>
        {drawCard({ Box, Text }, up.card)}
      </Box>
    )

  const answers = (
    <Box flexDirection="column">
      {up !== undefined && question !== null && choices !== null && (
        <Box key={`card:${up.id}`} flexDirection="column">
          <Text bold wrap="wrap">
            {question.ask}
          </Text>
          {choices.labels.map((label, index) => {
            const mark = question.multi ? (labels.includes(label) ? '[x] ' : '[ ] ') : ''
            const description = choices.open.descriptions[index] ?? ''
            return (
              <Button
                key={`answer:${up.id}:${index}`}
                plain
                {...(index === 0 ? { autoFocus: true as const } : {})}
                label={label}
                onPress={() => (question.multi ? toggle($, up.id, label) : give($, up.id, label, ownId))}
              >
                <Box flexDirection="column">
                  <Text bold color="suggestion" wrap="wrap">
                    {mark}
                    {label}
                  </Text>
                  {description !== '' && (
                    <Box paddingLeft={2}>
                      <Text dimColor wrap="wrap">
                        {description}
                      </Text>
                    </Box>
                  )}
                </Box>
              </Button>
            )
          })}
          <Input
            key={`own:${up.id}`}
            label={question.multi ? 'Other, sent with the checked ones' : 'Other'}
            placeholder="your own words"
            submitLabel="send"
            onInput={(text) => {
              typed = { id: up.id, text }
            }}
            onSubmit={(text) => {
              const said = question.multi ? several(text) : text.trim()
              return said === '' ? undefined : give($, up.id, said, ownId)
            }}
          />
          <Box flexDirection="row" gap={2}>
            {question.multi && (
              <Button
                key={`submit:${up.id}`}
                label="Submit"
                variant="primary"
                onPress={() => {
                  const said = several(typed.id === up.id ? typed.text : '')
                  return said === '' ? $.ui.toast('Check an answer first.') : give($, up.id, said, ownId)
                }}
              />
            )}
            <Button key={`close:${up.id}`} label="Close without an answer" dimColor onPress={() => give($, up.id, null, ownId)} />
          </Box>
          <Text dimColor wrap="truncate-end">
            {isAtKeys
              ? `↑ ↓ choose · ${question.multi ? 'Space checks · ' : ''}Enter ${question.multi ? 'presses' : 'answers'} · Esc: back to the chat`
              : 'Keys: ctrl+x tab or a click here, then ↑ ↓ and Enter'}
          </Text>
        </Box>
      )}
      {given.map((one) => {
        const { text, isLost, canGoAgain } = fateOf(one)
        return (
          <Box key={`given:${one.id}`} flexDirection="column">
            <Text wrap={isLost ? 'wrap' : 'truncate-end'}>
              <Text color={isLost ? 'error' : 'success'}>{isLost ? '!' : '✓'}</Text> {shortName(one.from.name)} <Text dimColor>· {text} · </Text>
              {one.answer?.text ?? 'closed without an answer'}
              <Text dimColor> · {one.card.title}</Text>
            </Text>
            {isLost && (
              <Box flexDirection="row" gap={2}>
                {canGoAgain && <Button key={`again:${one.id}`} label="Send again" onPress={() => sendAnswerAgain($, one.id, ownId).then(() => look($))} />}
                <Button key={`remove:${one.id}`} label="Remove" onPress={() => forgetCard($, one.id).then(() => look($))} />
              </Box>
            )}
          </Box>
        )
      })}
    </Box>
  )

  return { list, facts, answers }
}

/**
 * Says in the channel's folder whether the cards are on, for the channel's program, which agy and
 * Codex run and which knows nothing of this mod's options.
 */
export async function sayWhetherTheCardsAreOn($: EngineInterface, areOn: boolean): Promise<void> {
  const path = `${(await channelsFolder($)) ?? ''}/${CARDS_OFF}`
  const isThere = await $.fs.exists(path)
  if (areOn && isThere) await $.fs.remove(path)
  if (!areOn && !isThere) await $.fs.write(path, '')
}

/** Gives this session the tool that asks on a card. */
export async function offerTheCards($: EngineInterface): Promise<void> {
  await $.tool.register({ name: 'card_show', description: DESCRIPTION, inputSchema: SCHEMA, isDeferred: false })
}

/** Adds the hooks of the cards: the tool's call and its rows in the conversation, the ask dialog, and the keyboard on the board. */
export function addTheCards(on: On): void {
  on('tool.call', { tool: CARD_TOOL }, async ($, e, next) => {
    const card = readCard(e)
    if (typeof card === 'string') return { deny: `The card was not shown: ${card}.` }
    if (card.question === null) return { result: 'The card is in the conversation. It carries no question.' }
    const id = e.tool_use_id
    // The user wants this session's cards in its own tab: the board is not asked. Models write the
    // field in the question or beside it, and it means the same.
    const sent = e as { where?: unknown; question?: { where?: unknown } }
    const isForTheTab = sent.question?.where === 'tab' || sent.where === 'tab'
    if (!isForTheTab && (await aBoardIsOnShow($))) {
      await $.state.set({ ...cardPlace, id }, 'board')
      const from = await thisAsker($)
      const waiting: WaitingCard = { id, from, card, askedAt: await $.clock.now(), answer: null, delivery: null, arrivedAt: null }
      void $.ui.notify(card.title, { title: `${from.name} asks` }).catch(() => undefined)
      const came = await askOnTheBoard($, waiting, next.signal)
      if (came.on === 'board') {
        await $.state.set({ ...cardPlace, id }, { answered: came.text ?? 'closed without an answer' })
        return { result: answerOf(card, came.text ?? undefined) }
      }
    }
    await $.state.set({ ...cardPlace, id }, 'tab')
    // Claude Code's own ask dialog opens under the card: its keys, its clicks, its check boxes and
    // its Other row. A closed dialog is still a result, so the card's row stays drawn.
    const { open, labels, header } = askOf(card, card.question)
    await update($, askedInTheTab, () => open)
    try {
      const said = await $.ui.ask(card.question.ask, { options: labels, header, ...(card.question.multi ? { multiSelect: true as const } : {}) }).catch(() => undefined)
      return { result: answerOf(card, said) }
    } finally {
      await update($, askedInTheTab, () => null)
    }
  }).catch((_$, e, next) => (next.called ? next(e) : { deny: 'The card could not be read or drawn. Ask the user with AskUserQuestion.' }))

  // The card is the tool's row in the conversation, at its full height, so the page scrolls it like
  // any message. While its question waits on the board the row is one line. ctrl+o shows the call
  // as it was sent, and a refused call keeps Claude Code's own row with the reason.
  on('ui.render', { component: 'ToolUse', props: { tool: CARD_TOOL } }, async ($, e, next) => {
    if (e.props.isExpanded === true || e.props.isErrored || e.props.isInterrupted) return next(e)
    const card = readCard(e.props.input)
    if (typeof card === 'string') return next(e)
    const id = e.props.tool_use_id
    const { value: where } = await $.state.get({ ...cardPlace, id })
    const { Box, Button, Text } = $.ui.resolve(e)
    if (where === undefined || where === 'tab') return drawCard({ Box, Text }, card)
    if (typeof where === 'object') {
      return (
        <Text wrap="truncate-end">
          <Text color="success">✓</Text> {card.title} <Text dimColor>· answered on the peer board: {where.answered}</Text>
        </Text>
      )
    }
    return (
      <Box flexDirection="row" gap={1}>
        <Box flexShrink={1}>
          <Text wrap="truncate-end">
            <Text color="claude">●</Text> {card.title}
          </Text>
        </Box>
        <Box flexShrink={0}>
          <Text dimColor>waits on the peer board</Text>
        </Box>
        <Button key={`here:${id}`} label="Answer here" onPress={async () => takeCardBack($, id, await $.session.id())} />
      </Box>
    )
  })

  // The result is the model's note of the answer. The user gave it, so the row draws nothing outside ctrl+o.
  on('ui.render', { component: 'ToolResult', props: { tool: CARD_TOOL } }, async ($, e, next) => {
    if (e.props.isExpanded === true || e.props.isErrored) return next(e)
    const { Box } = $.ui.resolve(e)
    return <Box />
  })

  // The ask dialog takes labels alone, so the dialog that a card opened gets each answer's
  // description here. It is the card's while its question is the one the card wrote.
  on('ui.render', { component: 'AskUserQuestion' }, async ($, e, next) => {
    const open = await read($, askedInTheTab)
    const [first, ...rest] = e.props.questions as Array<Record<string, unknown>>
    if (open === null || first === undefined || first.question !== open.ask) return next(e)
    const options = Array.isArray(first.options) ? (first.options as Array<Record<string, unknown>>) : []
    const described = options.map((one, index) => {
      const description = open.descriptions[index] ?? ''
      return description === '' ? one : { ...one, description }
    })
    return next({ ...e, props: { ...e.props, questions: [{ ...first, options: described }, ...rest] } })
  })

  // The keyboard on the board: the arrows walk the controls of the open card, as in the ask dialog,
  // where the pane by itself would scroll. Tab and Escape stay the engine's.
  on('ui.focus', { component: 'Pane', requestId: PEERS_PANE, plugin: '*' }, async (_$, e, next) => {
    const moved = await next(e)
    if (moved.deny !== undefined) return moved
    ring = e.element !== undefined && e.plugin === 'peer-channel' && isOfTheCards(e.element) ? { on: e.element, isPlaced: true } : 'elsewhere'
    return moved
  })
  on('ui.key', { component: 'Pane', requestId: PEERS_PANE, plugin: 'peer-channel', key: ['up', 'down', 'return', 'space'] }, async ($, e, next) => {
    const { up } = await cardsNow($)
    const act = keyAct(e.key as 'up' | 'down' | 'return' | 'space', ring, up)
    if (act === 'engine') {
      const pressed = await next(e)
      if (e.key === 'return') ring = ringAfterAPress(ring)
      return pressed
    }
    if (act === 'next' || act === 'previous') return next({ ...e, action: `abovePrompt:${act}` })
    const question = up?.card.question ?? null
    if (act === 'nothing' || up === undefined || question === null) return {}
    const label = askOf(up.card, question).labels[act.check]
    if (label !== undefined) await toggle($, up.id, label)
    return {}
  })
}
