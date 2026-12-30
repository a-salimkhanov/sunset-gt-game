/**
 * Physical description of a car. Pure data in SI units; every car lives in
 * src/data/cars/*.json. Tuning is expected to be a pure function
 * (CarSpec, parts) => CarSpec, so keep this JSON-serialisable.
 */
export type DriveLayout = 'FWD' | 'RWD' | 'AWD';

export interface AxleSpec {
  /** Distance between the wheel centre planes, m. */
  track: number;
  /** Spring rate at the wheel, N/m. */
  springRate: number;
  /** Damping at the wheel, N·s/m. */
  bump: number;
  rebound: number;
  /** Anti-roll bar rate at the wheel: force per metre of left/right travel difference, N/m. */
  antiRoll: number;
  /** Travel from static ride height to the bump stop, m. */
  bumpTravel: number;
}

export interface TireSpec {
  /** Peak friction coefficient on dry asphalt at the nominal load. */
  mu: number;
  /** Longitudinal friction relative to lateral. */
  longGrip: number;
  /** Grip lost per unit of relative overload: mu * (1 - k * (Fz/Fz0 - 1)). */
  loadSensitivity: number;
  /** Slip ratio at peak longitudinal force. */
  peakSlipRatio: number;
  /** Slip angle at peak lateral force, rad. */
  peakSlipAngle: number;
  /** Pacejka C. 1.3 keeps ~89 % of the peak in a full slide, 1.5 keeps ~71 %. */
  shape: number;
  /** Relaxation lengths, m. */
  relaxLong: number;
  relaxLat: number;
  rollingResistance: number;
  /** Grip on gravel relative to a road tyre, 1 when left out. */
  gravel?: number;
}

export interface DifferentialSpec {
  /** Constant locking torque, N·m. 0 with lock 0 is an open differential. */
  preload: number;
  /** Extra locking torque per N·m of input torque, on power and on overrun. */
  lockPower: number;
  lockCoast: number;
}

export interface CarSpec {
  id: string;
  /** Maker and model shown in the UI. Invented names only. */
  maker: string;
  name: string;
  year: number;
  layout: DriveLayout;
  /** GLB under public/models, and the default paint, #rrggbb. */
  model: string;
  paint: string;
  /** Set up for a dirt track by `gravelKit`: other tyres and springs, more ground clearance. */
  kit?: 'gravel';
  /** How much higher than from the factory the body stands, m. Physics has it in `cgHeight` and `clearance` already; the view needs it to raise the body. */
  lift?: number;

  /** Kerb mass with driver, kg. */
  mass: number;
  /** Fraction of the static weight on the front axle. */
  frontWeight: number;
  wheelbase: number;
  /** Height of the centre of mass above the road at rest, m. */
  cgHeight: number;
  /** Moments of inertia about the car axes, kg·m². */
  inertia: { pitch: number; yaw: number; roll: number };
  /** Collision box, m. `centerZ` is its middle relative to the wheelbase middle. */
  body: { length: number; width: number; height: number; clearance: number; centerZ: number };

  suspension: { front: AxleSpec; rear: AxleSpec };
  wheel: { radius: number; width: number; inertia: number };
  /** One entry per axle, so staggered setups are possible. */
  tires: { front: TireSpec; rear: TireSpec };

  engine: {
    /** Full-throttle torque at the crank: [rpm, N·m]. */
    torque: [number, number][];
    idleRpm: number;
    /** Where the needle turns red and the automatic shifts at full throttle. */
    redlineRpm: number;
    limiterRpm: number;
    /** Crank + flywheel, kg·m². */
    inertia: number;
    /** Overrun torque: base + slope * rpm/1000, N·m. */
    brakingBase: number;
    brakingSlope: number;
    /** Turbo lag time constant, s. 0 for a naturally aspirated engine. */
    turboLag: number;
  };

  gearbox: {
    ratios: number[];
    reverse: number;
    final: number;
    /** Torque interruption per shift, s. */
    shiftTime: number;
    /** Crank to wheel efficiency. */
    efficiency: number;
    /** Largest torque the clutch can carry, N·m. */
    clutchTorque: number;
    /** Revs the automatic clutch holds while pulling away at full throttle. */
    launchRpm: number;
  };

  differential: {
    front: DifferentialSpec;
    rear: DifferentialSpec;
    /** AWD only: share of torque sent to the front, and the centre coupling. */
    centerFront: number;
    center: DifferentialSpec;
  };

  brakes: {
    /** Total brake torque at full pedal, N·m, over all four wheels. */
    maxTorque: number;
    frontBias: number;
    /** Handbrake torque on the rear axle, N·m. */
    handbrakeTorque: number;
    abs: boolean;
  };

  steering: {
    /** Largest road-wheel angle, rad. */
    maxAngle: number;
    /** 0 = parallel, 1 = full Ackermann. */
    ackermann: number;
  };

  aero: {
    /** Drag coefficient times frontal area, m². */
    cdA: number;
    /** Lift coefficient times area per axle, m². Negative is downforce. */
    clAFront: number;
    clARear: number;
  };
}

/** Throws with a readable message if a spec cannot be simulated. */
export function validateSpec(spec: CarSpec): CarSpec {
  const fail = (msg: string): never => {
    throw new Error(`CarSpec "${spec.id}": ${msg}`);
  };
  const positive: [string, number][] = [
    ['mass', spec.mass],
    ['wheelbase', spec.wheelbase],
    ['cgHeight', spec.cgHeight],
    ['wheel.radius', spec.wheel.radius],
    ['wheel.inertia', spec.wheel.inertia],
    ['engine.inertia', spec.engine.inertia],
    ['gearbox.final', spec.gearbox.final],
    ['gearbox.clutchTorque', spec.gearbox.clutchTorque],
    ['gearbox.launchRpm', spec.gearbox.launchRpm],
    ['suspension.front.springRate', spec.suspension.front.springRate],
    ['suspension.rear.springRate', spec.suspension.rear.springRate],
    ['inertia.pitch', spec.inertia.pitch],
    ['inertia.yaw', spec.inertia.yaw],
    ['inertia.roll', spec.inertia.roll],
  ];
  for (const [name, v] of positive) if (!(v > 0)) fail(`${name} must be > 0, got ${v}`);
  if (!(spec.frontWeight > 0.2 && spec.frontWeight < 0.8)) fail('frontWeight must be a fraction 0.2..0.8');
  if (spec.gearbox.ratios.length === 0) fail('needs at least one forward gear');
  if (spec.engine.torque.length < 2) fail('torque curve needs at least two points');
  for (let i = 1; i < spec.engine.torque.length; i++)
    if (spec.engine.torque[i][0] <= spec.engine.torque[i - 1][0]) fail('torque curve rpm must increase');
  if (spec.engine.redlineRpm > spec.engine.limiterRpm) fail('redlineRpm above limiterRpm');
  return spec;
}
