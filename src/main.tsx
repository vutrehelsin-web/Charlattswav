import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { applyThemeToDocument, resolveInitialTheme } from './utils/theme.ts';

const initialTheme = resolveInitialTheme(
  typeof window !== 'undefined' ? window.localStorage : null,
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
);
applyThemeToDocument(initialTheme);

createRoot(document.getElementById('root')!).render(<App initialTheme={initialTheme} />);
