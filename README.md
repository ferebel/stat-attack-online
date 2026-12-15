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
- **Meme sounds:** 66 meme clips (Brazilian memes and classic meme sound effects) play at the
  big moments: the game starting, someone joining, your turn, winning or losing a round, a draw,
  the Joker, every Modo Brasil card (the Tio do Pavê gets laughs or crickets), and the end of
  the game. Each moment has its own clips, and each clip says how well it fits (3 = perfect,
  2 = good, 1 = now and then). They come out of a shuffled bag, so every clip of a moment plays
  before any of them repeats, the best fits come up most, and the same clip never plays twice in
  a row. Buttons, cards and countdowns only make tiny clicks and beeps. Try every clip on the
  How to play page.
  - Clips are in `assets/sounds/`, listed in `js/clips.js` with their moments. They are made from
    the two meme packs by
    `python3 tools/build_sounds.py /folder/with/memes /folder/with/meme-sound-effects` (needs
    ffmpeg). It cuts and levels each clip; the table at the top of that file gives each clip's
    name, where to cut it and which moments it fits. `js/sound.js` plays them.
- **Buy Eduardo a pen:** an optional tip link to [Eduardo's Ko-fi page](https://ko-fi.com/eduardofr)
  on the home screen and the About page. The game stays completely free; tips pay for his pens,
  markers and paper. The link just opens Ko-fi, which handles the payment.
- **Visit counts:** [GoatCounter](https://www.goatcounter.com) counts visits anonymously (no
  cookies, nothing personal) at https://statattack.goatcounter.com, plus a few game events:
  `game-vs-computer`, `room-created`, `room-joined`, `game-online`, `game-finished`,
  `invite-link` and `buy-pen-click`. The counting code is `js/stats.js`; GoatCounter's small
  script is kept in `vendor/goatcounter-count.js`. Room codes are never sent, and a copy running
  on your own computer is not counted. To stop counting your own visits on a device, open the
  game's address with `#toggle-goatcounter` at the end.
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
- `js/app.js`: screens and buttons. `js/net.js`: rooms. `js/sound.js`: meme clips and clicks.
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
