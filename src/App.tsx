import { useState } from 'react';
import { PracticeView } from './views/PracticeView';
import { PlayView } from './views/PlayView';

type Mode = 'play' | 'practice';

export default function App() {
  const [mode, setMode] = useState<Mode>('play');
  return (
    <div className="app">
      <header className="top">
        <h1>
          <span className="logo">♠</span> Poker Trainer
        </h1>
        <nav className="tabs" aria-label="Game mode">
          <button type="button" className={mode === 'play' ? 'active' : ''} onClick={() => setMode('play')}>Play vs Computer</button>
          <button type="button" className={mode === 'practice' ? 'active' : ''} onClick={() => setMode('practice')}>Odds Practice</button>
        </nav>
      </header>
      {/* Keep both mounted so switching tabs doesn't lose a game in progress. */}
      <div hidden={mode !== 'play'}><PlayView /></div>
      <div hidden={mode !== 'practice'}><PracticeView /></div>
    </div>
  );
}
