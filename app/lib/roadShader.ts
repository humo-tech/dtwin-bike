import { LIGHT_GLSL, lightUniforms } from './light'
import { JAPAN, type Region } from './region'
import { ASPHALT_M, asphalt, paving, STONE, STONES, SURFACE_GLSL, surfaceMap } from './surface'
import { LIGHT_GAP } from './tunnel'
import { DoubleSide, ShaderMaterial, Vector3 } from 'three'

/** Metres between street lamps */
export const LAMP_GAP = 32

const vertexShader = /* glsl */ `
attribute vec2 aRoad;  // metres right of the middle, and along the course (on a side: metres down)
attribute vec4 aKind;  // half width, kind (0 path, 1 lane, 2 street, 3 main), lit, part (0 top, 0.25 another street's, 1 side, 2 rail, 3 handrail, 4 pavement, 5 stone wall)
attribute vec4 aMouth; // metres to the nearest junction's edge, 1 if it's ahead, what to paint, the side it opens on
attribute vec3 aFree;  // metres to another street's carriageway from the left edge, the middle, the right edge
attribute vec3 aSlope; // the slope's colour
varying vec2 vRoad;
varying vec4 vKind;
varying vec4 vMouth;
varying vec3 vFree;
varying vec3 vSlope;
varying vec3 vNormal2;
varying vec3 vFromRider;
void main() {
  vRoad = aRoad;
  vKind = aKind;
  vMouth = aMouth;
  vFree = aFree;
  vSlope = aSlope;
  vNormal2 = normal;
  vec4 p = modelMatrix * vec4(position, 1.0);
  vFromRider = p.xyz;
  // Far off, the ground is coarser than the real one: lift the road clear of it
  p.y += max(0.0, length(p.xz) - 80.0) * 0.006;
  gl_Position = projectionMatrix * viewMatrix * p;
}`

