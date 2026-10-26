import '@fontsource-variable/anybody/wdth.css';
import '@fontsource-variable/anybody/wdth-italic.css';
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow/700.css';
import './styles/main.css';
import { App } from './app/app';
import { WebGLUnavailableError, webglAvailable } from './engine/renderer';

function fatal(title: string, body: string): void {
  const el = document.getElementById('boot')!;
  el.classList.add('boot-error');
  el.innerHTML = '';
  const h = document.createElement('h1');
  h.textContent = title;
  const p = document.createElement('p');
  p.textContent = body;
  el.append(h, p);
}

async function boot(): Promise<void> {
  const root = document.getElementById('app')!;
  if (!webglAvailable()) {
    fatal('3D graphics are unavailable', 'FOX FIGHTERS needs WebGL. Turn on hardware acceleration in your browser settings, or try a current version of Chrome, Firefox, Edge or Safari.');
    return;
  }
  try {
    const app = new App(root);
    await app.start();
    document.getElementById('boot')?.remove();
  } catch (e) {
    console.error(e);
    if (e instanceof WebGLUnavailableError) fatal('3D graphics are unavailable', e.message);
    else fatal('The game could not start', e instanceof Error ? e.message : String(e));
  }
}

document.addEventListener('fox:context-lost', () => fatal('The graphics context was lost', 'Your browser reset the 3D graphics. Reload the page to keep playing.'));
void boot();
