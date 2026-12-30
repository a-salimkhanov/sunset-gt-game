import { BoxGeometry, BufferAttribute, Color, HalfFloatType, InstancedBufferAttribute, InstancedMesh, LinearFilter, Matrix4, NoToneMapping, Scene, ShaderMaterial, Vector2, WebGLRenderTarget, type BufferGeometry, type Camera, type IUniform, type WebGLRenderer } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Pass } from '../../post/pass';
import type { CarAtNight } from '../../street';

/** Lines of the reflected picture. Wet tarmac is rough: nobody can tell more of them. */
const LINES = 360;
const MOST = 12;

export interface WetUniforms extends Record<string, IUniform> {
  /** What a perfect mirror would show, and the same smeared up and down. */
  wetSharp: IUniform;
  wetSoft: IUniform;
  /** One over the size of the frame in pixels. */
  wetScreen: IUniform<Vector2>;
}

/**
 * The city upside down. Before each frame everything that shines is drawn small, mirrored about
 * the ground it stands on, and smeared vertically the way rough wet tarmac does it. The road and
 * the bay look their reflections up in this picture by the place on the screen.
 */
export class WetMirror {
  readonly scene = new Scene();
  readonly uniforms: WetUniforms;
  private sharp = new WebGLRenderTarget(2, 2);
  private soft = [new WebGLRenderTarget(2, 2), new WebGLRenderTarget(2, 2)];
  private readonly smear = new Pass(
    { map: { value: null }, step: { value: new Vector2() } },
    /* glsl */ `
    uniform sampler2D map;
    uniform vec2 step;
    void main() {
      vec4 c = texture( map, uv ) * 0.20;
      c += ( texture( map, uv + step ) + texture( map, uv - step ) ) * 0.165;
      c += ( texture( map, uv + step * 2.0 ) + texture( map, uv - step * 2.0 ) ) * 0.115;
      c += ( texture( map, uv + step * 3.0 ) + texture( map, uv - step * 3.0 ) ) * 0.075;
      c += ( texture( map, uv + step * 4.0 ) + texture( map, uv - step * 4.0 ) ) * 0.045;
      outColor = c;
    }`,
  );
  private readonly cars: InstancedMesh;
  private readonly tail: InstancedBufferAttribute;
  private readonly m = new Matrix4();

  constructor() {
    this.uniforms = { wetSharp: { value: null }, wetSoft: { value: null }, wetScreen: { value: new Vector2(1, 1) } };
    this.tail = new InstancedBufferAttribute(new Float32Array(MOST), 1);
    this.cars = this.silhouettes();
    this.scene.add(this.cars);
  }

  /** Cars are dark boxes with lamps in here: enough for a red streak behind each of them. */
  private silhouettes(): InstancedMesh {
    const part = (w: number, h: number, d: number, x: number, y: number, z: number, kind: number): BufferGeometry => {
      const g = new BoxGeometry(w, h, d).translate(x, y, z);
      g.setAttribute('kind', new BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(kind), 1));
      return g;
    };
    // Unit car: 1 wide, 1 high, 1 long.
    const g = mergeGeometries([
      part(1, 0.42, 1, 0, 0.35, 0, 0), part(0.78, 0.36, 0.46, 0, 0.74, -0.04, 0),
      part(0.24, 0.09, 0.01, 0.36, 0.5, -0.503, 1), part(0.24, 0.09, 0.01, -0.36, 0.5, -0.503, 1),
      part(0.2, 0.09, 0.01, 0.36, 0.42, 0.503, 2), part(0.2, 0.09, 0.01, -0.36, 0.42, 0.503, 2),
    ]);
    g.setAttribute('tail', this.tail);
    const mesh = new InstancedMesh(g, new ShaderMaterial({
      name: 'city-cars', side: 2,
      vertexShader: /* glsl */ `
        attribute float kind;
        attribute float tail;
        varying vec3 vColour;
        void main() {
          vColour = kind < 0.5 ? vec3( 0.012, 0.012, 0.02 ) : kind < 1.5 ? vec3( 1.0, 0.03, 0.012 ) * tail : vec3( 7.0, 6.2, 4.9 );
          gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4( position, 1.0 );
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColour;
        void main() {
          gl_FragColor = vec4( vColour, 1.0 );
        }`,
    }), MOST);
    mesh.frustumCulled = false;
    mesh.count = 0;
    return mesh;
  }

  aim(cars: readonly CarAtNight[]): void {
    const { cars: mesh, tail, m } = this, n = Math.min(MOST, cars.length);
    for (let i = 0; i < n; i++) {
      const c = cars[i];
      // Upside down below its own wheels.
      m.set(
        c.width * c.dirZ, 0, c.length * c.dirX, c.x,
        0, -c.height, 0, c.y,
        -c.width * c.dirX, 0, c.length * c.dirZ, c.z,
        0, 0, 0, 1,
      );
      mesh.setMatrixAt(i, m);
      tail.setX(i, c.brake ? 6 : 1.7);
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = tail.needsUpdate = true;
  }

  render(renderer: WebGLRenderer, camera: Camera, width: number, height: number): void {
    this.uniforms.wetScreen.value.set(1 / width, 1 / height);
    const h = Math.min(LINES, Math.round(height)), w = Math.round((h * width) / height);
    if (w !== this.sharp.width || h !== this.sharp.height) this.resize(w, h);
    const alpha = renderer.getClearAlpha(), tone = renderer.toneMapping;
    renderer.getClearColor(colour);
    renderer.setClearColor(0, 0);
    renderer.toneMapping = NoToneMapping;
    renderer.setRenderTarget(this.sharp);
    renderer.render(this.scene, camera);
    const { smear, soft } = this, step = smear.uniforms.step.value as Vector2;
    smear.uniforms.map.value = this.sharp.texture;
    step.set(0.0006, 1.6 / 256);
    smear.render(renderer, soft[0]);
    smear.uniforms.map.value = soft[0].texture;
    step.set(-0.0009, 5.2 / 256);
    smear.render(renderer, soft[1]);
    renderer.setClearColor(colour, alpha);
    renderer.toneMapping = tone;
  }

  private resize(w: number, h: number): void {
    for (const t of [this.sharp, ...this.soft]) t.dispose();
    const target = (k: number, samples: number): WebGLRenderTarget =>
      new WebGLRenderTarget(Math.max(2, Math.round(w / k)), Math.max(2, Math.round(h / k)), { type: HalfFloatType, samples, depthBuffer: samples > 0, resolveDepthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
    this.sharp = target(1, 2);
    this.soft = [target(2, 0), target(2, 0)];
    this.uniforms.wetSharp.value = this.sharp.texture;
    this.uniforms.wetSoft.value = this.soft[1].texture;
  }
}
const colour = new Color();
