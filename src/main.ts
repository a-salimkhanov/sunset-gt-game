import '@fontsource-variable/sofia-sans-extra-condensed/wght.css';
import '@fontsource-variable/sofia-sans-extra-condensed/wght-italic.css';
import './ui/style.css';
import './ui/menu.css';
import { App } from './app/app';
import { installHook } from './debug/hook';
import { el } from './ui/dom';
import { T } from './ui/strings';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const ui = document.querySelector<HTMLElement>('#ui')!;
ui.replaceChildren(el('div.loading', {}, el('strong', {}, T.title), el('span', {}, T.loading)));

// Let the loading screen paint before the track is built. Not rAF: a background tab never gets one.
setTimeout(() => {
  const app = new App(canvas, ui);
  installHook(app);
  void app.init();
}, 30);
