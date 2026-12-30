import { Color, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, BufferAttribute, LinearFilter, LinearMipmapLinearFilter, Mesh, NoToneMapping, OrthographicCamera, PlaneGeometry, RepeatWrapping, Scene, ShaderMaterial, SRGBColorSpace, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three';

export type RGB = readonly [number, number, number];

const FLOATS = 16;
const enum Shape { Ellipse, Leaf, Blob, Blade, Rect }

/**
 * Paints a picture out of thousands of strokes on the graphics card: a canvas needs a second for
 * what takes a few milliseconds here. Coordinates are pixels from the upper left corner, colours
 * 0..255 as on a screen. Strokes lie on each other in the order they are made.
 */
export class Brush {
  private data = new Float32Array(FLOATS * 4096);
  private n = 0;
  private box: readonly [number, number, number, number];

  /** `tiles`: strokes over an edge come back in on the other side. */
  constructor(readonly w: number, readonly h: number, private readonly tiles: boolean) {
    this.box = [0, 0, w, h];
  }

  /** Later strokes are cut off at this rectangle and measured from its corner. */
  clip(x: number, y: number, w: number, h: number): this {
    this.box = [x, y, w, h];
    return this;
  }

  private put(shape: Shape, x: number, y: number, rx: number, ry: number, angle: number, bend: number, [r, g, b]: RGB, a: number): void {
    const { box, w, h } = this, reach = Math.max(rx, ry) + Math.abs(bend) + 1;
    const xs = this.tiles && x < reach ? [0, w] : this.tiles && x > w - reach ? [0, -w] : [0], ys = this.tiles && y < reach ? [0, h] : this.tiles && y > h - reach ? [0, -h] : [0];
    for (const ox of xs)
      for (const oy of ys) {
        if ((this.n + 1) * FLOATS > this.data.length) {
          const more = new Float32Array(this.data.length * 2);
          more.set(this.data);
          this.data = more;
        }
        this.data.set([x + ox + (this.tiles ? 0 : box[0]), y + oy + (this.tiles ? 0 : box[1]), rx, ry, angle, shape, bend, 0, r / 255, g / 255, b / 255, a, box[0], box[1], box[0] + box[2], box[1] + box[3]], this.n++ * FLOATS);
      }
  }

  ellipse(x: number, y: number, rx: number, ry: number, angle: number, c: RGB, a = 1): this {
    this.put(Shape.Ellipse, x, y, rx, ry, angle, 0, c, a);
    return this;
  }

  /** Pointed at both ends. */
  leaf(x: number, y: number, rx: number, ry: number, angle: number, c: RGB, a = 1): this {
    this.put(Shape.Leaf, x, y, rx, ry, angle, 0, c, a);
    return this;
  }

  /** Soft spot that fades to the rim. */
  blob(x: number, y: number, r: number, c: RGB, a: number): this {
    this.put(Shape.Blob, x, y, r, r, 0, 0, c, a);
    return this;
  }

  /** Line from one point to another, bent sideways by `bend` px in the middle. */
  line(x0: number, y0: number, x1: number, y1: number, width: number, c: RGB, a = 1, bend = 0): this {
    this.put(Shape.Blade, (x0 + x1) / 2, (y0 + y1) / 2, Math.hypot(x1 - x0, y1 - y0) / 2, width / 2, Math.atan2(y1 - y0, x1 - x0), bend, c, a);
    return this;
  }

  rect(x: number, y: number, w: number, h: number, c: RGB, a = 1): this {
    this.put(Shape.Rect, x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, c, a);
    return this;
  }

  /** `ground`: colour under the strokes, clear with `alpha` 0. `grain`: noise of single pixels on it, 0..255. */
  paint(renderer: WebGLRenderer, ground: RGB, alpha = 1, grain = 0, anisotropy = 4): Texture {
    const { w, h, n } = this;
    const target = new WebGLRenderTarget(w, h, { generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, depthBuffer: false, colorSpace: SRGBColorSpace, anisotropy });
    if (this.tiles) target.texture.wrapS = target.texture.wrapT = RepeatWrapping;
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const columns = ['place', 'form', 'ink', 'frame'], parts = columns.map(() => new Float32Array(n * 4));
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) parts[k].set(this.data.subarray(i * FLOATS + k * 4, i * FLOATS + k * 4 + 4), i * 4);
    columns.forEach((c, k) => g.setAttribute(c, new InstancedBufferAttribute(parts[k], 4)));
    g.instanceCount = n;
    const strokes = new Mesh(g, new ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, side: DoubleSide, uniforms: { size: { value: [w, h] } }, vertexShader: STROKE_VERTEX, fragmentShader: STROKE_FRAGMENT }));
    const paper = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { ground: { value: [...ground.map((v) => v / 255), alpha] }, grain: { value: grain / 255 } }, vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }', fragmentShader: PAPER }));
    paper.frustumCulled = strokes.frustumCulled = false;
    strokes.renderOrder = 1;
    const scene = new Scene(), was = { target: renderer.getRenderTarget(), auto: renderer.autoClear, tone: renderer.toneMapping, colour: renderer.getClearColor(new Color()), alpha: renderer.getClearAlpha() };
    scene.add(paper, strokes);
    renderer.toneMapping = NoToneMapping;
    renderer.setRenderTarget(target);
    renderer.render(scene, new OrthographicCamera());
    renderer.setRenderTarget(was.target);
    renderer.toneMapping = was.tone;
    for (const m of [paper, strokes]) {
      m.geometry.dispose();
      (m.material as ShaderMaterial).dispose();
    }
    return target.texture;
  }
}

