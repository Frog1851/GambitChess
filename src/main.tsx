import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

// Отключаем стандартное контекстное меню WebView2 во всём приложении,
// оставляя его только для полей ввода (вставка/копирование).
window.addEventListener('contextmenu', (e) => {
  if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
    e.preventDefault();
  }
});

createRoot(document.getElementById('root')!).render(<App />);
