import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import type { Peer } from './channel'
import { ago, readAgysLog, readClaudesLog, readCodexsLog, rowsOf, shortName, terminalOf, withTheirCards } from './peers-now'
import type { Asked } from './peers-now'

const NOW = Date.parse('2026-12-25T10:00:00Z')
const minutesAgo = (minutes: number): number => NOW - minutes * 60_000
const AT = '2026-12-25T09:30:00.000Z'
const lines = (...entries: unknown[]): string => `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`

const HOME = '/home/someone'
/** A Codex session's id holds the time the session was made. */
const codexId = (at: number): string => at.toString(16).padStart(12, '0').replace(/^(.{8})(.{4})$/, '$1-$2-7000-8000-000000008010')
const CODEX_ID = codexId(minutesAgo(60))
const CODEX_LOG = `${HOME}/.codex/sessions/2026/12/25/rollout-2026-12-25T09-00-00-${CODEX_ID}.jsonl`

/** A session as the channel's program lists it. An agy conversation inside a turn waits for messages all the same: only its last model call tells the turn. */
const peer = (id: string, kind: Peer['kind'], name: string, more: Partial<Peer> = {}): Peer => ({ id, kind, name, cwd: '/work/site', state: 'waiting', ...more })
const asked = (text: string, at: number, isOpen = false): Asked => ({ text, at, isOpen })

test("each session is shown with the state its own app reports, those that wait for the user first", () => {
  const rows = rowsOf(
    [
      peer('c1', 'claude', 'api-7c'),
      peer('c2', 'claude', 'api-8d'),
      peer('first-id', 'claude', 'api-9e'),
      peer('c4', 'claude', 'api-1a'),
      peer('a1', 'agy', 'agy-0f8e', { modelCalledAt: minutesAgo(6) }),
      peer('a2', 'agy', 'agy-1111', { modelCalledAt: minutesAgo(16) }),
      peer('x1', 'codex', 'codex-8010'),
      peer('x2', 'codex', 'codex-8020'),
    ],
    [
      { sessionId: 'c1', name: 'api-7c', status: 'busy', statusUpdatedAt: minutesAgo(3) },
      { sessionId: 'c2', name: 'api-8d', status: 'waiting', statusUpdatedAt: minutesAgo(4), waitingFor: 'input needed' },
      { sessionId: 'id-after-a-clear', name: 'api-9e', status: 'shell', statusUpdatedAt: minutesAgo(5) },
    ],
    new Map([
      ['c1', { asked: asked('Fix the login page', minutesAgo(9)), writtenAt: minutesAgo(1) }],
      ['a1', { asked: asked('Write the tests', minutesAgo(2)), writtenAt: minutesAgo(1) }],
      ['a2', { asked: asked('Read the spec', minutesAgo(20)), writtenAt: minutesAgo(10) }],
      ['x1', { asked: asked('Review the change', minutesAgo(1), true), writtenAt: minutesAgo(1) }],
      ['x2', { asked: asked('A turn that was killed', minutesAgo(90), true), writtenAt: minutesAgo(60) }],
    ]),
    'c1',
    NOW,
  )
  expect(rows.map((row) => [row.name, row.state, row.asked, ago(row.since, NOW)])).toEqual([
    ['api-8d', 'waits for you', '', '4m'],
    ['agy-0f8e', 'working', 'Write the tests', '2m'],
    ['api-7c', 'working', 'Fix the login page', '3m'],
    ['api-9e', 'runs a command', '', '5m'],
    ['codex-8010', 'working', 'Review the change', '1m'],
    ['agy-1111', 'idle', 'Read the spec', '10m'],
    ['api-1a', 'idle', '', ''],
    ['codex-8020', 'idle', 'A turn that was killed', '1h'],
  ])
  expect(rows.filter((row) => row.isThisSession).map((row) => row.name)).toEqual(['api-7c'])
  expect(rows.map((row) => row.folder)).toEqual(Array(8).fill('site'))
})

