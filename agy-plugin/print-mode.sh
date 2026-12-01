# Read by both hooks, not run by itself.
#
# Whether agy runs with nobody at the prompt (agy -p): the command line of the agy process, the
# hook's parent, names the print flag. The process above it is read too, for a shell that stands
# between. Such a run takes no part in the peer channel, also when it continues a conversation that
# is on it: it would read messages meant for that conversation's tab, and it would never end if it
# were asked to wait for messages.
nobody_is_at_the_prompt() {
  above="$(ps -o ppid= -p "$PPID" 2>/dev/null | tr -d ' ')"
  for pid in "$PPID" "$above"; do
    [ -n "$pid" ] || continue
    case " $(ps -o args= -p "$pid" 2>/dev/null) " in
      *" -p "* | *" -p="* | *" --print "* | *" --print="* | *" --prompt "* | *" --prompt="*) return 0 ;;
    esac
  done
  return 1
}