const fragmentShader = /* glsl */ `${LIGHT_GLSL}${SURFACE_GLSL}
uniform sampler2D uAsphalt;
uniform sampler2D uPaving;
uniform vec3 uCamera;
uniform float uLength;
uniform float uGuide;
uniform float uLids;
uniform float uYellow; // the middle line of a main road
uniform vec3 uStones[2];
uniform float uInside; // the camera is in a tunnel
uniform vec3 uLight;
varying vec2 vRoad;
varying vec4 vKind;
varying vec4 vMouth;
varying vec3 vFree;
varying vec3 vSlope;
varying vec3 vNormal2;
varying vec3 vFromRider;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float band(float x, float a, float b, float w) {
  return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x));
}

void main() {
  float x = vRoad.x;
  float s = vRoad.y;
  float halfW = vKind.x;
  float kind = vKind.y;
  vec2 px = max(fwidth(vRoad), vec2(0.0005));
  vec3 n = normalize(vNormal2);
  vec3 base;
  vec3 glow = vec3(0.0);
  vec3 eye = normalize(uCamera - vFromRider);
  mat3 on = lie(vFromRider, n, vRoad);
  vec3 flatly = n;
  float rough = 1.0;
  float outside = 1.0 - smoothstep(1.0, 2.0, vKind.z);

  if (vKind.w > 4.5) {
    // A wall of rough stones, moss in the joints
    vec2 c = vec2(s / 0.62, x / 0.44);
    c.x += 0.5 * mod(floor(c.y), 2.0) + 0.25 * noise(vRoad * vec2(2.1, 1.3));
    c.y += 0.22 * noise(vRoad.yx * vec2(1.7, 2.3));
    vec2 f = abs(fract(c) - 0.5) * 2.0;
    float near = 1.0 - smoothstep(0.05, 0.25, max(px.x, px.y));
    float joint = smoothstep(0.74, 0.96, max(f.x, f.y) + 0.12 * noise(vRoad * 9.0)) * near;
    vec3 stone = vec3(0.30, 0.28, 0.36) * (0.62 + 0.7 * hash(floor(c))) * (0.85 + 0.3 * noise(vRoad * 6.0));
    base = mix(stone * (1.15 - 0.35 * dot(f, f) * 0.5), vec3(0.08, 0.14, 0.12), joint);
    base = mix(base, vec3(0.12, 0.24, 0.17), 0.55 * smoothstep(0.55, 0.8, noise(vRoad * vec2(0.9, 0.5))));
  } else if (vKind.w > 3.5) {
    // x is metres from the road's edge, halfW the whole width
    float near = 1.0 - smoothstep(0.02, 0.08, max(px.x, px.y));
    // Joints half a metre apart last further, but must be gone before they're finer than a pixel
    float joints = 1.0 - smoothstep(0.08, 0.28, px.y);
    if (kind > 1.5) {
      vec2 c = vec2(s / 0.24, x / 0.12);
      c.x += 0.5 * mod(floor(c.y), 2.0);
      float tone = hash(floor(c));
      float seam = band(fract(c.x), 0.05, 0.95, px.y / 0.24) * band(fract(c.y), 0.08, 0.92, px.x / 0.12);
      float stones = step(0.19, x);
      vec4 map = texture2D(uPaving, vec2(x / ${(STONE[0] * STONES).toFixed(2)}, s / ${(STONE[1] * STONES).toFixed(2)}));
      n = leaning(on, (map.rg * 2.0 - 1.0) * 1.1 * stones);
      rough = mix(0.75, map.b, stones);
      base = mix(mix(uStones[0], uStones[1], 0.5) * 0.97, mix(uStones[0], uStones[1], tone) * (0.6 + 0.4 * seam), near);
      // The yellow line of bumps for those who can't see it
      float guide = band(x, halfW * 0.66 - 0.15, halfW * 0.66 + 0.15, px.x) * step(1.6, halfW) * uGuide;
      vec2 bump = fract(vec2(s, x - halfW * 0.66) / 0.075) - 0.5;
      float dome = smoothstep(0.42, 0.3, length(bump)) * smoothstep(0.12, 0.3, length(bump)) * near;
      n = normalize(mix(n, leaning(on, bump.yx * 2.4 * dome), guide));
      rough = mix(rough, 0.55, guide);
      base = mix(base, vec3(0.72, 0.50, 0.12) * (1.0 - 0.3 * near * smoothstep(0.2, 0.35, length(bump))), guide * 0.9);
      base = mix(base, vec3(0.46, 0.45, 0.54) * (1.0 - 0.4 * joints * (1.0 - band(fract(s / 0.6), 0.02, 0.98, px.y / 0.6))), 1.0 - smoothstep(0.17, 0.19, x));
    } else {
      // A gutter of concrete lids, then whatever is left before the walls
      float gutter = (1.0 - smoothstep(0.44, 0.46, x)) * uLids;
      vec4 map = texture2D(uAsphalt, vRoad / ${ASPHALT_M.toFixed(1)});
      n = leaning(on, (map.rg * 2.0 - 1.0) * mix(0.8, 0.25, gutter));
      rough = mix(map.b, 0.8, gutter);
      vec3 lid = vec3(0.36, 0.35, 0.42) * (0.8 + 0.3 * mix(0.5, hash(vec2(floor(s / 0.5), 3.0)), joints)) * (1.0 - 0.45 * mix(0.08, 1.0 - band(fract(s / 0.5), 0.03, 0.97, px.y / 0.5), joints));
      float grate = step(fract(s / 10.0), 0.05) * band(x, 0.06, 0.38, px.x) * mix(0.5, band(fract(s / 0.05), 0.5, 1.0, px.y / 0.05), 1.0 - smoothstep(0.01, 0.025, px.y)) * near;
      lid = mix(lid, vec3(0.03), grate);
      base = mix(vec3(0.17, 0.165, 0.21) * (0.75 + 0.5 * noise(vRoad * vec2(1.3, 0.6))), lid, gutter);
    }
    float away = (fract(s / ${LAMP_GAP.toFixed(1)}) - 0.5) * ${LAMP_GAP.toFixed(1)};
    glow += uLamp * min(vKind.z, 1.0) * base * vec3(1.0, 0.70, 0.42) * 2.2 * exp(-away * away / 50.0);
  } else if (vKind.w > 2.5) {
    base = vec3(0.55, 0.56, 0.68); // a bridge's handrail, lit along its top
    glow = vec3(0.10, 0.55, 0.52) * smoothstep(0.5, 1.0, n.y) * (1.0 - smoothstep(1.0, 2.0, vKind.z));
  } else if (vKind.w > 1.5) {
    base = vec3(0.62, 0.62, 0.70); // guard rail
  } else if (vKind.w > 0.5) {
    // The bank or the bridge's side: concrete in blocks
    vec2 b = vec2(s / 1.2, x / 0.6);
    float near = 1.0 - smoothstep(0.1, 0.5, max(px.x, px.y));
    base = vec3(0.24, 0.23, 0.31) * (1.0 - near * 0.35 * (1.0 - band(fract(b.x), 0.03, 0.97, px.y) * band(fract(b.y), 0.05, 0.95, px.x)));
  } else {
    float fine = 1.0 - smoothstep(0.02, 0.09, max(px.x, px.y));
    float paved = smoothstep(0.4, 0.6, kind);
    vec3 asphalt = vec3(0.105, 0.105, 0.145) * (0.82 + 0.36 * noise(vRoad * vec2(0.5, 0.13)));
    // Worn a little lighter where wheels go, and patched here and there
    asphalt *= 1.0 + 0.16 * exp(-pow((abs(abs(x) - halfW * 0.5) - 0.75) * 2.4, 2.0));
    vec2 patchCell = floor(vec2(x / 2.2, s / 9.0));
    asphalt *= hash(patchCell + 3.0) > 0.88 ? 0.72 : 1.0;
    vec3 dirt = vec3(0.22, 0.17, 0.17) * (0.65 + 0.7 * noise(vRoad * 1.6)) * (1.0 + fine * 0.5 * (hash(floor(vRoad * 30.0)) - 0.5));
    // The chippings, and on a larger scale the unevenness of it all
    vec4 map = texture2D(uAsphalt, vRoad / ${ASPHALT_M.toFixed(1)});
    vec2 waves = texture2D(uAsphalt, vRoad.yx / 31.0 + 0.3).rg * 2.0 - 1.0;
    n = leaning(on, ((map.rg * 2.0 - 1.0) * 1.25 + waves * 0.05) * mix(1.3, 1.0, paved));
    // Polished where the wheels go, sealed with tar in places
    float track = exp(-pow((abs(abs(x) - halfW * 0.5) - 0.75) * 2.0, 2.0));
    float sealed = smoothstep(0.52, 0.72, noise(vRoad * vec2(0.55, 0.17) + 7.0));
    rough = mix(1.0, clamp(map.b - 0.13 * track - 0.2 * sealed, 0.3, 1.0), paved);
    asphalt *= 0.72 + 0.4 * mix(0.7, map.a, fine);
    base = mix(dirt, asphalt, paved);

    float worn = 0.72 + 0.28 * noise(vRoad * vec2(9.0, 4.0));
    float edge = band(abs(x), halfW - 0.62, halfW - 0.48, px.x) * paved;
    float dash = band(fract(s / 10.0), 0.0, 0.5, px.y / 10.0);
    float centre = band(abs(x), -1.0, 0.075, px.x) * step(1.5, kind);
    vec3 white = vec3(0.80, 0.79, 0.86);
    vec3 yellow = vec3(0.95, 0.60, 0.12);
    // At a junction the lines break off
    float gap = vMouth.x;
    // (and nothing is painted on the carriageway of another)
    float free = mix(vFree.y, x < 0.0 ? vFree.x : vFree.z, min(1.0, abs(x) / halfW));
    float own = smoothstep(0.0, 0.15, free);
    float mouth = 1.0 - own;
    edge *= own;
    centre *= own;
    centre *= vMouth.z < 0.5 ? 1.0 : smoothstep(0.0, 0.1, gap - (vMouth.z > 1.5 ? 5.5 : 0.6));
    // Traffic keeps left: the stop line is on the half that comes up to it
    float stopAt = vMouth.z > 1.5 ? 5.5 : 0.6;
    float stopLine = own * step(0.5, vMouth.z) * band(gap, stopAt, stopAt + 0.42, px.y) * step(x * vMouth.y, 0.0) * step(abs(x), halfW - 0.62);
    float zebra = own * step(1.5, vMouth.z) * band(gap, 1.2, 4.2, px.y) * band(fract(x / 0.9 + 0.25), 0.0, 0.5, px.x / 0.9) * step(abs(x), halfW - 0.5);
    float paint = max(max(edge, centre * (kind > 2.5 ? 1.0 : dash)), max(stopLine, zebra)) * worn;
    base = mix(base, centre > max(edge, max(stopLine, zebra)) && kind > 2.5 ? mix(white, yellow, uYellow) : white, paint);
    // Paint fills the hollows and is smoother
    n = normalize(mix(n, flatly, paint * 0.55));
    rough = mix(rough, 0.5, paint);

    // Start and finish, in checks
    float ours = step(vKind.w, 0.1);
    float gate = ours * max(band(s, 1.0, 3.0, px.y), band(s, uLength - 3.0, uLength - 1.0, px.y)) * step(abs(x), halfW - 0.7);
    base = mix(base, vec3(mod(floor(x / 0.5) + floor(s / 0.5), 2.0) * 0.85 + 0.04), gate);

    // Every kilometre, a bar across
    float kmAt = floor(s / 1000.0 + 0.5) * 1000.0;
    if (kmAt > 0.0 && ours > 0.5) glow += vec3(0.10, 0.75, 0.66) * band(s, kmAt - 0.2, kmAt + 0.2, px.y) * step(abs(x), halfW - 0.7);

    // Light strips down both sides tell the slope
    float strip = band(abs(x), halfW - 0.22, halfW - 0.08, px.x) * (1.0 - mouth);
    // (on the level they fade: grey beside the white line would only double it)
    float vivid = smoothstep(0.1, 0.45, max(vSlope.r, max(vSlope.g, vSlope.b)) - min(vSlope.r, min(vSlope.g, vSlope.b)));
    glow += vSlope * vivid * strip * 1.2 + vSlope * vivid * 0.12 * exp(-max(0.0, halfW - abs(x)) * 1.6);

    // Lamplight, from the left
    float away = (fract(s / ${LAMP_GAP.toFixed(1)}) - 0.5) * ${LAMP_GAP.toFixed(1)};
    vec2 pool = vec2(x + halfW - 1.2, away) / vec2(4.6, 7.0);
    glow += uLamp * min(vKind.z, 1.0) * outside * base * vec3(1.0, 0.70, 0.42) * 4.2 * exp(-dot(pool, pool));

    // The sky, off the asphalt, at a glancing angle
    glow += outside * mirrored(normalize(mix(flatly, n, 0.35)), eye) * paved * (1.1 - rough) * 0.5;
    // The lamp itself, mirrored in what's smooth of it
    vec3 lamp = normalize(on * vec3(-halfW + 1.2 - x, -away, 5.4));
    glow += uLamp * min(vKind.z, 1.0) * outside * vec3(1.0, 0.70, 0.42) * 5.0 * gleam(n, eye, lamp, rough) * smoothstep(${(LAMP_GAP / 2).toFixed(1)}, 3.0, abs(away));
  }

  if (vKind.z < 1.5) shade = sunlit(vFromRider, flatly);
  vec3 color = lit(base, n, vec3(0.28, 0.27, 0.44), vec3(0.12, 0.11, 0.18), vec3(0.62, 0.30, 0.24)) + glow;
  if (rough < 1.0) color += (uSun + vec3(0.62, 0.30, 0.24) * uDusk) * 2.2 * shade * gleam(n, eye, uSunDir, rough);
  // Sodium light, from a row of lamps down each side
  float along = (fract(s / ${LIGHT_GAP.toFixed(1)}) - 0.5) * ${LIGHT_GAP.toFixed(1)};
  vec3 sodium = base * vec3(1.0, 0.56, 0.20) * (1.25 + 1.5 * exp(-along * along * 0.12)) + glow;
  sodium = mix(sodium, vec3(0.36, 0.16, 0.055), 1.0 - exp(-length(vFromRider) / 260.0));
  color = mix(sodium, color, outside);
  // Out of the mouth, everything is lost in the light
  color = mix(color, uLight, uInside * outside * 0.82);
  color = mix(color, uHorizon, outside * (1.0 - uInside) * hazeAt(length(vFromRider)));
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`

/** The uniforms that hold a region's streets */
export const paved = ({ guide, lids, yellowLine, paving }: Region) => ({
  uGuide: { value: +guide },
  uLids: { value: +lids },
  uYellow: { value: +yellowLine },
  uStones: { value: paving.map((c) => new Vector3(...c)) },
})

export const roadMaterial = (length: number) =>
  new ShaderMaterial({
    vertexShader,
    fragmentShader,
    side: DoubleSide,
    uniforms: { ...lightUniforms, uCamera: { value: new Vector3() }, uLength: { value: length }, uInside: { value: 0 }, ...paved(JAPAN), uAsphalt: { value: surfaceMap(asphalt(), 2.8) }, uPaving: { value: surfaceMap(paving(), 3) } },
  })
