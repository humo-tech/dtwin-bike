// The faces of the buildings: everything is drawn in metres on the wall, so a window is the
// size of a window whatever the zoom
import { haze } from './haze'
import { LIGHT_GLSL, lightUniforms } from './light'
import { CanvasTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, ShaderMaterial, SRGBColorSpace, Vector3 } from 'three'

export const STYLE = { house: 0, block: 1, tower: 2, roof: 3, tiled: 4, beacon: 5 } as const

/** Ink and paper of the eight signs; what they say depends on the country */
const SIGNS: [string, string][] = [
  ['#ffe9c2', '#8a3b2a'],
  ['#fff6e0', '#e0322e'],
  ['#ffdf7a', '#251a3a'],
  ['#ffffff', '#1f7a6c'],
  ['#ff9fd0', '#33205c'],
  ['#0f2440', '#35f0d8'],
  ['#ffffff', '#c02aa0'],
  ['#ffffff', '#2a62d8'],
]
const FONT = "'Hiragino Maru Gothic ProN', 'Hiragino Sans', 'Noto Sans JP', sans-serif"
/** For the rest: a Japanese font would set Greek and Cyrillic as wide as its own */
const PLAIN = "system-ui, 'Helvetica Neue', Arial, sans-serif"
/** Scripts whose letters stand one under another as they are */
const UPRIGHT = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}ー]+$/u
/** Short words in capitals are stacked too, as on American signs */
const STACKED = /^\p{Lu}{2,5}$/u

