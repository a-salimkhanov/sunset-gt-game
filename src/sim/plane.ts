import { Surface, type GroundQuery, type GroundSample } from './types';

/** Infinite plane for tests: optional grade along +Z, surface and side walls. */
export class PlaneGround implements GroundQuery {
  readonly length = Infinity;

  constructor(
    private readonly grade = 0,
    private readonly surface: Surface | ((x: number, z: number) => Surface) = Surface.Asphalt,
    private readonly wall = Infinity,
  ) {}

  sample(x: number, z: number, _hint: number, out: GroundSample): void {
    out.height = z * this.grade;
    const l = Math.hypot(1, this.grade);
    out.normal.x = 0;
    out.normal.y = 1 / l;
    out.normal.z = -this.grade / l;
    out.surface = typeof this.surface === 'function' ? this.surface(x, z) : this.surface;
    out.s = z;
    out.lateral = x;
    out.barrierLeft = this.wall;
    out.barrierRight = -this.wall;
    out.leftX = 1;
    out.leftZ = 0;
  }
}
