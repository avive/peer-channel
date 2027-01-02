import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import type { ListedCard } from '../types'
import { controlsOf, keyAct, ringAfterAPress, ringOnNext } from './card-keys'
import { answersRows, factsRows, rowsOfText } from './card-rows'
import { CHANNEL_GONE_AFTER, GONE_AFTER } from './cards-store'

const TOOL: 'mcp__peer-channel__card_show' = 'mcp__peer-channel__card_show'
const SECTIONS = [{ heading: 'Facts', lines: [{ emoji: '📌', text: 'One fact' }] }]
const OPTIONS = [{ label: 'No' }, { label: 'Yes', description: 'Do it', recommended: true }]
const CALL = { tool: TOOL, title: 'A release', sections: SECTIONS, question: { ask: 'Release it?', options: OPTIONS } }

const HOME = '/home/someone'
const CHANNEL = `${HOME}/.peer-channel`
/** A card of a Codex session, as the channel's program leaves it for the boards. */
const CARD_ID = '5d8e7c1a-90ab-4cde-8f01-234567890abc'
const FILE = `${CHANNEL}/cards/${CARD_ID}.json`
const sentCard = (more: object = {}): string =>
  JSON.stringify({ from: { kind: 'codex', id: 'codex-id', name: 'codex-1' }, card: { title: 'A review', sections: SECTIONS, question: CALL.question }, askedAt: 5, ...more })

/** A card of another session, as the store holds it. */
const waits = (id: string, askedAt: number, more: object = {}, multi = false): Record<string, unknown> => ({
  [`card-1:${id}`]: {
    id,
    from: { kind: 'claude', id: `session-${id}`, name: `name-${id}` },
    card: { ref: null, title: `Card ${id}`, sections: SECTIONS, question: { ask: `Question ${id}?`, options: OPTIONS, multi } },
    askedAt,
    answer: null,
    delivery: null,
    arrivedAt: null,
    ...more,
  },
})

const VERSION = '1.2.3'
type AskedDialog = { question: string; header: string; multiSelect: boolean; options: { label: string }[] }

/** The store that all sessions share. A test writes to it as another session does. */
const sharedStore = (on: On, entries: Record<string, unknown>) => {
  const held = new Map<string, { value: unknown; version: number }>()
  let version = 0
  const write = (key: string, value: unknown) => held.set(key, { value: structuredClone(value), version: (version += 1) })
  for (const [key, value] of Object.entries(entries)) write(key, value)
  const stands = (key: string, ifVersion: number | undefined) => ifVersion === undefined || ifVersion === (held.get(key)?.version ?? 0)
  on('store.keys', () => ({ value: [...held.keys()] }))
  on('store.get', (_$, e) => {
    const { value, version } = held.get(e.key) ?? { value: undefined, version: 0 }
    return e.isVersioned ? { value, version } : { value }
  })
  on('store.set', (_$, e) => {
    const isSet = stands(e.key, e.ifVersion)
    if (isSet) write(e.key, e.value)
    return { value: { isSet, version: held.get(e.key)?.version ?? 0 } }
  })
  on('store.delete', (_$, e) => {
    const isDeleted = stands(e.key, e.ifVersion)
    if (isDeleted) held.delete(e.key)
    return { value: { isDeleted, version: held.get(e.key)?.version ?? 0 } }
  })
  return { held, write }
}

/**
 * Starts the mod in a session whose peer board is on show or not, with what the shared store and
 * the channel's folder hold. A second of the clock is one look of the board and one of a waiting
 * call. The ask dialog answers what `reply` says: the labels picked, or a dismissal.
 */
