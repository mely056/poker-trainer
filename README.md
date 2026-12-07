# Poker Trainer

Texas Hold'em trainer that shows, for every hand type, your exact chance of ending up with it based on your hole cards and the board.

## Features (step 1)
- Practice table: deal a random hand and step through flop, turn and river, or tap any slot to pick exact cards.
- Hand odds list (High Card through Royal Flush): exact chance each hand is your best hand by the river, plus "or better". Every possible remaining board is enumerated (2,118,760 boards preflop, in a Web Worker).
- Win / tie / lose chance against 0-8 random opponents (Monte Carlo, 30,000 runs).

## Run it
```bash
npm install
npm run dev     # local dev server
npm test        # engine tests
npm run build   # production build in dist/
```

## Code
- `src/engine/` – cards, 7-card hand evaluator, odds calculations, worker
- `src/components/` – table, cards, odds panel, card picker