/** The picture is stored the way a screen shows it, and the card converts on writing: it wants linear light. */
const LINEAR = /* glsl */ `
vec3 linear( vec3 c ) { return mix( pow( ( c + 0.055 ) / 1.055, vec3( 2.4 ) ), c / 12.92, step( c, vec3( 0.04045 ) ) ); }`;

const PAPER = /* glsl */ `
uniform vec4 ground;
uniform float grain;
${LINEAR}
float hash( vec2 p ) {
	vec3 q = fract( vec3( p.xyx ) * 0.1031 );
	q += dot( q, q.yzx + 33.33 );
	return fract( ( q.x + q.y ) * q.z );
}
void main() {
	float n = ( hash( gl_FragCoord.xy ) + hash( gl_FragCoord.yx + 71.3 ) - 1.0 ) * grain;
	gl_FragColor = vec4( linear( clamp( ground.rgb + n * vec3( 1.0, 1.0, 0.9 ), 0.0, 1.0 ) ), ground.a );
}`;

const STROKE_VERTEX = /* glsl */ `
uniform vec2 size;
attribute vec4 place;
attribute vec4 form;
attribute vec4 ink;
attribute vec4 frame;
varying vec2 vAt;
varying vec2 vPx;
flat varying vec4 vForm;
flat varying vec4 vInk;
flat varying vec4 vFrame;
flat varying vec2 vRadius;
${LINEAR}
void main() {
	// A pixel of room around the stroke for a smooth edge, and the bow of a bent line.
	vec2 room = vec2( place.z + 1.0, place.w + 1.0 + abs( form.z ) );
	vAt = position.xy * room;
	float c = cos( form.x ), s = sin( form.x );
	vPx = place.xy + vec2( c * vAt.x - s * vAt.y, s * vAt.x + c * vAt.y );
	vForm = form;
	vInk = vec4( linear( ink.rgb ), ink.a );
	vFrame = frame;
	vRadius = place.zw;
	gl_Position = vec4( vPx.x / size.x * 2.0 - 1.0, 1.0 - vPx.y / size.y * 2.0, 0.0, 1.0 );
}`;

const STROKE_FRAGMENT = /* glsl */ `
varying vec2 vAt;
varying vec2 vPx;
flat varying vec4 vForm;
flat varying vec4 vInk;
flat varying vec4 vFrame;
flat varying vec2 vRadius;
void main() {
	if ( vPx.x < vFrame.x || vPx.y < vFrame.y || vPx.x > vFrame.z || vPx.y > vFrame.w ) discard;
	vec2 q = vAt / vRadius;
	float a;
	int shape = int( vForm.y + 0.5 );
	if ( shape == 0 ) a = ( 1.0 - length( q ) ) * min( vRadius.x, vRadius.y ) + 0.5;
	else if ( shape == 1 ) a = min( ( 1.0 - q.x * q.x ) * vRadius.y - abs( vAt.y ), vRadius.x - abs( vAt.x ) ) + 0.5;
	else if ( shape == 2 ) a = max( 0.0, 1.0 - length( q ) );
	else if ( shape == 3 ) {
		// Thinner towards the far end, like a blade of grass.
		float bow = vForm.z * ( 1.0 - q.x * q.x );
		a = min( vRadius.y * ( 1.0 - 0.45 * max( 0.0, q.x ) ) - abs( vAt.y - bow ), vRadius.x - abs( vAt.x ) ) + 0.5;
	} else a = min( vRadius.x - abs( vAt.x ), vRadius.y - abs( vAt.y ) ) + 0.5;
	gl_FragColor = vec4( vInk.rgb, vInk.a * clamp( a, 0.0, 1.0 ) );
}`;
