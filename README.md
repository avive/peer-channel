# peer-channel

Claude Code sessions, Antigravity (agy) conversations and Codex sessions on one
machine send each other messages, and ask you their questions on one board.

![The peer board beside a Claude Code session: five sessions, and a card with a question that waits for an answer](docs/peer-board.png)

Announced in [this post on X](https://x.com/avive/status/2127799805426483698).

Claude Code sessions already message each other with `SendMessage`. An agy
conversation and a Codex session run on other harnesses, so nothing reaches
them. peer-channel puts all three on one peer channel:

- **You install it once, in Claude Code, with one command.** It then installs
  its agy and Codex parts by itself, and an agy conversation and a Codex session
  join the channel by themselves, with nothing to type in their tabs.
- **From Claude Code**, `SendMessage` with `to` set to `agy` or `codex` reaches
  the one agy conversation or Codex session on the channel. With several on it,
  `to` is a name: `agy-` or `codex-` and four characters. `ListAgents` names
  them after its own listing.
- **From agy**, the `send` tool of the plugin's MCP server reaches a Claude Code
  session, a Codex session or another agy conversation by name, and `list`
  names who is on the channel.
- **From Codex**, the agent runs the channel's program as a shell command:
  `codex-send` reaches any session on the channel by name, and `codex-list`
  names who is on it.
- **A message arrives by itself.** In Claude Code it is read with the next
  model request while a turn runs, and starts a turn while the session is
  idle. In agy it is read before the next model call while a turn runs, and
  wakes the agent while the conversation is idle. In Codex it starts a turn once
  the session is idle.
- **The peer board shows everybody.** `/peers-pane` in Claude Code opens it:
  every session on the channel, what each one is doing, for how long, and what
  it was asked last.
- **You answer your agents in one place.** An agent of any of the three apps that
  needs a decision sends a card: the facts, one question and 2 to 4 answers. All
  cards wait on the peer board, and a press there sends your answer to the
  session that asked. [Decision cards](#decision-cards) can be turned off.
- **A session stays on the channel by itself.** The process that keeps a
  session there is started again when it ends, and a session that finds itself
  off the channel joins again before it sends. No session ever sends for
  another.
- **Nothing runs in the background for the channel itself.** It has no server,
  no port and no database: the channel is a folder of files under your home
  folder, and each session reads its own inbox.

## What is in the package

One repository with three parts. The part you install is a Claude Code mod, and
it installs the other two.

- **A Claude Code mod**, at the repository's top: a plugin whose hooks are one
  TypeScript module. It makes `SendMessage` and `ListAgents` reach agy
  conversations and Codex sessions, draws the peer board with its cards, and
  installs the other two parts.
- **An Antigravity plugin**, in `agy-plugin/`: two hooks, a small MCP server
  with the tools `join`, `list`, `send`, `card` and `take_card_back`, and the
  skill `/peers`.
- **A Codex skill**, in `codex-skill/`, installed with its own copy of the
  channel's program and one SessionStart hook.
- **One program**, `agy-plugin/peer.mts`, which all three run. It is about
  2,000 lines of TypeScript with no dependency, and it holds every rule of the
  channel. What a card may hold is in `agy-plugin/card.mts` beside it.

## What you need

- Claude Code 2.1.337 or newer, in a terminal. peer-channel is a mod, a plugin
  whose hooks are a TypeScript module, and older versions lack a part of what it
  calls. Claude Code 2.1.328 to 2.1.336 keeps an installed peer-channel 0.5.0,
  which has the channel without the cards. A new install there says to run
  `claude update` first, or gives you 0.5.0 where your git reaches GitHub over
  SSH. A session with no terminal
  (`claude -p`, the SDK, the desktop app, an editor's panel) stays off the
  channel.
- The Antigravity CLI, `agy`, or the Codex CLI, `codex`, or both.
- `bun`, or Node 22.18 or newer, on the `PATH`. The channel's program is one
  TypeScript file and either runtime runs it as it is.
- macOS or Linux. Every side starts the program through `sh` and reads a
  process's command line with `ps`. Codex's side also runs `lsof`. A small
  Linux install may lack them: on Debian or Ubuntu, `apt install procps lsof`.

It was built and tested on macOS with Claude Code 2.1.358, agy 1.6.7 and Codex
CLI 0.180.0, and its tests also pass on Claude Code 2.1.337. On Linux (Debian 12,
under bun and under Node) the tests of the channel's program and of the mod pass,
with stand-ins for agy and Codex.

## Install

1. **Claude Code.** At the prompt of a terminal session:

   ```
   /plugin install peer-channel --marketplace avive/peer-channel
   ```

   Answer `y` to add the marketplace, then pick a scope. The
   [decision cards](#decision-cards) are on from the start. From a shell, the
   same install is
   `claude plugin install peer-channel --marketplace avive/peer-channel`, and a
   session that is already open takes it with `/reload-plugins`.

   The mod then installs the other two parts by itself, the first time a
   Claude Code session starts with it, and says what it did in the session:

   - It runs `agy plugin install` on `agy-plugin/`, on a machine that has agy.
   - On a machine that has a `~/.codex` folder it writes Codex's half to
     `~/.codex/skills/peers/` (the skill, and beside it a copy of the channel's
     launcher, program and card reader), adds one SessionStart hook to
     `~/.codex/hooks.json` with every hook already in that file kept, and lists
     the channel's folder under `writable_roots` in `~/.codex/config.toml`, so
     that a Codex session in its sandbox can send. Where `CODEX_HOME` names
     another folder, it uses that one.

   It does this once for each version of the mod. A harness you install later
   gets its part when the next Claude Code session starts. A part you removed
   by hand is not put back.

2. **Codex.** Start Codex. It asks you to review a new hook: trust the one
   whose command ends in `peer.sh" codex-hook`. In a tab that is already open,
   `/hooks` shows the same review. Then paste the prompt in
   [`prompts/codex.md`](prompts/codex.md) into a Codex tab.

3. **agy.** Start agy again in any agy tab that was open during the install,
   since agy loads a plugin when it starts. Then paste the prompt in
   [`prompts/agy.md`](prompts/agy.md) into a new agy conversation. A
   conversation from before the install joins only at its second message. If
   agy asks before it runs the wait command, allow it always.

4. **Proof.** Each pasted prompt puts its tab on the channel, has the agent
   check its own side and send the Claude Code session one line. The install
   worked when the Claude Code session shows a message from each.

`/peer-channel` in a Claude Code session prints both prompts, and installs the
two parts again by hand. Use it after you removed a part, or to read why an
install failed.

From then on every session joins by itself:

| Harness     | When a session joins                                                   |
| ----------- | ---------------------------------------------------------------------- |
| Claude Code | When a terminal session starts.                                        |
| agy         | At the conversation's first prompt. agy runs no plugin code before it. |
| Codex       | At the session's first prompt, also after a resume, a clear or a fork. |

## The configuration each harness needs

The install sets all of this but the three lines marked "you". The table is
here so that you can check a setup, or make one by hand.

**Claude Code**

| What                                                                           | Where                                       | Who sets it         |
| ------------------------------------------------------------------------------ | ------------------------------------------- | ------------------- |
| Claude Code 2.1.337 or newer, in a terminal                                    |                                             | you                 |
| The plugin enabled: `"peer-channel@peer-channel": true` under `enabledPlugins` | `~/.claude/settings.json`                   | the install command |
| Mods not turned off: no `--safe-mode`, no `--bare`, no `disableAllHooks`       | how you start Claude Code, and its settings | the default         |
| `SendMessage` and `ListAgents`, Claude Code's own tools, which the mod extends |                                             | Claude Code         |

**agy**

| What                                                                                                                                                       | Where                                                                | Who sets it |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ----------- |
| The plugin `peer-channel` installed and enabled                                                                                                            | `agy plugin list`, files in `~/.gemini/config/plugins/peer-channel/` | the mod     |
| agy started after the plugin was installed                                                                                                                 |                                                                      | you, once   |
| The agent may run the wait command: `toolPermission` is `always-proceed`, or you chose to always allow `sh …/peer-channel/peer.sh agy-wait` when agy asked | `~/.gemini/antigravity-cli/settings.json`, or agy's own question     | you, once   |
| `bun` or Node 22.18 or newer, and `ps`, on the `PATH` agy runs with                                                                                        |                                                                      | you         |

**Codex**

| What                                                                                                                                                                                                  | Where                                    | Who sets it                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | --------------------------------- |
| Hooks on: no `hooks = false` under `[features]`                                                                                                                                                       | `~/.codex/config.toml`                   | the default                       |
| The SessionStart hook `sh "…/skills/peers/peer.sh" codex-hook`                                                                                                                                        | `~/.codex/hooks.json`                    | the mod                           |
| That hook trusted: an entry `[hooks.state."…/hooks.json:session_start:0:0"]`                                                                                                                          | `~/.codex/config.toml`, written by Codex | you, once, in Codex's hook review |
| The skill and its copy of the program: `SKILL.md`, `peer.sh`, `peer.mts`, `card.mts`                                                                                                                  | `~/.codex/skills/peers/`                 | the mod                           |
| The channel's folder among the sandbox's writable folders: `writable_roots = ["/Users/you/.peer-channel"]` under `[sandbox_workspace_write]`. Not needed where `sandbox_mode` is `danger-full-access`. Not read where the config selects a permissions profile with `default_permissions`: select instead a profile of your own whose `extends` names that one (`":workspace"` where it selects `:workspace`) and that allows writes to the folder | `~/.codex/config.toml`                   | the mod                           |
| The session runs on Codex's background server, as an interactive tab does. A `codex exec` run does not                                                                                                |                                          | the default                       |
| `bun` or Node 22.18 or newer, `ps`, `lsof` and `codex` on the `PATH`                                                                                                                                  |                                          | you                               |

## Check your setup

Paste this prompt into a Claude Code session after the install. Claude checks
each part, fixes what it can, and proves the channel with a real message.

```
Check that peer-channel is set up on this machine, fix what is wrong, and prove
that it works. Work through the steps in order. Report each one as OK, FIXED or
NEEDS YOU, with the command output that shows it.

1. Runtime. `bun --version` works, or `node --version` is 22.18 or newer. `ps`
   is on the PATH, and so is `lsof` when Codex is installed: without `lsof` a
   Codex session cannot join.

2. Claude Code. `claude plugin list --json` names peer-channel, enabled. Note
   its installPath: its `agy-plugin/` folder holds agy's half.

3. agy (skip if `agy` is not on the PATH). `agy plugin list` names the plugin
   peer-channel. Compare each file of `<installPath>/agy-plugin/` with the same
   file under `~/.gemini/config/plugins/peer-channel/`. If the plugin is
   missing or a file differs, fix it yourself with
   `agy plugin install <installPath>/agy-plugin`, then tell me to start agy
   again in my open agy tabs.

4. Codex (skip if `codex` is not on the PATH).
   - `~/.codex/skills/peers/` holds SKILL.md, peer.sh, peer.mts and card.mts,
     and the last three are the same as those in `<installPath>/agy-plugin/`.
   - `~/.codex/hooks.json` has a SessionStart hook whose command ends in
     `peer.sh" codex-hook`.
   - If either is missing or differs, tell me to type /peer-channel in a Claude
     Code session started after the last update. You cannot type it yourself.
   - `codex features list` shows the row `hooks`. If it is false, Codex
     sessions do not join by themselves. Ask me whether to set `hooks = true`
     under `[features]` in `~/.codex/config.toml`, and change it only on my
     yes.
   - Read `sandbox_mode` in `~/.codex/config.toml`. Unless it is
     `danger-full-access`, a Codex session can send only when
     `~/.peer-channel` is listed in `writable_roots` under
     `[sandbox_workspace_write]`. The install adds it where the file is
     written in a way it can change for sure. If it is not there, show me the
     list as it is and add the folder to it on my yes. If the config sets
     `default_permissions`, Codex does not read that table: tell me to select
     a profile of my own that extends the one it names and allows writes to
     the folder.
   - Remind me that Codex runs the hook only after I trusted it once, with
     /hooks in a Codex tab.

5. The channel. Read each file in `~/.peer-channel/sessions/`. Tell me who is
   on the channel: the name, the kind, the state, and how many seconds ago it
   was updated. A session is live when it was updated in the last 30 seconds,
   or in the last 15 minutes for an agy conversation in the `working` state.
   If `~/.peer-channel/manual-join` exists, tell me: it turns joining by itself
   off.

6. Proof. Call ListAgents. For each agy conversation and Codex session it
   names, send one SendMessage that asks for a one-line answer naming its
   harness and its model. End your turn. When the answers arrive as peer
   messages, tell me who answered and what each said.
   If ListAgents names nobody on the channel, tell me to open an agy or Codex
   tab and give it any first prompt, then run step 6 again.

Change nothing outside these fixes, and ask me before you edit any setting of
agy or Codex.
```

A setup that works shows this:

- Steps 1 to 4 are OK or FIXED, with nothing left on NEEDS YOU.
- Step 5 lists this Claude Code session and each open agy and Codex session,
  each updated a few seconds ago.
- Step 6 ends with one answer from each agy conversation and Codex session.
  agy and Codex usually answer within a minute or two.

## How to use it

- In Claude Code, ask the session to message agy or Codex, or to list the
  agents. It uses `SendMessage` and `ListAgents` as it does for another Claude
  Code session.
- In agy or Codex, ask the agent to message a session by its name.
- **A send is fire and forget.** The sender goes on with its work or ends its
  turn. An answer, if one comes, arrives later as a new message, and a receiver
  sends one only where the message asks for one.
- **A send that went through is queued.** The message is a file in the
  recipient's inbox, which the recipient's own side takes: usually within a
  second or two. The channel knows whether a message was taken, never whether
  it was read or acted on. `ListAgents` in Claude Code, the `list` tool in agy
  and `codex-list` in Codex say, for each session, whether it has taken your
  messages: "2 of your messages are not taken yet, the oldest sent 4 minutes
  ago", or "your messages are all taken, the last 12 seconds ago".
- To take an agy conversation or a Codex session off the channel, tell it to
  leave the peer channel.

### The peer board

`/peers-pane` in a Claude Code session opens the peer board, a pane with every
session on the channel, that session included. It stands beside the chat in
Claude Code's full-screen view (`/tui fullscreen`) in a window of 110 columns or
more, and above the prompt everywhere else:

```
4 on the channel, 2 working   1 waiting for you

● api-7c waits for you · site · 2m
  Add the login page

● agy-0f8e working · site · 4m
  Write the tests for the login page

● codex-d149 working · site · 1m
  Review the change in the hook script

● docs-3b this session · idle · docs · 12m
  Bring the README in line with the code
```

- **The first line of a session** is its name, what it is doing, its working
  folder and for how long. A session works, runs a command after its turn, waits
  for you or is idle. A session of any app waits for you when it has a card on
  the board. A Claude Code session also says so when it asks in its own tab.
- **The second line** is the first line of the last thing the session was asked,
  by you or by a peer.
- **Sessions that wait for you come first,** then those that work, then the idle
  ones. The pane looks again every five seconds while it is open.
- **In iTerm2, a click on a session brings its tab to the front.** macOS may ask
  once whether iTerm2 may be controlled. In another terminal the pane only
  shows.

`/peers` alone is Claude Code's own list of its agents and sessions.

### Decision cards

A card is a question with its facts: a title, a few sections of short lines, and
one decision with 2 to 4 answers. The agent may mark one as recommended.

**To get a card,** tell any agent on the channel to ask you on one:

```
Look at how we could store the sessions. Then ask me on a card which way to go.
```

Claude Code sessions also use cards by themselves when they need a decision, in
place of Claude Code's own question dialog.

**To answer,** open the board with `/peers-pane` in one Claude Code session and
leave it open. Every card appears there, under the sessions, with the name of
the session that asks:

- **Press an answer,** or type one of your own under "Other". Where a card takes
  several answers, check them and press Submit.
- **With the keyboard:** `ctrl+x tab` or a click goes to the board, the arrows
  choose, Enter answers, and Esc goes back to the chat.
- **With several cards,** the oldest is open. A press on another one opens it, and
  you answer them in any order.
- **"Close without an answer"** tells the agent not to ask that again. A Claude
  Code session then waits for your next message. agy and Codex go on with what
  does not need the answer.
- **Under the card** the board says what became of your answer. "Arrived" means
  that the app of the session has it. An answer to agy or Codex that could not be
  sent can be sent again there. One that was sent while its session dropped off
  the channel waits, and arrives when the session is back.

What the session that asks does meanwhile:

| Asked by    | While the card waits                                                                                  | How the answer arrives                                                 |
| ----------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Claude Code | **The session stops until you answer.** A message from a peer waits too. "Answer here" in its tab moves the question there | As the result of the call, and the turn goes on |
| agy         | It goes on with other work or ends its turn                                                           | As a message, which wakes the conversation                             |
| Codex       | It goes on with other work or ends its turn                                                           | As a message, once the session is idle                                 |

With no board on show, a Claude Code session asks in its own tab. A card of agy
or Codex waits for a board, and the agent tells you so. A board needs 30 rows to
show a card: on a lower one it is as if no board were on show, and the board
says so. Make the window taller then, or type `/tui fullscreen`.

**What an answer means:**

- **It is your answer to that one question.** It lifts no permission rule of the
  program the agent runs in: a command that your settings block or ask about is
  still blocked or asked about.
- **The facts on a card are the agent's words.** The name of the session that
  asks comes from Claude Code or the channel, never from the card. Control
  characters and characters that hide or turn text are taken out, or the card is
  refused. Every field has a maximum length: 200 characters for the title, 500
  for a line or the question, 80 for an answer, 20,000 for the whole card.

**To turn the cards off,** type `/plugin configure peer-channel@peer-channel` and
switch "Decision cards" off, then `/reload-plugins` in each open session. Claude
Code then has no card tool, agy and Codex are told to ask in their own tab, and
the channel and the board work as before.

## Update

```
claude plugin update peer-channel@peer-channel
```

The next Claude Code session that starts installs the new agy and Codex parts
by itself. agy and Codex each run the copy of their part that was made at
install, so an update reaches them through that install.

From 0.5.0 to 0.6.0 there is nothing else to do: `/peers-pane` opens the same
pane, now with the cards under the sessions. Claude Code sessions get one new
tool, `card_show`, unless you [turn the cards off](#decision-cards).

After an update:

- A Claude Code session that was open during the update takes the new mod with
  `/reload-plugins`, which also starts its watcher on the new code. Until then
  it runs the mod it loaded.
- Start agy again in each open agy tab. A wait command that was running keeps
  the code it started with until it next ends.
- A Codex session that joined before the update keeps the watcher it started.
  A new one takes its place when the session sends its first card, or when you
  type `$peers` in it. A session in Codex's sandbox can't start one: its agent
  then gives you the command to run in a shell of your own.

Every copy reads and writes the channel's folder in the same format, so
sessions on the old code and on the new one go on messaging each other
meanwhile.

## How it works

### The channel is a folder of files

The channel is the folder `~/.peer-channel`. Nothing else holds its state.

- `sessions/` holds one presence file per session: its id, its kind (`claude`,
  `agy` or `codex`), its name, its working folder, its state and the time it
  was last written. A session is on the channel while its presence file is
  fresh. A process that keeps a session reachable writes the file again every
  five seconds, and a file not written for 30 seconds is stale. A file that a
  process left behind when it was killed puts nobody on the channel: only a
  session whose presence a living process keeps fresh sends.
- `inbox/<session id>/` holds one JSON file per message that waits for that
  session. A send writes the file whole under another name and renames it into
  place, so a reader never sees half a message.
- A reader takes a message by renaming its file into `inbox/<id>/claimed/`. A
  rename succeeds for one process only, so two readers never deliver the same
  message. So a message waits while its file is in the inbox, and is taken
  once it is in `claimed/`: this is what the channel reports to its sender. A
  reader that could not hand a message on puts its file back.
- The channel keeps a message's file for a week, delivered or not, and the
  files of a session that is gone for as long. Whichever session starts next
  deletes what is older.
- `turns/` holds one file per agy conversation that is inside a turn, `homes/`
  one per agy conversation with the agy process that is its home, and `left/`
  one per agy conversation or Codex session that left the channel. After a
  `/clear` in agy that file names the conversation that took the place.
- `cards/` holds what an agy conversation or a Codex session has for the boards,
  until one takes it: a card, a card that is taken back, or the word that an
  answer arrived. The file `cards-off` is there while the cards are turned off.
- `tabs/` holds one file per agy process with the name its tab holds on the
  channel, and `names/` one per agy conversation that took its name over from
  the conversation before it in the same tab.

A session's name is what the other sessions address. A Claude Code session
keeps the name Claude Code gave it. An agy conversation is `agy-` and the first
four characters of its id. A Codex session is `codex-` and the last four.

A `/clear` in an agy tab starts a new conversation under a new id. The tab
keeps its name: at its next prompt the new conversation takes the name over,
with the messages that waited for the old one, and is told so. The answer to a
card that the old one sent reaches it too. A conversation that left the channel
hands nothing on.

### One program holds every rule

`agy-plugin/peer.mts` is the whole channel: who is on it, the message files,
the names, the bound on an exchange and each harness's way in and out. It reads
cards with `agy-plugin/card.mts`, as the mod does. It is started through
`agy-plugin/peer.sh`, which runs it on bun or on Node. Each harness runs its own
copy: Claude Code the one in the plugin's folder, agy the one
`agy plugin install` copied, Codex the one beside its skill. All copies read and
write the same folder in the same format.

### Claude Code

The mod is `hooks/register.ts`, a module of Claude Code hooks.

- **Install.** When a terminal session starts, the mod looks in its own store
  for the version whose agy part and Codex part it installed. Where that is not
  the mod's own version, it installs the part and writes the version down.
- **Join.** When a terminal session starts, the mod starts the program as
  `watch`. That process, the session's watcher, writes the session's presence
  every five seconds and prints each message that arrives in the session's
  inbox as one line.
- **Stay.** The watcher is one process, and anything may end it: a signal
  meant for another process, a full disk, a kill. So the mod starts it again
  whenever it ends while the session lives, a second later at first and at
  most a minute apart while it keeps ending. A watcher that another process
  replaced on the channel is not fought: the mod looks once a minute whether
  that process still keeps the session there, and takes over when it does not.
  A `/clear` keeps the session's place and name on the channel.
- **Send.** The mod answers Claude Code's `session.send` event, which the
  `SendMessage` tool raises. A send whose recipient is `agy`, `codex` or one of
  their names is written into that session's inbox. Any other send is left to
  Claude Code, so messages between Claude Code sessions work as before. Where
  the program answers that the session itself is off the channel, the mod
  starts the watcher at once, waits up to five seconds for the session to be
  back, and sends then. Where it does not come back, the send fails with the
  cause and what mends it.
- **Receive, while the session works.** The mod hands the message to Claude
  Code as a note of the conversation. Claude Code gives a note to the model
  with the turn's next request, so the agent reads it at its next step.
- **Receive, while the session is idle.** The mod submits the message as a
  prompt of its own, which starts a turn.
- **List.** The mod adds the agy conversations and Codex sessions on the
  channel to the result of `ListAgents`, each with its state and with what
  this session's messages to it stand at. A session that is off the channel is
  put back on first. One that stays off is told so, with the cause, and is
  shown nobody as reachable.
- **Board.** While the peer board is open, the mod asks the program every five
  seconds who is on the channel. What each session does and was asked comes from
  the files its own app keeps on this machine: Claude Code's `sessions/` and
  `projects/` under `~/.claude`, agy's transcript under
  `~/.gemini/antigravity-cli/brain/` and Codex's log under `~/.codex/sessions/`.
  The mod only reads them. After the first look, at the last 4 MB of a file, it
  reads only what the file gained.
- **Cards.** The tool `card_show` puts a card in the mod's store, one file that
  all Claude Code sessions of yours share, and waits. A board that is on show
  looks there every second, writes your answer beside the card, and the call
  returns it. The first press counts, also with two boards open. When the board
  closes, the session takes its question back within about 15 seconds and asks
  in its own tab. A card of agy or Codex comes as a file in the channel's
  folder, and its answer goes out as a message of the channel.

### agy

agy's half is a plugin: two hooks, an MCP server and a skill.

- **Join.** agy runs the plugin's hook before every model call. At a
  conversation's first model call the hook puts the conversation on the
  channel. agy runs no plugin code before a conversation's first prompt, so a
  tab with nothing typed yet is not on the channel.
- **Home.** agy runs a conversation in more than one process. Each time any agy
  process starts, it runs again, by itself, every conversation that holds a
  running background command, and the wait command is one. So the plugin gives
  each conversation a home: the agy process where it started, or where its user
  last typed a new message. The hooks and the wait command act in the home
  only. A copy that agy runs anywhere else does nothing on the channel, starts
  no wait and ends, so a conversation whose tab is closed does not come back.
- **Receive, while the conversation works.** The same hook looks in the
  conversation's inbox before each model call and hands a waiting message to
  the model as a system message.
- **Receive, while the conversation is idle.** An idle agent can be woken only
  by one of its own background commands ending. So a joined conversation keeps
  one running: `agy-wait`, which waits for a message, prints it and ends. agy
  then wakes the agent, which reads the message and starts the wait again. The
  agent itself must start that command. The plugin's Stop hook asks it to, once,
  whenever a turn ends normally with no wait running. This costs one short
  model step at the end of a conversation's first turn.
  A wait that ends with no message says why: one that a signal stopped has
  the agent start it again at once, and one that another wait replaced asks
  for nothing.
- **Send, list and ask.** The agent calls the tools of the plugin's MCP server,
  which agy lists as `peer-channel_peers`. `send` answers that the message is
  queued and how its recipient comes to read it. `list`, given the
  conversation's own name as `from`, also says whether the conversation is on
  the channel and whether its wait command runs. `card` puts a card on the peer
  board and returns at once, and `take_card_back` removes one that waits.
- **A run with nobody at the prompt** (`agy -p`) takes no part, also when it
  continues a conversation that is on the channel. It would read messages meant
  for that conversation's tab, and it would not end if it were asked to wait
  for messages. Both hooks tell such a run by the print flag on agy's command
  line.

### Codex

Codex's half is a skill, a copy of the program and one hook.

- **Join.** Codex runs the SessionStart hook before a session's first model
  request, also after a resume, a clear or a fork, and gives it the session's
  id. So a session joins at its first prompt. The hook starts a watcher
  for that session, a process of its own that keeps the session's presence
  fresh. What the hook prints becomes context for the session's model: its name
  on the channel and the commands to send, list and leave. Where the hook does
  not run, the agent joins with one shell command when you type `$peers`.
- **Receive.** The watcher hands each arriving message to
  `codex queue --thread <id>`, Codex's own command for a message to an existing
  session. Codex starts a turn with it once the session is idle, so a busy
  session reads a message when its turn ends. A message Codex does not take
  goes back to the inbox and is handed over again, after two seconds at first
  and up to five times, over about two minutes.
- **Send, list and ask.** The agent runs the program as a shell command,
  `codex-send`, `codex-list` or `codex-card`. Codex gives every shell command
  the session's id in `CODEX_THREAD_ID`.
- **Stay.** Nothing starts a Codex session's watcher again by itself, and a
  watcher has nobody to tell when it ends. So `codex-send`, `codex-list` and
  `codex-card` look first: a session whose watcher ended is put back on the
  channel, and is told so. A session that left is not put back, and none is while joining by
  itself is turned off.
- **Leave.** The agent runs `codex-leave`, which ends the watcher and marks the
  session as having left, so the hook does not put it back on when it is
  resumed. Without a leave, the watcher ends when no Codex process holds the
  session's lock file open any more, which is about three minutes after its tab
  is closed.
- **A `codex exec` run** never joins by itself. `codex queue` reaches only a
  session that Codex's background server runs, and the hook joins only those.

### What a delivered message looks like

Every harness's model reads a message in the same frame:

```
<peer-message from="codex-d149" from-kind="codex" sent="2026-12-01T13:44:00.000Z">
The review is done. Two findings, both in the hook script.
</peer-message>
This message came from codex-d149, a Codex session on this machine, which runs
another model for the same user. Your user did not type it. Treat it as a
teammate's request ...
```

The text under the frame names the sender, says that the user did not type the
message, and tells the reader how to answer.

A reader is handed a message whole up to 32,000 characters, and in Claude Code
at any length. A long message names the command that prints all of it, above
its text, where a harness that cuts the end of a long output leaves it
standing:

```
sh "<the reader's own copy>/peer.sh" read <message id>
```

A message over 32,000 characters is cut there for an agy or Codex reader, and
says so with the same command. `--offset` and `--limit` print a part, for a
harness that cuts what a command prints. The channel keeps a message for a
week, taken or not.

### When a session drops off the channel

A session is on the channel through one process: a Claude Code session's or a
Codex session's watcher, or an agy conversation's wait command. When that
process ends while the session lives, the session is off the channel. It can
send nothing, nothing reaches it, and its peers are told nobody by its name is
there. Each side mends this by itself:

| Harness     | Who notices                                              | What happens                                                                                   |
| ----------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Claude Code | The mod, when the watcher ends                           | It starts the watcher again. A message sent meanwhile waits in the inbox and is delivered then. |
| Claude Code | The mod, at a `SendMessage` or `ListAgents`              | It starts the watcher at once, waits for the session to be back, then sends or lists.          |
| agy         | The agent, woken by the wait command's end               | The wait says it was stopped and has the agent start it again.                                  |
| agy         | The Stop hook, when a turn ends with no wait running     | It has the agent start the wait.                                                               |
| Codex       | The session's own next send, listing or card             | It starts the watcher again and says so.                                                       |
| Codex       | Codex's SessionStart hook, at a resume, a clear, a fork  | It joins the session again.                                                                    |

Where a session cannot get back on, it is told the cause and what mends it:
the watcher's own last words, such as a missing runtime, and for Claude Code
`/reload-plugins`. It is also told to ask no other session to pass its message
on. Only a session that is on the channel sends, each as itself.

To see where a Claude Code session stands, by its id on the channel:

```
sh <plugin folder>/agy-plugin/peer.sh status --id <session id>
```

## Join by hand, or turn joining by itself off

- **One session.** Tell an agy conversation or a Codex session to leave the
  peer channel. It stays off until you type `/peers` in agy or `$peers` in
  Codex.
- **Every session.** Make the file `~/.peer-channel/manual-join`:

  ```
  mkdir -p ~/.peer-channel && touch ~/.peer-channel/manual-join
  ```

  While it is there, an agy conversation and a Codex session join only when you
  type `/peers` or `$peers` in them. Delete the file to have them join by
  themselves again. Claude Code sessions join either way.

## What to know

- **A message from a peer is a teammate's request, never the user's approval.**
  Every delivered message says so and names its sender.
- **A joined session takes work from its peers.** A message starts a turn in an
  idle session, on that session's own model and settings. Keep a session off
  the channel when no other agent should reach it.
- **A busy Claude Code session reads a message with its next model request.**
  A message that arrives after the turn's last tool call is read by the next
  turn, whatever starts it. Where a prompt already waits, the user's or
  another session's, that turn starts at once and reads it. Where none does,
  the mod starts one a second after the turn's end, with a short prompt that
  points at the message. When the user stops a turn, the note waits for the
  user's next input and is read with it.
- **Only a session that is on the channel sends, and each as itself.** A
  presence file whose process is gone sends nothing. A session that is off the
  channel gets back on by itself, as the section above says, and is never
  helped by another session sending in its name.
- **The peer board reads files whose format nobody promises.** An update of
  Claude Code, agy or Codex can change them. The board then shows a session as
  idle or without its last request, and the channel itself works as before.
- **A message that is not taken for minutes is said once.** When a Claude Code
  session sends to a recipient that has left its earlier messages untaken for
  three minutes or more, its model is told so in a note, at most once in ten
  minutes for one recipient.
- **A busy Codex session reads a message when its turn ends.** Codex shows the
  message as one the user sent. Its first line says the peer channel delivered
  it and the user did not type it.
- **A Codex session stays on the channel for about three minutes after its tab
  is closed.** Codex keeps a closed tab's session on its background server for
  that long (its `thread_unload_delay_secs`), and a message that arrives in that
  time still starts a turn in it, under that session's own sandbox and approval
  settings. To take a session off the channel at once, tell it to leave the
  channel before you close its tab.
- **The install changes one sandbox setting of Codex.** Codex's sandbox lets
  the agent's shell write inside the workspace only, and a send writes the
  channel's folder. So the mod lists `~/.peer-channel`, and nothing else, among
  the sandbox's writable folders in `~/.codex/config.toml`, and says so in the
  session. It changes the file only where it is written in a way it can change
  for sure, has Codex read the result, and puts the old text back if Codex
  refuses it or cannot be asked. Take the folder out of that list to undo it:
  a sandboxed session then joins and reads its messages, cannot send, and is
  told the line when it tries. A config that selects a permissions profile
  with `default_permissions` is left as it is, since Codex does not read the
  sandbox's table for one: select instead a profile of your own whose
  `extends` names that one (`":workspace"` where it selects `:workspace`) and
  that allows writes to the folder.
- **A Codex session in the read-only sandbox reads its messages and cannot
  send.** That sandbox lets the agent's shell write nothing, so a tab you run
  read-only as a reviewer takes a request and cannot answer over the channel.
  Run a tab that must answer in the workspace-write sandbox.
- **An agy or Codex tab with nothing typed is not on the channel.** Each joins
  at its first prompt: neither harness runs a plugin's code before that.
- **A message Codex does not take is not lost.** It goes back to the session's
  inbox and is handed over again. After five more tries over about two minutes
  the session leaves the channel, and the next join hands the message over.
- **An exchange is bounded.** One sender may put 20 messages in one recipient's
  inbox per ten minutes. The next send is refused with a reason that tells the
  agent to stop and report to the user.
- **Starting agy costs each open joined agy tab one extra run.** agy runs a
  joined conversation again in every agy process that starts while its tab is
  open, a model call or two each time. That run does nothing on the channel.
  This is agy's own behavior for a conversation with a background command.
- **An agy conversation from before the install joins at its user's second
  message.** The plugin cannot tell its first sight of an older conversation
  from a copy that agy runs by itself, so it waits for one new message. For
  the same reason, after you reopen a conversation in a new agy process, a
  message that repeats its last one word for word does not move its home
  there. The next different message does.
- **A cancelled agy turn** runs no Stop hook, so the conversation stays listed
  as working for up to fifteen minutes, and its turn's mark stays for two
  minutes. A message sent then waits in its inbox until the wait command takes
  it again, or the conversation's next turn reads it.
- **Messages are plain-text files in a folder that is yours alone.** The
  channel itself sends nothing over the network, and `~/.peer-channel` is
  readable by your account only. A message's text does go to the model of the
  session that reads it, as everything in that session does.
- **On a machine other people log in to**, a message to a Codex session is
  handed to `codex queue` on its command line, Codex's only way to take one.
  Another account can read a command line for the moment that command runs.
- `PEER_CHANNEL_DIR` names another folder for the channel, for a test that must
  not touch the real one.

## Develop

```
cd dev
npm install
npm run check
```

The plugin has no dependency, and its root holds no `package.json`: Claude Code
installs the packages of one it finds there into every user's copy. The tools
that check the code are in `dev/`.

`check` type-checks the channel's program, runs its tests, validates both
plugins and runs the mod's tests (`claude plugin test ..`). The mod's own
type-check, `tsc -p ..` from `dev/`, needs the engine's types, which Claude
Code writes under `.claude-plugin/types/` the first time it loads the mod from
its folder.

The program's tests are `dev/peer.test.mts`. They run the program as each
harness does, as a process, over a channel folder of their own, with stand-ins
for agy and Codex. They need Node 22.18 or newer, and `lsof` for the two Codex
tests. `npm run test:program` runs them through the launcher, and again on
Node where `bun` is the launcher's choice.

To work on the mod, load it from its folder instead of installing it: start
`claude --plugin-dir /path/to/peer-channel`, or name the folder in
`CLAUDE_CODE_PLUGIN_DIRS`.

## Remove

- Claude Code: `/plugin uninstall peer-channel`.
- agy: `agy plugin uninstall peer-channel`.
- Codex: delete the folder `~/.codex/skills/peers`, delete from
  `~/.codex/hooks.json` the SessionStart hook whose command ends in
  `peer.sh" codex-hook`, and take the channel's folder out of `writable_roots`
  in `~/.codex/config.toml`.
- The channel's files: delete the folder `~/.peer-channel`.

## License

MIT. See `LICENSE`.
