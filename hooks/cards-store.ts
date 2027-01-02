import type { EngineInterface } from 'claude-code'

import { readCard } from '../agy-plugin/card.mts'
import type { Asker, WaitingCard } from '../types'
import { PROGRAM_TIMEOUT_MS, channelsFolder, claudesFolder, isRecord, parsed, peer } from './channel'
import { oneLine } from './peers-now'

/**
 * The cards that wait for the user's answer. They live in this mod's store, one file that every
 * Claude Code session on this machine shares: the asking session writes a card, a board writes the
 * answer, and the asking session marks it as arrived. A card of an agy conversation or a Codex
 * session comes as a file in the channel's folder, and its answer goes back as a message.
 *
 * The number in a key is the form of what is stored. A change of `WaitingCard` takes a new one, so
 * code of two versions, as after an update, never reads the other's data.
 */
const CARD = 'card-1:'
/** The asking session's sign of life, apart from the card, so it never raises the card's version. */
const BEAT = 'card-beat-1:'
/** The sign of life of the boards: when one was last on show. */
const BOARD = 'board-1'

const BEAT_EVERY = 3
/** So many looks, one a second, without a new sign of life mean that the other side is gone. Looks and not time: a machine that slept wakes with every sign old. */
export const GONE_AFTER = 15
/** The peer channel writes its sign every 5 seconds and calls a session gone after 30. */
export const CHANNEL_GONE_AFTER = 45
/** A session in a long command, or an agy conversation with no wait running, writes no sign. It gets this many looks. */
const QUIET_FOR = 60 * 60
const BOARD_IS_FRESH_MS = 10_000
const ARRIVED_SHOWS_FOR_MS = 60_000

/** A store call rejects when the store's lock was not free, so it is made again. */
async function again<T>(call: () => Promise<T>): Promise<T> {
  for (let left = 2; left > 0; left -= 1) {
    try {
      return await call()
    } catch {
      // the last try below says why
    }
  }
  return call()
}

const isWaiting = (value: unknown): value is WaitingCard => isRecord(value) && 'card' in value && 'from' in value && 'answer' in value

export async function aBoardIsOnShow($: EngineInterface): Promise<boolean> {
  const at = await $.store.get(BOARD).catch(() => undefined)
  return typeof at === 'number' && (await $.clock.now()) - at < BOARD_IS_FRESH_MS
}

export async function sayABoardIsOnShow($: EngineInterface): Promise<void> {
  await $.store.set(BOARD, await $.clock.now()).catch(() => undefined)
}

/** Drops a card and its session's sign of life. */
export async function forgetCard($: EngineInterface, id: string): Promise<void> {
  await again(() => $.store.delete(CARD + id)).catch(() => undefined)
  await again(() => $.store.delete(BEAT + id)).catch(() => undefined)
}

/**
 * Puts a card on the board and waits for its answer. It resolves `tab` when the question is the
 * asking session's again: the board stopped, or the user wants to answer in the tab. The card is
 * then off the board, so it is never open in both places.
 *
 * Each look waits in `$.process.run`: a `$.clock.sleep` would spend the time a hook has for its own
 * code, and `$.clock.every` stops at a reload while this call goes on. What a look spends of that
 * time itself is so little that a card can wait for days.
 */
