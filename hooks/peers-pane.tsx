import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, Timer } from 'claude-code'

import type { PeerRow, PeersNow } from '../types'
import { answersRows, factsRows } from './card-rows'
import { cardsNow, drawTheCards, lookAtTheCards } from './cards'
import { channelsFolder, claudesFolder, codexsFolder, everyoneOnTheChannel, isRecord, parsed } from './channel'
import type { Peer } from './channel'
import { PS_FOR_TERMINALS, ago, madeAt, readAgysLog, readClaudesLog, readCodexsLog, recordOf, rowsOf, shortName, terminalOf, withTheirCards } from './peers-now'
import type { Asked, ClaudeRecord, LogRead, LogReader } from './peers-now'

/**
 * The peer board, the pane that /peers-pane opens: every session on the peer channel beside the
 * chat, with what each one is doing and what it was asked last, and under them the cards that wait
 * for the user. Of the sessions it only reads: who is on the channel comes from the channel's
 * program, and the rest from the files each session's own app keeps on this machine. The cards are
 * drawn and answered in `cards.tsx`, and placed here.
 */

/** The pane's id, and the command that opens it. Claude Code has a `/peers` of its own. */
const PEERS_PANE = 'peers-pane'
const REFRESH_MS = 5_000
/** How often the cards are looked at while the board is on show. */
const CARDS_LOOK_MS = 1_000
/** The least rows in which a card can be read and answered. On a board with fewer it opens in its own session's tab. */
const CARD_ROWS = 30
/** The least rows that the part that scrolls is given. */
const SCROLL_ROWS = 8
/** How much of a log's end is read at the first look. One Codex turn can write over 2 MB, and its start has to be in what is read. */
const A_LOGS_END_BYTES = 4_000_000

const COLORS = { working: 'claude', 'runs a command': 'claude', 'waits for you': 'error', idle: 'success' } as const

const peersNow = atom({ plugin: 'peer-channel', key: 'peersNow' } as const, { rows: [], failure: '' } as PeersNow, { shape: 'peers-2' })

/** The rows of the pane's body at its last drawing, and the card that was open at the last look. */
let bodyRows = 0
let cardUp: string | undefined

/** How far each log was read, by its path, and what it said last. */
const logs = new Map<string, { readTo: number; asked: Asked | undefined }>()
/** Where each Codex session's log is, by the session's id. */
const codexLogs = new Map<string, string>()

/** Codex keeps a session's log in the folder of the day the session was made, in the machine's own time zone. */
async function codexsLogOf($: EngineInterface, id: string): Promise<string | undefined> {
  const known = codexLogs.get(id)
  const codex = await codexsFolder($)
  if (known !== undefined || codex === undefined) return known
  for (const days of [0, 1, -1]) {
    const made = new Date(madeAt(id) + days * 86_400_000)
    if (Number.isNaN(made.getTime())) return undefined
    const folder = `${codex}/sessions/${made.toISOString().slice(0, 10).replaceAll('-', '/')}`
    const file = (await $.fs.list(folder).catch(() => [])).find((entry) => entry.name.endsWith(`${id}.jsonl`))
    if (file === undefined) continue
    codexLogs.set(id, `${folder}/${file.name}`)
    return `${folder}/${file.name}`
  }
  return undefined
}

/** Where a session's own app keeps its log, and how that log is read. */
async function logOf($: EngineInterface, peer: Peer, records: readonly ClaudeRecord[]): Promise<{ path: string; reader: LogReader } | undefined> {
  if (peer.kind === 'codex') {
    const path = await codexsLogOf($, peer.id)
    return path === undefined ? undefined : { path, reader: readCodexsLog }
  }
  if (peer.kind === 'agy') return { path: `${(await $.env.get('HOME')) ?? ''}/.gemini/antigravity-cli/brain/${peer.id}/.system_generated/logs/transcript.jsonl`, reader: readAgysLog }
  const record = recordOf(peer, records)
  const claude = await claudesFolder($)
  if (claude === undefined || record?.sessionId === undefined) return undefined
  // Claude Code names a project's folder after its path, with every other character a dash.
  return { path: `${claude}/projects/${(record.cwd ?? peer.cwd).replace(/[^A-Za-z0-9]/g, '-')}/${record.sessionId}.jsonl`, reader: readClaudesLog }
}