test('two Claude Code sessions with one name are told apart by their ids, and on the board by the start of them', () => {
  const records = [
    { sessionId: '1111aaaa', name: 'api-7c', status: 'idle' },
    { sessionId: '2222bbbb', name: 'api-7c', status: 'busy' },
  ]
  const rows = rowsOf([peer('1111aaaa', 'claude', 'api-7c'), peer('2222bbbb', 'claude', 'api-7c')], records, new Map(), undefined, NOW)
  expect(rows.map((row) => [row.name, row.state])).toEqual([
    ['api-7c (claude-2222)', 'working'],
    ['api-7c (claude-1111)', 'idle'],
  ])
})

test('after a /clear a Claude Code session is still found by its process, also when another one has its name', () => {
  const records = [
    { pid: 10, sessionId: '1111aaaa', name: 'api-7c', status: 'idle' },
    { pid: 20, sessionId: '3333cccc', name: 'api-7c', status: 'busy' },
  ]
  const peers = [peer('1111aaaa', 'claude', 'api-7c', { appPid: 10 }), peer('2222bbbb', 'claude', 'api-7c', { appPid: 20 })]
  const rows = rowsOf(peers, records, new Map(), undefined, NOW)
  expect(rows.map((row) => [row.id, row.name, row.state])).toEqual([
    ['2222bbbb', 'api-7c (claude-3333)', 'working'],
    ['1111aaaa', 'api-7c (claude-1111)', 'idle'],
  ])
  // Its cards name it by the id it has now.
  const withACard = withTheirCards(rows, new Map([['3333cccc', minutesAgo(2)]]))
  expect(withACard.map((row) => [row.id, row.state, row.hasCard, ago(row.since, NOW)])).toEqual([
    ['2222bbbb', 'waits for you', true, '2m'],
    ['1111aaaa', 'idle', false, ''],
  ])
})

test('a session with a card on the board comes first, whatever its app says of it', () => {
  const rows = rowsOf([peer('c1', 'claude', 'api-7c'), peer('a1', 'agy', 'agy-0f8e')], [{ sessionId: 'c1', name: 'api-7c', status: 'busy' }], new Map(), undefined, NOW)
  expect(rows.map((row) => row.name)).toEqual(['api-7c', 'agy-0f8e'])
  expect(withTheirCards(rows, new Map([['a1', minutesAgo(1)]])).map((row) => [row.name, row.state])).toEqual([
    ['agy-0f8e', 'waits for you'],
    ['api-7c', 'working'],
  ])
})

test("a Claude Code transcript gives what the user typed or a peer sent last, and no tool result or subagent's prompt", () => {
  const row = (content: unknown, more = {}): unknown => ({ type: 'user', timestamp: AT, message: { role: 'user', content }, ...more })
  const typed = { origin: { kind: 'human' } }
  const last = (...entries: unknown[]): string | undefined => readClaudesLog(lines(...entries), undefined)?.text
  expect(last(row('Fix the login page\nand its tests', typed))).toBe('Fix the login page')
  expect(last(row('<command-message>review</command-message>\n<command-name>/review</command-name>\n<command-args>the login page</command-args>', typed))).toBe('/review the login page')
  expect(last(row('The peer-channel plugin sent a message:\n<peer-message from="agy-0f8e" from-kind="agy" sent="s">\nThe tests pass.\n</peer-message>'))).toBe('The tests pass.')
  expect(last(row([{ type: 'text', text: 'Another Claude session sent a message:\n<cross-session-message from="uds:/x" from-name="api-8d">\nReview it, please\n</cross-session-message>' }]))).toBe('Review it, please')
  expect(
    last(
      row('Fix the login page', typed),
      row([{ type: 'tool_result', content: '<peer-message from="x">quoted</peer-message>' }]),
      row('Search the code', { ...typed, isSidechain: true }),
      row('<task-notification>done</task-notification>', { origin: { kind: 'task-notification' } }),
      row('<agent-message from="a1">\nIt read <peer-message from="x">quoted</peer-message>', { origin: { kind: 'peer' } }),
    ),
  ).toBe('Fix the login page')
})

