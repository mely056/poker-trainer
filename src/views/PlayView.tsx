import { useEffect, useMemo, useState } from 'react';
import { PlayingCard } from '../components/PlayingCard';
import { OddsPanel } from '../components/OddsPanel';
import { useOdds } from '../useOdds';
import type { Spot } from '../engine/sizing';
import { describeRange } from '../engine/ranges';
import { botAction } from '../game/bots';
import {
  type Action,
  applyAction,
  bestHandName,
  type Difficulty,
  type GameState,
  legalActions,
  newGame,
  type Player,
  potTotal,
  startHand,
} from '../game/holdem';

const BOT_NAMES = ['Ava', 'Bruno', 'Chen', 'Dara', 'Eli', 'Femi', 'Gus', 'Hana'];
const HERO = 'you';

// Seat positions (left %, top %) for opponents, going clockwise from the hero's left.
const SEATS: Record<number, [number, number][]> = {
  1: [[50, 9]],
  2: [[16, 22], [84, 22]],
  3: [[9, 50], [50, 8], [91, 50]],
  4: [[9, 58], [26, 9], [74, 9], [91, 58]],
  5: [[8, 64], [13, 18], [50, 7], [87, 18], [92, 64]],
};

type DiffChoice = Difficulty | 'mixed';

interface Settings {
  bots: number;
  difficulty: DiffChoice;
  stack: number;
}

const STREET_LABEL: Record<string, string> = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River', showdown: 'Showdown' };

