/* Mabrig Upscaler engine — WebGL2, no model weights, no DOM dependency.
   Runs on an OffscreenCanvas inside a Web Worker, or on a normal canvas on the
   main thread. The same file ships in both deployments (MabrigKorie
   public/upscaler/engine.js and MABRIG-AI-VIDEO-SUITE website/upscaler/engine.js).

   Passes
     1. prep     (source size)  optional 3x3 bilateral denoise in sRGB, then
                                sRGB -> linear light, then premultiply by alpha
     2. lanczosH (dstW x srcH)  Lanczos-3, horizontal, anti-ringing clamp
     3. lanczosV (dstW x dstH)  Lanczos-3, vertical, anti-ringing clamp
     4. finish   (dstW x dstH)  optional clamped unsharp mask, unpremultiply,
                                linear -> sRGB, write 8-bit
   When sharpening is off, pass 4 is folded into pass 3.

   Intermediates are RGBA16F when the GPU can render to half floats
   (EXT_color_buffer_float / EXT_color_buffer_half_float). Otherwise they are
   SRGB8_ALPHA8, which the GPU decodes on read and encodes on write, so the
   shaders still see linear light and the 8 bits are spent perceptually.

   Output: RGBA8 pixels, rows top to bottom (no flip), straight alpha. */

const VERT = `#version 300 es
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const COMMON = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D uTex;
out vec4 frag;
vec3 toLinear(vec3 c){
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}
vec3 toSrgb(vec3 l){
  l = clamp(l, 0.0, 1.0);
  return mix(l * 12.92, 1.055 * pow(l, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), l));
}
vec4 tap(ivec2 p){
  return texelFetch(uTex, clamp(p, ivec2(0), textureSize(uTex, 0) - 1), 0);
}
// premultiplied linear -> straight-alpha output in the working space
vec4 present(vec4 c, float lin, float premul){
  c = clamp(c, 0.0, 1.0);
  if (premul > 0.5) c.rgb = c.a > 1.0 / 4096.0 ? min(c.rgb / c.a, 1.0) : vec3(0.0);
  if (lin > 0.5) c.rgb = toSrgb(c.rgb);
  return c;
}
`;

const FRAG_PREP = COMMON + `
uniform float uDenoise, uLinear, uPremul;
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 c = tap(p);
  vec3 rgb = c.rgb;
  if (uDenoise > 0.5){
    // Edge-preserving 3x3 bilateral in sRGB (where the 0.075 sigma was tuned).
    // Neighbours are weighted by their alpha so invisible pixels' colour,
    // often black or garbage, cannot bleed into visible ones.
    const float sigma = 0.075;
    vec3 acc = vec3(0.0); float wsum = 0.0;
    for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++){
      vec4 s = tap(p + ivec2(dx, dy));
      vec3 d = s.rgb - c.rgb;
      float w = exp(-dot(d, d) / (2.0 * sigma * sigma));
      if (uPremul > 0.5) w *= max(s.a, 1e-4);
      acc += s.rgb * w; wsum += w;
    }
    rgb = acc / max(wsum, 1e-8);
  }
  if (uLinear > 0.5) rgb = toLinear(rgb);
  if (uPremul > 0.5) rgb *= c.a;
  frag = vec4(rgb, c.a);
}`;

const FRAG_LANCZOS = COMMON + `
uniform vec2 uSrc, uDst;
const int AXIS = %AXIS%;    // 0 = horizontal, 1 = vertical: one program per axis, so
                            // every vector index below is a compile-time constant
uniform float uAntiRing, uPresent, uLinear, uPremul;
const float PI = 3.141592653589793;
float sinc1(float x){ return abs(x) < 1e-5 ? 1.0 : sin(PI * x) / (PI * x); }
float lanczos3(float x){ return abs(x) >= 3.0 ? 0.0 : sinc1(x) * sinc1(x / 3.0); }
void main(){
  ivec2 o = ivec2(gl_FragCoord.xy);
  float dst = gl_FragCoord[AXIS];
  float scale = uSrc[AXIS] / uDst[AXIS];
  float axis = dst * scale - 0.5;
  float base = floor(axis);
  float fs = max(scale, 1.0);          // widen the kernel when shrinking
  float inv = 1.0 / fs;
  vec4 acc = vec4(0.0), lo = vec4(1e9), hi = vec4(-1e9);
  float wsum = 0.0;
  // taps with non-zero weight only: 6 when enlarging, up to 19 at 3x shrink
  int r = min(int(ceil(3.0 * fs)), 9);
  for (int i = -r; i <= r; i++){
    float sp = base + float(i);
    float d = sp - axis;
    float w = lanczos3(d * inv);
    if (w != 0.0){
      ivec2 q = o; q[AXIS] = int(sp);
      vec4 s = tap(q);
      acc += s * w; wsum += w;
      // the two taps bracketing the sample point, for anti-ringing
      if (abs(d) <= 1.0){ lo = min(lo, s); hi = max(hi, s); }
    }
  }
  vec4 res = acc / max(wsum, 1e-5);
  if (uAntiRing > 0.0 && hi.a >= lo.a){
    vec4 c = mix(res, clamp(res, lo, hi), uAntiRing);
    // straight alpha: only colour is clamped (alpha is clamped with it when premultiplied)
    res = uPremul > 0.5 ? c : vec4(c.rgb, res.a);
  }
  frag = uPresent > 0.5 ? present(res, uLinear, uPremul) : res;
}`;