/** Reads what a log gained since the last look, since a log can be over 100 MB, and answers what it says now. Nothing for a log that is not there. */
async function readOn($: EngineInterface, path: string, reader: LogReader): Promise<LogRead | undefined> {
  const file = await $.fs.stat(path).catch(() => undefined)
  if (file === undefined) return undefined
  const log = logs.get(path) ?? { readTo: 0, asked: undefined }
  if (file.size > log.readTo) {
    const from = Math.max(log.readTo, file.size - A_LOGS_END_BYTES)
    const text = await $.fs.read(path, { offset: from, length: file.size - from })
    const whole = text.lastIndexOf('\n') + 1 // the last line may still be being written, and is read again
    // Counted from the end: a read that starts inside a character has more bytes in it than the file.
    const unread = new TextEncoder().encode(text.slice(whole)).length
    logs.set(path, { readTo: file.size - unread, asked: reader(text.slice(0, whole), log.asked) })
  }
  return { asked: logs.get(path)?.asked, writtenAt: file.mtimeMs }
}

/** The records Claude Code keeps of its running sessions. */
async function claudesRecords($: EngineInterface): Promise<ClaudeRecord[]> {
  const folder = `${(await claudesFolder($)) ?? ''}/sessions`
  const files = (await $.fs.list(folder).catch(() => [])).filter((file) => /^\d+\.json$/.test(file.name))
  const records = await Promise.all(files.map(async (file) => parsed(await $.fs.read(`${folder}/${file.name}`).catch(() => ''))))
  return records.filter(isRecord)
}

async function look($: EngineInterface, ownId: string | undefined): Promise<PeersNow> {
  const peers = await everyoneOnTheChannel($)
  if (peers === undefined) return { rows: [], failure: "The peer channel's program could not be asked who is on the channel." }
  const records = await claudesRecords($)
  const read = new Map<string, LogRead>()
  for (const peer of peers) {
    const log = await logOf($, peer, records)
    const found = log === undefined ? undefined : await readOn($, log.path, log.reader).catch(() => undefined)
    if (found !== undefined) read.set(peer.id, found)
  }
  return { rows: rowsOf(peers, records, read, ownId, await $.clock.now()), failure: '' }
}

let isLooking = false

/** Looks at the channel and draws the pane again. A look that is still running is not joined by a second, which would read the same lines twice. */
async function refresh($: EngineInterface, ownId: string | undefined): Promise<void> {
  if (isLooking) return
  isLooking = true
  try {
    const now = await look($, ownId)
    await update($, peersNow, () => now)
  } finally {
    isLooking = false
  }
}

let looksAgain: Timer | undefined
let looksAtTheCards: Timer | undefined
let isLookingAtTheCards = false

/** Takes the cards while the board is on show, high enough to read one, and shows each new one from its top. */
async function keepTheCards($: EngineInterface): Promise<void> {
  const isOnShow = (await $.ui.panes()).some((pane) => pane.id === PEERS_PANE && pane.isPlaced && pane.isShown)
  if (!isOnShow || bodyRows < CARD_ROWS) return
  await lookAtTheCards($)
  const { up } = await cardsNow($)
  if (up !== undefined && up.id !== cardUp) await $.ui.scroll({ in: PEERS_PANE, to: 'start' })
  cardUp = up?.id
}

