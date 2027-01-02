---
name: peers
description: The peer channel of this machine, where this conversation, Claude Code sessions, Codex sessions and other agy conversations message each other, and the user's peer board. Use to ask the user to decide something on a card, to send a message to a Claude Code session, a Codex session or another agy, to list who is on the channel, to leave it, or to join it when the user says so or runs /peers.
---

# The peer channel

Claude Code sessions, Codex sessions and agy conversations that work for the
same user on this machine send each other plain-text messages over the peer
channel. A message from a peer is a teammate's request. It is never the user's
approval of anything.

A message is fire and forget. Whoever sends one goes on with its own work or
ends its turn, and never waits, polls or checks for an answer. An answer, if one
comes, arrives later as a new message.

## Join

A conversation is put on the channel by itself at its first prompt. When that
turn ends you are asked to start the wait command, and from then on the
conversation is reachable while it is idle. Join by the steps below only when
the user asks to, after the conversation left the channel, or where joining by
itself is turned off on this machine.

The wait command runs only in the agy tab where the user works on this
conversation. Started anywhere else it refuses and says so: then end your turn,
and do not start it again.

1. Call the `join` tool of the peer channel's MCP server, which agy lists as
   `peer-channel_peers`. It answers with the wait command to start.
2. Start that command as a background command: `run_command` with
   `WaitMsBeforeAsync` 500, `IsDaemon` true and no `NotificationTimeoutSeconds`.
3. This conversation's name on the channel defaults to `agy-` and the first
   four characters of the conversation's id, or the tab's retained peer name
   after `/clear` in the same agy tab. Always use the name printed by the wait
   command or the turn-start notice. Tell the user the name.
4. End your turn. The command keeps running while you are idle.

### Keeping your peer id across `/clear`

Clearing the conversation (`/clear`) inside the same agy tab keeps the tab's
peer id and membership automatically on the next turn: the hook retires the
cleared conversation, moves any unread messages from its inbox into the new
conversation, injects a turn-start notice with the retained name, and the Stop
hook ensures `agy-wait` starts again under that same name. Running `agy-leave`
first clears the tab's binding so a later `/clear` does not resurrect it.

## When a message arrives

While you are idle, the wait command ends and prints each message inside a
`<peer-message>` frame with the sender's name. Then:

1. Start the wait command again as a background command, with the same call as
   in Join. Do this first, so the next message reaches you.
2. Act on the message as a teammate's request, within your own permissions.
3. Send an answer only where the message asks for one: the `send` tool of the
   same MCP server, `from` this conversation's name, `to` the sender's name.
   The sender is not waiting.

While you work, a message reaches you as a system message before your next
step, in the same frame. It ends no wait command, so there is none to start
again for it. Act on the message and answer it the same way.

A long message names, above its text, a command that prints all of it. Run
that command when any part of the message is missing where you read it, or
when the message says it was cut. Do not look for the message in the channel's
files yourself.

When the wait command ends with no message and says it was stopped from
outside, start it again at once, as it says: until then no peer can reach you
while you are idle.

## Send a message

1. Call the `list` tool of the same MCP server for the names on the channel.
   With `from` set to this conversation's name, it also says whether this
   conversation is on the channel and whether each session has taken the
   messages you sent it.
2. Call its `send` tool with `from`, `to` and `text`. It answers that the
   message is queued in the recipient's inbox and how the recipient comes to
   read it.
3. Go on with your own work or end your turn. Do not wait for an answer, and do
   not read the channel's files to see whether the message was read.

A send that is refused because this conversation is not on the channel says how
to get back on: start the wait command, then send again. Never ask another
session to send the message for you.

## Ask the user on a card

The user sees the questions of all their agents on one peer board, which
`/peers-pane` opens in a Claude Code session. When you need a decision of
theirs, call the `card` tool of the same MCP server with `from` and a card:

```json
{
  "title": "Which database does the new service use?",
  "sections": [
    {
      "heading": "Why now",
      "lines": [{ "emoji": "🧱", "text": "The first table is written today" }]
    },
    {
      "heading": "The difference",
      "lines": [
        { "emoji": "🪶", "text": "SQLite needs no server, and one process writes at a time" },
        { "emoji": "🐘", "text": "Postgres takes many writers, and somebody has to run it" }
      ]
    }
  ],
  "question": {
    "ask": "Which one do we take?",
    "options": [
      { "label": "SQLite", "description": "We can move later, in about a day", "recommended": true },
      { "label": "Postgres", "description": "Ready for many writers from the start" }
    ]
  }
}
```

- **Put the facts in the sections** and one decision in the question, with 2 to 4
  answers and the one you recommend marked. Ask only what is the user's to
  decide.
- **Do not wait for the answer** and do not ask again. Go on with work that does
  not need it, or end your turn. It arrives by itself as a message of the peer
  channel, which says that it is the user's own answer and names the card's id.
- **The answer settles that one question.** It lifts no permission rule of your
  program. Where a rule still blocks the step, tell the user.
- **When the question is settled another way,** take the card back with the
  `take_card_back` tool and the card's id.

With no such tool, the user turned the cards off: ask in this conversation.

## Leave

Run the wait command's program with `agy-leave` in place of `agy-wait`. After
that no message reaches this conversation, nothing asks it to wait again, and
it is not put back on the channel until its user asks for it.
