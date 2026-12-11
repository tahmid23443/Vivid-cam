import { PortraitLightingMode, VividGradeParams } from '../types/camera';

const VERTEX_SHADER_SRC = `#version 300 es
in vec2 aPosition;
in vec2 aTexCoord;
out vec2 vTexCoord;

void main() {
  vTexCoord = aTexCoord;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

in vec2 vTexCoord;
out vec4 fragColor;

uniform sampler2D uTexture;
uniform vec2 uTexSize;
uniform vec2 uViewportSize;
uniform float uDigitalZoom;
uniform float uMirror;
uniform float uFlipY;

// Vivid & Smart HDR parameters
uniform float uExposureEV;
uniform float uTone;         // -1.0 .. 1.0
uniform float uWarmth;       // -1.0 .. 1.0
uniform float uIntensity;    // 0.0 .. 1.0
uniform float uBrilliance;   // -1.0 .. 1.0
uniform float uHighlights;   // -1.0 .. 1.0
uniform float uShadows;      // -1.0 .. 1.0
uniform float uContrast;     // -1.0 .. 1.0
uniform float uVibrance;     // -1.0 .. 1.0
uniform float uSharpness;    // 0.0 .. 1.0
uniform float uVignette;     // 0.0 .. 1.0
uniform float uSmartHdr;     // 0.0 or 1.0
uniform float uMonochrome;   // 0.0 .. 1.0

// Portrait Optical Bokeh & Lighting
uniform float uPortraitBlur;     // 0.0 .. 1.0
uniform float uPortraitLighting; // 0=natural, 1=studio, 2=contour, 3=stage, 4=stage_mono
uniform vec2 uFocusPoint;        // 0..1 in output space

// Live Split Compare (0.0 = off, >0.0 = split X coordinate)
uniform float uCompareSplit;

float getLuma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

// Compute source UV with aspect-fill + optical crop zoom + mirror
vec2 mapSourceUV(vec2 outUV) {
  vec2 uv = outUV;
  if (uFlipY > 0.5) {
    uv.y = 1.0 - uv.y;
  }
  if (uMirror > 0.5) {
    uv.x = 1.0 - uv.x;
  }

  float texAspect = max(0.001, uTexSize.x / max(1.0, uTexSize.y));
  float viewAspect = max(0.001, uViewportSize.x / max(1.0, uViewportSize.y));

  vec2 scale = vec2(1.0);
  if (texAspect > viewAspect) {
    scale.x = viewAspect / texAspect;
  } else {
    scale.y = texAspect / viewAspect;
  }

  vec2 centered = (uv - 0.5) * scale / max(1.0, uDigitalZoom) + 0.5;
  return clamp(centered, vec2(0.001), vec2(0.999));
}

// Fast 8-tap Golden-Angle Optical Bokeh around Focus Point
vec3 sampleBokeh(vec2 uv, float blurStrength, vec2 outUV, out float distFocus) {
  float aspect = uViewportSize.x / max(1.0, uViewportSize.y);
  distFocus = distance(
    vec2(outUV.x * aspect, outUV.y),
    vec2(uFocusPoint.x * aspect, uFocusPoint.y)
  );

  if (blurStrength <= 0.01) {
    return texture(uTexture, uv).rgb;
  }

  float coc = smoothstep(0.17, 0.52, distFocus) * blurStrength;
  if (coc < 0.015) {
    return texture(uTexture, uv).rgb;
  }

  vec2 texel = (1.0 / max(uTexSize, vec2(1.0))) * (coc * 13.0);
  vec3 acc = vec3(0.0);
  float totalWeight = 0.0;

  const float GOLDEN_ANGLE = 2.39996323;
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float r = sqrt((fi + 0.5) / 8.0);
    float theta = fi * GOLDEN_ANGLE;
    vec2 offset = vec2(cos(theta), sin(theta)) * r * texel;
    vec3 s = texture(uTexture, clamp(uv + offset, vec2(0.001), vec2(0.999))).rgb;
    float w = 1.0 + pow(getLuma(s), 3.0) * 0.7;
    acc += s * w;
    totalWeight += w;
  }

  return acc / max(0.001, totalWeight);
}

// Filmic Smart HDR Highlight Roll-Off (preserves sky/bright details)
vec3 smartHdrRollOff(vec3 c) {
  vec3 knee = max(c - 0.70, 0.0);
  vec3 compressed = 0.70 + knee / (1.0 + knee * 1.55);
  return mix(c, compressed, step(0.70, c));
}

// Skin-tone protected Vibrance + Vivid color engine
vec3 applyVividColor(vec3 col, float vibrance, float warmth, float intensity, float mono) {
  float luma = getLuma(col);

  if (mono > 0.001) {
    float bw = dot(col, vec3(0.28, 0.58, 0.14));
    vec3 bwCol = vec3(bw);
    bwCol *= vec3(1.0 + warmth * 0.04, 1.0, 1.0 - warmth * 0.04);
    col = mix(col, bwCol, mono);
    if (mono > 0.99) {
      return col;
    }
  }

  // Color Temperature & Tint
  float w = warmth * intensity;
  col.r *= (1.0 + w * 0.14);
  col.g *= (1.0 + w * 0.03);
  col.b *= (1.0 - w * 0.15);

  float maxC = max(col.r, max(col.g, col.b));
  float minC = min(col.r, min(col.g, col.b));
  float sat = maxC - minC;

  // Skin tone protection mask (warm orange/peach hue range)
  float skinMask = 0.0;
  if (col.r > col.g && col.g > col.b && (col.r - col.b) > 0.04) {
    float rgRatio = (col.r - col.g) / max(0.001, col.r - col.b);
    skinMask = smoothstep(0.18, 0.35, rgRatio) * (1.0 - smoothstep(0.62, 0.82, rgRatio));
    skinMask *= smoothstep(0.15, 0.45, luma) * (1.0 - smoothstep(0.78, 0.95, luma));
  }

  // Boost blues, greens, and reds cleanly while keeping faces natural
  float vibAmount = vibrance * intensity * (1.0 - sat * 0.52) * (1.0 - skinMask * 0.65);
  vec3 saturated = mix(vec3(luma), col, 1.0 + vibAmount);

  // Subtle iPhone Vivid color-separation matrix
  vec3 vividMatrix = vec3(
    saturated.r * 1.045 - saturated.g * 0.022 - saturated.b * 0.023,
    -saturated.r * 0.016 + saturated.g * 1.038 - saturated.b * 0.022,
    -saturated.r * 0.022 - saturated.g * 0.022 + saturated.b * 1.044
  );

  float vividBlend = clamp(max(0.0, vibrance) * 0.92 * intensity, 0.0, 1.0);
  vec3 outCol = mix(saturated, vividMatrix, vividBlend * (1.0 - skinMask * 0.48));

  // Luminous skin warmth lift
  outCol += vec3(0.018, 0.012, 0.005) * skinMask * max(0.0, intensity) * (1.0 - mono);

  return outCol;
}

void main() {
  vec2 uv = mapSourceUV(vTexCoord);
  float distFocus = 0.0;
  vec3 raw = sampleBokeh(uv, uPortraitBlur, vTexCoord, distFocus);

  // Split-Screen Raw vs Vivid Compare (Left side shows untouched raw sensor)
  if (uCompareSplit > 0.01 && vTexCoord.x < uCompareSplit) {
    if (abs(vTexCoord.x - uCompareSplit) < 0.003) {
      fragColor = vec4(1.0, 0.84, 0.04, 1.0);
    } else {
      fragColor = vec4(texture(uTexture, uv).rgb, 1.0);
    }
    return;
  }

  vec3 base = raw;

  // Crisp 4-tap Luminance Unsharp Mask + Subtle Chroma Shadow Denoise
  if (uSharpness > 0.01 && uPortraitBlur < 0.25) {
    vec2 px = 1.0 / max(uTexSize, vec2(1.0));
    vec3 n = texture(uTexture, clamp(uv + vec2(0.0, -px.y), vec2(0.001), vec2(0.999))).rgb;
    vec3 s = texture(uTexture, clamp(uv + vec2(0.0, px.y), vec2(0.001), vec2(0.999))).rgb;
    vec3 e = texture(uTexture, clamp(uv + vec2(px.x, 0.0), vec2(0.001), vec2(0.999))).rgb;
    vec3 w = texture(uTexture, clamp(uv + vec2(-px.x, 0.0), vec2(0.001), vec2(0.999))).rgb;
    vec3 blur4 = (n + s + e + w) * 0.25;

    float baseLuma = getLuma(base);
    // Gentle shadow smoothing to clean up webcam grain in dark scenes
    float noiseFloor = 1.0 - smoothstep(0.04, 0.22, baseLuma);
    base = mix(base, blur4, noiseFloor * 0.22);

    float detail = baseLuma - getLuma(blur4);
    detail = clamp(detail, -0.14, 0.14);
    base += vec3(detail) * (uSharpness * 1.18) * (1.0 - noiseFloor * 0.5);
  }

  vec3 col = max(base, vec3(0.0));

  // 1. Exposure Compensation
  col *= pow(2.0, uExposureEV);

  // 2. Smart HDR Highlight Recovery & Shadow Lift
  float luma = getLuma(col);
  if (uSmartHdr > 0.5) {
    col = smartHdrRollOff(col);
  }

  float hiMask = smoothstep(0.45, 0.95, luma);
  col *= (1.0 + uHighlights * uIntensity * 0.28 * hiMask);

  float shMask = 1.0 - smoothstep(0.0, 0.48, luma);
  col += col * (uShadows * uIntensity * 0.56 * shMask) + vec3(max(0.0, uShadows) * uIntensity * 0.025 * shMask);

  float midMask = clamp(1.0 - abs(luma - 0.45) * 1.6, 0.0, 1.0);
  col += vec3(uBrilliance * uIntensity * 0.115 * midMask);

  // 3. Tone (Photographic Styles Y-axis)
  float toneGamma = pow(2.0, -uTone * uIntensity * 0.34);
  col = pow(max(col, vec3(0.0)), vec3(toneGamma));

  // 4. S-Curve Contrast
  float cAmt = uContrast * uIntensity * 0.42;
  vec3 sCurve = col * col * (3.0 - 2.0 * col);
  col = mix(col, sCurve, clamp(cAmt, -0.5, 0.85));

  // 5. Skin-Protected Vivid Color & Warmth
  float monoFlag = uMonochrome;
  if (uPortraitLighting > 3.5) {
    monoFlag = 1.0; // Stage Light Mono
  }
  col = applyVividColor(col, uVibrance, uWarmth, uIntensity, monoFlag);

  // 6. Portrait Lighting Modes (Studio, Contour, Stage, Stage Mono)
  if (uPortraitLighting > 0.5) {
    float centerMask = 1.0 - smoothstep(0.18, 0.55, distFocus);
    if (uPortraitLighting < 1.5) {
      // Studio Light: gentle facial luminance fill
      col *= (0.94 + centerMask * 0.16);
    } else if (uPortraitLighting < 2.5) {
      // Contour Light: sculpted highlight/shadow drop-off
      col *= (0.82 + centerMask * 0.28);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.18);
    } else {
      // Stage Light / Stage Mono: dramatic spotlight isolating subject on deep obsidian backdrop
      float stageMask = 1.0 - smoothstep(0.20, 0.48, distFocus);
      col *= mix(0.04, 1.12, stageMask);
    }
  }

  // 7. Optical Vignette
  if (uVignette > 0.005) {
    float d = distance(vTexCoord, vec2(0.5));
    float vig = smoothstep(0.38, 0.95, d) * (uVignette * 0.52);
    col *= (1.0 - vig);
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Unable to create WebGL2 shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile error: ${info}`);
  }
  return shader;
}

