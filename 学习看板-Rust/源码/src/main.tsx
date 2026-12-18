import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MiniTimer } from './components/MiniTimer';
import './index.css';
import './styles/tokens.css';
import './styles/shell.css';
import './styles/today-focus.css';
import './styles/launch.css';
import './styles/review.css';
import './styles/settings-palette.css';
import './styles/timer-notes.css';

const mini = new URLSearchParams(window.location.search).get('mini') === '1';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      {mini ? <MiniTimer /> : <App />}
    </ErrorBoundary>
  </React.StrictMode>,
);