export async function askOnTheBoard($: EngineInterface, card: WaitingCard, signal: AbortSignal): Promise<{ on: 'board'; text: string | null } | { on: 'tab' }> {
  const key = CARD + card.id
  let sign = await $.store.get(BOARD).catch(() => undefined)
  let quiet = 0
  const isSet = await again(() => $.store.set(key, card)).then(
    () => true,
    () => false,
  )
  if (!isSet) return { on: 'tab' }
  for (let look = 0; ; look += 1) {
    if (look % BEAT_EVERY === 0) await $.store.set(BEAT + card.id, look).catch(() => undefined)
    // An interrupted turn ends the wait at once.
    await $.process.run(['sleep', '1']).catch(() => undefined)
    if (signal.aborted) {
      await forgetCard($, card.id)
      return { on: 'board', text: null }
    }
    const held = await $.store.get(key, { isVersioned: true }).catch(() => undefined)
    // A read that failed says nothing about the card.
    if (held === undefined) continue
    if (!isWaiting(held.value)) {
      await $.store.delete(BEAT + card.id).catch(() => undefined)
      return { on: 'tab' }
    }
    const { answer } = held.value
    if (answer !== null) {
      const arrived: WaitingCard = { ...held.value, arrivedAt: await $.clock.now() }
      await again(() => $.store.set(key, arrived)).catch(() => undefined)
      await $.store.delete(BEAT + card.id).catch(() => undefined)
      return { on: 'board', text: answer.text }
    }
    const now = await $.store.get(BOARD).catch(() => sign)
    quiet = now === sign ? quiet + 1 : 0
    sign = now
    if (quiet < GONE_AFTER) continue
    // An answer given in this moment changed the version: the next look finds it.
    const taken = await $.store.delete(key, { ifVersion: held.version }).catch(() => undefined)
    if (taken?.isDeleted !== true) continue
    await $.store.delete(BEAT + card.id).catch(() => undefined)
    return { on: 'tab' }
  }
}

/** The last sign of life of each asking session, and for how many looks it has not changed. */
const signs = new Map<string, { sign: unknown; quiet: number }>()

/** One look at every card, oldest first. It drops those whose session is gone, and answers nothing when the store can't be read. */
export async function everyCard($: EngineInterface): Promise<(WaitingCard & { isGone: boolean })[] | undefined> {
  const now = await $.clock.now()
  const keys = await $.store.keys().catch(() => undefined)
  if (keys === undefined) return undefined
  const list: (WaitingCard & { isGone: boolean })[] = []
  for (const key of keys.filter((one) => one.startsWith(CARD))) {
    const held = await $.store.get(key, { isVersioned: true }).catch(() => undefined)
    if (held === undefined) return undefined
    if (!isWaiting(held.value)) continue
    let one = held.value
    if (one.arrivedAt !== null && now - one.arrivedAt > ARRIVED_SHOWS_FOR_MS) {
      await $.store.delete(key, { ifVersion: held.version }).catch(() => undefined)
      signs.delete(one.id)
      continue
    }
    const isClaude = one.from.kind === 'claude'
    if (!isClaude) one = { ...one, from: { ...one.from, id: await whoeverHasThePlaceOf($, one.from.id) } }
    const { sign, goneAfter } = isClaude ? { sign: await $.store.get(BEAT + one.id).catch(() => undefined), goneAfter: GONE_AFTER } : await signOnTheChannel($, one.from.id)
    const before = signs.get(one.id)
    const quiet = before !== undefined && before.sign === sign ? before.quiet + 1 : 0
    signs.set(one.id, { sign, quiet })
    const isGone = one.arrivedAt === null && quiet >= goneAfter
    if (isGone && one.answer === null) {
      const dropped = await $.store.delete(key, { ifVersion: held.version }).catch(() => undefined)
      if (dropped?.isDeleted === true) {
        await $.store.delete(BEAT + one.id).catch(() => undefined)
        signs.delete(one.id)
        continue
      }
    }
    list.push({ ...one, isGone })
  }
  return list.sort((a, b) => a.askedAt - b.askedAt)
}

/**
 * Changes a card as it stands in the store now, so what another board wrote meanwhile is never
 * overwritten. Nothing when the card is gone, or when `next` finds nothing to change in it.
 */
async function change($: EngineInterface, id: string, next: (one: WaitingCard) => WaitingCard | undefined): Promise<WaitingCard | undefined> {
  const key = CARD + id
  for (let left = 3; left > 0; left -= 1) {
    const held = await $.store.get(key, { isVersioned: true }).catch(() => undefined)
    if (held === undefined) continue
    const changed = isWaiting(held.value) ? next(held.value) : undefined
    if (changed === undefined) return undefined
    const written = await $.store.set(key, changed, { ifVersion: held.version }).catch(() => undefined)
    if (written?.isSet === true) return changed
  }
  throw new Error('the store was busy')
}

