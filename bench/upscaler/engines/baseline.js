/* FROZEN COPY of the pre-upgrade Mabrig Upscaler engine (website/upscaler/index.html at
   commit 1a65d65, lines 226-504), kept verbatim so the 'before' benchmark numbers can be
   reproduced at any time. Do not edit: it is the control. */
const VERT = `#version 300 es
out vec2 vUV;
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUV = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG_LANCZOS = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 frag;
uniform sampler2D uTex;
uniform vec2 uSrc;
uniform vec2 uDst;
uniform vec2 uDir;
uniform float uFlip;
uniform float uAntiRing;

const float PI = 3.141592653589793;

float sinc1(float x){
  float ax = abs(x);
  if (ax < 1e-5) return 1.0;
  float px = PI * x;
  return sin(px) / px;
}
float lanczos3(float x){
  if (abs(x) >= 3.0) return 0.0;
  return sinc1(x) * sinc1(x / 3.0);
}

void main(){
  vec2 uv = vec2(vUV.x, mix(vUV.y, 1.0 - vUV.y, uFlip));
  vec2 dstPx = uv * uDst;
  vec2 scale = uSrc / uDst;
  vec2 srcPx = dstPx * scale - 0.5;

  float axis = dot(srcPx, uDir);
  float base = floor(axis);
  // widen the kernel when shrinking so we average instead of alias
  float fs = max(dot(scale, uDir), 1.0);
  float inv = 1.0 / fs;

  vec4 acc = vec4(0.0);
  float wsum = 0.0;
  // bracket of the two taps either side of the sample point, for anti-ringing
  vec3 lo = vec3(1e9);
  vec3 hi = vec3(-1e9);

  for (int i = -9; i <= 9; i++){
    float sp = base + float(i);
    float w = lanczos3((sp - axis) * inv);
    if (w != 0.0){
      vec2 coord = srcPx + uDir * (sp - axis);
      vec4 s = texture(uTex, (coord + 0.5) / uSrc);
      acc  += s * w;
      wsum += w;
      if (abs(sp - axis) <= 1.0){
        lo = min(lo, s.rgb);
        hi = max(hi, s.rgb);
      }
    }
  }

  vec4 res = acc / max(wsum, 1e-5);
  // Lanczos overshoots at hard edges; pull the result back towards the
  // range of its nearest neighbours to kill the dark/bright halo.
  if (uAntiRing > 0.0 && hi.r >= lo.r){
    res.rgb = mix(res.rgb, clamp(res.rgb, lo, hi), uAntiRing);
  }
  frag = res;
}`;

const FRAG_DENOISE = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 frag;
uniform sampler2D uTex;
uniform vec2 uSrc;

void main(){
  vec2 ts = 1.0 / uSrc;
  vec4 c = texture(uTex, vUV);
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  const float sigma = 0.075;
  for (int dy = -1; dy <= 1; dy++){
    for (int dx = -1; dx <= 1; dx++){
      vec3 s = texture(uTex, vUV + vec2(float(dx), float(dy)) * ts).rgb;
      vec3 d = s - c.rgb;
      float dist2 = dot(d, d);
      float w = exp(-dist2 / (2.0 * sigma * sigma));
      acc += s * w;
      wsum += w;
    }
  }
  frag = vec4(acc / max(wsum, 1e-5), c.a);
}`;

const FRAG_SHARPEN = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 frag;
uniform sampler2D uTex;
uniform vec2 uSrc;
uniform float uAmount;
uniform float uFlip;

void main(){
  vec2 uv = vec2(vUV.x, mix(vUV.y, 1.0 - vUV.y, uFlip));
  vec2 ts = 1.0 / uSrc;
  vec4 c = texture(uTex, uv);

  vec3 blur = vec3(0.0);
  vec3 mn = vec3(1e9);
  vec3 mx = vec3(-1e9);
  // 3x3 gaussian, and local extrema for halo clamping
  float kern[9] = float[9](1.0,2.0,1.0, 2.0,4.0,2.0, 1.0,2.0,1.0);
  int k = 0;
  for (int dy = -1; dy <= 1; dy++){
    for (int dx = -1; dx <= 1; dx++){
      vec3 s = texture(uTex, uv + vec2(float(dx), float(dy)) * ts).rgb;
      blur += s * kern[k];
      mn = min(mn, s);
      mx = max(mx, s);
      k++;
    }
  }
  blur /= 16.0;

  vec3 detail = c.rgb - blur;
  vec3 sharp = c.rgb + detail * uAmount;
  // clamp into the local neighbourhood so edges gain contrast without ringing
  sharp = clamp(sharp, mn, mx);
  frag = vec4(clamp(sharp, 0.0, 1.0), c.a);
}`;

