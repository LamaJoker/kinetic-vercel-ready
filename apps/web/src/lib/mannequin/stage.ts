/**
 * Dessin du mannequin (WebGL, sans bibliothèque). Une seule carte 3D pour toute l'app : chaque
 * fiche ouverte reçoit une copie de l'image, sinon le téléphone refuse la douzième.
 */
import type { Body, Mesh } from './body';
import { anchorFrames, buildGear, type Gear, type Piece } from './gear';
import { buildTrack, keyAt, progress, toPose, type Move, type Track } from './move';
import { RAD, add, dot, place, solve, type Frame, type Pose, type Side, type Vec } from './pose';

const VERTEX = `
attribute vec3 P,N;attribute vec4 B,W,H;attribute float S;
uniform vec4 uB[60];uniform mat4 uV;uniform float uX;uniform vec3 uC[6];
varying vec3 n,w,c;varying vec4 h;varying vec2 g;
void main(){
vec4 p=vec4(P.x*uX,P.yz,1.);vec3 m=vec3(N.x*uX,N.yz);w=vec3(0.);n=vec3(0.);
for(int i=0;i<3;i++){int k=int(B[i])*3;vec4 a=uB[k],b=uB[k+1],d=uB[k+2];
w+=W[i]*vec3(dot(a,p),dot(b,p),dot(d,p));n+=W[i]*vec3(dot(a.xyz,m),dot(b.xyz,m),dot(d.xyz,m));}
h=H;g=vec2(S,B.w/255.);c=uC[int(W.w*255.+.5)];gl_Position=uV*vec4(w,1.);}`;