/** Keeps the pane current while it is open, and registers the command that opens it. */
export async function offerThePeersPane($: EngineInterface, ownId: string, hasCards: boolean): Promise<void> {
  looksAgain?.cancel() // a session's start can be heard twice in one copy of the mod
  looksAtTheCards?.cancel()
  if (hasCards) {
    looksAtTheCards = $.clock.every(CARDS_LOOK_MS, async () => {
      if (isLookingAtTheCards) return
      isLookingAtTheCards = true
      try {
        await keepTheCards($)
      } finally {
        isLookingAtTheCards = false
      }
    })
  }
  looksAgain = $.clock.every(REFRESH_MS, async () => {
    const isOpen = (await $.ui.panes()).some((pane) => pane.id === PEERS_PANE)
    if (isOpen) await refresh($, ownId)
  })
  await $.command.register({
    name: 'peers-pane',
    description: `Opens the peer board beside the chat: every session on the peer channel, what each one is doing and what it was asked last${hasCards ? ', with the cards that wait for your answer' : ''}.`,
  })
}

/** Selects the iTerm2 tab whose terminal is the first argument. */
const SELECT_THE_TAB = `on run argv
  tell application "iTerm2"
    repeat with w in windows
      repeat with t in tabs of w
        repeat with s in sessions of t
          if tty of s is (item 1 of argv) then
            tell s to select
            tell t to select
            tell w to select
            activate
            return "found"
          end if
        end repeat
      end repeat
    end repeat
  end tell
  return "missing"
end run`

/** The process a session's tab runs, where its app or the channel keeps it. */
async function processOf($: EngineInterface, row: PeerRow): Promise<number | undefined> {
  if (row.kind === 'codex') return undefined
  if (row.kind === 'claude') return recordOf(row, await claudesRecords($))?.pid
  const home = parsed(await $.fs.read(`${(await channelsFolder($)) ?? ''}/homes/${row.id}.json`).catch(() => ''))
  return isRecord(home) && typeof home.pid === 'number' ? home.pid : undefined
}

/** Brings the tab a session runs in to the front. */
async function goTo($: EngineInterface, row: PeerRow): Promise<void> {
  const pid = await processOf($, row)
  const ps = await $.process.run(PS_FOR_TERMINALS)
  const tty = terminalOf(row, pid, ps.stdout, await $.clock.now())
  const selected = tty === undefined ? undefined : await $.process.run(['osascript', '-e', SELECT_THE_TAB, `/dev/${tty}`], { timeoutMs: 5_000 }).catch(() => undefined)
  if (selected?.stdout.trim() !== 'found') $.ui.toast(`No iTerm2 tab was found for ${row.name}.`)
}