function lightingToFloat(mode?: PortraitLightingMode): number {
  switch (mode) {
    case 'studio':
      return 1;
    case 'contour':
      return 2;
    case 'stage':
      return 3;
    case 'stage_mono':
      return 4;
    default:
      return 0;
  }
}

export interface RenderOptions {
  digitalZoom: number;
  mirror: boolean;
  flipY?: boolean;
  portraitBlur: number;
  portraitLighting?: PortraitLightingMode;
  focusPoint: { x: number; y: number };
  grade: VividGradeParams;
  compareSplit?: number; // 0 = off, 0.5 = 50% split
  uploadTexture?: boolean; // skip texImage2D if same frame!
}

export class WebGLVividRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private texture: WebGLTexture;
  private vao: WebGLVertexArrayObject;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private histCanvas: HTMLCanvasElement;
  private histCtx: CanvasRenderingContext2D | null;
  private hasUploadedOnce = false;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, preserveDrawingBuffer = false) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer,
      powerPreference: 'high-performance',
    });

    if (!gl) {
      throw new Error('WebGL2 is not supported in this browser.');
    }
    this.gl = gl;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
    const prog = gl.createProgram();
    if (!prog) throw new Error('Failed to create WebGL2 program');
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(`Program link error: ${gl.getProgramInfoLog(prog)}`);
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    this.program = prog;

    const vao = gl.createVertexArray();
    if (!vao) throw new Error('Failed to create VAO');
    this.vao = vao;
    gl.bindVertexArray(vao);

    const quad = new Float32Array([
      -1, -1, 0, 0,
       1, -1, 1, 0,
      -1,  1, 0, 1,
       1,  1, 1, 1,
    ]);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);

    const posLoc = gl.getAttribLocation(prog, 'aPosition');
    const uvLoc = gl.getAttribLocation(prog, 'aTexCoord');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(uvLoc);
    gl.vertexAttribPointer(uvLoc, 2, gl.FLOAT, false, 16, 8);

    const tex = gl.createTexture();
    if (!tex) throw new Error('Failed to create texture');
    this.texture = tex;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const uniformNames = [
      'uTexture',
      'uTexSize',
      'uViewportSize',
      'uDigitalZoom',
      'uMirror',
      'uFlipY',
      'uExposureEV',
      'uTone',
      'uWarmth',
      'uIntensity',
      'uBrilliance',
      'uHighlights',
      'uShadows',
      'uContrast',
      'uVibrance',
      'uSharpness',
      'uVignette',
      'uSmartHdr',
      'uMonochrome',
      'uPortraitBlur',
      'uPortraitLighting',
      'uFocusPoint',
      'uCompareSplit',
    ];
    for (const name of uniformNames) {
      this.uniforms[name] = gl.getUniformLocation(prog, name);
    }

    this.histCanvas = document.createElement('canvas');
    this.histCanvas.width = 40;
    this.histCanvas.height = 30;
    this.histCtx = this.histCanvas.getContext('2d', { willReadFrequently: true });
  }

  public renderSource(
    source: HTMLVideoElement | HTMLImageElement | ImageBitmap | HTMLCanvasElement,
    sourceWidth: number,
    sourceHeight: number,
    targetWidth: number,
    targetHeight: number,
    options: RenderOptions
  ): void {
    if (this.disposed || sourceWidth <= 0 || sourceHeight <= 0) return;

    const gl = this.gl;
    if (this.canvas.width !== targetWidth || this.canvas.height !== targetHeight) {
      this.canvas.width = targetWidth;
      this.canvas.height = targetHeight;
    }

    gl.viewport(0, 0, targetWidth, targetHeight);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);

    if (options.uploadTexture !== false || !this.hasUploadedOnce) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      this.hasUploadedOnce = true;
    }

    const g = options.grade;
    const isMono = g.styleId === 'silvertone' || g.styleId === 'noir' || g.vibrance <= -99 ? 1.0 : 0.0;

    gl.uniform1i(this.uniforms.uTexture, 0);
    gl.uniform2f(this.uniforms.uTexSize, sourceWidth, sourceHeight);
    gl.uniform2f(this.uniforms.uViewportSize, targetWidth, targetHeight);
    gl.uniform1f(this.uniforms.uDigitalZoom, Math.max(1.0, options.digitalZoom));
    gl.uniform1f(this.uniforms.uMirror, options.mirror ? 1.0 : 0.0);
    gl.uniform1f(this.uniforms.uFlipY, options.flipY === false ? 0.0 : 1.0);

    gl.uniform1f(this.uniforms.uExposureEV, g.exposureEV);
    gl.uniform1f(this.uniforms.uTone, g.tone / 50.0);
    gl.uniform1f(this.uniforms.uWarmth, g.warmth / 50.0);
    gl.uniform1f(this.uniforms.uIntensity, g.intensity / 100.0);
    gl.uniform1f(this.uniforms.uBrilliance, g.brilliance / 50.0);
    gl.uniform1f(this.uniforms.uHighlights, g.highlights / 50.0);
    gl.uniform1f(this.uniforms.uShadows, g.shadows / 50.0);
    gl.uniform1f(this.uniforms.uContrast, g.contrast / 50.0);
    gl.uniform1f(this.uniforms.uVibrance, g.vibrance / 50.0);
    gl.uniform1f(this.uniforms.uSharpness, g.sharpness / 100.0);
    gl.uniform1f(this.uniforms.uVignette, g.vignette / 100.0);
    gl.uniform1f(this.uniforms.uSmartHdr, g.smartHdr ? 1.0 : 0.0);
    gl.uniform1f(this.uniforms.uMonochrome, isMono);

    gl.uniform1f(this.uniforms.uPortraitBlur, options.portraitBlur);
    gl.uniform1f(this.uniforms.uPortraitLighting, lightingToFloat(options.portraitLighting));
    gl.uniform2f(this.uniforms.uFocusPoint, options.focusPoint.x, 1.0 - options.focusPoint.y);
    gl.uniform1f(this.uniforms.uCompareSplit, options.compareSplit ?? 0.0);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** Draw live luminance + RGB histogram directly onto a canvas element (zero React re-renders!) */
  public drawHistogramToCanvas(targetCanvas: HTMLCanvasElement | null): void {
    if (!targetCanvas || !this.histCtx || this.canvas.width === 0 || this.canvas.height === 0) return;

    this.histCtx.drawImage(this.canvas, 0, 0, this.histCanvas.width, this.histCanvas.height);
    const data = this.histCtx.getImageData(0, 0, this.histCanvas.width, this.histCanvas.height).data;

    const bins = 24;
    const luma = new Float32Array(bins);
    for (let i = 0; i < data.length; i += 4) {
      const lv = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      luma[Math.min(bins - 1, (lv / 256) * bins | 0)]++;
    }

    const total = Math.max(1, data.length / 4);
    const ctx = targetCanvas.getContext('2d');
    if (!ctx) return;

    const w = targetCanvas.width;
    const h = targetCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const barW = w / bins;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
    for (let i = 0; i < bins; i++) {
      const barH = Math.max(2, Math.min(h, (luma[i] / total) * 5.2 * h));
      ctx.fillRect(i * barW + 0.5, h - barH, Math.max(1, barW - 1), barH);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    gl.deleteTexture(this.texture);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.program);
  }
}

