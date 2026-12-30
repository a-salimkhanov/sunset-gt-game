import { Color, MeshStandardMaterial, type Material, type MeshStandardMaterialParameters, type Texture } from 'three';
import { withSunUniform } from '../world/materials';

/** Look of each material name used by tools/blender/carkit.py. */
const LOOK: Record<string, MeshStandardMaterialParameters & { env: number }> = {
  paint: { roughness: 0.24, metalness: 0.15, env: 1.0 },
  paint_dark: { color: '#0d0d10', roughness: 0.4, metalness: 0, env: 0.7 },
  glass: { color: '#07090c', roughness: 0.05, metalness: 0.35, env: 1.25 },
  trim: { color: '#111114', roughness: 0.75, metalness: 0, env: 0.3 },
  under: { color: '#040405', roughness: 1, metalness: 0, env: 0 },
  lamp: { color: '#cfd4d8', roughness: 0.12, metalness: 0.5, env: 1.3 },
  tail: { color: '#7d0806', roughness: 0.2, metalness: 0.1, env: 0.8 },
  amber: { color: '#d3600a', roughness: 0.3, metalness: 0, env: 0.7 },
  chrome: { color: '#c9cacf', roughness: 0.15, metalness: 1, env: 1.1 },
  plate: { color: '#c9c5b4', roughness: 0.6, metalness: 0, env: 0.3 },
  rim: { color: '#b9bcc4', roughness: 0.3, metalness: 0.8, env: 0.9 },
  tire: { color: '#121214', roughness: 0.9, metalness: 0, env: 0.2 },
  disc: { color: '#6d6f76', roughness: 0.4, metalness: 0.9, env: 0.6 },
};

/** One set per car, because paint, light level and brake lamps differ between cars. */
export class CarMaterials {
  private readonly made = new Map<string, MeshStandardMaterial>();
  private readonly env = new Map<MeshStandardMaterial, number>();
  private readonly sun = { value: 1 };

  constructor(private readonly paint: string, private readonly environment: Texture | null) {}

  get(name: string): Material {
    let m = this.made.get(name);
    if (!m) {
      const { env, ...params } = LOOK[name] ?? LOOK.trim;
      m = new MeshStandardMaterial({ ...params, name, envMap: this.environment, envMapIntensity: env });
      if (name === 'paint') m.color = new Color(this.paint);
      withSunUniform(m, this.sun);
      this.made.set(name, m);
      this.env.set(m, env);
    }
    return m;
  }

  /** `ambient` scales reflections, `sun` the direct light. */
  setLight(ambient: number, sun: number): void {
    this.sun.value = sun;
    for (const [m, env] of this.env) m.envMapIntensity = env * ambient;
  }

  setBrake(on: number): void {
    const tail = this.made.get('tail');
    if (tail) tail.emissive.setRGB(0.22 + 2.6 * on, 0.012 + 0.09 * on, 0.008 + 0.05 * on);
  }

  dispose(): void {
    for (const m of this.made.values()) m.dispose();
  }
}