const FRAG_FINISH = COMMON + `
uniform float uAmount, uLinear, uPremul;
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 c = tap(p);
  vec4 blur = vec4(0.0), mn = vec4(1e9), mx = vec4(-1e9);
  const float k[9] = float[9](1.0,2.0,1.0, 2.0,4.0,2.0, 1.0,2.0,1.0);
  int n = 0;
  for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++){
    vec4 s = tap(p + ivec2(dx, dy));
    blur += s * k[n++]; mn = min(mn, s); mx = max(mx, s);
  }
  blur /= 16.0;
  // Unsharp mask clamped to the local 3x3 range: more edge contrast, no halo.
  // Alpha is sharpened with the colour: premultiplied colour and alpha must
  // move together or the unpremultiplied colour drifts at soft edges.
  vec4 sharp = clamp(c + (c - blur) * uAmount, mn, mx);
  if (uPremul < 0.5) sharp.a = c.a;
  frag = present(sharp, uLinear, uPremul);
}`;

const BAND_PIXELS = 1 << 19;   // ~0.5 MP per draw call

// Defaults for the behaviours callers can switch off (tests and the bench
// compare against the pre-upgrade pipeline by turning them off).
export const DEFAULTS = {
  linear: true,          // resample in light-linear space, not gamma-encoded sRGB
  precision: 'auto',     // float16 intermediates where renderable, else 8-bit
  premultiply: true,     // premultiply alpha while filtering
  antiRing: 1,           // 0 = raw Lanczos, 1 = clamp fully to the bracketing taps (0.85 before
                         // linear light: in linear light the 15% it let through lands near black,
                         // where sRGB is steep, and a 40->215 edge undershot by 15 levels)
};

