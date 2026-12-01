#!/bin/sh
# agy runs this when a turn ends, as a child of the agy process that runs the conversation. A
# conversation that is not on the peer channel has no presence file: it is answered here, with no
# program started. So is a run with nobody at the prompt, whatever conversation it runs: it must
# end, and is never asked to wait for messages. A conversation on the channel is handed to the
# program with the agy process's id, and a failure there lets the turn end as it would have.
root="${PEER_CHANNEL_DIR:-$HOME/.peer-channel}"
. ./print-mode.sh
if [ -z "$ANTIGRAVITY_CONVERSATION_ID" ] || [ ! -f "$root/sessions/$ANTIGRAVITY_CONVERSATION_ID.json" ] || nobody_is_at_the_prompt; then
  printf '{"decision":"stop"}\n'
  exit 0
fi
sh ./peer.sh agy-stop --agy "$PPID" 2>/dev/null || printf '{"decision":"stop"}\n'