test('a Claude Code transcript gives a request that arrived while a turn ran: typed, from another session, or from this channel', () => {
  const during = (attachment: unknown): unknown => ({ type: 'attachment', timestamp: AT, attachment })
  const last = (...entries: unknown[]): string | undefined => readClaudesLog(lines(...entries), undefined)?.text
  const typed = during({ type: 'queued_command', commandMode: 'prompt', origin: { kind: 'human' }, prompt: 'Add a test too' })
  expect(last(typed)).toBe('Add a test too')
  expect(last(during({ type: 'queued_command', origin: { kind: 'peer' }, prompt: '<cross-session-message from="uds:/x">\nReview it\n</cross-session-message>' }))).toBe('Review it')
  expect(last(during({ type: 'plugin_note', plugin: 'peer-channel', content: ['<peer-message from="agy-0f8e" from-kind="agy" sent="s">\nThe tests pass.\n</peer-message>'] }))).toBe('The tests pass.')
  expect(
    last(
      typed,
      during({ type: 'queued_command', origin: { kind: 'task-notification' }, prompt: '<task-notification>done</task-notification>' }),
      during({ type: 'plugin_note', plugin: 'another', content: ['A note'] }),
      during({ type: 'file', content: '<peer-message from="x">quoted</peer-message>' }),
    ),
  ).toBe('Add a test too')
})

test('an agy transcript gives what the user typed or a peer sent last', () => {
  const user = { type: 'USER_INPUT', created_at: AT, content: '<USER_REQUEST>\nBuild the page\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe time' }
  const message = { type: 'SYSTEM_MESSAGE', created_at: AT, content: 'Delivered:\n<peer-message from="api-7c" from-kind="claude" sent="s">\nReview the page\n</peer-message>' }
  const quoted = { type: 'GENERIC', created_at: AT, content: 'a file with <peer-message from="x">\nno request' }
  expect(readAgysLog(lines(user), undefined)?.text).toBe('Build the page')
  expect(readAgysLog(lines(user, message, quoted), undefined)?.text).toBe('Review the page')
})

test("a Codex log gives the open turn and its request, read in parts, and not Codex's own words before it", () => {
  const event = (type: string): unknown => ({ timestamp: AT, type: 'event_msg', payload: { type } })
  const user = (text: string): unknown => ({ timestamp: AT, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } })
  const at = Date.parse(AT)
  const open = readCodexsLog(`the end of a cut line\n${lines(event('task_started'), user('# AGENTS.md instructions for /work\n\nRules'), user('<environment_context>\nzsh'), user('Review the change'))}`, undefined)
  expect(open).toEqual({ text: 'Review the change', at, isOpen: true })
  expect(readCodexsLog('', open)).toEqual(open)
  expect(readCodexsLog(lines(event('task_complete')), open)).toEqual({ text: 'Review the change', at, isOpen: false })
})

test('a long name is cut on a row, so that the state after it stays in view', () => {
  expect(shortName('api-7c')).toBe('api-7c')
  expect(shortName('Session storage: SQLite or Postgres')).toBe('Session storage: SQLite or…')
})

test('no control character of a name or a request reaches the pane', () => {
  const log = readAgysLog(lines({ type: 'USER_INPUT', created_at: AT, content: '\u001b[31mred\u0007 \u202etext' }), undefined)
  const [row] = rowsOf([peer('a1', 'agy', 'agy-\u001b[2J')], [], new Map([['a1', { asked: log, writtenAt: NOW }]]), undefined, NOW)
  expect([row?.name, row?.asked]).toEqual(['agy- [2J', '[31mred text'])
})

const PS = [
  '   12 ttys001 02-02:00:30 claude',
  '   15 ttys003 02-02:00:00 agy',
  '   20 ??      02-02:00:00 codex app-server',
  '   21 ttys006    01:00:01 codex',
  '   22 ttys008       30:00 codex',
  `   23 ttys009       05:00 codex resume ${codexId(minutesAgo(900))}`,
].join('\n')

