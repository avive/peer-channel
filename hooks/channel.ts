import type { EngineInterface } from 'claude-code'

/**
 * What every part of the mod uses to reach the channel's program and the folders of the three
 * harnesses. The channel's own rules are in `agy-plugin/peer.mts`.
 *
 * Whatever takes `$` here is a function declaration: the engine follows `$` past an import into
 * nothing else, and refuses the module otherwise.
 */

/** How long one run of the channel's program may take. */
export const PROGRAM_TIMEOUT_MS = 10_000

export type Kind = 'claude' | 'agy' | 'codex'

export const isKind = (value: unknown): value is Kind => value === 'claude' || value === 'agy' || value === 'codex'

export interface Peer {
  id: string
  kind: Kind
  name: string
  cwd: string
  /** The Claude Code process of the session, where the channel knows it. */
  appPid?: number
  /** How a message to it is taken: `waiting` at once, `working` inside its turn. It does not say whether the session is idle. */
  state: 'waiting' | 'working'
  /** When the turn an agy conversation is in last called the model. Nothing when it is in no turn. */
  modelCalledAt?: number
  /** What this session's messages to the peer stand at, in the channel's own words, when it has sent it any. */
  carriedInWords?: string
}

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

export function isPeer(value: unknown): value is Peer {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    isKind(value.kind) &&
    typeof value.name === 'string' &&
    typeof value.cwd === 'string' &&
    (value.state === 'waiting' || value.state === 'working')
  )
}

export function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** The folder of this mod that agy installs as its plugin. */
export function agyHalf($: EngineInterface): string {
  return `${$.plugin.root}/agy-plugin`
}

/** How the channel's program is started: through its launcher, which picks the runtime the machine has. */
export function peer($: EngineInterface): readonly string[] {
  return ['sh', `${agyHalf($)}/peer.sh`]
}

/** Every session on the channel now, this one too, or nothing when the channel's program cannot be asked. */
export async function everyoneOnTheChannel($: EngineInterface): Promise<Peer[] | undefined> {
  const listed = await $.process.run([...peer($), 'list'], { timeoutMs: PROGRAM_TIMEOUT_MS }).catch(() => undefined)
  const peers = listed?.exitCode === 0 ? parsed(listed.stdout) : undefined
  return Array.isArray(peers) ? peers.filter(isPeer) : undefined
}

/** The agy conversations and Codex sessions on the channel now, or none when the channel's program cannot be asked. */
export async function othersOnTheChannel($: EngineInterface): Promise<Peer[]> {
  return ((await everyoneOnTheChannel($)) ?? []).filter((peer) => peer.kind !== 'claude')
}

/** The folder an environment variable named, else `name` under the user's home folder. */
async function folderOr($: EngineInterface, named: string | undefined, name: string): Promise<string | undefined> {
  if (named !== undefined && named !== '') return named
  const home = await $.env.get('HOME')
  return home === undefined ? undefined : `${home}/${name}`
}

/** Codex's own folder. The channel's program finds Codex's files the same way. */
export async function codexsFolder($: EngineInterface): Promise<string | undefined> {
  return folderOr($, await $.env.get('CODEX_HOME'), '.codex')
}

/** The channel's folder, as the channel's program finds it. */
export async function channelsFolder($: EngineInterface): Promise<string | undefined> {
  return folderOr($, await $.env.get('PEER_CHANNEL_DIR'), '.peer-channel')
}

/** Claude Code's own folder. */
export async function claudesFolder($: EngineInterface): Promise<string | undefined> {
  return folderOr($, await $.env.get('CLAUDE_CONFIG_DIR'), '.claude')
}
