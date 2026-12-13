import { MenuProvider } from '@react-fancy-menus/core';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './globals.css';
import '@react-fancy-menus/core/runtime.css';
import '@react-fancy-grid/core/runtime.css';

createRoot(document.getElementById('root')!).render(
	<StrictMode>
		<MenuProvider>
			<App />
		</MenuProvider>
	</StrictMode>
);
