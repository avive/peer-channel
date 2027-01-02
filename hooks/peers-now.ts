import { isRecord, parsed } from './channel'
import type { Peer } from './channel'
import type { PeerRow } from '../types'

/**
 * What the sessions on the channel are doing now, worked out from the files each one's own app
 * writes on this machine: Claude Code's record and transcript of a session, Codex's log and agy's
 * transcript. Nothing here runs or reads anything. None of the four is a documented format, so a
 * line or a record of another shape is passed over, and a session of which nothing is known is
 * still shown, as idle and with no request.
 */

/** What Claude Code keeps about one of its running sessions, in `sessions/<process id>.json` under its own folder. */
export interface ClaudeRecord {
  pid?: number
  sessionId?: string
  cwd?: string
  name?: string
  /** `busy`, `waiting` for the user, `shell` when its turn is over and a command still runs, or `idle`. */
  status?: string
  statusUpdatedAt?: number
  waitingFor?: string
}

/** The last thing a session was asked, by its user or by a peer, as its log tells it. */
export interface Asked {
  text: string
  /** When it was asked, or, of a Codex session, when its turn started or ended. */
  at: number
  /** Whether the turn it started still runs. Only a Codex log says so. */
  isOpen: boolean
}

/** What was read of a session's log, with the time the log was last written. */
export interface LogRead {
  asked: Asked | undefined
  writtenAt: number
}

/** Works out what a session was asked last from the lines its log gained since `before` was worked out. */
export type LogReader = (lines: string, before: Asked | undefined) => Asked | undefined

const A_REQUEST_CHARS = 200
const A_NAME_CHARS = 28
/** A Codex turn whose log has not grown for this long ended with no word of it, as when Codex was killed. */
const A_TURN_IS_QUIET_FOR_MS = 30 * 60_000
/** An agy turn that has not called the model for this long was cancelled, which agy tells no plugin. A tool call can take minutes. */
const AN_AGY_CALL_TAKES_MS = 15 * 60_000

