import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { W, wheelAt, type CarState } from '../../core/carstate';
import type { CarSpec } from '../../sim/spec';

let texture: CanvasTexture | null = null;

/** Soft dark rectangle, shared by all cars. */
function blob(): CanvasTexture {
  if (texture) return texture;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const g = c.getContext('2d')!;
  const img = g.createImageData(c.width, c.height);
  const edge = (t: number, soft: number): number => {
    const k = Math.min(1, (1 - Math.abs(t)) / soft);
    return k * k * (3 - 2 * k);
  };
  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++)
      img.data[(y * c.width + x) * 4 + 3] = 255 * edge(((x + 0.5) / c.width) * 2 - 1, 0.42) * edge(((y + 0.5) / c.height) * 2 - 1, 0.22);
  g.putImageData(img, 0, 0);
  return (texture = new CanvasTexture(c));
}

/**
 * The dark patch under a car. The sun is so low that the real shadow falls
 * beside the car; without this one it looks as if it floats.
 */
export class ContactShadow {
  readonly mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;

  constructor(private readonly spec: CarSpec) {
    const b = spec.body;
    const geo = new PlaneGeometry(b.width * 1.16, b.length * 1.05).rotateX(-Math.PI / 2);
    this.mesh = new Mesh(geo, new MeshBasicMaterial({ map: blob(), color: '#0b0910', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, fog: false }));
    this.mesh.rotation.order = 'ZXY';
  }

  /** Lies on the plane through the four contact points, in the model's own frame. */
  apply(state: CarState): void {
    let grounded = 0;
    for (let i = 0; i < 4; i++) if (wheelAt(state, i, W.surface) >= 0) grounded++;
    this.mesh.visible = grounded > 1;
    this.mesh.material.opacity = 0.21 * grounded;
    const fl = wheelAt(state, 0, W.travel), fr = wheelAt(state, 1, W.travel), rl = wheelAt(state, 2, W.travel), rr = wheelAt(state, 3, W.travel);
    const { wheelbase, suspension: { front, rear }, body } = this.spec;
    const pitch = (fl + fr - rl - rr) / 2 / wheelbase;
    this.mesh.position.set(0, (fl + fr + rl + rr) / 4 + pitch * body.centerZ + 0.02, body.centerZ);
    this.mesh.rotation.set(-pitch, 0, (fl - fr + rl - rr) / (front.track + rear.track));
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
