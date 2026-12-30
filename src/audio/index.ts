import type { GameModule } from '../app/module';

/**
 * Placeholder for engine, tyre and impact sound. Everything it needs is there:
 * participants' state (rpm, throttle, wheel slide and surface) every frame and
 * shift / limiter / impact / skid events every step.
 */
export const createAudio = (): GameModule => ({ name: 'audio' });