const FRAGMENT = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec3 n,w,c;varying vec4 h;varying vec2 g;
uniform vec3 uE,uK,uA[5];uniform float uS;uniform vec4 uQ;uniform sampler2D uT;
void main(){
if(uS>1.5){float a=0.;for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++)
a+=texture2D(uT,(w.xz-uQ.xy)/uQ.z*.5+.5+vec2(float(i),float(j))*.011).a;
float r=length(w.xz-uQ.xy)/uQ.z;gl_FragColor=vec4(0.,0.,0.,a/25.*uQ.w*smoothstep(1.,.8,r));return;}
if(uS>.5){gl_FragColor=vec4(0.,0.,0.,clamp(1.-w.y/75.,.0,1.));return;}
vec3 N=normalize(n),V=normalize(uE-w);if(dot(N,V)<0.)N=normalize(N-V*dot(N,V)*1.02);
vec4 a=smoothstep(-.12,.12,h);
vec3 k=mix(mix(mix(mix(mix(c,uA[0],a.x),uA[1],a.y),uA[2],a.z),uA[3],a.w),uA[4],smoothstep(-.12,.12,g.x));
float d=dot(N,uK)*.5+.5,s=N.y*.5+.5,f=pow(1.-max(dot(N,V),0.),3.);
float q=pow(max(dot(N,normalize(uK+V)),0.),30.)*.16;
float o=mix(.5,1.,g.y);
k=k*o*(.13+.3*s+1.02*d*d)+(f*.2*(.35+.65*s)+q)*vec3(.82,.9,1.)*o;
gl_FragColor=vec4(pow(k,vec3(.4545)),1.);}`;

/** Éloignement de l'œil, en demi-hauteurs d'image. */
const FOCUS = 4.2;
/** Un muscle se touche jusqu'à cette distance, en demi-hauteurs d'image : 8 cm sur le corps. */
const REACH = 0.085;

export interface Palette {
  /** Corps, métal, disques, garnitures (composantes linéaires 0–1). */
  colors: [Vec, Vec, Vec, Vec];
  /** Couleur de chaque groupe de muscles (scene), cinq au plus. */
  tones: Vec[];
  /** Force de l'ombre au sol ; 0 : aucune, et rien à calculer pour elle. */
  shadow: number;
}

interface Buffers {
  shape: WebGLBuffer;
  skin: WebGLBuffer;
  index: WebGLBuffer;
  count: number;
}

export interface Scene {
  track: Track;
  gear: Gear;
  buffers: Buffers | null;
  hot: WebGLBuffer;
  /** Côté en couleur : 1 le gauche, 2 le droit, 0 les deux (Move.o). */
  only: 0 | 1 | 2;
  /** Points à garder dans le cadre : sur tout le mouvement, ou au seul instant d'une image fixe. */
  cloud: Vec[];
  /** Instant le plus parlant (Move.i), en secondes : celui d'une image fixe. */
  still: number;
  /** Vue conseillée : angle autour du corps, puis au-dessus de l'horizon. */
  yaw: number;
  pitch: number;
  /** Décalage du souffle, quand l'instant change sans que la pose bouge (player.ts, follow). */
  breath: number;
}

/** 12 nombres d'un repère, par lignes, pour la carte graphique. */
const rows = (f: Frame, out: Float32Array, at: number): void => {
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) out[at + r * 4 + c] = f[c]![r]!;
};
/** Ce qui est à moins de `margin` centimètres de la boîte autour de ces points. */
function around(points: readonly Vec[], margin: number): (v: Vec) => boolean {
  const box = [0, 1, 2].map((k) => {
    const all = points.map((v) => v[k]!);
    return [Math.min(...all) - margin, Math.max(...all) + margin] as const;
  });
  return (v) => box.every(([a, b], k) => v[k]! > a && v[k]! < b);
}
/** `pose` appliqué après l'inverse de `rest`. */
function relative(pose: Frame, rest: Frame): Frame {
  const axes = [0, 1, 2].map((i) => {
    const v: [number, number, number] = [0, 0, 0];
    for (let k = 0; k < 3; k++)
      for (let j = 0; j < 3; j++) v[j] = v[j]! + pose[k]![j]! * rest[k]![i]!;
    return v;
  }) as unknown as [Vec, Vec, Vec];
  const [x, y, z] = axes;
  const o = rest[3];
  return [x, y, z, add(add(add(pose[3], x, -o[0]), y, -o[1]), z, -o[2])];
}

/** Pose de la sculpture : bras à 45°, jambes à 8° (scripts/mannequin/skeleton.mjs). */
function restPose({ thigh, shank, ankle }: Body['skeleton']): Pose {
  const arm = { reach: false, v: [0, 45, 0, 45], end: [90, 0] as const };
  const leg = { reach: false, v: [0, 8, 0, 8], end: [90, 0] as const };
  return {
    at: [0, (thigh + shank) * Math.cos(8 * RAD) + ankle, 0],
    ...{ yaw: 0, lean: 0, roll: 0, chestLean: 0, chestRoll: 0, twist: 0, headLean: 0, headYaw: 0 },
    ...{ shrug: 0, reach: 0, wrist: 0, palms: false, onChest: false },
    arms: [arm, arm],
    legs: [leg, leg],
  };
}

export class Stage {
  readonly canvas = document.createElement('canvas');
  private gl: WebGLRenderingContext;
  /** Mémoire reprise par le téléphone (app longtemps en arrière-plan) : tout est à refaire. */
  get lost(): boolean {
    return this.gl.isContextLost();
  }
  private at: Record<string, WebGLUniformLocation | null> = {};
  private slots: Record<string, number> = {};
  private parts: Record<'half' | 'fist' | 'flat', Buffers>;
  private rest: readonly [Side, Side];
  private quad: Buffers;
  private none: WebGLBuffer;
  private shadow: { frame: WebGLFramebuffer; map: WebGLTexture };
  /** Branché à la place de l'ombre pendant qu'on la dessine : sans rien, la carte se plaint. */
  private blank: WebGLTexture;
  private bones = new Float32Array(240);

  constructor(private body: Body) {
    const gl = this.canvas.getContext('webgl', { antialias: true, alpha: true });
    if (!gl) throw new Error('3D indisponible');
    this.gl = gl;
    const program = gl.createProgram()!;
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost())
        throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    for (const u of ['uB', 'uV', 'uX', 'uC', 'uE', 'uK', 'uA', 'uS', 'uQ', 'uT'])
      this.at[u] = gl.getUniformLocation(program, u);
    for (const a of ['P', 'N', 'B', 'W', 'H', 'S']) {
      this.slots[a] = gl.getAttribLocation(program, a);
      gl.enableVertexAttribArray(this.slots[a]!);
    }
    gl.enable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.parts = {
      half: this.upload(body.half),
      fist: this.upload(body.fist),
      flat: this.upload(body.flat),
    };
    this.rest = solve(restPose(body.skeleton), body.skeleton);
    this.quad = this.upload({
      shape: new Float32Array([-1, -1, 1, 1].flatMap((z, i) => [i % 2 ? 1 : -1, 0, z, 0, 1, 0])),
      skin: new Uint8Array([0, 1, 2, 3].flatMap(() => [0, 0, 0, 255, 255, 0, 0, 0])),
      index: new Uint16Array([0, 1, 2, 2, 1, 3]),
      muscles: [],
    });
    this.none = this.store(gl.ARRAY_BUFFER, new Float32Array(50000).fill(-9));
    const texture = (size: number): WebGLTexture => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ] as const)
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      return t;
    };
    this.blank = texture(1);
    const map = texture(256);
    const frame = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, map, 0);
    const depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, 256, 256);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.shadow = { frame, map };
  }

  private store(target: number, data: ArrayBufferView): WebGLBuffer {
    const buffer = this.gl.createBuffer()!;
    this.gl.bindBuffer(target, buffer);
    this.gl.bufferData(target, data as BufferSource, this.gl.STATIC_DRAW);
    return buffer;
  }

  private upload(m: Pick<Mesh, 'shape' | 'skin' | 'index' | 'muscles'>): Buffers {
    const gl = this.gl;
    return {
      shape: this.store(gl.ARRAY_BUFFER, m.shape),
      skin: this.store(gl.ARRAY_BUFFER, m.skin),
      index: this.store(gl.ELEMENT_ARRAY_BUFFER, m.index),
      count: m.index.length,
    };
  }

  /**
   * Prépare un mouvement (moves.json). `groups` : les muscles de chaque couleur (Palette.tones),
   * peints dans l'ordre ; d'origine, tous ceux du mouvement, puis les principaux par-dessus.
   * `alone` : une seule image, à l'instant le plus parlant, au plus près du corps.
   */
  scene(
    move: Move,
    pieces: readonly Piece[],
    groups: readonly (readonly number[])[] = [move.w.flat(), move.w[0]],
    alone = false,
  ): Scene {
    const track = buildTrack(move);
    const { keys, loop, speed } = track;
    const still = (keys.length - (loop ? 0 : 1)) * (move.i ?? (loop ? 0.5 : 1));
    const gear = buildGear((move.g ?? []).map((i) => pieces[i]!));
    // Distance à la frontière du groupe coloré : positive dedans, négative dehors.
    const edge = (hot: readonly number[] = [], { a, b, gap }: Mesh['muscles'][number]) => {
      const [x, y] = [hot.includes(a), hot.includes(b)];
      return x ? (y ? 9 : gap) : y ? -gap : -9;
    };
    const hot = new Float32Array(
      this.body.half.muscles.flatMap((m) => [0, 1, 2, 3, 4].map((i) => edge(groups[i], m))),
    );
    return {
      track,
      gear,
      buffers: gear.mesh.index.length ? this.upload(gear.mesh) : null,
      hot: this.store(this.gl.ARRAY_BUFFER, hot),
      only: move.o ?? 0,
      cloud: move.z ?? this.cloud(track, gear, alone ? still : null),
      still: (still * speed[0]) / 10,
      yaw: move.v ?? 50,
      pitch: move.u ?? 9,
      breath: 0,
    };
  }

  free(s: Scene): void {
    const b = s.buffers;
    for (const x of [s.hot, b?.shape, b?.skin, b?.index]) if (x) this.gl.deleteBuffer(x);
  }

  private cloud(track: Track, gear: Gear, still: number | null): Vec[] {
    const out: Vec[] = [];
    const span = track.keys.length - (track.loop ? 0 : 1);
    for (let at = still ?? 0; at <= (still ?? span); at += span > 3 ? 0.5 : 0.25) {
      const pose = toPose(keyAt(track, at), track);
      const sides = solve(pose, this.body.skeleton);
      const frames = anchorFrames(sides, gear.rods, pose.turn);
      // Bassin, puis tête : dessus, devant, derrière.
      const [hips, , , , head] = sides[0].bones;
      out.push(place(hips!, [0, 0, -14]));
      for (const v of [
        [0, 23, 0],
        [0, 8, 12],
        [0, 14, -11],
      ] as const)
        out.push(place(head!, v));
      for (const { bones, hand } of sides) {
        for (const b of bones.slice(6)) out.push(add(b[3], [0, 5, 0]), add(b[3], [0, -5, 0]));
        // Bout des doigts : main ouverte ou poing.
        out.push(place(hand, [0, track.open ? -18 : -12, 0]));
        out.push(place(bones[14]!, [0, -8, 19]), place(bones[14]!, [0, -8, -6]));
      }
      // Image fixe : le grand matériel (cage, poulie, banc) est coupé un peu plus loin que le corps.
      const near = still === null ? () => true : around(out, 25);
      const { shape, skin } = gear.mesh;
      for (let v = 0; v < shape.length / 6; v += 7) {
        const f = frames[skin[v * 8]!]!;
        const point = place(f, [shape[v * 6]!, shape[v * 6 + 1]!, shape[v * 6 + 2]!]);
        if (near(point)) out.push(point);
      }
    }
    return out;
  }

  private bind(b: Buffers, hot: WebGLBuffer): void {
    const gl = this.gl;
    const point = (a: string, n: number, type: number, norm: boolean, stride: number, at: number) =>
      gl.vertexAttribPointer(this.slots[a]!, n, type, norm, stride, at);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.shape);
    point('P', 3, gl.FLOAT, false, 24, 0);
    point('N', 3, gl.FLOAT, false, 24, 12);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.skin);
    point('B', 4, gl.UNSIGNED_BYTE, false, 8, 0);
    point('W', 4, gl.UNSIGNED_BYTE, true, 8, 4);
    gl.bindBuffer(gl.ARRAY_BUFFER, hot);
    point('H', 4, gl.FLOAT, false, 20, 0);
    point('S', 1, gl.FLOAT, false, 20, 16);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.index);
  }

  private render(
    b: Buffers,
    frames: Frame[],
    mirror: number,
    hot = this.none,
    count = b.count,
  ): void {
    const gl = this.gl;
    frames.forEach((f, i) => rows(f, this.bones, i * 12));
    gl.uniform4fv(this.at.uB!, this.bones.subarray(0, 240));
    gl.uniform1f(this.at.uX!, mirror);
    this.bind(b, hot);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
  }

  /** Vue sous cet angle : axes de l'image, œil et passage à l'écran. Le mouvement entier y tient. */
  private camera(s: Scene, yaw: number, pitch: number) {
    const [cy, sy, cp, sp] = [
      Math.cos(yaw * RAD),
      Math.sin(yaw * RAD),
      Math.cos(pitch * RAD),
      Math.sin(pitch * RAD),
    ];
    const X: Vec = [cy, 0, -sy];
    const Z: Vec = [sy * cp, sp, cy * cp];
    const Y: Vec = [-sy * sp, cp, -cy * sp];
    const range = (n: Vec): [number, number] => {
      let [a, b] = [1e9, -1e9];
      for (const v of s.cloud) {
        const d = dot(v, n);
        a = Math.min(a, d);
        b = Math.max(b, d);
      }
      return [a, b];
    };
    const [x0, x1] = range(X);
    const [y0, y1] = range(Y);
    const [z0, z1] = range(Z);
    const half = Math.max(x1 - x0, y1 - y0) / 2;
    const mid = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2] as const;
    const back = half * 1.06 * FOCUS + (z1 - z0) / 2;
    const eye = add(add(add([0, 0, 0], X, mid[0]), Y, mid[1]), Z, mid[2] + back);
    const [near, far] = [back * 0.3, back * 2.5];
    const m = new Float32Array(16);
    const axes = [X, Y, Z];
    const flat = [FOCUS, FOCUS, 0, 0];
    for (let c = 0; c < 4; c++) {
      const v = axes.map((a) => (c < 3 ? a[c]! : -dot(a, eye)));
      m[c * 4] = v[0]! * flat[0]!;
      m[c * 4 + 1] = v[1]! * flat[1]!;
      m[c * 4 + 2] =
        (v[2]! * (far + near)) / (near - far) + (c === 3 ? (2 * far * near) / (near - far) : 0);
      m[c * 4 + 3] = -v[2]!;
    }
    return { X, Y, Z, eye, m };
  }

  /** Os des deux côtés, tels qu'ils déplacent la sculpture au repos. */
  private skin(sides: readonly [Side, Side]): Frame[][] {
    return sides.map((side, i) => side.bones.map((b, j) => relative(b, this.rest[i]!.bones[j]!)));
  }

  /**
   * Muscle montré au point (x, y) de l'image, de −1 à 1 : celui du point de peau le plus proche
   * qui nous fait face, parmi ceux que garde `known`. 0 : rien d'assez près.
   */
  muscleAt(
    s: Scene,
    yaw: number,
    pitch: number,
    [x, y]: readonly [number, number],
    known: (muscle: number) => boolean,
  ): number {
    const { X, Y, Z, eye } = this.camera(s, yaw, pitch);
    const { shape, skin, muscles } = this.body.half;
    const sides = solve(toPose(keyAt(s.track, 0), s.track), this.body.skeleton);
    let [found, near] = [0, REACH];
    this.skin(sides).forEach((bones, side) =>
      muscles.forEach(({ a }, i) => {
        if (!known(a)) return;
        const read = (k: number): Vec => [
          shape[i * 6 + k]! * (side ? -1 : 1),
          shape[i * 6 + k + 1]!,
          shape[i * 6 + k + 2]!,
        ];
        /** Point de la sculpture, là où ses trois os le portent. */
        const moved = (v: Vec) =>
          [0, 1, 2].reduce<Vec>(
            (sum, k) => add(sum, place(bones[skin[i * 8 + k]!]!, v), skin[i * 8 + 4 + k]! / 255),
            [0, 0, 0],
          );
        const p = moved(read(0));
        const d = add(p, eye, -1);
        const far = dot(d, Z) / -FOCUS;
        const away = Math.hypot(dot(d, X) / far - x, dot(d, Y) / far - y);
        const facing = dot(add(moved(add(read(0), read(3))), p, -1), Z);
        if (away < near && facing > 0) [found, near] = [a, away];
      }),
    );
    return found;
  }

  /** Dessine l'instant `t` (secondes), vu sous `yaw` et `pitch`, dans un carré de `px` points. */
  draw(s: Scene, t: number, yaw: number, pitch: number, px: number, p: Palette): void {
    const gl = this.gl;
    if (this.canvas.height < px) this.canvas.width = this.canvas.height = px;
    const at = progress(s.track, t);
    const pose = toPose(keyAt(s.track, at), s.track);
    // Il respire : une position tenue n'est jamais figée.
    if (!s.track.loop) pose.chestLean += 0.7 * Math.sin((t + s.breath) * 1.7);
    const sides = solve(pose, this.body.skeleton);
    const { wall, rods, solid, tape } = s.gear;
    const { X, Y, Z, eye, m } = this.camera(s, yaw, pitch);
    const skins = this.skin(sides);
    const all = () => {
      sides.forEach((side, i) => {
        const rests = s.only && s.only !== i + 1;
        this.render(this.parts.half, skins[i]!, i ? -1 : 1, rests ? this.none : s.hot);
        this.render(s.track.open ? this.parts.flat : this.parts.fist, [side.hand], i ? -1 : 1);
      });
      if (!s.buffers) return;
      // Vu de derrière, le mur cacherait le mannequin.
      const full = wall && dot(wall, Z) > 0.08 ? solid : s.buffers.count;
      const count = tape ? Math.round((full * at) / 6) * 6 : full;
      this.render(s.buffers, anchorFrames(sides, rods, pose.turn), 1, this.none, count);
    };

    // Ombre : la scène vue de sous le sol, plus foncée là où elle le touche.
    const wide =
      Math.max(...s.cloud.map((v) => Math.hypot(v[0] - s.cloud[0]![0], v[2] - s.cloud[0]![2]))) +
      25;
    const [ox, oz] = [s.cloud[0]![0], s.cloud[0]![2]];
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    if (p.shadow) {
      gl.uniform1i(this.at.uT!, 0);
      gl.bindTexture(gl.TEXTURE_2D, this.blank);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadow.frame);
      gl.viewport(0, 0, 256, 256);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(this.at.uS!, 1);
      const k = 1 / wide;
      const below = [k, 0, 0, 0, 0, 0, 1 / 150, 0, 0, k, 0, 0, -ox * k, -oz * k, -0.9, 1];
      gl.uniformMatrix4fv(this.at.uV!, false, below);
      all();
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, this.shadow.map);
    }

    gl.viewport(0, this.canvas.height - px, px, px);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(this.at.uS!, 0);
    gl.uniformMatrix4fv(this.at.uV!, false, m);
    // Matériaux 4 et 5 : le mètre ruban, de la couleur des muscles principaux, et ses traits.
    gl.uniform3fv(this.at.uC!, [...p.colors, p.tones[1]!, [0, 0, 0]].flat());
    gl.uniform3fv(this.at.uA!, p.tones.flat());
    gl.uniform3fv(this.at.uE!, eye as unknown as number[]);
    const key = add(add(add([0, 0.62, 0], X, -0.5), Z, 0.62), Y, 0.12);
    const l = Math.hypot(...key);
    gl.uniform3f(this.at.uK!, key[0] / l, key[1] / l, key[2] / l);
    all();
    if (!p.shadow) return;
    gl.enable(gl.BLEND);
    gl.uniform1f(this.at.uS!, 2);
    gl.uniform4f(this.at.uQ!, ox, oz, wide, p.shadow);
    this.render(
      this.quad,
      [
        [
          [wide, 0, 0],
          [0, 1, 0],
          [0, 0, wide],
          [ox, 0, oz],
        ],
      ],
      1,
    );
  }
}
