# STAT ATTACK! Online

The STAT ATTACK! card game, playable in a web browser with friends or against the computer.
It works on phones, tablets and computers. Nobody needs an account or a download.

**Play it here:** https://ferebel.github.io/stat-attack-online/ (once GitHub Pages is turned on: see below)

## What's in it

- **Play with friends:** one person creates a room and gets a 4-letter code. Friends type the
  code (or open the shared link) to join. Up to 6 players.
- **Play vs computer:** computer players are characters from the cards (Daddy Bot,
  Capybara King, Astro-Nan…).
- All 58 character cards, the Joker (a coin flip: heads it wins, tails it loses) and the
  gold legendary cards.
- **Modo Brasil** (on or off): the 6 green meme cards become on-screen mini-games for everyone:
  - Caneta Azul: tap to sing; the slowest singer gives a card.
  - Biscoito ou Bolacha: everyone picks one; matching the owner costs a card.
  - O Forninho Caiu: everyone puts a card in the middle.
  - Tio do Pavê: a joke; if anyone laughs, everyone pays up.
  - Sextou: lowest number wins the next round.
  - A Calculadora Confusa: add up all 3 stats next round.
  - A meme never takes your very last card.
- Game length: Quick (15 rounds, most cards wins), Normal (30 rounds), or Epic (until someone
  has every card).
- If someone drops out, the computer plays their cards until they rejoin.
- Card collection and how-to-play pages, plus sound effects with a mute button.
- There's no chat, so only people with the room code can join.

## Turn on GitHub Pages (one time)

1. On GitHub, open this repository and go to **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Choose branch **main** and folder **/ (root)**, then press **Save**.
4. After a minute or two the game is live at `https://ferebel.github.io/stat-attack-online/`.

## How online play works

The game uses [PeerJS](https://peerjs.com) (WebRTC). The person who creates the room runs the
game in their browser, and the other players connect straight to them. PeerJS's free public
server is only used to find each other. That means:

- The room creator should keep the game open on screen while playing. If their device sleeps or
  they switch apps, the game pauses for everyone.
- On a few strict networks (some schools or offices) the connection can be blocked. Playing vs
  computer always works.

## For grown-ups who want to change things

- `js/engine.js`: all the game rules (no screen code). The tests are in `tests/`:
  `npm test` (Node 20+).
- `js/app.js`: screens and buttons. `js/net.js`: rooms. `js/sound.js`: sound effects.
- `js/cards.js` and `assets/` are made by `tools/build_assets.py` from the print project:
  `python3 tools/build_assets.py /path/to/stat-attack-cards` (needs Pillow).
- To test online play on one computer:
  - Run a local PeerJS server on port 9000.
  - Serve this folder.
  - Open `http://localhost:8080/?peer=localhost:9000` in two browser windows.

## Credits

- Cards, characters, names and stats: invented by an 8-year-old card designer.
- Art made with AI from his drawings.
- Fonts:
  - Luckiest Guy (Apache License 2.0)
  - Lilita One (SIL Open Font License)
  - Licences are in `fonts/`.
- PeerJS: MIT licence, in `vendor/`.
