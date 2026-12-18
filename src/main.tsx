import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import App from './App';
import { isGitHubPages, isNativeApp } from './connection';
import './styles.css';
import { registerOffline } from './offline';

registerOffline();
const Router = isNativeApp() || isGitHubPages() ? HashRouter : BrowserRouter;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Router>
      <App />
    </Router>
  </React.StrictMode>,
);