export function createEngine(canvas){
  if (!canvas) canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1)
                                                               : document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, antialias: false, alpha: true,
                                           depth: false, stencil: false });
  if (!gl) return { supported: false };

  const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const hasF16 = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  const progs = {};
  const uloc = new Map();
  const pool = new Map();
  const fbo = gl.createFramebuffer();
  let f16ok = null;

  function build(fs){
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader: ' + gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Link: ' + gl.getProgramInfoLog(p));
    return p;
  }
  progs.prep = build(FRAG_PREP);
  // Indexing a vector with a uniform int was 30-40% slower under SwiftShader.
  progs.lanczosH = build(FRAG_LANCZOS.replace('%AXIS%', '0'));
  progs.lanczosV = build(FRAG_LANCZOS.replace('%AXIS%', '1'));
  progs.finish = build(FRAG_FINISH);

  const FORMATS = {
    f16:   [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, 8],
    srgb8: [gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, 4],
    rgba8: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, 4],
  };

  // Textures are pooled by size and format so the frames of a GIF reuse them.
  function tex(w, h, fmt, key){
    const id = `${key}:${fmt}:${w}x${h}`;
    let t = pool.get(id);
    if (t) return t;
    for (const [k, old] of pool) if (k.startsWith(key + ':')) { gl.deleteTexture(old.t); pool.delete(k); }
    const [ifmt, f, type, bpp] = FORMATS[fmt];
    const handle = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, handle);
    gl.texStorage2D(gl.TEXTURE_2D, 1, ifmt, w, h);
    nearest();
    t = { t: handle, w, h, bytes: w * h * bpp };
    pool.set(id, t);
    return t;
  }
  function nearest(){
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  }

  function canRender(fmt){
    const t = tex(4, 4, fmt, 'probe');
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.t, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return ok;
  }

  function pass(prog, input, output, uniforms){
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, output.t, 0);
    gl.viewport(0, 0, output.w, output.h);
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, input.t);
    set(prog, 'uTex', 0, true);
    for (const k in uniforms) set(prog, k, uniforms[k]);
    // Big passes are drawn in horizontal bands with a flush between them. The
    // GPU process is shared with the page's compositor; one multi-megapixel
    // draw would hold it (and so the page's frames) for its whole duration.
    const rows = Math.max(1, Math.floor(BAND_PIXELS / output.w));
    if (rows >= output.h){
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else {
      gl.enable(gl.SCISSOR_TEST);
      for (let y = 0; y < output.h; y += rows){
        gl.scissor(0, y, output.w, Math.min(rows, output.h - y));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.flush();
      }
      gl.disable(gl.SCISSOR_TEST);
    }
  }
  function set(prog, name, v, int){
    let locs = uloc.get(prog);
    if (!locs) uloc.set(prog, locs = new Map());
    let loc = locs.get(name);
    if (loc === undefined){ loc = gl.getUniformLocation(prog, name); locs.set(name, loc); }
    if (loc === null) return;
    if (Array.isArray(v)) gl.uniform2f(loc, v[0], v[1]);
    else if (int) gl.uniform1i(loc, v);
    else gl.uniform1f(loc, v);
  }

  /** Upscale (or downscale) any WebGL-uploadable source: ImageBitmap,
   *  VideoFrame, ImageData, canvas, image element.
   *  opts: denoise (bool), sharpen (0..1.4), antiRing (0..1, default 0.85),
   *        linear (default true), premultiply (default true),
   *        precision ('auto' | 'f16' | '8bit'), timing (bool: wait for the GPU so stats.gpuMs is real) */
  function upscale(source, dstW, dstH, opts = {}){
    const t0 = performance.now();
    const srcW = source.displayWidth || source.width || source.codedWidth;
    const srcH = source.displayHeight || source.height || source.codedHeight;
    const cap = Math.min(maxTex, 16384);
    if (dstW > cap || dstH > cap) throw new Error(`Output ${dstW}x${dstH} exceeds this GPU's limit of ${cap}px.`);
    const linear = opts.linear ?? DEFAULTS.linear;
    const premul = opts.premultiply ?? DEFAULTS.premultiply;
    const ar = opts.antiRing ?? DEFAULTS.antiRing;
    const want = opts.precision || DEFAULTS.precision;
    if (f16ok === null) f16ok = hasF16 && canRender('f16');
    const mid = want !== '8bit' && f16ok ? 'f16' : (linear ? 'srgb8' : 'rgba8');

    // source upload: 8-bit straight alpha, first image row = texture row 0
    const src = tex(srcW, srcH, 'rgba8', 'src');
    gl.bindTexture(gl.TEXTURE_2D, src.t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);

    const flags = { uLinear: linear ? 1 : 0, uPremul: premul ? 1 : 0 };
    const prep = tex(srcW, srcH, mid, 'prep');
    pass(progs.prep, src, prep, { uDenoise: opts.denoise ? 1 : 0, ...flags });

    const hz = tex(dstW, srcH, mid, 'hz');
    pass(progs.lanczosH, prep, hz, { uSrc: [srcW, srcH], uDst: [dstW, srcH], uAntiRing: ar,
                                    uPresent: 0, ...flags });
    const sharpen = (opts.sharpen || 0) > 0.001;
    const out = tex(dstW, dstH, 'rgba8', 'out');
    let bytes = src.bytes + prep.bytes + hz.bytes + out.bytes + dstW * dstH * 4;
    if (sharpen){
      const vt = tex(dstW, dstH, mid, 'vt');
      bytes += vt.bytes;
      pass(progs.lanczosV, hz, vt, { uSrc: [dstW, srcH], uDst: [dstW, dstH], uAntiRing: ar,
                                    uPresent: 0, ...flags });
      pass(progs.finish, vt, out, { uAmount: opts.sharpen, ...flags });
    } else {
      pass(progs.lanczosV, hz, out, { uSrc: [dstW, srcH], uDst: [dstW, dstH], uAntiRing: ar,
                                     uPresent: 1, ...flags });
    }
    const tSubmit = performance.now();
    // timing only: gl.finish alone returns early in Chrome; a 1-pixel read
    // forces every queued pass to complete before the clock is read
    if (opts.timing){ gl.finish(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); }
    const tGpu = performance.now();
    const data = new Uint8Array(dstW * dstH * 4);
    gl.readPixels(0, 0, dstW, dstH, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return {
      data, width: dstW, height: dstH,
      stats: { submitMs: tSubmit - t0, gpuMs: tGpu - t0, totalMs: performance.now() - t0,
               precision: mid, gpuBytes: bytes },
    };
  }

  function release(){
    for (const t of pool.values()) gl.deleteTexture(t.t);
    pool.clear();
  }

  return {
    supported: true, upscale, release, limit: maxTex,
    get precision(){ if (f16ok === null) f16ok = hasF16 && canRender('f16'); return f16ok ? 'f16' : '8bit'; },
  };
}