export function PlayView() {
  const [settings, setSettings] = useState<Settings>({ bots: 3, difficulty: 'medium', stack: 1000 });
  const [game, setGame] = useState<GameState | null>(null);
  const [showOdds, setShowOdds] = useState(true);
  const [showLog, setShowLog] = useState(false);

  const start = () => {
    const diffs: Difficulty[] = ['easy', 'medium', 'hard'];
    const g = newGame({
      players: [
        { id: HERO, name: 'You', isBot: false },
        ...Array.from({ length: settings.bots }, (_, i) => ({
          id: `bot${i}`,
          name: BOT_NAMES[i],
          isBot: true,
          difficulty: settings.difficulty === 'mixed' ? diffs[i % 3] : settings.difficulty,
        })),
      ],
      startingStack: settings.stack,
      smallBlind: 5,
      bigBlind: 10,
    });
    setGame(startHand(g));
  };

  // Let bots take their turns with a short pause so you can follow the action.
  useEffect(() => {
    if (!game || game.handOver || game.toAct < 0) return;
    const p = game.players[game.toAct];
    if (!p.isBot) return;
    const t = setTimeout(() => setGame((g) => (g && g.toAct === game.toAct && !g.handOver ? applyAction(g, botAction(g)) : g)), 750);
    return () => clearTimeout(t);
  }, [game]);

  const hero = game?.players.find((p) => p.id === HERO);
  const heroOut = !!game && game.handOver && hero!.stack === 0;
  const heroWonAll = !!game && game.handOver && game.players.every((p) => p.id === HERO || p.stack === 0);
  const opponentsLive = game ? game.players.filter((p) => p.id !== HERO && !p.out && !p.folded).length : 0;
  const heroInHand = !!hero && !hero.out && hero.hole.length === 2;
  const liveOpps = game ? game.players.filter((p) => p.id !== HERO && !p.out && !p.folded) : [];
  const histories = liveOpps.map((p) => ({ raises: p.handRaises, calls: p.handCalls }));
  const rangeNotes = liveOpps.map((p) => `${p.name}: ${describeRange({ raises: p.handRaises, calls: p.handCalls })}`);
  const heroTurnNow = !!game && !game.handOver && game.players[game.toAct]?.id === HERO;
  let spot: Spot | undefined;
  if (game && heroTurnNow) {
    const legal = legalActions(game)!;
    spot = {
      pot: potTotal(game),
      myBet: hero!.bet,
      currentBet: game.currentBet,
      minRaiseTo: legal.minRaiseTo,
      maxRaiseTo: legal.canRaise ? legal.maxRaiseTo : game.currentBet,
      bigBlind: game.bigBlind,
      callers: game.street === 'preflop' ? game.players.filter((p) => p.lastAction?.startsWith('Call')).length : 0,
    };
  }
  const { odds, equity, advice, loading } = useOdds(showOdds && heroInHand && !hero!.folded ? hero!.hole : [], game?.board ?? [], histories, spot, hero ? { raises: hero.handRaises, calls: hero.handCalls } : undefined);

  if (!game) return <Setup settings={settings} setSettings={setSettings} onStart={start} />;

  const heroTurn = !game.handOver && game.players[game.toAct]?.id === HERO;
  const others = game.players.filter((p) => p.id !== HERO);
  const seats = SEATS[others.length];
  const winners = new Set(game.results.flatMap((r) => r.winners));
  const reveal = game.handOver && game.street === 'showdown';

  return (
    <main className="layout">
      <section className="table-area">
        <div className="felt play">
          {others.map((p, i) => (
            <Seat key={p.id} p={p} game={game} pos={seats[i]} reveal={reveal} winner={winners.has(p.id)} />
          ))}

          <div className="center">
            <div className="pot">Pot {potTotal(game).toLocaleString()}</div>
            <div className="board">
              {Array.from({ length: 5 }, (_, i) => (
                <PlayingCard key={i} card={game.board[i] ?? null} label="" />
              ))}
            </div>
            <div className="street">{STREET_LABEL[game.street]} · Hand #{game.handNumber}</div>
          </div>

          <Seat p={hero!} game={game} pos={[50, 86]} reveal winner={winners.has(HERO)} hero />
        </div>

        {game.handOver ? (
          <div className="result-bar">
            <p className="result-text">{game.log[game.log.length - 1]}</p>
            {heroOut ? (
              <>
                <p className="subtle">You're out of chips.</p>
                <button type="button" className="btn primary" onClick={() => setGame(null)}>New game</button>
              </>
            ) : heroWonAll ? (
              <>
                <p className="result-text">🏆 You won every chip at the table!</p>
                <button type="button" className="btn primary" onClick={() => setGame(null)}>New game</button>
              </>
            ) : (
              <button type="button" className="btn primary" onClick={() => setGame((g) => (g ? startHand(g) : g))}>Next hand</button>
            )}
          </div>
        ) : heroTurn ? (
          <ActionBar game={game} suggestedTo={advice?.move === 'Raise' ? advice.raiseTo : undefined} onAction={(a) => setGame((g) => (g ? applyAction(g, a) : g))} />
        ) : (
          <div className="result-bar subtle">{hero!.folded ? 'You folded. ' : ''}Waiting for {game.players[game.toAct]?.name}…</div>
        )}

        <div className="controls">
          <label className="toggle"><input type="checkbox" checked={showOdds} onChange={(e) => setShowOdds(e.target.checked)} /> Show my odds</label>
          <label className="toggle"><input type="checkbox" checked={showLog} onChange={(e) => setShowLog(e.target.checked)} /> Hand history</label>
          <button type="button" className="btn ghost" style={{ marginLeft: 'auto' }} onClick={() => setGame(null)}>Quit game</button>
        </div>
        {showLog && (
          <ol className="log">
            {game.log.map((l, i) => <li key={i}>{l}</li>)}
          </ol>
        )}
      </section>

      {showOdds && (
        <OddsPanel
          odds={heroInHand && !hero!.folded ? odds : null}
          equity={equity}
          rangeNotes={rangeNotes}
          loading={loading}
          opponents={Math.max(opponentsLive, 1)}
          stage={STREET_LABEL[game.street]}
          advice={heroTurn ? advice : null}
        />
      )}
    </main>
  );
}

function Seat({ p, game, pos, reveal, winner, hero }: { p: Player; game: GameState; pos: [number, number]; reveal: boolean; winner: boolean; hero?: boolean }) {
  const isDealer = game.players[game.dealer]?.id === p.id;
  const acting = !game.handOver && game.players[game.toAct]?.id === p.id;
  const showCards = hero || (reveal && !p.folded);
  const handName = showCards && !p.folded ? bestHandName(p, game.board) : null;
  const cls = ['seat', hero ? 'hero-seat' : '', acting ? 'acting' : '', p.folded ? 'folded' : '', p.out ? 'out' : '', winner && game.handOver ? 'winner' : ''].join(' ');
  return (
    <div className={cls} style={{ left: `${pos[0]}%`, top: `${pos[1]}%` }}>
      <div className="seat-cards">
        {p.out || (p.folded && !hero) ? null : p.hole.length ? (
          p.hole.map((c, i) => <PlayingCard key={i} card={showCards ? c : null} faceDown={!showCards} small={!hero} />)
        ) : null}
      </div>
      <div className="seat-info">
        <div className="seat-name">
          {p.name}
          {isDealer && <span className="dealer-btn" title="Dealer">D</span>}
          {p.isBot && p.difficulty && <span className={`diff ${p.difficulty}`}>{p.difficulty}</span>}
        </div>
        <div className="seat-stack">{p.out ? 'Out' : p.stack.toLocaleString()}</div>
        {(p.lastAction || p.bet > 0) && !p.out && <div className="seat-action">{p.lastAction ?? `Bet ${p.bet}`}</div>}
        {handName && <div className="seat-hand">{handName}</div>}
      </div>
    </div>
  );
}