/** The signs in these words, on a texture: the same one each time, if it's given */
export function paintSigns(words: readonly string[], texture?: CanvasTexture): CanvasTexture {
  const w = 128
  const h = 512
  const canvas: HTMLCanvasElement = texture?.image ?? document.createElement('canvas')
  canvas.width = w * SIGNS.length
  canvas.height = h
  const g = canvas.getContext('2d')!
  SIGNS.forEach(([ink, paper], i) => {
    const text = words[i] ?? ''
    const x = i * w
    g.fillStyle = paper
    g.fillRect(x, 0, w, h)
    g.strokeStyle = ink
    g.lineWidth = 6
    g.strokeRect(x + 10, 10, w - 20, h - 20)
    g.fillStyle = ink
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    if (!text) return
    if (UPRIGHT.test(text) || STACKED.test(text)) {
      const pitch = (h - 50) / [...text].length
      g.font = `900 ${Math.min(92, pitch * 0.92)}px ${STACKED.test(text) ? PLAIN : FONT}`
      ;[...text].forEach((ch, k) => {
        g.save()
        g.translate(x + w / 2, 25 + pitch * (k + 0.5))
        if (ch === 'ー') g.rotate(Math.PI / 2)
        g.fillText(ch, 0, 0)
        g.restore()
      })
      return
    }
    // Anything else lies on its side, whole: letters that join can't be taken apart
    g.font = `900 84px ${PLAIN}`
    const size = Math.min(84, (84 * (h - 60)) / g.measureText(text).width)
    g.font = `900 ${size}px ${PLAIN}`
    g.save()
    g.translate(x + w / 2, h / 2)
    g.rotate(Math.PI / 2)
    g.fillText(text, 0, size * 0.04)
    g.restore()
  })
  const t = texture ?? new CanvasTexture(canvas)
  t.colorSpace = SRGBColorSpace
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

const vertexShader = /* glsl */ `
attribute vec2 aWall;  // metres from the wall's left, and above the ground
attribute vec4 aInfo;  // wall length, building height, seed, style
varying vec2 vWall;
varying vec4 vInfo;
varying vec3 vNormal2;
varying vec3 vFromRider;
void main() {
  vWall = aWall;
  vInfo = aInfo;
  vNormal2 = normal;
  vec4 p = modelMatrix * vec4(position, 1.0);
  vFromRider = p.xyz;
  gl_Position = projectionMatrix * viewMatrix * p;
}`

const fragmentShader = /* glsl */ `${LIGHT_GLSL}
uniform float uTime;
uniform sampler2D uSigns;
uniform vec3 uFog;
uniform float uHaze;
uniform vec3 uCamera; // from the rider, as is everything here
varying vec2 vWall;
varying vec4 vInfo;
varying vec3 vNormal2;
varying vec3 vFromRider;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
// 1 between a and b, its edges softened over a pixel
float band(float x, float a, float b, float w) {
  return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x));
}
vec3 pick(float h, vec3 a, vec3 b, vec3 c, vec3 d) {
  return h < 0.25 ? a : h < 0.5 ? b : h < 0.75 ? c : d;
}

void main() {
  // Nothing stands between the camera and the rider
  vec3 rider = vec3(0.0, 1.5, 0.0);
  vec3 sight = rider - uCamera;
  float along = clamp(dot(vFromRider - uCamera, sight) / max(dot(sight, sight), 0.01), 0.0, 0.93);
  // (dissolving towards the edge, by interleaved gradient noise)
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (distance(vFromRider, uCamera + sight * along) < 1.3 + 2.2 * grain * grain) discard;

  float len = vInfo.x;
  float height = vInfo.y;
  float seed = floor(vInfo.z * 997.0 + 0.5);
  int style = int(vInfo.w + 0.5);
  float r1 = hash(vec2(seed, 1.7));
  float r2 = hash(vec2(seed, 9.1));
  float r3 = hash(vec2(seed, 23.4));
  vec2 px = max(fwidth(vWall), vec2(0.0005));

  vec3 base;
  vec3 glow = vec3(0.0);
  float glassy = 0.03; // how much of a mirror it is
  float byDay = 0.06; // of the glow, what's left with the lamps off

  if (style == 5) {
    float on = 0.35 + 0.65 * smoothstep(-0.2, 0.5, sin(uTime * 2.6 + r1 * 1.5));
    gl_FragColor = vec4(vec3(1.0, 0.09, 0.14) * on, 1.0);
    #include <colorspace_fragment>
    return;
  } else if (style == 4) {
    // Roof tiles: courses across the slope, and the rolls running down it
    base = pick(r1, vec3(0.10, 0.13, 0.24), vec3(0.34, 0.11, 0.10), vec3(0.07, 0.22, 0.24), vec3(0.17, 0.12, 0.22));
    float far = smoothstep(0.08, 0.3, max(px.x, px.y));
    float course = fract(vWall.y / 0.42);
    float roll = abs(fract(vWall.x / 0.42) - 0.5) * 2.0;
    base *= mix(0.62 + 0.4 * course + 0.35 * roll * roll, 1.0, far);
  } else if (style == 3) {
    base = mix(vec3(0.10, 0.10, 0.19), vec3(0.16, 0.15, 0.26), r1);
  } else {
    bool house = style == 0;
    bool tower = style == 2;
    base = house ? pick(r1, vec3(0.62, 0.50, 0.46), vec3(0.50, 0.46, 0.58), vec3(0.66, 0.42, 0.46), vec3(0.38, 0.48, 0.54))
         : tower ? pick(r1, vec3(0.10, 0.15, 0.30), vec3(0.14, 0.12, 0.30), vec3(0.08, 0.19, 0.30), vec3(0.24, 0.18, 0.32))
                 : pick(r1, vec3(0.42, 0.34, 0.44), vec3(0.32, 0.32, 0.48), vec3(0.50, 0.33, 0.33), vec3(0.28, 0.37, 0.43));
    base *= 0.72 + 0.4 * r2;

    float storey = house ? 2.7 : tower ? 3.9 : 3.2;
    storey = height / max(1.0, floor(height / storey + 0.3));
    float bay = house ? 2.9 : tower ? 1.9 : (r3 < 0.5 ? 2.5 : 3.4);
    bay = len / max(1.0, floor(len / bay));
    vec2 size = vec2(bay, storey);
    vec2 cell = floor(vWall / size);
    vec2 f = fract(vWall / size);
    vec2 w = px / size;
    float below = step(0.0, vWall.y);

    // Mortar and panel joints, on the way to brick
    if (!tower) {
      float near = 1.0 - smoothstep(0.03, 0.12, px.y);
      vec2 b = vec2(vWall.x / 0.5 + 0.5 * mod(floor(vWall.y / 0.18), 2.0), vWall.y / 0.18);
      base *= 1.0 + near * (0.14 * hash(floor(b) + seed) - 0.07);
    }

    bool shops = style == 1 && r2 < 0.75 && len > 3.5;
    bool ground = cell.y < 0.5;
    vec4 box = house ? vec4(0.24, 0.34, 0.76, 0.80) : tower ? vec4(0.06, 0.16, 0.94, 0.88) : (r3 < 0.5 ? vec4(0.18, 0.28, 0.82, 0.80) : vec4(0.08, 0.30, 0.92, 0.84));
    float pane = band(f.x, box.x, box.z, w.x) * band(f.y, box.y, box.w, w.y) * below;
    if (house) pane *= step(hash(cell + seed * 1.3), 0.72);
    // Windows blur into an even glow before they can shimmer
    float cover = (box.z - box.x) * (box.w - box.y);
    float far = smoothstep(0.22, 0.6, max(w.x, w.y));

    // Offices light whole floors; homes a room here and there
    float busy = tower ? mix(0.15, 0.85, hash(vec2(cell.y, seed))) : 0.30 + 0.25 * r1;
    float room = hash(cell + vec2(seed, seed * 0.37));
    float isLit = step(room, busy);
    float tint = hash(cell * 1.7 + seed);
    vec3 lamp = tower ? mix(vec3(0.75, 0.88, 1.0), vec3(1.0, 0.80, 0.55), step(0.55, tint))
                      : tint < 0.68 ? vec3(1.0, 0.72, 0.36) : tint < 0.88 ? vec3(1.0, 0.88, 0.70) : tint < 0.95 ? vec3(1.0, 0.48, 0.70) : vec3(0.45, 0.85, 1.0);
    // Glass that isn't lit has the sunset in it
    vec3 glass = mix(vec3(0.07, 0.09, 0.22), vec3(0.62, 0.30, 0.42), clamp(vWall.y / max(height, 25.0), 0.0, 1.0) * (tower ? 0.75 : 0.4));
    glass = mix(mix(vec3(0.10, 0.16, 0.22), vec3(0.34, 0.50, 0.66), 0.35 + 0.65 * hash(cell + seed)), glass, uLamp);
    vec2 inside = (f - box.xy) / (box.zw - box.xy);
    float curtain = tower ? 1.0 : mix(1.0, 0.62, step(abs(inside.x - 0.5), 0.5) * step(0.32, abs(inside.x - 0.5)));
    float frame = tower ? 1.0 : 1.0 - 0.75 * band(inside.x, 0.47, 0.53, w.x * 2.0) * (1.0 - far);
    float dim = 0.55 + 0.45 * hash(cell + 5.0);

    vec3 window = mix(glass, vec3(0.0), 0.0);
    vec3 light = lamp * isLit * dim * curtain * (0.75 + 0.35 * inside.y);
    float mask = mix(pane, cover * below, far);
    base = mix(base, window * frame, mask);
    glassy = mix(glassy, 0.9 * frame, mask);
    glow += mask * frame * mix(light, lamp * busy * 0.55, far) * (tower ? 0.85 : 1.0);

    if (!house && !tower) {
      // Slabs or balcony rails, storey by storey
      float rail = band(f.y, 0.0, r3 < 0.5 ? 0.07 : 0.24, w.y) * below * (1.0 - far);
      base = mix(base, base * (r3 < 0.5 ? 0.6 : 1.45), rail * 0.8);
    }
    if (house) {
      // Eaves' shadow, and a front door
      base *= 1.0 - 0.45 * smoothstep(height - 0.7, height, vWall.y);
      float door = band(vWall.x, len * 0.5 - 0.5, len * 0.5 + 0.5, px.x) * band(vWall.y, 0.0, 2.1, px.y) * step(4.0, len);
      base = mix(base, vec3(0.22, 0.12, 0.12), door);
      glow *= 1.0 - door;
      glow += vec3(1.0, 0.7, 0.4) * exp(-3.0 * length(vWall - vec2(len * 0.5 + 0.9, 2.0))) * step(4.0, len) * 0.8;
    }

    if (shops && ground) {
      // A lit shop front under a sign, some with a striped awning
      vec3 hue = pick(hash(vec2(seed, 41.0)), vec3(0.95, 0.20, 0.26), vec3(0.10, 0.72, 0.66), vec3(0.98, 0.58, 0.16), vec3(0.88, 0.30, 0.68));
      float front = band(vWall.x, 0.35, len - 0.35, px.x) * band(vWall.y, 0.25, 2.3, px.y);
      float mullion = 1.0 - 0.8 * band(fract(vWall.x / 1.4), 0.0, 0.06, px.x / 1.4);
      float shelf = 0.7 + 0.3 * hash(floor(vWall * vec2(2.2, 2.6)) + seed);
      base = mix(vec3(0.16, 0.13, 0.22), vec3(0.3), front * 0.3);
      glassy = 0.4 * front * mullion;
      glow = vec3(1.0, 0.80, 0.52) * front * mullion * shelf * 0.95;
      float sign = band(vWall.x, 0.2, len - 0.2, px.x) * band(vWall.y, 2.4, 3.05, px.y);
      base = mix(base, hue * 0.5, sign);
      // Lettering, as far as you can tell in passing
      vec2 s = vec2(vWall.x / 0.42, (vWall.y - 2.5) / 0.45);
      float word = step(0.3, hash(floor(vec2(s.x, 0.0)) + seed)) * band(fract(s.x), 0.14, 0.86, px.x) * band(s.y, 0.08, 0.92, px.y);
      float stroke = step(0.45, hash(floor(s * vec2(5.0, 5.0)) + seed * 0.7));
      byDay = 0.5;
      glow += sign * (hue * 0.75 + word * stroke * vec3(0.9) * (1.0 - smoothstep(0.03, 0.12, px.x)));
      if (r3 > 0.45) {
        float awning = band(vWall.x, 0.2, len - 0.2, px.x) * band(vWall.y, 1.95 + 0.08 * abs(sin(vWall.x * 5.2)), 2.4, px.y);
        float stripe = mix(step(0.5, fract(vWall.x / 0.6)), 0.5, smoothstep(0.1, 0.4, px.x));
        base = mix(base, mix(vec3(0.85, 0.80, 0.82), hue, stripe) * 0.8, awning);
        glow *= 1.0 - awning * 0.75;
      }
    } else if (shops && height > 8.5 && len > 5.0) {
      // An upright sign by the corner
      float tall = min(5.2, height - 4.2);
      vec2 s = vec2((vWall.x - 0.4) / 1.3, (vWall.y - 3.6) / tall);
      if (hash(vec2(seed, floor(len * 3.0))) < 0.6 && s.x > 0.0 && s.x < 1.0 && s.y > 0.0 && s.y < 1.0) {
        float which = floor(hash(vec2(seed, 77.0)) * 8.0);
        vec3 paint = textureGrad(uSigns, vec2((which + s.x) / 8.0, s.y), vec2(dFdx(vWall.x) / 10.4, dFdx(vWall.y) / tall), vec2(dFdy(vWall.x) / 10.4, dFdy(vWall.y) / tall)).rgb;
        base = paint * 0.25;
        glow = paint * 0.9;
        byDay = 0.7;
      }
    }
    // The street's light on the lowest metres
    glow += base * vec3(1.0, 0.62, 0.40) * 0.55 * uLamp * exp(-max(vWall.y, 0.0) / 3.5);
  }

  // At dusk a low sun, and violet sky everywhere else
  shade = sunlit(vFromRider, normalize(vNormal2));
  vec3 color = lit(base, normalize(vNormal2), vec3(0.15, 0.14, 0.29), vec3(0.05, 0.05, 0.10), vec3(0.62, 0.26, 0.20)) + glow * mix(byDay, 1.0, uLamp);
  // Low down it's the houses opposite that are mirrored, not the sky
  color += mirrored(normalize(vNormal2), normalize(uCamera - vFromRider)) * glassy * (0.35 + 0.65 * smoothstep(3.0, 25.0, vWall.y));

  color = mix(color, uFog, 0.88 * (1.0 - exp(-pow(length(vFromRider) / uHaze, 1.5))));
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`

export function cityMaterial() {
  return new ShaderMaterial({
    vertexShader,
    fragmentShader,
    side: DoubleSide,
    uniforms: { uTime: { value: 0 }, uSigns: { value: paintSigns([]) }, ...lightUniforms, uHaze: haze, uCamera: { value: new Vector3() } },
  })
}
