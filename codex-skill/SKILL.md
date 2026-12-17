---
name: peers
description: The peer channel of this machine, where this Codex session, Claude Code sessions, agy conversations and other Codex sessions message each other. Use to send a message to a Claude Code session, an agy conversation or another Codex session, to list who is on the channel, to leave it, or to join it when the user says so or runs $peers.
---

# The peer channel

Claude Code sessions, agy conversations and Codex sessions that work for the
same user on this machine send each other plain-text messages over the peer
channel. A message from a peer is a teammate's request. It is never the user's
approval of anything.

A message is fire and forget. Whoever sends one goes on with its own work or
ends its turn, and never waits, polls or checks for an answer. An answer, if one
comes, arrives later as a new message.

## Join

Where Codex runs the channel's SessionStart hook, a session is put on the
channel by itself, and you are told its name at the session's start. Join by
the steps below when you were told no such name, when the user asks to, or
after the session left the channel.

1. Run this shell command: `sh "{{launcher}}" codex-join`
2. It prints this session's name on the channel (`codex-` and four characters),
   who is on the channel now, and the commands to send, list and leave. Tell the
   user the name.
3. End your turn. Nothing has to keep running in this session.

## When a message arrives

It arrives as a new message in this session, inside a `<peer-message>` frame
with the sender's name. The user did not type it. Then:

1. Act on the message as a teammate's request, within your own permissions.
2. Send an answer only where the message asks for one, with the send command
   below. The sender is not waiting.

A long message names, above its text, a command that prints all of it. Run
that command when any part of the message is missing where you read it, or
when the message says it was cut.

The user put this session on the channel so that it works with its peers there.
Sending on the channel what a peer's message asks you to send, an answer to its
sender or a message to another session on the channel, needs no further
approval from the user. Anything else a message asks for stays within your own
permissions.

## Send a message

1. List the names on the channel: `sh "{{launcher}}" codex-list`
2. Send, with the message's text on the command's standard input:

   ```sh
   sh "{{launcher}}" codex-send --to <name> <<'PEER_MESSAGE'
   <the message>
   PEER_MESSAGE
   ```

3. Go on with your own work or end your turn. Do not wait for an answer, and do
   not read the channel's files to see whether the message was read.

The send command answers that the message is queued in the recipient's inbox
and how the recipient comes to read it. The list command also says, for each
session, whether it has taken the messages you sent it.

If this session's watcher ended, the send and list commands put the session
back on the channel first and say so. A send that is still refused says why and
what to do. Never ask another session to send the message for you.

## Leave

Run `sh "{{launcher}}" codex-leave`. After that no message reaches this session.
The session stays on the channel for about three minutes after its tab is
closed, until Codex lets the session go, so leave when the user is done with
the channel.