const start = async (
  $: Engine,
  on: On,
  { isShown = true, rows = 40, store = {} as Record<string, unknown>, files: inFolder = {} as Record<string, string>, reply = ['from the dialog'] as string[] | 'dismissed' } = {},
) => {
  const board = { isShown, rows }
  const files = new Map(Object.entries(inFolder))
  const dialogs: AskedDialog[] = []
  const ran: { argv: readonly string[]; stdin: string }[] = []
  const toasts: string[] = []
  const notices: string[] = []
  let sent = '{"ok":true,"id":"message-1"}'
  const clock = mock.clock(on, { now: 1_000_000 })
  const { held, write } = sharedStore(on, { agy: VERSION, codex: VERSION, ...store })
  mock.env(on, { HOME })
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'own-id' }))
  on('session.cwd', () => ({ value: '/work' }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PID: '12' } }))
  // The session's watcher runs for the whole test.
  on('process.spawn', async function* () {
    return await new Promise<never>(() => {})
  })
  on('command.register', (_$, e) => ({ value: { command: e.name } }))
  on('tool.register', (_$, e) => ({ value: { tool: `mcp__peer-channel__${e.name}` } }))
  on('ui.notify', (_$, e) => {
    notices.push(`${String((e as { title?: string }).title)}: ${e.text}`)
    return { value: { isShown: true } as never }
  })
  on('ui.toast', (_$, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.log', () => ({ value: undefined }))
  on('ui.scroll', () => ({ value: {} }) as never)
  on('ui.panes', () => ({ value: [{ id: 'peers-pane', isPlaced: true, isShown: board.isShown }] }) as never)
  on('fs.exists', (_$, e) => ({ value: files.has(e.path) }))
  on('fs.stat', () => {
    throw new Error('no such file')
  })
  on('fs.list', (_$, e) => ({
    value: [...files.keys()].filter((path) => path.slice(0, path.lastIndexOf('/')) === e.path).map((path) => ({ name: path.slice(e.path.length + 1), kind: 'file', size: 1, mtimeMs: 0 }) as never),
  }))
  on('fs.read', (_$, e) => ({ value: e.path.endsWith('/.claude-plugin/plugin.json') ? JSON.stringify({ version: VERSION }) : (files.get(e.path) ?? '') }))
  on('fs.remove', (_$, e) => {
    files.delete(e.path)
    return { value: undefined }
  })
  on('process.run', async (_$, e) => {
    if (e.argv[0] === 'sleep') await clock.sleep(1_000)
    else ran.push({ argv: e.argv, stdin: String(e.init?.stdin ?? '') })
    const stdout = e.argv.includes('list') ? '[]' : e.argv.includes('send') ? sent : ''
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('tool.call', { tool: 'AskUserQuestion' }, (_$, e) => {
    const [asked] = (e as unknown as { questions: AskedDialog[] }).questions
    if (asked === undefined || reply === 'dismissed') return { deny: 'The user dismissed the questions.' }
    dialogs.push(asked)
    return { result: { questions: [asked], answers: { [asked.question]: reply.join(', ') } } as never }
  })
  on('ui.render', { component: 'ToolUse' }, (bottom, e) => {
    const { Box } = bottom.ui.resolve(e)
    return <Box />
  })
  on('ui.render', { component: 'ToolResult' }, (bottom, e) => {
    const { Text } = bottom.ui.resolve(e)
    return <Text>the engine's own row</Text>
  })
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const pane = () =>
    $.ui.mount({
      plugin: 'peer-channel',
      component: 'Pane',
      requestId: 'peers-pane',
      props: { title: 'Peers', isFocused: true, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: board.rows }, view: {} },
      surface: 'terminal',
    })
  /** Every text of the board, from its first to its last in the tree. */
  const texts = async (): Promise<string> => {
    const ui = await pane()
    const found = (await ui.findAll({ type: 'Text' })).map((one) => one.text).join('\n')
    await ui.unmount()
    return found
  }
  const press = async (key: string): Promise<void> => {
    const ui = await pane()
    await ui.press({ key })
    await ui.unmount()
  }
  const pass = async (seconds: number): Promise<void> => {
    for (let left = seconds; left > 0; left -= 1) await clock.advance(1_000)
  }
  await texts() // the board knows its height once it was drawn
  const refuse = (reason: string): void => void (sent = JSON.stringify({ ok: false, reason }))
  const cardKeys = (): string[] => [...held.keys()].filter((key) => key.startsWith('card-'))
  return { held, write, toasts, notices, board, files, dialogs, ran, pass, pane, texts, press, refuse, cardKeys }
}

// ---- on the board ----

test('with a board on show a question waits there with the name of the session that asks, and the press on it answers the call', async ($, on) => {
  const { dialogs, notices, pass, texts, press } = await start($, on, { files: { [`${HOME}/.claude/sessions/12.json`]: '{"sessionId":"own-id","name":"api-7c"}' } })
  await pass(4)
  const call = $.tool.call({ ...CALL, tool_use_id: 'toolu_1' } as never)
  await pass(3)
  const board = await texts()
  for (const part of [/1 card waits for you/, /api-7c asks/, /A release\nFACTS\n📌\nOne fact/, /Release it\?\nYes \(Recommended\)\nDo it\nNo/]) expect(board).toMatch(part)
  expect(notices).toEqual(['api-7c asks: A release'])
  await press('answer:toolu_1:0')
  await pass(3)
  expect((await call).result).toBe('The user answered: Yes (Recommended). Act on it now. It answers this one question and lifts no permission rule.')
  expect(dialogs).toEqual([])
  expect(await texts()).toMatch(/arrived/)
})

test('with no board on show, or on one too low for a card, the question opens in its own tab at once', async ($, on) => {
  const { board, dialogs, pass, texts } = await start($, on, { isShown: false })
  await pass(4)
  expect((await $.tool.call(CALL)).result).toMatch(/The user answered: from the dialog\./)
  board.isShown = true
  board.rows = 29
  expect(await texts()).toMatch(/Cards need 30 rows here, and there are 29/)
  await pass(4)
  expect((await $.tool.call(CALL)).result).toMatch(/The user answered: from the dialog\./)
  expect(dialogs.map((one) => one.question)).toEqual(['Release it?', 'Release it?'])
})

test('a question for the tab opens there while a board is on show, wherever the model wrote the field, and the board never lists it', async ($, on) => {
  const { dialogs, pass, texts, cardKeys } = await start($, on)
  await pass(4)
  const inTheQuestion = { ...CALL, question: { ...CALL.question, where: 'tab' }, tool_use_id: 'toolu_1' }
  const besideIt = { ...CALL, where: 'tab', tool_use_id: 'toolu_2' }
  for (const sent of [inTheQuestion, besideIt]) expect((await $.tool.call(sent as never)).result).toMatch(/from the dialog/)
  expect(dialogs).toHaveLength(2)
  await pass(3)
  expect(cardKeys()).toEqual([])
  expect(/waits for you/.test(await texts())).toBe(false)
})

test('a board that stops gives the question back to its tab, and no board shows it any more', async ($, on) => {
  const { board, dialogs, pass, texts } = await start($, on)
  await pass(4)
  const call = $.tool.call({ ...CALL, tool_use_id: 'toolu_1' } as never)
  await pass(3)
  board.isShown = false
  await pass(GONE_AFTER - 4)
  expect(dialogs).toEqual([])
  await pass(8)
  expect((await call).result).toMatch(/from the dialog/)
  board.isShown = true
  await pass(3)
  expect(/waits for you/.test(await texts())).toBe(false)
})

test('"Answer here" stands in the row of a waiting call on every surface, and opens the question in the tab', async ($, on) => {
  const { dialogs, pass, cardKeys } = await start($, on)
  await pass(4)
  const call = $.tool.call({ ...CALL, tool_use_id: 'toolu_1' } as never)
  await pass(3)
  const { tool: _tool, ...input } = CALL
  const row = (surface: 'terminal' | 'desktop' | 'mobile' | 'vscode') =>
    $.ui.mount({ plugin: 'peer-channel', component: 'ToolUse', requestId: 'toolu_1', props: { tool_use_id: 'toolu_1', tool: TOOL, input, isRunning: true, isErrored: false, isInterrupted: false }, surface })
  for (const surface of ['terminal', 'desktop', 'mobile', 'vscode'] as const) {
    const ui = await row(surface)
    expect(await ui.find({ type: 'Button', key: 'here:toolu_1' })).toBeDefined()
    await ui.unmount()
  }
  const ui = await row('mobile')
  await ui.press({ key: 'here:toolu_1' })
  await ui.unmount()
  await pass(2)
  expect((await call).result).toMatch(/from the dialog/)
  expect(dialogs).toHaveLength(1)
  expect(cardKeys()).toEqual([])
})

test('several cards are answered in any order, each press on the card it was drawn for', async ($, on) => {
  const { pass, texts, press } = await start($, on, { store: { ...waits('a', 1), ...waits('b', 2) } })
  await pass(3)
  expect(await texts()).toMatch(/2 cards wait for you/)
  await press('open:b')
  expect(await texts()).toMatch(/Question b\?/)
  await press('answer:b:1')
  await pass(1)
  const after = await texts()
  expect(after).toMatch(/1 card waits/)
  expect(after).toMatch(/Question a\?/)
  expect(after).toMatch(/name-b · sent, not taken yet · No/)
})

test('of two boards the first press counts, and the second one says so and changes nothing', async ($, on) => {
  const { held, write, toasts, pass, texts, press } = await start($, on, { store: waits('a', 1) })
  await pass(3)
  write('card-1:a', waits('a', 1, { answer: { text: 'from the other board', at: 2 } })['card-1:a'])
  await press('answer:a:1')
  expect(toasts).toEqual(['This card was answered or taken back in the meantime.'])
  expect(held.get('card-1:a')?.value).toMatchObject({ answer: { text: 'from the other board' } })
  expect(await texts()).toMatch(/name-a · sent, not taken yet · from the other board/)
})

test('a press right after the next card came up by itself was meant for the one before it', async ($, on) => {
  const { pass, texts, press } = await start($, on, { store: { ...waits('a', 1), ...waits('b', 2) } })
  await pass(3)
  await press('answer:a:0')
  await press('answer:b:0')
  expect(await texts()).toMatch(/1 card waits/)
  await pass(1)
  await press('answer:b:0')
  await pass(1)
  expect(/waits for you/.test(await texts())).toBe(false)
})

test('checked answers and own words go together, in the order of the card', async ($, on) => {
  const { pass, pane, texts, press } = await start($, on, { store: waits('a', 1, {}, true) })
  await pass(3)
  await press('answer:a:1')
  await press('answer:a:0')
  expect(await texts()).toMatch(/\[x\] Yes[\s\S]*\[x\] No/)
  const ui = await pane()
  await ui.input({ key: 'own:a', text: 'after lunch' })
  await ui.unmount()
  await pass(1)
  expect(await texts()).toMatch(/Yes \(Recommended\), No, after lunch/)
})

test('a card whose session gives no sign of life leaves the board', async ($, on) => {
  const { pass, texts } = await start($, on, { store: { ...waits('a', 1), 'card-beat-1:a': 7 } })
  await pass(3)
  expect(await texts()).toMatch(/1 card waits/)
  await pass(GONE_AFTER)
  expect(/waits for you/.test(await texts())).toBe(false)
})

// ---- a card of agy or Codex ----

test('a card of a Codex session leaves the board when that session is off the channel, and not while it lives', async ($, on) => {
  const { files, pass, texts } = await start($, on, { files: { [FILE]: sentCard() } })
  for (let sign = 1; sign < 20; sign += 1) {
    files.set(`${CHANNEL}/sessions/codex-id.json`, JSON.stringify({ state: 'waiting', updatedAt: sign }))
    await pass(5)
  }
  expect(await texts()).toMatch(/1 card waits/)
  await pass(CHANNEL_GONE_AFTER + 1)
  expect(/waits for you/.test(await texts())).toBe(false)
})

test('a session takes its own card back, and no other session can', async ($, on) => {
  const back = (id: string): string => JSON.stringify({ from: { kind: 'codex', id, name: 'x' }, takeBack: CARD_ID })
  const { files, pass, texts } = await start($, on, { files: { [FILE]: sentCard() } })
  await pass(3)
  files.set(`${CHANNEL}/cards/back-1.json`, back('another-id'))
  await pass(1)
  expect(await texts()).toMatch(/1 card waits/)
  files.set(`${CHANNEL}/cards/back-2.json`, back('codex-id'))
  await pass(2)
  expect(/waits for you/.test(await texts())).toBe(false)
  expect(files.size).toBe(0)
})

test('a card of a Codex session comes as a file, and its answer goes to that session as a message that names the card, until it is taken', async ($, on) => {
  const { files, ran, pass, texts, press } = await start($, on, { files: { [FILE]: sentCard() } })
  await pass(3)
  expect(files.has(FILE)).toBe(false)
  expect(await texts()).toMatch(/codex-1 asks/)
  await press(`answer:${CARD_ID}:0`)
  const send = ran.find((one) => one.argv.includes('send'))
  expect(send?.argv.slice(-6)).toEqual(['--from-id', 'own-id', '--to', 'codex-id', '--answers-card', CARD_ID])
  expect(send?.stdin).toBe('Card: A review\nQuestion: Release it?\nAnswer: Yes (Recommended)')
  // That the message left the inbox says nothing: its reader may put it back. Only the word that the app has it counts.
  await pass(5)
  expect(await texts()).toMatch(/sent, not taken yet/)
  files.set(`${CHANNEL}/cards/note-1.json`, JSON.stringify({ from: { kind: 'codex', id: 'codex-id', name: 'codex-1' }, arrived: CARD_ID }))
  await pass(1)
  expect(await texts()).toMatch(/codex-1 · arrived · Yes/)
  expect(files.size).toBe(0)
})

test('an answer that waits for a session off the channel says so and is never sent twice, and arrives when the session is back', async ($, on) => {
  const { files, pass, pane, ran, texts, press } = await start($, on, { files: { [FILE]: sentCard() } })
  await pass(3)
  await press(`answer:${CARD_ID}:0`)
  await pass(CHANNEL_GONE_AFTER + 1)
  expect(await texts()).toMatch(/not taken yet: the session is off the peer channel, and gets it when it is back/)
  const ui = await pane()
  expect((await ui.findAll({ type: 'Button' })).map((one) => one.key)).not.toContain(`again:${CARD_ID}`)
  await ui.unmount()
  expect(ran.filter((one) => one.argv.includes('send')).length).toBe(1)
  files.set(`${CHANNEL}/cards/note-1.json`, JSON.stringify({ from: { kind: 'codex', id: 'codex-id', name: 'codex-1' }, arrived: CARD_ID }))
  await pass(1)
  expect(await texts()).toMatch(/codex-1 · arrived/)
})

test('after a /clear in an agy tab the card stays, and its answer goes to the conversation that took the place of the cleared one', async ($, on) => {
  const from = { kind: 'agy', id: 'cleared', name: 'agy-3333' }
  const { files, pass, ran, texts, press } = await start($, on, { files: { [FILE]: sentCard({ from }), [`${CHANNEL}/left/cleared`]: 'second', [`${CHANNEL}/left/second`]: 'third' } })
  for (let sign = 1; sign < 12; sign += 1) {
    files.set(`${CHANNEL}/sessions/third.json`, JSON.stringify({ state: 'waiting', updatedAt: sign }))
    await pass(5)
  }
  expect(await texts()).toMatch(/agy-3333 asks/)
  await press(`answer:${CARD_ID}:0`)
  expect(ran.find((one) => one.argv.includes('send'))?.argv.slice(-4)).toEqual(['--to', 'third', '--answers-card', CARD_ID])
})

test('after a /clear the conversation that took the place takes the card back, and another one can not', async ($, on) => {
  const back = (id: string): string => JSON.stringify({ from: { kind: 'agy', id, name: 'agy-3333' }, takeBack: CARD_ID })
  const from = { kind: 'agy', id: 'cleared', name: 'agy-3333' }
  const { files, pass, texts } = await start($, on, { files: { [FILE]: sentCard({ from }), [`${CHANNEL}/left/cleared`]: 'second' } })
  await pass(3)
  files.set(`${CHANNEL}/cards/back-1.json`, back('another-id'))
  await pass(1)
  expect(await texts()).toMatch(/1 card waits/)
  files.set(`${CHANNEL}/cards/back-2.json`, back('second'))
  await pass(2)
  expect(/waits for you/.test(await texts())).toBe(false)
})

test('an answer that did not go out says why, and can be sent again or removed', async ($, on) => {
  const { pass, ran, texts, press, refuse } = await start($, on, { files: { [FILE]: sentCard() } })
  await pass(3)
  refuse('Nobody named codex-id is on the peer channel. On it now: api-7c.')
  await press(`answer:${CARD_ID}:1`)
  expect(await texts()).toMatch(/not arrived: the session is off the peer channel · No/)
  await press(`again:${CARD_ID}`)
  expect(await texts()).toMatch(/not arrived/)
  expect(ran.filter((one) => one.argv.includes('send')).length).toBe(2)
  await press(`remove:${CARD_ID}`)
  await pass(1)
  expect(/arrived/.test(await texts())).toBe(false)
})

test('a file that holds no card of an agy conversation or a Codex session is removed and never drawn', async ($, on) => {
  const { files, pass, cardKeys } = await start($, on, {
    files: {
      [`${CHANNEL}/cards/a.json`]: 'no json',
      [`${CHANNEL}/cards/b.json`]: sentCard({ from: { kind: 'claude', id: 'x', name: 'api-7c' } }),
      [`${CHANNEL}/cards/c.json`]: sentCard({ card: { title: 'No question', sections: SECTIONS } }),
      [`${CHANNEL}/cards/d.json`]: sentCard({ card: { title: 'x'.repeat(201), sections: SECTIONS, question: CALL.question } }),
    },
  })
  await pass(3)
  expect(files.size).toBe(0)
  expect(cardKeys()).toEqual([])
})

test('a card shows no control character, and no character that turns or hides text', async ($, on) => {
  const dirty = {
    title: 'A \u001b[2Jreview\u0007',
    sections: [{ heading: 'Fa\u202ects', lines: [{ emoji: '📌', text: 'one\nfact\u200b here' }] }],
    question: { ask: 'Release\u2066 it?', options: [{ label: 'No' }, { label: 'Yes', description: 'Do\u009b it' }] },
  }
  const { held, pass, texts } = await start($, on, { files: { [FILE]: sentCard({ from: { kind: 'codex', id: 'codex-id', name: 'codex-\u001b[31m1' }, card: dirty }) } })
  await pass(3)
  const stored = JSON.stringify(held.get(`card-1:${CARD_ID}`)?.value)
  expect(/\\u00|[\u007f-\u009f\u200b\u202a-\u202e\u2066-\u2069]|\\[nt]/.test(stored)).toBe(false)
  const board = await texts()
  for (const part of [/A \[2Jreview/, /one fact here/, /Release it\?/, /Do it/, /codex- \[31m1 asks/]) expect(board).toMatch(part)
})

// ---- the keyboard and the height ----

const listed = (id: string, multi: boolean): ListedCard => ({ ...(waits(id, 1, {}, multi)[`card-1:${id}`] as ListedCard), isGone: false })

test('the arrows walk the controls of the open card and stop at both ends, and Space checks an answer', () => {
  const [one, several] = [listed('a', false), listed('a', true)]
  expect(controlsOf(one)).toEqual(['answer:a:0', 'answer:a:1', 'own:a', 'close:a'])
  expect(controlsOf(several)).toEqual(['answer:a:0', 'answer:a:1', 'own:a', 'submit:a', 'close:a'])
  const ringOn = (control: string) => ({ on: control, isPlaced: true })
  expect(keyAct('up', ringOn('answer:a:0'), several)).toBe('nothing')
  expect(keyAct('down', ringOn('answer:a:0'), several)).toBe('next')
  expect(keyAct('up', ringOn('own:a'), several)).toBe('previous')
  expect(keyAct('down', ringOn('close:a'), several)).toBe('nothing')
  expect(keyAct('space', ringOn('answer:a:1'), several)).toEqual({ check: 1 })
  expect(keyAct('space', ringOn('own:a'), several)).toBe('engine')
  expect(keyAct('space', ringOn('answer:a:1'), one)).toBe('engine')
})

test("with no open card, or with the ring on a session's row, every key is the engine's", () => {
  for (const key of ['up', 'down', 'return', 'space'] as const) {
    expect(keyAct(key, undefined, undefined)).toBe('engine')
    expect(keyAct(key, 'elsewhere', listed('a', false))).toBe('engine')
  }
})

test('on the next card Enter works at once on the first answer, and elsewhere only after the ring has moved', () => {
  const [before, up] = [listed('a', true), listed('b', false)]
  const after = (control: string) => ringOnNext({ on: control, isPlaced: true }, before, up)
  expect(after('answer:a:0')).toEqual({ on: 'answer:b:0', isPlaced: true })
  expect(keyAct('return', after('answer:a:0'), up)).toBe('engine')
  expect(after('answer:a:1')).toEqual({ on: 'answer:b:1', isPlaced: false })
  expect(keyAct('return', after('answer:a:1'), up)).toBe('nothing')
  expect(keyAct('up', after('answer:a:1'), up)).toBe('previous')
  expect(ringOnNext({ on: 'own:b', isPlaced: true }, undefined, up)).toEqual({ on: 'own:b', isPlaced: true })
  // The fifth control of the card before is beyond the four of this one.
  expect(after('close:a')).toBeUndefined()
  expect(keyAct('return', undefined, up)).toBe('nothing')
  // A card that comes up while the ring is on a session's row takes that place, and Enter was meant for the session.
  expect(keyAct('return', ringOnNext('elsewhere', undefined, up), up)).toBe('nothing')
  expect(keyAct('return', { on: 'open:a', isPlaced: true }, up)).toBe('engine')
  expect(ringAfterAPress({ on: 'open:a', isPlaced: true })).toBeUndefined()
  expect(ringAfterAPress('elsewhere')).toBe('elsewhere')
})

test('a text is measured as it wraps at words, wide characters as two cells, and the cards by their parts', () => {
  expect(rowsOfText('one two three', 13)).toBe(1)
  expect(rowsOfText('one two three', 12)).toBe(2)
  expect(rowsOfText('x'.repeat(25), 10)).toBe(3)
  expect(rowsOfText('漢字漢字', 4)).toBe(2)
  const [one, two] = [listed('a', false), listed('b', false)]
  const given: ListedCard = { ...listed('c', false), answer: { text: 'Yes', at: 1 } }
  // The frame, the title, an empty line, the heading and one point.
  expect(factsRows(one.card, 44)).toBe(2 + 1 + 1 + 1 + 1)
  // The count, the question with its four other lines, two answers and a description.
  expect(answersRows([one], one, 44)).toBe(1 + 5 + 3)
  expect(answersRows([one, two, given], one, 44)).toBe(1 + 2 + 5 + 3 + 2)
  expect(answersRows([given], undefined, 44)).toBe(2)
})

test('the answers are the first buttons of the board, under a small card and under a tall one', async ($, on) => {
  const tall = { ref: null, title: 'Card a', sections: [{ heading: 'Facts', lines: Array.from({ length: 20 }, (_, at) => ({ emoji: '📌', text: `Point ${at} with enough words to wrap in a narrow pane, twice` })) }], question: { ask: 'Question a?', options: OPTIONS, multi: false } }
  const { write, pass, pane } = await start($, on, { store: waits('a', 1) })
  const first = async (): Promise<unknown> => {
    await pass(2)
    const ui = await pane()
    const [button] = await ui.findAll({ type: 'Button' })
    await ui.unmount()
    return button?.key
  }
  expect(await first()).toBe('answer:a:0')
  write('card-1:a', waits('a', 1, { card: tall })['card-1:a'])
  expect(await first()).toBe('answer:a:0')
})

// ---- in the conversation ----

const ISSUE = {
  tool: TOOL,
  ref: '#480',
  title: 'A Close on a shown tab leaves a waiting question open',
  sections: [
    { heading: 'Use case', lines: [{ emoji: '🗂️', text: 'The user closes the tab while the editor waits on a question of its own' }] },
    { heading: 'Impact', lines: [{ emoji: '⚠️', text: 'Everybody who closes a document in the middle of a question' }, { emoji: '⏱️', text: 'Half a day of work' }] },
  ],
}
const QUESTION = {
  ask: 'What do we do with #480?',
  options: [
    { label: 'Keep it for later', description: 'The user answers or stops it from the list' },
    { label: 'Fix it now', description: 'A close also withdraws the open question', recommended: true },
  ],
}
const MULTI = { ask: 'Which parts go in?', multi: true, options: [{ label: 'The close', recommended: true }, { label: 'The reopen' }, { label: 'The tests' }] }

/** The card_show call's row in the conversation, its input as the model sent it. */
const rowOf = ({ tool: _tool, ...input }: Record<string, unknown>, state: { isExpanded?: boolean; isErrored?: boolean } = {}) =>
  ({
    plugin: 'peer-channel',
    component: 'ToolUse',
    requestId: 'toolu_480',
    props: { tool_use_id: 'toolu_480', tool: TOOL, input, isRunning: false, isErrored: state.isErrored === true, isInterrupted: false, ...(state.isExpanded === undefined ? {} : { isExpanded: state.isExpanded }) },
  }) as const

test("the card is the tool's row in the conversation: its title and sections in order, each line under its own emoji, and not its question", async ($, on) => {
  await start($, on, { isShown: false })
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...rowOf({ ...ISSUE, question: QUESTION }), surface })
    const texts = (await ui.findAll({ type: 'Text' })).map((one) => one.text)
    await ui.unmount()
    expect(texts).toEqual([ISSUE.title, 'USE CASE', '🗂️', ISSUE.sections[0]?.lines[0]?.text, 'IMPACT', '⚠️', ISSUE.sections[1]?.lines[0]?.text, '⏱️', 'Half a day of work'])
  }
})

test("ctrl+o and a refused call keep the engine's own row, and the tool's result draws nothing outside ctrl+o", async ($, on) => {
  await start($, on, { isShown: false })
  for (const state of [{ isExpanded: true }, { isErrored: true }]) {
    const ui = await $.ui.mount({ ...rowOf(ISSUE, state), surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: /USE CASE/ })).toBeUndefined()
    await ui.unmount()
  }
  const result = await $.ui.mount({
    plugin: 'peer-channel',
    surface: 'terminal',
    component: 'ToolResult',
    requestId: 'toolu_480',
    props: { tool_use_id: 'toolu_480', tool: TOOL, output: 'The user answered on #480: Fix it now.', isErrored: false },
  })
  expect(await result.find({ type: 'Text' })).toBeUndefined()
  await result.unmount()
})

