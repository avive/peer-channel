/** A decision card, as `agy-plugin/card.mts` reads it. This file may import nothing, so the card's form is stated here too. */
export type CardSection = { heading: string; lines: { emoji: string; text: string }[] }

export type CardQuestion = { ask: string; options: { label: string; description?: string; recommended?: boolean }[]; multi: boolean }

export type Card = { ref: string | null; title: string; sections: CardSection[]; question: CardQuestion | null }

/** One session on the peer channel, as the peer board of /peers-pane draws it. */
export type PeerRow = {
  id: string
  /** The id the session's own app has for it now, by which a card names it. A Claude Code session gets another one at a /clear. */
  sessionId: string
  kind: 'claude' | 'agy' | 'codex'
  name: string
  /** The last part of the session's working folder. */
  folder: string
  isThisSession: boolean
  /** `runs a command`: its turn is over and a command it started still runs. */
  state: 'working' | 'runs a command' | 'waits for you' | 'idle'
  /** What it waits for the user to do, in its app's own words, or '' when the app names nothing. */
  waitsFor: string
  /** Whether a card of it waits on the board. */
  hasCard: boolean
  /** When it came into this state, in milliseconds, or 0 when that is not known. */
  since: number
  /** The first line of the last thing it was asked, by its user or by a peer, or ''. */
  asked: string
}

/** What the board draws of the sessions: a row for each, or why there is none. */
export type PeersNow = { rows: PeerRow[]; failure: string }

/** The session that asks, as Claude Code or the peer channel names it, and never as its card does. */
export type Asker = { kind: 'claude' | 'agy' | 'codex'; id: string; name: string }

/** What became of an answer that the board sends as a message: its id in the inbox, or why it was not sent. */
export type Delivery = { messageId: string } | { failed: string }

/** A card that waits on the peer board, from any session on this machine. */
export type WaitingCard = {
  id: string
  from: Asker
  card: Card
  askedAt: number
  /** The user's answer. Its text is null when they closed the card without one. */
  answer: { text: string | null; at: number } | null
  /** Only for a session that gets its answer as a message. */
  delivery: Delivery | null
  /** When the asking session took the answer. */
  arrivedAt: number | null
}

/** A card as the board draws it. */
export type ListedCard = WaitingCard & {
  /** The asking session gave no sign of life for a while, or is off the channel. */
  isGone: boolean
}

/** The question a card has open in Claude Code's own ask dialog: its text, and each answer's description in the dialog's order. */
export type AskedInTheTab = { ask: string; descriptions: string[] }

/** Where the question of a card_show call stands. */
export type CardPlace = 'board' | 'tab' | { answered: string }

declare module 'claude-code' {
  interface PluginState {
    'peer-channel': {
      peersNow: Shaped<PeersNow>
      /** The cards the board shows, oldest first. */
      cards: Shaped<ListedCard[]>
      /** The card the user opened on the board, or none for the oldest. */
      openCard: Shaped<string | null>
      /** The answers checked so far on a card that takes several. */
      checked: Shaped<{ id: string; labels: string[] }>
      /** The question a card has open in the ask dialog of this session, or none. */
      askedInTheTab: AskedInTheTab | null
      /** By the call's tool_use_id. */
      cardPlace: StateFamily<CardPlace>
    }
  }

  interface McpToolInputs {
    /** Draws a card in the conversation, and asks its question on the peer board or in the ask dialog under it. */
    'mcp__peer-channel__card_show': {
      ref?: string
      title: string
      sections: CardSection[]
      question?: Omit<CardQuestion, 'multi'> & {
        multi?: boolean
        /** The question opens in the asking session's own tab, also while a board is on show. */
        where?: 'tab'
      }
    }
  }
}
