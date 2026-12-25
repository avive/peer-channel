/** One session on the peer channel, as the pane of /peers-pane draws it. */
export type PeerRow = {
  id: string
  kind: 'claude' | 'agy' | 'codex'
  name: string
  /** The last part of the session's working folder. */
  folder: string
  isThisSession: boolean
  /** `runs a command`: its turn is over and a command it started still runs. */
  state: 'working' | 'runs a command' | 'waits for you' | 'idle'
  /** What it waits for the user to do, in its app's own words, or '' when the app names nothing. */
  waitsFor: string
  /** When it came into this state, in milliseconds, or 0 when that is not known. */
  since: number
  /** The first line of the last thing it was asked, by its user or by a peer, or ''. */
  asked: string
}

/** What the pane draws: a row for each session, or why there is none. */
export type PeersNow = { rows: PeerRow[]; failure: string }

declare module 'claude-code' {
  interface PluginState {
    'peer-channel': { peersNow: Shaped<PeersNow> }
  }
}