/** Adds the hooks of /peers-pane and its pane. `ownId` answers this session's id on the channel, once it has one, and `hasCards` whether decision cards are on. */
export function addThePeersPane(on: On, ownId: () => string | undefined, hasCards: boolean): void {
  on('command.run', { command: PEERS_PANE }, async ($, e) => {
    await refresh($, ownId())
    // Above the prompt a pane gets a third of the window, too little for a card, unless it asks for more.
    const { isPlaced } = await $.ui.open({ id: PEERS_PANE, title: 'Peers', ...(hasCards ? { rows: CARD_ROWS } : {}) })
    if (!isPlaced) return { text: 'The peer board is ready. Make the window wider to see it.' }
    return { text: `The peer board is open.${e.presentation?.isFullscreen === false ? ' /tui fullscreen puts it beside the chat.' : ''}` }
  })

  on('ui.render', { component: 'Pane', requestId: PEERS_PANE }, async ($, e) => {
    const elements = $.ui.resolve(e)
    const { Box, Button, Text } = elements
    const { rows: everyRow, failure } = await read($, peersNow)
    const { all, up } = hasCards ? await cardsNow($) : { all: [], up: undefined }
    // The cards come oldest first, and a session may have several.
    const askedSince = new Map(all.filter((one) => one.answer === null).reverse().map((one) => [one.from.id, one.askedAt]))
    const rows = withTheirCards(everyRow, askedSince)
    bodyRows = e.props.scroll.bodyRows
    const now = await $.clock.now()
    // Only iTerm2 is asked for a tab: naming it to macOS on a machine without it opens a dialog.
    const canGoTo = e.surface === 'terminal' && (await $.env.get('TERM_PROGRAM')) === 'iTerm.app'
    const waiting = rows.filter((row) => row.state === 'waits for you').length
    const working = rows.filter((row) => row.state === 'working' || row.state === 'runs a command').length

    const top = (
      <Box flexDirection="column">
        {failure === '' && (
          <Box flexDirection="row" gap={2}>
            <Text bold>
              {rows.length} on the channel, {working} working
            </Text>
            {waiting > 0 && (
              <Text bold color="error">
                {waiting} waiting for you
              </Text>
            )}
          </Box>
        )}
        {failure !== '' && <Text color="error">{failure}</Text>}
        {hasCards && bodyRows < CARD_ROWS && (
          <Text dimColor wrap="wrap">
            Cards need {CARD_ROWS} rows here, and there are {bodyRows}. Make the window taller, or type /tui fullscreen. Until then a Claude Code session asks in its own tab, and a card of agy or Codex waits.
          </Text>
        )}
      </Box>
    )
    const sessions = (
      <Box flexDirection="column" gap={1}>
        {failure === '' && rows.length === 0 && <Text dimColor>No session is on the peer channel.</Text>}
        {rows.map((row) => {
          const details = [row.isThisSession ? 'this session' : '', row.hasCard ? 'has a card for you' : row.waitsFor === '' ? row.state : `${row.state}: ${row.waitsFor}`, row.folder, ago(row.since, now)]
          const drawn = (
            <Box flexDirection="column">
              <Box flexDirection="row" gap={1}>
                <Text color={COLORS[row.state]}>●</Text>
                <Text bold>{shortName(row.name)}</Text>
                <Text dimColor={row.state !== 'waits for you'} color={row.state === 'waits for you' ? 'error' : undefined} wrap="truncate-end">
                  {details.filter((detail) => detail !== '').join(' · ')}
                </Text>
              </Box>
              {row.asked !== '' && <Text wrap="truncate-end"> {row.asked}</Text>}
            </Box>
          )
          return canGoTo ? (
            <Button key={row.id} plain onPress={() => goTo($, row)}>
              {drawn}
            </Button>
          ) : (
            <Box key={row.id}>{drawn}</Box>
          )
        })}
      </Box>
    )
    if (all.length === 0) {
      return (
        <Box flexDirection="column" gap={1}>
          {top}
          {sessions}
        </Box>
      )
    }

    const { list, facts, answers } = await drawTheCards($, elements, e.props.isFocused, ownId())
    // The line at the top and the empty one under it are not the cards' to use.
    const room = bodyRows - 2 - answersRows(all, up, e.props.bodyColumns) - SCROLL_ROWS
    const isTall = up !== undefined && factsRows(up.card, e.props.bodyColumns) > room
    // The engine keeps the keyboard's ring at a place among the pane's buttons. The answers are
    // therefore the first buttons of the tree, drawn at the bottom: a session or a card more above
    // them doesn't move the ring to another answer.
    return isTall ? (
      // The facts scroll, with the sessions after them, so that the answers stay in view. With no
      // room for that either, the whole pane scrolls.
      <Box flexDirection="column-reverse">
        {answers}
        <Box flexDirection="column" gap={1} {...(room >= 0 ? { overflowY: 'scroll' as const } : {})}>
          {facts}
          {sessions}
        </Box>
        {list}
        <Box marginBottom={1}>{top}</Box>
      </Box>
    ) : (
      <Box flexDirection="column-reverse">
        {answers}
        {facts}
        <Box flexDirection="column" marginTop={1}>
          {list}
        </Box>
        <Box flexDirection="column" overflowY="scroll">
          {sessions}
        </Box>
        <Box marginBottom={1}>{top}</Box>
      </Box>
    )
  })
}
