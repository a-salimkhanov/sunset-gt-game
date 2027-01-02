import { createAudio } from '../audio';
import { createCareer } from '../career';
import { createFx } from '../fx';
import { Ghosts } from '../ghost/module';
import { createOnline } from '../net/module';
import { createReplay } from '../replay';
import type { GameModule } from './module';

/** Every feature module, in the order their hooks run. */
export const createModules = (): GameModule[] => [createReplay(), createFx(), createAudio(), new Ghosts(), createCareer(), createOnline()];
