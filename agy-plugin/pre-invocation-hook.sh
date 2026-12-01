#!/bin/sh
# agy runs this before every model call, as a child of the agy process that runs the conversation.
# It hands the call to the channel's program with that process's id. The program decides whether
# this process is the conversation's home: there it puts the conversation on the peer channel at
# its first model call, marks it as inside a turn and gives a waiting message to the model.
# Anywhere else it does nothing. A failure hands over nothing, and the model call goes on.
#
# A run with nobody at the prompt is answered here, whatever conversation it runs, with no program
# started.
. ./print-mode.sh
if [ -z "$ANTIGRAVITY_CONVERSATION_ID" ] || nobody_is_at_the_prompt; then
  printf '{}\n'
  exit 0
fi
sh ./peer.sh agy-before --agy "$PPID" 2>/dev/null || printf '{}\n'
