# Poker Trainer

Texas Hold'em trainer that shows, for every hand type, your exact chance of ending up with it based on your hole cards and the board.

## Modes
- **Play vs Computer:** no-limit Hold'em against 1-5 bots (easy, medium, hard or a mixed table), with your live hand odds beside the table.
- **Odds Practice:** deal a random hand and step through flop, turn and river, or tap any slot to pick exact cards.

## Odds
- Hand odds list (High Card through Royal Flush): exact chance each hand is your best hand by the river, plus "or better". Every possible remaining board is enumerated (2,118,760 boards preflop, in a Web Worker).
- Win / tie / lose chance against random opponents (Monte Carlo, 30,000 runs).

## Run it
```bash
npm install
npm run dev     # local dev server
npm test        # engine tests
npm run build   # production build in dist/
```

## Code
- `src/engine/` – cards, 7-card hand evaluator, odds calculations, worker
- `src/game/` – pure Hold'em game engine (blinds, betting, side pots) and bots. No UI code, so it can run on a server for multiplayer.
- `src/views/`, `src/components/` – UI
