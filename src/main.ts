import '@fontsource-variable/sofia-sans-extra-condensed/wght.css';
import '@fontsource-variable/sofia-sans-extra-condensed/wght-italic.css';
import './ui/fonts/schwa.css';
import './ui/style.css';
import './ui/menu.css';
import { App } from './app/app';
import { installHook } from './debug/hook';
import { T, TITLE, preferred, speak } from './i18n';
import { el } from './ui/dom';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const ui = document.querySelector<HTMLElement>('#ui')!;
const card = (...body: (Node | string)[]): void => ui.replaceChildren(el('div.loading', {}, el('strong', {}, TITLE), ...body));

function start(): void {
  card(el('span', {}, T.loading));
  // Let the loading screen paint before the track is built. Not rAF: a background tab never gets one.
  setTimeout(() => {
    let app: App;
    try {
      app = new App(canvas, ui);
    } catch (e) {
      // Without a graphics driver there is no WebGL 2, and the card would stay on "loading" forever.
      card(el('span', {}, T.gate.broken));
      throw e;
    }
    installHook(app);
    void app.init();
  }, 30);
}

function greet(): void {
  // A phone would load the whole city only to find that it has no keys to drive with.
  if (matchMedia('(hover: none) and (pointer: coarse)').matches && !navigator.getGamepads().some(Boolean)) {
    const go = el('button.gate', { type: 'button' }, T.gate.touchGo);
    go.addEventListener('click', start);
    card(el('span', {}, T.gate.touch), go);
  } else start();
}

card();
// When the texts of a language cannot be had, the game goes on in English.
void speak(preferred()).catch(() => {}).then(greet);