/** Writes the user's answer, once: the first press counts, on any board. Nothing when the card has an answer already or is gone. */
export async function giveAnswer($: EngineInterface, id: string, text: string | null): Promise<WaitingCard | undefined> {
  const at = await $.clock.now()
  return change($, id, (one) => (one.answer === null ? { ...one, answer: { text, at } } : undefined))
}

/**
 * Takes an unanswered card off the board, for its own session, or for the one that has its place
 * since a /clear. A Claude Code session then finds it gone and asks in its own tab.
 */
export async function takeCardBack($: EngineInterface, id: string, session: string): Promise<void> {
  const held = await again(() => $.store.get(CARD + id, { isVersioned: true }))
  if (!isWaiting(held.value) || held.value.answer !== null) return
  const isItsOwn = (await whoeverHasThePlaceOf($, held.value.from.id)) === (await whoeverHasThePlaceOf($, session))
  if (isItsOwn) await $.store.delete(CARD + id, { ifVersion: held.version })
}

/**
 * This session as a card names it. The name is the one Claude Code keeps for the session, never one
 * that the card says, with the start of the session's id where two sessions have one name.
 */
export async function thisAsker($: EngineInterface): Promise<Asker> {
  const id = await $.session.id()
  const folder = `${(await claudesFolder($)) ?? ''}/sessions`
  const files = (await $.fs.list(folder).catch(() => [])).filter((file) => /^\d+\.json$/.test(file.name))
  const all = (await Promise.all(files.map(async (file) => parsed(await $.fs.read(`${folder}/${file.name}`).catch(() => ''))))).filter(isRecord)
  const name = all.find((one) => one.sessionId === id)?.name
  if (typeof name !== 'string' || oneLine(name) === '') return { kind: 'claude', id, name: 'a Claude Code session' }
  const isShared = all.filter((one) => one.name === name).length > 1
  return { kind: 'claude', id, name: isShared ? `${oneLine(name)} (claude-${id.slice(0, 4)})` : oneLine(name) }
}

// ---- agy and Codex: a card comes as a file, and its answer goes out as a message of the channel ----

function askerIn(value: unknown): Asker | undefined {
  if (!isRecord(value)) return undefined
  const { kind, id, name } = value
  if ((kind !== 'agy' && kind !== 'codex') || typeof id !== 'string' || !/^[\w-]+$/.test(id) || typeof name !== 'string') return undefined
  return { kind, id, name: oneLine(name).slice(0, 80) }
}

/**
 * The session that gets the answer to a card now. A /clear in an agy tab starts a new conversation,
 * which takes over the name and the waiting messages of the one before it. The file by which that
 * one left the channel then holds the id of the new one. It is empty for a session that just left.
 */
async function whoeverHasThePlaceOf($: EngineInterface, session: string): Promise<string> {
  const folder = `${(await channelsFolder($)) ?? ''}/left`
  const seen = new Set<string>()
  let id = session
  while (!seen.has(id)) {
    seen.add(id)
    const next = (await $.fs.read(`${folder}/${id}`).catch(() => '')).trim()
    if (/^[\w-]+$/.test(next)) id = next
  }
  return id
}

/** The channel's record of a session holds the time of its last sign of life. A session that left has none. */
async function signOnTheChannel($: EngineInterface, id: string): Promise<{ sign: unknown; goneAfter: number }> {
  const record = parsed(await $.fs.read(`${(await channelsFolder($)) ?? ''}/sessions/${id}.json`).catch(() => ''))
  if (!isRecord(record)) return { sign: undefined, goneAfter: CHANNEL_GONE_AFTER }
  return { sign: record.updatedAt, goneAfter: record.state === 'waiting' ? CHANNEL_GONE_AFTER : QUIET_FOR }
}