function ActionBar({ game, onAction, suggestedTo }: { game: GameState; onAction: (a: Action) => void; suggestedTo?: number }) {
  const legal = legalActions(game)!;
  const pot = potTotal(game);
  const potRaise = (frac: number) => Math.min(Math.max(game.currentBet + Math.round((pot + legal.callAmount) * frac), legal.minRaiseTo), legal.maxRaiseTo);
  const [amount, setAmount] = useState(legal.minRaiseTo);
  // Reset the slider when it's a new decision.
  const key = `${game.handNumber}-${game.street}-${game.currentBet}`;
  useEffect(() => setAmount(suggestedTo ?? legal.minRaiseTo), [key, legal.minRaiseTo, suggestedTo]);
  const presets = useMemo(
    () => [
      ...(suggestedTo ? ([['Suggested', suggestedTo]] as const) : []),
      ['Min', legal.minRaiseTo],
      ['½ Pot', potRaise(0.5)],
      ['Pot', potRaise(1)],
      ['All-in', legal.maxRaiseTo],
    ] as const,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, legal.minRaiseTo, legal.maxRaiseTo, suggestedTo],
  );
  const raiseWord = game.currentBet === 0 ? 'Bet' : 'Raise to';
  const allIn = amount >= legal.maxRaiseTo;

  return (
    <div className="action-bar">
      <div className="main-actions">
        {legal.canFold && <button type="button" className="btn danger" onClick={() => onAction({ type: 'fold' })}>Fold</button>}
        {legal.canCheck ? (
          <button type="button" className="btn" onClick={() => onAction({ type: 'check' })}>Check</button>
        ) : (
          <button type="button" className="btn" onClick={() => onAction({ type: 'call' })}>Call {legal.callAmount}</button>
        )}
        {legal.canRaise && (
          <button type="button" className="btn primary" onClick={() => onAction({ type: 'raise', to: amount })}>
            {allIn ? `All-in ${legal.maxRaiseTo}` : `${raiseWord} ${amount}`}
          </button>
        )}
      </div>
      {legal.canRaise && legal.maxRaiseTo > legal.minRaiseTo && (
        <div className="raise-controls">
          <input
            type="range"
            min={legal.minRaiseTo}
            max={legal.maxRaiseTo}
            step={5}
            value={amount}
            onChange={(e) => setAmount(Number(e.target.value))}
            aria-label="Raise amount"
          />
          <div className="presets">
            {presets.map(([label, v]) => (
              <button type="button" key={label} className="btn small" onClick={() => setAmount(v)}>{label}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Setup({ settings, setSettings, onStart }: { settings: Settings; setSettings: (s: Settings) => void; onStart: () => void }) {
  return (
    <main className="setup">
      <h2>Play Texas Hold'em vs the computer</h2>
      <p className="subtle">No-limit, blinds 5/10. Your live hand odds show beside the table while you play.</p>
      <div className="setup-grid">
        <label>
          Opponents
          <select value={settings.bots} onChange={(e) => setSettings({ ...settings, bots: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label>
          Difficulty
          <select value={settings.difficulty} onChange={(e) => setSettings({ ...settings, difficulty: e.target.value as DiffChoice })}>
            <option value="easy">Easy: loose, calls too much</option>
            <option value="medium">Medium: plays solid odds</option>
            <option value="hard">Hard: adapts and bluffs</option>
            <option value="mixed">Mixed table</option>
          </select>
        </label>
        <label>
          Starting chips
          <select value={settings.stack} onChange={(e) => setSettings({ ...settings, stack: Number(e.target.value) })}>
            <option value={500}>500 (50 big blinds)</option>
            <option value={1000}>1,000 (100 big blinds)</option>
            <option value={2000}>2,000 (200 big blinds)</option>
          </select>
        </label>
      </div>
      <button type="button" className="btn primary big" onClick={onStart}>Deal me in</button>
    </main>
  );
}