test('a session is found in the terminal its tab runs in', () => {
  expect(terminalOf({ id: 'c1', kind: 'claude' }, 12, PS, NOW)).toBe('ttys001')
  expect(terminalOf({ id: 'a1', kind: 'agy' }, 15, PS, NOW)).toBe('ttys003')
  expect(terminalOf({ id: 'c1', kind: 'claude' }, undefined, PS, NOW)).toBe(undefined)
  expect(terminalOf({ id: CODEX_ID, kind: 'codex' }, undefined, PS, NOW)).toBe('ttys006')
  expect(terminalOf({ id: codexId(minutesAgo(900)), kind: 'codex' }, undefined, PS, NOW)).toBe('ttys009')
  expect(terminalOf({ id: codexId(minutesAgo(300)), kind: 'codex' }, undefined, PS, NOW)).toBe(undefined)
})

const PANE = {
  plugin: 'peer-channel',
  component: 'Pane',
  requestId: 'peers-pane',
  props: { title: 'Peers', isFocused: false, bodyColumns: 44, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

/** A machine with one session of each harness on the channel, and what each one's app keeps of it. Records every file read and every program run. */
function machine(on: On, { terminal = 'iTerm.app', isOnTheChannel = true, programFails = false } = {}): { ran: (readonly string[])[]; reads: { path: string; offset: number | undefined }[]; toasts: string[]; files: Record<string, string>; opened: (number | undefined)[] } {
  const files: Record<string, string> = {
    [`${HOME}/.claude/sessions/12.json`]: JSON.stringify({ pid: 12, sessionId: 'c1', cwd: '/work/my site', name: 'api-7c', status: 'busy', statusUpdatedAt: minutesAgo(3) }),
    [`${HOME}/.claude/projects/-work-my-site/c1.jsonl`]: lines({ type: 'user', timestamp: AT, origin: { kind: 'human' }, message: { content: 'Fix the login page' } }),
    [`${HOME}/.gemini/antigravity-cli/brain/a1/.system_generated/logs/transcript.jsonl`]: lines({ type: 'USER_INPUT', created_at: AT, content: 'Build the page' }),
    [`${HOME}/.peer-channel/homes/a1.json`]: JSON.stringify({ pid: 15 }),
    [CODEX_LOG]: lines({ timestamp: AT, payload: { type: 'task_started' } }, { timestamp: AT, payload: { type: 'message', role: 'user', content: [{ text: 'Review the change' }] } }),
  }
  const ran: (readonly string[])[] = []
  const reads: { path: string; offset: number | undefined }[] = []
  const toasts: string[] = []
  /** The rows each opening of a pane asked for. */
  const opened: (number | undefined)[] = []
  on('clock.now', () => ({ value: NOW }))
  on('env.get', (_$, e) => ({ value: ({ HOME, TERM_PROGRAM: terminal } as Record<string, string>)[e.name] }))
  on('fs.stat', (_$, e) => {
    const text = files[e.path]
    if (text === undefined) throw new Error('no such file')
    return { value: { kind: 'file' as const, size: new TextEncoder().encode(text).length, mtimeMs: minutesAgo(1), isSymlink: false, version: 1 } } as never
  })
  on('fs.list', (_$, e) => ({ value: Object.keys(files).filter((path) => path.slice(0, path.lastIndexOf('/')) === e.path).map((path) => ({ name: path.slice(path.lastIndexOf('/') + 1), kind: 'file' as const, size: 1, mtimeMs: NOW })) }) as never)
  on('fs.read', (_$, e) => {
    const { offset, length } = e as { offset?: number; length?: number }
    reads.push({ path: e.path, offset })
    const bytes = new TextEncoder().encode(files[e.path] ?? '')
    return { value: new TextDecoder().decode(bytes.slice(offset ?? 0, (offset ?? 0) + (length ?? bytes.length))) }
  })
  on('ui.toast', (_$, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.open', (_$, e) => {
    opened.push(e.rows)
    return { value: { isPlaced: true as const } }
  })
  on('process.run', (_$, e) => {
    ran.push(e.argv)
    const peers = isOnTheChannel ? [peer('c1', 'claude', 'api-7c'), peer('a1', 'agy', 'agy-0f8e', { modelCalledAt: minutesAgo(0) }), peer(CODEX_ID, 'codex', 'codex-8010')] : []
    const stdout = e.argv[0] === 'ps' ? PS : e.argv[0] === 'osascript' ? 'found\n' : JSON.stringify(peers)
    return { value: { exitCode: programFails ? 127 : 0, stdout: programFails ? '' : stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  return { ran, reads, toasts, files, opened }
}

const openThePane = ($: Engine) => $.command.run({ command: 'peers-pane', args: '' } as never)

test('/peers-pane opens the pane, which draws every session with its state and what it was asked last, on every surface', async ($, on) => {
  machine(on)
  await openThePane($)
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    for (const text of [/3 on the channel, 3 working/, /api-7c/, /working · site · 3m/, /Fix the login page/, /agy-0f8e/, /Build the page/, /codex-8010/, /Review the change/]) {
      expect((await ui.find({ type: 'Text', text })) !== undefined).toBe(true)
    }
    await ui.unmount()
  }
})

test('the board asks for the rows a card needs, which a pane above the prompt does not get by itself', async ($, on) => {
  const { opened } = machine(on)
  await openThePane($)
  expect(opened).toEqual([30])
})

test('a second look reads only what a log gained, and a line still being written is read again when it is whole', async ($, on) => {
  const { reads, files } = machine(on)
  const log = `${HOME}/.claude/projects/-work-my-site/c1.jsonl`
  const first = files[log] ?? ''
  const next = lines({ type: 'user', timestamp: AT, origin: { kind: 'human' }, message: { content: 'Then the menü' } })
  const shows = async (text: RegExp): Promise<boolean> => {
    await openThePane($)
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    const found = await ui.find({ type: 'Text', text })
    await ui.unmount()
    return found !== undefined
  }
  expect(await shows(/Fix the login page/)).toBe(true)
  files[log] = first + next.slice(0, 40)
  expect(await shows(/Fix the login page/)).toBe(true)
  files[log] = first + next
  expect(await shows(/Then the menü/)).toBe(true)
  await openThePane($)
  const end = new TextEncoder().encode(first).length
  expect(reads.filter((read) => read.path === log).map((read) => read.offset)).toEqual([0, end, end])
})

test('a press on a session selects its iTerm2 tab', async ($, on) => {
  const { ran, toasts } = machine(on)
  await openThePane($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  for (const key of ['c1', 'a1', CODEX_ID]) await ui.press({ key })
  expect(ran.filter((argv) => argv[0] === 'osascript').map((argv) => argv.at(-1))).toEqual(['/dev/ttys001', '/dev/ttys003', '/dev/ttys006'])
  expect(toasts).toEqual([])
  await ui.unmount()
})

test('in another terminal than iTerm2 a session is not a button', async ($, on) => {
  machine(on, { terminal: 'Apple_Terminal' })
  await openThePane($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Button' })).toBe(undefined)
  expect((await ui.find({ type: 'Text', text: /api-7c/ })) !== undefined).toBe(true)
  await ui.unmount()
})

test('the pane says so when nobody is on the channel', async ($, on) => {
  machine(on, { isOnTheChannel: false })
  await openThePane($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /No session is on the peer channel/ })) !== undefined).toBe(true)
  await ui.unmount()
})

test("the pane says so when the channel's program cannot be asked, and counts nobody", async ($, on) => {
  machine(on, { programFails: true })
  await openThePane($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /could not be asked who is on the channel/ })) !== undefined).toBe(true)
  expect(await ui.find({ type: 'Text', text: /on the channel, / })).toBe(undefined)
  await ui.unmount()
})