const GL = (() => {
  let canvas = null, gl = null, progs = {}, maxTex = 4096, failed = false;

  function init(){
    if (gl || failed) return gl;
    canvas = document.createElement('canvas');
    gl = canvas.getContext('webgl2', {
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
      antialias: false,
      alpha: true
    });
    if (!gl){ failed = true; return null; }
    maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    progs.lanczos = build(VERT, FRAG_LANCZOS);
    progs.denoise = build(VERT, FRAG_DENOISE);
    progs.sharpen = build(VERT, FRAG_SHARPEN);
    return gl;
  }

  function build(vsSrc, fsSrc){
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
        throw new Error('Shader: ' + gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS))
      throw new Error('Link: ' + gl.getProgramInfoLog(p));
    return p;
  }

  function texFromSource(src){
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    clampLinear();
    return t;
  }

  function blankTex(w, h){
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    clampLinear();
    return t;
  }

  function clampLinear(){
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }

  function pass(prog, inTex, outTex, outW, outH, uniforms){
    let fb = null;
    if (outTex){
      fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, outTex, 0);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    gl.viewport(0, 0, outW, outH);
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, inTex);
    gl.uniform1i(gl.getUniformLocation(prog, 'uTex'), 0);
    for (const [name, val] of Object.entries(uniforms)){
      const loc = gl.getUniformLocation(prog, name);
      if (loc === null) continue;
      if (Array.isArray(val)) gl.uniform2f(loc, val[0], val[1]);
      else gl.uniform1f(loc, val);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (fb) gl.deleteFramebuffer(fb);
  }

  /** Upscale any canvas-drawable source. Returns the shared GL canvas. */
  function run(source, srcW, srcH, dstW, dstH, opts){
    if (!init()) throw new Error('WebGL2 is not available in this browser.');
    const cap = Math.min(maxTex, 16384);
    if (dstW > cap || dstH > cap)
      throw new Error(`Output ${dstW}x${dstH} exceeds this GPU's limit of ${cap}px.`);

    canvas.width = dstW;
    canvas.height = dstH;

    const made = [];
    let cur = texFromSource(source);
    made.push(cur);
    let curW = srcW, curH = srcH;

    if (opts.denoise){
      const t = blankTex(curW, curH); made.push(t);
      pass(progs.denoise, cur, t, curW, curH, { uSrc: [curW, curH] });
      cur = t;
    }

    // 0 = raw Lanczos (ringy on hard edges), 1 = fully clamped to neighbours
    const ar = opts.antiRing === undefined ? 0.85 : opts.antiRing;

    // horizontal resample
    const hz = blankTex(dstW, curH); made.push(hz);
    pass(progs.lanczos, cur, hz, dstW, curH, {
      uSrc: [curW, curH], uDst: [dstW, curH], uDir: [1, 0], uFlip: 0, uAntiRing: ar
    });

    const sharpening = opts.sharpen > 0.001;

    // vertical resample — straight to screen when no sharpening follows
    if (sharpening){
      const vt = blankTex(dstW, dstH); made.push(vt);
      pass(progs.lanczos, hz, vt, dstW, dstH, {
        uSrc: [dstW, curH], uDst: [dstW, dstH], uDir: [0, 1], uFlip: 0, uAntiRing: ar
      });
      pass(progs.sharpen, vt, null, dstW, dstH, {
        uSrc: [dstW, dstH], uAmount: opts.sharpen, uFlip: 1
      });
    } else {
      pass(progs.lanczos, hz, null, dstW, dstH, {
        uSrc: [dstW, curH], uDst: [dstW, dstH], uDir: [0, 1], uFlip: 1, uAntiRing: ar
      });
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (const t of made) gl.deleteTexture(t);
    return canvas;
  }

  return { run, init, get supported(){ return !!init(); }, get limit(){ init(); return maxTex; } };
})();

export { GL };
