import { createRoot } from 'react-dom/client';
import './fuentes.css';
import './styles.css';
import { App } from './App.jsx';
import { iniciarPwa } from './lib/pwa.js';

// Antes de pintar: el aviso de instalación del navegador puede llegar muy pronto y hay que estar escuchando
iniciarPwa();

createRoot(document.getElementById('root')).render(<App />);
