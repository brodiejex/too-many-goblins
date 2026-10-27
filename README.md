# 👺 Too Many Goblins

A cooperative board game for 1–4 players. Goblins are pouring out of four
warrens and overrunning the kingdom. Work together as a team of heroes to bonk
them back, keep the villages standing, and collapse every warren before the
kingdom has, well, too many goblins.

Everyone wins or loses together.

## How to play it

Double-click `index.html` to open it in your web browser. Nothing to install.

- **1–4 players**: any mix of people and computer heroes, 1 to 4 heroes in all.
- **Solo**: tap *Solo* on the setup screen to play 2 heroes yourself, taking
  turns as each one.
- **Same device**: pass the device around. There's nothing secret in this game.
- **Online**: one person chooses *Host an online game* and shares the 4-letter
  room code (or invite link). Everyone else chooses *Join an online game*,
  picks a hero in the room, and plays it on their own turn. Everyone sees the
  whole board.
- **Undo**: ↩️ takes back your actions until your turn ends. Hero actions never
  reveal anything new, so there's nothing to cheat with.
- **Moving**: tap a glowing territory on the map, or one of the buttons under
  *Move*. Tap any other territory to see what's there.

After every hero's turn, a report shows the War Horn card and what the goblins
did. When a computer hero goes next, it closes by itself after a few seconds.

## How online play works

The host's browser runs the game and sends everyone the board. Devices connect
directly to each other using [PeerJS](https://peerjs.com/) (WebRTC); PeerJS's
free public server only helps them find each other. The host must keep the
page open while playing.

- If a player's connection drops, they can rejoin with the same name and room
  code. Meanwhile the host can tap *Let a computer play* on their hero, and
  *Back to …* to hand it back.
- Online play needs the game served from a web address (for example Netlify),
  not opened as a file, so other devices can reach it.
- A few strict networks (some school or office Wi-Fi) block direct connections.

## The rules

### The kingdom

The map has the **Capital, Kingsmeet**, in the middle, surrounded by four
regions: 🏔️ Ironpeaks, 🌲 Thornwood, 🐸 Fenmarsh and 🐑 Greyhills. Each region
has 5 territories joined by roads:

- 2 **villages**, where heroes gather supplies
- 1 goblin **warren** on the far edge, 3 steps from the Capital
- 2 plain territories

A territory holds 0 to 3 goblins.

### Setting up

- All heroes start in the Capital with 2 supplies each.
- Six random territories start with goblins: two get 3, two get 2 and two get 1.

### Your turn: 4 actions

Do any mix of these, the same one more than once if you like:

| Action | What it does |
|---|---|
| **Move** | Go along a road to a neighboring territory. |
| **Bonk** | Knock 1 goblin out of your territory. |
| **Gather** | In a village with no goblins, take 1 supply. You can carry 6. |
| **Build a palisade** | Pay 1 supply. Goblins can't spill into this territory (see Rampage). Not in the Capital. 6 in the box. |
| **Rebuild** | In a burned village with no goblins, pay 2 supplies to rebuild it. |
| **Give** | Give 1 supply to a hero in the same territory. |
| **Beat a Goblin Mob** | Uses 2 actions. Removes a Goblin Mob from your territory. |
| **Collapse the warren** | At a warren with no goblins and no Mob, pay 3 supplies. That warren is gone for good. |

You can end your turn early.

### The goblins' turn

After **every** hero's turn, the goblins go:

1. **Turn over a War Horn card** and do what it says (see below).
2. **Raid**: turn over raid cards, each naming a territory, and add 1 goblin
   there. How many cards you turn over goes up with every WAR HORN!:
   1 → 2 → 2 → 2 → 3 → 3 → 3. A raid on a collapsed warren does nothing.
3. **Goblin Mobs** 🐗 **march** one step along the road toward the Capital, and leave
   1 goblin where they land. A palisade in the way gets smashed instead, and
   the Mob stays put. A Mob that reaches the Capital batters the gate (−1) and
   is gone. A brand-new Mob waits a turn before it starts marching.

### Rampage!

When a territory with 3 goblins gets another one, it **Rampages**:

- Add 1 to the Rampage count.
- If there's a village there, it **burns down**. No gathering until it's rebuilt.
- 1 goblin spills into **every neighboring territory**, except ones with a
  palisade. That can make them Rampage too. Each territory Rampages at most
  once per chain.
- Goblins spilling into a full Capital batter its gate instead (−1).

### War Horn cards

| Card | How many | What happens |
|---|---|---|
| 📯 **WAR HORN!** | depends on difficulty | Raids get bigger from now on, and a **Goblin Mob** comes out of a random open warren. |
| 🌙 All Quiet | 5 | Nothing extra. |
| 🍗 Goblin Feast | 2 | The goblins stop to eat. No raids this time. |
| 🛒 Supply Wagon | 3 | Every hero gets 1 supply. |
| 🌧️ Muddy Roads | 2 | Goblin Mobs are stuck and don't march. |
| 🤫 Sneaky Goblins | 3 | One extra raid this time. |
| 🕳️ Tunnel Rumble | 2 | 1 goblin pops out of every open warren. |

The War Horns are spread out through the deck. It's shuffled into piles, with
one War Horn in each pile.

### Winning and losing

**You win** the moment the last warren collapses.

**You lose** if any of these happen:

- The Rampage count reaches the limit (8 on Easy, 7 on Normal, 6 on Hard).
- The Capital gate is battered 3 times.
- Every village has burned down.
- A War Horn card is needed and the deck is empty: the Goblin King has arrived!

### Heroes

Each hero has one special power. Pick different ones.

| Hero | Power |
|---|---|
| 🛡️ Knight | Bonks 2 goblins at a time, and beats a Goblin Mob with 1 action instead of 2. |
| 🧙 Wizard | One Bonk clears every goblin in the territory. |
| 🏹 Ranger | Moves up to 2 territories with one Move. |
| 🔨 Smith | Builds palisades for free. |
| 🎻 Bard | Gathers 2 supplies instead of 1. Villagers love a song. |
| ✨ Cleric | Rebuilds burned villages for free. |

### Difficulty

| | Easy | Normal | Hard |
|---|---|---|---|
| Rampages that lose | 8 | 7 | 6 |
| War Horns: 1 hero | 6 | 8 | 9 |
| War Horns: 2 heroes | 5 | 6 | 7 |
| War Horns: 3 heroes | 3 | 4 | 5 |
| War Horns: 4 heroes | 2 | 3 | 4 |

Bigger teams face fewer War Horns because they split their supplies more ways.
The numbers were tuned by playing thousands of games with computer heroes, who
win about 65% of the time on Easy, 55% on Normal and 37% on Hard. A team of
people who plan together should do better.

## Files

| File | What it does |
|---|---|
| `rules.js` | The game rules: map, actions, goblin turns, winning and losing. No screen code. |
| `bots.js` | How computer heroes choose their actions. |
| `game.js` | The screens and buttons, for both same-device and online games. |
| `online.js` | Connects devices for online play. |
| `style.css` | Colors, the map and layout. |
| `tests/tests.html` | Open in a browser to run the rules checks. |
