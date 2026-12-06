/**
 * Procedural engraving for the chrome spider (no textures).
 *
 * addCarving(material, type, { depth, cavity }) patches a MeshStandard /
 * MeshPhysical material so its surface shows cut grooves:
 *  - 'leg':  a few clean ring grooves along each segment;
 *  - 'body': a centre line down the back and simple bands across it.
 * The pattern lives in each mesh's own local space, so it stays attached as
 * the legs move. Grooves bend the normal slightly and darken the cut; lines
 * finer than a pixel fade out instead of shimmering.
 */

const GLSL = /* glsl */`
  varying vec3 vCarvePos;
  uniform float uCarveDepth;
  uniform float uCarveCavity;

  // 1 inside a groove of half-width w around every integer of x (anti-aliased;
  // fades out when the grooves get finer than a pixel)
  float cutLines(float x, float w) {
    float fw = fwidth(x);
    float d = abs(fract(x + 0.5) - 0.5);
    return (1.0 - smoothstep(w, w + fw * 1.5, d)) * (1.0 - smoothstep(0.12, 0.3, fw));
  }

  // legs: a few clean ring grooves along each segment
  float carveLeg(vec3 p) {
    return cutLines(p.z * 1.6, 0.035);
  }

  // body: a centre line down the back and a few simple bands across it
  float carveBody(vec3 p) {
    float top = smoothstep(-0.05, 0.08, p.y);
    float keel = (1.0 - smoothstep(0.008, 0.022, abs(p.x))) * top;
    float bands = cutLines(p.z * 2.0, 0.03) * top;
    return max(keel, bands);
  }

  // bump mapping from a procedural height (same maths as three's perturbNormalArb)
  vec3 carveNormal(vec3 surfPos, vec3 surfNorm, float h, float faceDir) {
    vec2 dHdxy = vec2(dFdx(h), dFdy(h));
    vec3 sx = dFdx(surfPos), sy = dFdy(surfPos);
    vec3 r1 = cross(sy, surfNorm), r2 = cross(surfNorm, sx);
    float det = dot(sx, r1) * faceDir;
    vec3 grad = sign(det) * (dHdxy.x * r1 + dHdxy.y * r2);
    return normalize(abs(det) * surfNorm - grad);
  }
`;

export function addCarving(material, type, { depth = 0.006, cavity = 0.6 } = {}) {
  const fn = type === 'leg' ? 'carveLeg' : 'carveBody';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCarveDepth = { value: depth };
    shader.uniforms.uCarveCavity = { value: cavity };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCarvePos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCarvePos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GLSL)
      .replace('#include <color_fragment>',
        `#include <color_fragment>\nfloat carve = ${fn}(vCarvePos);\ndiffuseColor.rgb *= 1.0 - uCarveCavity * carve;`)
      .replace('#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\nnormal = carveNormal(-vViewPosition, normal, -carve * uCarveDepth, faceDirection);');
  };
  material.customProgramCacheKey = () => `carve-${type}`;
  return material;
}