// Cached reusable offscreen capture renderer for Zero-Shutter-Lag full-res export
let sharedOffscreenCanvas: HTMLCanvasElement | null = null;
let sharedOffscreenRenderer: WebGLVividRenderer | null = null;

function getSharedCaptureRenderer(): { canvas: HTMLCanvasElement; renderer: WebGLVividRenderer } {
  if (!sharedOffscreenCanvas || !sharedOffscreenRenderer) {
    sharedOffscreenCanvas = document.createElement('canvas');
    sharedOffscreenRenderer = new WebGLVividRenderer(sharedOffscreenCanvas, true);
  }
  return { canvas: sharedOffscreenCanvas, renderer: sharedOffscreenRenderer };
}

export async function renderGradeToBlob(
  source: HTMLVideoElement | HTMLImageElement | ImageBitmap | HTMLCanvasElement,
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number,
  options: RenderOptions,
  mimeType: 'image/jpeg' | 'image/png' = 'image/jpeg',
  quality = 0.95
): Promise<Blob> {
  const { canvas, renderer } = getSharedCaptureRenderer();
  renderer.renderSource(source, sourceWidth, sourceHeight, targetWidth, targetHeight, {
    ...options,
    uploadTexture: true,
    compareSplit: 0,
  });

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode Vivid image'));
      },
      mimeType,
      quality
    );
  });
}
