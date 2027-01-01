import { FogExp2, ShaderChunk } from 'three'

/** Metres over which the haze closes in: one value for every shader of ours */
export const haze = { value: 480 }

/** The same haze for Three.js's own materials; `setLight` keeps it in step */
export const fog = new FogExp2(0xffffff, 1 / haze.value)
ShaderChunk.fog_vertex = /* glsl */ `#ifdef USE_FOG
  vFogDepth = length(mvPosition.xyz);
#endif`
ShaderChunk.fog_fragment = /* glsl */ `#ifdef USE_FOG
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 0.88 * (1.0 - exp(-pow(vFogDepth * fogDensity, 1.5))));
#endif`