/**
 * Moves what the channel's program left for the boards into the store: a new card, the id of a card
 * that its own session takes back, or the id of one whose answer that session's app now has. A file
 * that holds none of them is removed and never drawn.
 */
export async function takeCardFiles($: EngineInterface): Promise<void> {
  const folder = `${(await channelsFolder($)) ?? ''}/cards`
  const files = await $.fs.list(folder).catch(() => [])
  for (const file of files.filter((one) => /^[\w-]+\.json$/.test(one.name))) {
    const path = `${folder}/${file.name}`
    const sent = parsed(await $.fs.read(path).catch(() => ''))
    const from = isRecord(sent) ? askerIn(sent.from) : undefined
    if (isRecord(sent) && from !== undefined) {
      if (typeof sent.takeBack === 'string') await takeCardBack($, sent.takeBack, from.id)
      if (typeof sent.arrived === 'string') {
        const arrivedAt = await $.clock.now()
        const isBusy = await change($, sent.arrived, (one) => (one.answer === null || one.arrivedAt !== null ? undefined : { ...one, arrivedAt })).then(
          () => false,
          () => true,
        )
        if (isBusy) continue
      }
      const card = readCard(sent.card)
      if (typeof card !== 'string' && card.question !== null) {
        const id = file.name.slice(0, -'.json'.length)
        const askedAt = typeof sent.askedAt === 'number' ? sent.askedAt : await $.clock.now()
        const waiting: WaitingCard = { id, from, card, askedAt, answer: null, delivery: null, arrivedAt: null }
        const isIn = await $.store.set(CARD + id, waiting, { ifVersion: 0 }).then(
          () => true,
          () => false,
        )
        if (!isIn) continue
      }
    }
    await $.fs.remove(path).catch(() => undefined)
  }
}

/** The channel names the id it was given and then lists everyone on it. The board has the name, and no room for the list. */
const whyNot = (one: WaitingCard, to: string, reason: unknown): string => {
  if (typeof reason !== 'string') return 'the peer channel gave no answer'
  return reason.startsWith('Nobody named') ? 'the session is off the peer channel' : (reason.split('. ')[0] ?? reason).replaceAll(to, one.from.name)
}

/** Sends an answer to the agy conversation or the Codex session that asked, as the session `ownId` of the channel, and keeps what came of it. */
export async function sendAnswer($: EngineInterface, one: WaitingCard, ownId: string | undefined): Promise<void> {
  const said = one.answer?.text ?? null
  const to = await whoeverHasThePlaceOf($, one.from.id)
  const text = [
    `Card: ${one.card.title}`,
    `Question: ${one.card.question?.ask ?? one.card.title}`,
    said === null ? 'The user closed it without an answer. Do not ask it again. Go on with what does not need it, or wait for their next message.' : `Answer: ${said}`,
  ].join('\n')
  const ran =
    ownId === undefined
      ? undefined
      : await $.process.run([...peer($), 'send', '--from-id', ownId, '--to', to, '--answers-card', one.id], { stdin: text, timeoutMs: PROGRAM_TIMEOUT_MS }).catch(() => undefined)
  const sent = ownId === undefined ? { ok: false, reason: 'this board is not on the peer channel' } : parsed(ran?.stdout ?? '')
  const delivery = isRecord(sent) && sent.ok === true && typeof sent.id === 'string' ? { messageId: sent.id } : { failed: whyNot(one, to, isRecord(sent) ? sent.reason : undefined) }
  await change($, one.id, (now) => ({ ...now, delivery })).catch(() => undefined)
}

/** Sends an answer again that did not go out. One that lies in its session's inbox is never sent twice: it arrives when the session is back. */
export async function sendAnswerAgain($: EngineInterface, id: string, ownId: string | undefined): Promise<void> {
  const one = await change($, id, (now) => (now.delivery !== null && 'failed' in now.delivery ? { ...now, delivery: null } : undefined)).catch(() => undefined)
  if (one !== undefined) await sendAnswer($, one, ownId)
}
