# STAT ATTACK! Online

The STAT ATTACK! card game, playable in a web browser with friends or against the computer.
It works on phones, tablets and computers. Nobody needs an account or a download.

**Play it here:** https://ferebel.github.io/stat-attack-online/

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
- **Card stories:** tap any card (in the collection, your card in a game, the cards in a
  showdown, or a meme card) to see it big with a silly story about that character.
- **English (UK) or Português (BR):** tap the flag at the top of any screen. Cards, buttons,
  jokes and computer players all switch language. The choice is remembered, and phones set to
  Portuguese start in Portuguese. Friends in one room can each play in their own language.
- **Speed** (set by whoever starts the game): 🐢 Slow, 🙂 Normal or ⚡ Fast. This sets how long
  computer players think and how long the showdown stays on screen. Pressing NEXT always moves
  on straight away.
- Game length: Quick (15 rounds, most cards wins), Normal (30 rounds), or Epic (until someone
  has every card).
- If someone drops out, the computer plays their cards until they rejoin.
- Card collection and how-to-play pages, plus sound effects with a mute button.
- **Silly sounds:** after each round the winner hears a random happy sound (air horn, ta-da,
  crowd cheer…) and everyone who lost gets a random crazy one (sad trombone, boing, bonk…).
  On devices with a voice, a robot sometimes shouts a line instead ("Wooow!", "Você perdeu!").
  The family's own meme sounds (⭐) are mixed in and come up about half the time. Try them all
  on the How to play page.
  - Made-up sounds are in `js/sound.js`.
  - Meme clips are in `assets/sounds/`, listed in `js/clips.js`. They are made from the
    original audio files by `python3 tools/build_sounds.py /folder/with/the/originals` (needs
    ffmpeg). It trims and levels each clip; the table at the top of that file says which clip
    is for winners or losers, its name, and where to cut a long one.
- **About the game:** the story of the game, a gallery of Eduardo's original hand-drawn cards
  next to the finished cards, and the credits.
- There's no chat, so only people with the room code can join.

## GitHub Pages

The game is published from the **main** branch, folder **/ (root)** (**Settings → Pages**).
Every push to main updates it within a minute or two.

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
- `js/i18n.js`: every word on screen in English and Portuguese, plus the computer players'
  names and the Tio do Pavê jokes. `js/lore.js`: the card stories in both languages.
- `js/cards.js` and `assets/` are made by `tools/build_assets.py` from the print project.
  Draw both sets of card faces first, then build:
  ```
  cd /path/to/stat-attack-cards
  python3 make_cards.py                  # English cards
  CARD_LANG=pt python3 make_cards.py     # Portuguese cards
  python3 /path/to/stat-attack-online/tools/build_assets.py /path/to/stat-attack-cards
  ```
  (needs Pillow). Card names in Portuguese are in the `PT` table at the end of `cards_data.py`.
- The About page's gallery (`assets/drawings/`, `js/drawings.js`) is made from the photos in
  the print project by `python3 tools/build_drawings.py /path/to/stat-attack-cards`. It crops
  each photo to the paper and removes photo metadata. Which photo is which card is listed at the
  top of that file. The credits and the About text are in `js/i18n.js`.
- `npm run check:live` checks the published game in a real browser (needs Playwright).
- To test online play on one computer:
  - Run a local PeerJS server on port 9000.
  - Serve this folder.
  - Open `http://localhost:8080/?peer=localhost:9000` in two browser windows.

## Credits

- Created by **Eduardo FR**: cards, characters, names, stats and the original drawings.
- Coding: Felipe R (with Claude support). Engine: Claude.
- Support: Estela FR and Alice FR.
- Card art made with AI (Google Gemini) from Eduardo's drawings.
- Fonts:
  - Luckiest Guy by Astigmatic (Apache License 2.0)
  - Lilita One by Juan Montoreano (SIL Open Font License)
  - Licences are in `fonts/`.
- PeerJS: MIT licence, in `vendor/`.
