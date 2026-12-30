/** What makes one driver different from another. Skill, the share of the grip he uses, comes on top. */
export interface Character {
  /** 0 waits for a safe chance, 1 dives into any gap, brakes late and follows closely. */
  aggression: number;
  /** 0 never errs, 1 makes a mistake about every half minute, more often under pressure. */
  errors: number;
  /** Room he leaves beside another car on top of the bare minimum, m. */
  room: number;
  /** Seconds he needs to react to the green light. */
  reaction: number;
  /** How far his pace drifts up and down during a race, as a share of his speed. */
  waver: number;
}

/** The autopilot that stands in for the player: tidy, polite and without mistakes. */
export const NEUTRAL: Character = { aggression: 0.45, errors: 0, room: 0.3, reaction: 0.15, waver: 0 };