test('a question opens the ask dialog with the recommended answer first and marked and the handle as its chip, and returns the answer', async ($, on) => {
  const { dialogs } = await start($, on, { isShown: false, reply: ['Fix it now (Recommended)'] })
  const shown = await $.tool.call({ ...ISSUE, question: QUESTION })
  expect(dialogs.map(({ question, header, options }) => [question, header, options.map((one) => one.label)])).toEqual([['What do we do with #480?', '#480', ['Fix it now (Recommended)', 'Keep it for later']]])
  expect(shown.result).toMatch(/^The user answered on #480: Fix it now \(Recommended\)\. Act on it now\./)
})

test('a question with several answers opens the dialog with check boxes, and the picks come back together', async ($, on) => {
  const { dialogs } = await start($, on, { isShown: false, reply: ['The close (Recommended)', 'The tests'] })
  const shown = await $.tool.call({ ...ISSUE, question: MULTI })
  expect(dialogs[0]?.multiSelect).toBe(true)
  expect(shown.result).toMatch(/answered on #480: The close \(Recommended\), The tests\./)
})

test('a card with no handle, or with one too long for the chip, is chipped Decision', async ($, on) => {
  const { dialogs } = await start($, on, { isShown: false })
  await $.tool.call(CALL)
  await $.tool.call({ ...CALL, ref: 'the pre-seed deck' })
  expect(dialogs.map((one) => one.header)).toEqual(['Decision', 'Decision'])
})

test('a dismissed dialog is still a result, which tells the model to wait, and a card with no question opens none', async ($, on) => {
  const { dialogs } = await start($, on, { isShown: false, reply: 'dismissed' })
  const shown = await $.tool.call({ ...ISSUE, question: QUESTION })
  expect(shown.deny).toBeUndefined()
  expect(shown.result).toMatch(/closed the question on #480 without an answer/)
  expect((await $.tool.call(ISSUE)).result).toMatch(/It carries no question/)
  expect(dialogs).toEqual([])
})

const FINE = { heading: 'Use case', lines: [{ emoji: '🗂️', text: 'fine' }] }
/** Cards that are refused, each with what the model is told. The handle and the labels come back as the user's answer, so neither is mended. */
const REFUSED: { name: string; change: object; says: RegExp }[] = [
  { name: 'a section with no lines', change: { sections: [FINE, { heading: 'Impact', lines: [] }] }, says: /section 2 needs a heading and a list of lines/ },
  { name: 'a line that is a bare string', change: { sections: [{ heading: 'Use case', lines: ['bare'] }] }, says: /line 1 of section 1 needs \{ emoji, text \}/ },
  { name: 'a sentence for an emoji', change: { sections: [{ heading: 'Use case', lines: [{ emoji: 'not an emoji', text: 'fine' }] }] }, says: /with one emoji/ },
  { name: 'a line that is too long', change: { sections: [{ heading: 'Use case', lines: [{ emoji: '📌', text: 'x'.repeat(501) }] }] }, says: /line 1 of section 1 has 501 characters, and at most 500/ },
  { name: 'too many sections', change: { sections: Array.from({ length: 13 }, () => FINE) }, says: /13 sections, and at most 12/ },
  { name: 'too many lines', change: { sections: [{ heading: 'Use case', lines: Array.from({ length: 21 }, () => FINE.lines[0]) }] }, says: /21 lines, and at most 20/ },
  { name: 'a title with nothing to see', change: { title: '\u200b\n' }, says: /title is a text, and not empty/ },
  { name: 'two recommended answers', change: { question: { ask: 'Which?', options: [{ label: 'A', recommended: true }, { label: 'B', recommended: true }] } }, says: /at most one answer is recommended/ },
  { name: 'five answers', change: { question: { ask: 'Which?', options: ['A', 'B', 'C', 'D', 'E'].map((label) => ({ label })) } }, says: /2 to 4 answers/ },
  { name: 'two answers of one label', change: { question: { ask: 'Which?', options: [{ label: 'A' }, { label: 'A' }] } }, says: /same label/ },
  { name: 'a label of two lines', change: { question: { ask: 'Which?', options: [{ label: 'Close it\nand more' }, { label: 'B' }] } }, says: /answer 1 needs a label of one line/ },
  { name: 'a handle that is too long', change: { ref: 'x'.repeat(41) }, says: /ref is one line of up to 40 characters/ },
  { name: 'a handle with a hidden character', change: { ref: '#372\u200b' }, says: /ref is one line/ },
]

for (const { name, change, says } of REFUSED) {
  test(`a card is refused, in words that name what is wrong: ${name}`, async ($, on) => {
    const { dialogs } = await start($, on, { isShown: false })
    expect((await $.tool.call({ ...ISSUE, ...change } as never)).deny).toMatch(says)
    expect(dialogs).toEqual([])
  })
}