/** The opening tag of the frame a peer's message is read in: this channel's own, or Claude Code's for a message of another of its sessions. */
const A_PEERS_FRAME = /<(?:peer-message|cross-session-message) [^>]*>\s*/
/** A text that is a peer's message, with at most a line of words before its frame, and not one that quotes a frame somewhere. */
const IS_A_PEERS_MESSAGE = /^[^<]*<(?:peer-message|cross-session-message) /
/** What Codex puts before a session's first request, as messages of the user's: its project instructions and tagged blocks. */
const CODEXS_OWN_WORDS = /^\s*(?:# AGENTS\.md instructions|<[a-z_]+>)/

/** Text from a log or a record as one printable line, so none of it can move the cursor or color the terminal. */
export const oneLine = (text: string): string =>
  text
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** The first line of a request, without the frame it was delivered in. */
function requestIn(text: string): string {
  const command = /<command-name>([^<]*)<\/command-name>(?:\s*<command-args>([^<]*)<\/command-args>)?/.exec(text)
  if (command !== null) return oneLine(`${command[1] ?? ''} ${command[2] ?? ''}`).slice(0, A_REQUEST_CHARS)
  const frame = A_PEERS_FRAME.exec(text)
  const body = frame !== null ? text.slice(frame.index + frame[0].length) : text.replace(/^\s*<USER_REQUEST>/, '')
  return oneLine(body.trimStart().split('\n')[0] ?? '').slice(0, A_REQUEST_CHARS)
}

/** The text of a message's content: a string, or the first of its parts when that is a text. */
function textOf(content: unknown): string {
  const first: unknown = Array.isArray(content) ? content[0] : content
  if (typeof first === 'string') return first
  return isRecord(first) && typeof first.text === 'string' ? first.text : ''
}

/** Calls `use` with each line that holds one of `marks` and is a record with a time. */
function eachEntry(lines: string, marks: RegExp, use: (entry: Record<string, unknown>, at: number) => void): void {
  for (const line of lines.split('\n')) {
    if (!marks.test(line)) continue
    const entry = parsed(line)
    if (!isRecord(entry)) continue
    const at = Date.parse(String(entry.timestamp ?? entry.created_at))
    if (!Number.isNaN(at)) use(entry, at)
  }
}

/**
 * The message a row of a Claude Code transcript holds, and where it came from. One that starts a
 * turn is a row of its own. One that arrives while a turn runs is an attachment: a queued command
 * when the user typed it or another Claude Code session sent it, a plugin's note when this channel
 * delivered it.
 */
function messageIn(row: Record<string, unknown>): { content: unknown; origin?: unknown } | undefined {
  if (row.type === 'user' && isRecord(row.message)) return { content: row.message.content, origin: row.origin }
  if (row.type !== 'attachment' || !isRecord(row.attachment)) return undefined
  const { type, prompt, content, origin } = row.attachment
  if (type === 'queued_command') return { content: prompt, origin }
  return type === 'plugin_note' ? { content } : undefined
}

/** Reads a Claude Code transcript: what its user typed, and what a peer sent, on either channel. */
export const readClaudesLog: LogReader = (lines, before) => {
  let asked = before
  eachEntry(lines, /"type":"(?:user|queued_command|plugin_note)"/, (entry, at) => {
    const message = entry.isSidechain === true ? undefined : messageIn(entry)
    if (message === undefined) return
    const text = textOf(message.content)
    const isTyped = isRecord(message.origin) && message.origin.kind === 'human'
    if (!isTyped && !IS_A_PEERS_MESSAGE.test(text)) return
    const request = requestIn(text)
    if (request !== '') asked = { text: request, at, isOpen: false }
  })
  return asked
}

/** Reads an agy transcript: what its user typed, and the messages the channel handed it. */
export const readAgysLog: LogReader = (lines, before) => {
  let asked = before
  eachEntry(lines, /"USER_INPUT"|<peer-message /, (entry, at) => {
    const text = typeof entry.content === 'string' ? entry.content : ''
    if (entry.type !== 'USER_INPUT' && !(entry.type === 'SYSTEM_MESSAGE' && A_PEERS_FRAME.test(text))) return
    const request = requestIn(text)
    if (request !== '') asked = { text: request, at, isOpen: false }
  })
  return asked
}

/** Reads a Codex log: its turns, and the request each one works on. */
export const readCodexsLog: LogReader = (lines, before) => {
  let asked = before
  eachEntry(lines, /"task_started"|"task_complete"|"turn_aborted"|"role":"user"/, ({ payload }, at) => {
    if (!isRecord(payload)) return
    if (payload.type === 'task_started') asked = { text: asked?.text ?? '', at, isOpen: true }
    else if (payload.type === 'task_complete' || payload.type === 'turn_aborted') asked = { text: asked?.text ?? '', at, isOpen: false }
    else if (payload.type === 'message' && payload.role === 'user') {
      const text = textOf(payload.content)
      const request = CODEXS_OWN_WORDS.test(text) ? '' : requestIn(text)
      if (request !== '') asked = { text: request, at: asked?.at ?? at, isOpen: asked?.isOpen ?? false }
    }
  })
  return asked
}

/**
 * The record Claude Code keeps of a peer. Its process finds it: two sessions can have one name, and
 * a /clear gives a session another id there while the channel keeps the first one. Where the
 * channel names no process, as for a session whose watcher is of an older version, the id or the
 * name finds it.
 */
export const recordOf = (peer: Pick<Peer, 'id' | 'name' | 'appPid'>, records: readonly ClaudeRecord[]): ClaudeRecord | undefined =>
  records.find((record) => peer.appPid !== undefined && record.pid === peer.appPid) ?? records.find((record) => record.sessionId === peer.id) ?? records.find((record) => record.name === peer.name)

/** A name as a row shows it. Claude Code may name a session with a whole sentence, which would push its state off the row. */
export const shortName = (name: string): string => ([...name].length > A_NAME_CHARS ? `${[...name].slice(0, A_NAME_CHARS - 1).join('').trimEnd()}…` : name)

type Doing = Pick<PeerRow, 'state' | 'since' | 'waitsFor'>

/** What a Claude Code session is doing, as Claude Code's own record of it says. */
function claudesDoing(record: ClaudeRecord | undefined): Doing {
  const since = record?.statusUpdatedAt ?? 0
  if (record?.status === 'busy') return { state: 'working', since, waitsFor: '' }
  if (record?.status === 'shell') return { state: 'runs a command', since, waitsFor: '' }
  if (record?.status !== 'waiting') return { state: 'idle', since, waitsFor: '' }
  const what = oneLine(record.waitingFor ?? '')
  return { state: 'waits for you', since, waitsFor: what === 'input needed' ? '' : what }
}

/** What a peer is doing and since when, from what its own app says about it. */
function doingOf(peer: Peer, record: ClaudeRecord | undefined, log: LogRead | undefined, now: number): Doing {
  if (peer.kind === 'claude') return claudesDoing(record)
  const quietSince = log?.writtenAt ?? 0
  if (peer.kind === 'agy') {
    const isInATurn = now - (peer.modelCalledAt ?? 0) < AN_AGY_CALL_TAKES_MS
    return { state: isInATurn ? 'working' : 'idle', since: isInATurn ? (log?.asked?.at ?? 0) : quietSince, waitsFor: '' }
  }
  const isWorking = log?.asked?.isOpen === true && now - quietSince < A_TURN_IS_QUIET_FOR_MS
  return { state: isWorking ? 'working' : 'idle', since: log?.asked?.at ?? 0, waitsFor: '' }
}

/** Who waits for the user comes first, then who works, then who is idle. */
const RANK: Record<PeerRow['state'], number> = { 'waits for you': 0, working: 1, 'runs a command': 1, idle: 2 }

const inTheirOrder = (rows: readonly PeerRow[]): PeerRow[] => [...rows].sort((a, b) => RANK[a.state] - RANK[b.state] || a.name.localeCompare(b.name))

/** The rows with every session that has a card on the board shown as waiting for the user. Claude Code calls such a session busy. `since` holds the time of each one's oldest card, by the session's own id. */
export const withTheirCards = (rows: readonly PeerRow[], since: ReadonlyMap<string, number>): PeerRow[] =>
  inTheirOrder(
    rows.map((row) => {
      const askedAt = since.get(row.sessionId)
      return askedAt === undefined ? row : { ...row, state: 'waits for you', waitsFor: '', hasCard: true, since: askedAt }
    }),
  )

/** One row for each session on the channel. `logs` holds what was read of each session's log, by the session's id on the channel. */
export function rowsOf(peers: readonly Peer[], records: readonly ClaudeRecord[], logs: ReadonlyMap<string, LogRead>, ownId: string | undefined, now: number): PeerRow[] {
  return inTheirOrder(
    peers.map((peer): PeerRow => {
      const log = logs.get(peer.id)
      const record = peer.kind === 'claude' ? recordOf(peer, records) : undefined
      const sessionId = record?.sessionId ?? peer.id
      const isShared = peers.some((other) => other.id !== peer.id && other.name === peer.name)
      return {
        id: peer.id,
        sessionId,
        kind: peer.kind,
        // The start of the id tells two sessions of one name apart, on their rows and on their cards.
        name: isShared ? `${oneLine(peer.name)} (${peer.kind}-${sessionId.slice(0, 4)})` : oneLine(peer.name),
        folder: oneLine(peer.cwd.split('/').filter((part) => part !== '').at(-1) ?? ''),
        isThisSession: peer.id === ownId,
        ...doingOf(peer, record, log, now),
        hasCard: false,
        asked: log?.asked?.text ?? '',
      }
    }),
  )
}

/** How long ago `since` was, in the largest whole unit, or nothing when it is not known. */
export function ago(since: number, now: number): string {
  if (since <= 0) return ''
  const minutes = Math.max(0, Math.floor((now - since) / 60_000))
  if (minutes < 60) return `${minutes}m`
  return minutes < 24 * 60 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / (24 * 60))}d`
}

/** The time a version 7 id was made, which its first 48 bits hold. Codex gives its sessions such ids. */
export const madeAt = (id: string): number => parseInt(id.replaceAll('-', '').slice(0, 12), 16)

/** A Codex tab starts at most this long before or after its session is made. */
const STARTS_WITHIN_MS = 60_000

/** The time since a process started, which `ps` prints as `[[days-]hours:]minutes:seconds`. */
function elapsedMs(text: string): number {
  const [clock = '', days = '0'] = text.split('-').reverse()
  return (Number(days) * 86_400 + clock.split(':').reduce((sum, part) => sum * 60 + Number(part), 0)) * 1000
}

/** The columns of `ps` that `terminalOf` reads. */
export const PS_FOR_TERMINALS = ['ps', '-axo', 'pid=,tty=,etime=,command='] as const

/**
 * The terminal a session's tab runs in, such as `ttys004`, from what `ps` printed. `pid` is the
 * session's own process where one is known. Every Codex session runs in one shared server, so its
 * tab is found by the session's id in the tab's command line, as after a resume, or else as the
 * tab that started when the session was made.
 */
export function terminalOf(peer: Pick<Peer, 'id' | 'kind'>, pid: number | undefined, ps: string, now: number): string | undefined {
  const processes = ps.split('\n').flatMap((line) => {
    const [, id, tty, elapsed, command] = /^\s*(\d+)\s+(tty\S+)\s+([\d:-]+)\s+(.*)$/.exec(line) ?? []
    return id !== undefined && tty !== undefined && elapsed !== undefined && command !== undefined ? [{ pid: Number(id), tty, startedAt: now - elapsedMs(elapsed), command }] : []
  })
  if (peer.kind !== 'codex') return processes.find((process) => process.pid === pid)?.tty
  const tabs = processes.filter((process) => /^(\S*\/)?codex( |$)/.test(process.command))
  const off = (tab: { startedAt: number }): number => Math.abs(tab.startedAt - madeAt(peer.id))
  const nearest = tabs.filter((tab) => off(tab) <= STARTS_WITHIN_MS).sort((a, b) => off(a) - off(b))[0]
  return (tabs.find((tab) => tab.command.includes(peer.id)) ?? nearest)?.tty
}
