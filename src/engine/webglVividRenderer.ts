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

// Vivid & Smart HDR+ parameters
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
uniform float uKelvin;       // 2800 .. 8200
uniform float uTint;         // -1.0 .. 1.0
uniform float uHalation;     // 0.0 .. 1.0
uniform float uShadowCool;   // 0.0 .. 1.0
uniform float uHighlightGold;// 0.0 .. 1.0
uniform float uSmartHdr;     // 0.0 or 1.0
uniform float uMonochrome;   // 0.0 .. 1.0

// Portrait Optical Bokeh & Lighting
uniform float uPortraitBlur;     // 0.0 .. 1.0
uniform float uPortraitLighting; // 0=natural, 1=studio, 2=contour, 3=stage, 4=stage_mono
uniform vec2 uFocusPoint;        // 0..1 in output space

// Live Split Compare & Pro Manual HUD Overlays
uniform float uCompareSplit;
uniform float uFocusPeaking;
uniform float uZebras;
uniform float uTime;

float getLuma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec3 rgbToYCbCr(vec3 c) {
  float y  = dot(c, vec3(0.299, 0.587, 0.114));
  float cb = (c.b - y) * 0.564 + 0.5;
  float cr = (c.r - y) * 0.713 + 0.5;
  return vec3(y, cb, cr);
}

vec3 yCbCrToRgb(vec3 ycc) {
  float y = ycc.x;
  float cb = ycc.y - 0.5;
  float cr = ycc.z - 0.5;
  return vec3(
    y + 1.403 * cr,
    y - 0.344 * cb - 0.714 * cr,
    y + 1.773 * cb
  );
}

vec2 mapSourceUV(vec2 outUV) {
  vec2 uv = outUV;
  if (uFlipY > 0.5) uv.y = 1.0 - uv.y;
  if (uMirror > 0.5) uv.x = 1.0 - uv.x;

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

  vec2 texel = (1.0 / max(uTexSize, vec2(1.0))) * (coc * 13.5);
  vec3 acc = vec3(0.0);
  float totalWeight = 0.0;

  const float GOLDEN_ANGLE = 2.39996323;
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float r = sqrt((fi + 0.5) / 8.0);
    float theta = fi * GOLDEN_ANGLE;
    vec2 offset = vec2(cos(theta), sin(theta)) * r * texel;
    vec3 s = texture(uTexture, clamp(uv + offset, vec2(0.001), vec2(0.999))).rgb;
    float w = 1.0 + pow(getLuma(s), 3.0) * 0.75;
    acc += s * w;
    totalWeight += w;
  }

  return acc / max(0.001, totalWeight);
}

// Deep Fusion 9-Tap Edge-Preserving Bilateral Denoiser + Clarity + Pro-Mist Halation
vec3 applyDeepFusionDetail(
  vec3 center,
  vec2 uv,
  float strength,
  float halation,
  out float edgeEnergy
) {
  vec2 px = 1.0 / max(uTexSize, vec2(1.0));
  vec2 dpx = px * 2.4;

  vec3 n  = texture(uTexture, clamp(uv + vec2(0.0, -px.y), vec2(0.001), vec2(0.999))).rgb;
  vec3 s  = texture(uTexture, clamp(uv + vec2(0.0,  px.y), vec2(0.001), vec2(0.999))).rgb;
  vec3 e  = texture(uTexture, clamp(uv + vec2( px.x, 0.0), vec2(0.001), vec2(0.999))).rgb;
  vec3 w  = texture(uTexture, clamp(uv + vec2(-px.x, 0.0), vec2(0.001), vec2(0.999))).rgb;
  vec3 c1 = texture(uTexture, clamp(uv + vec2(-px.x, -px.y), vec2(0.001), vec2(0.999))).rgb;
  vec3 c2 = texture(uTexture, clamp(uv + vec2( px.x, -px.y), vec2(0.001), vec2(0.999))).rgb;
  vec3 c3 = texture(uTexture, clamp(uv + vec2(-px.x,  px.y), vec2(0.001), vec2(0.999))).rgb;
  vec3 c4 = texture(uTexture, clamp(uv + vec2( px.x,  px.y), vec2(0.001), vec2(0.999))).rgb;

  vec3 nw = texture(uTexture, clamp(uv + vec2(-dpx.x, -dpx.y), vec2(0.001), vec2(0.999))).rgb;
  vec3 ne = texture(uTexture, clamp(uv + vec2( dpx.x, -dpx.y), vec2(0.001), vec2(0.999))).rgb;
  vec3 sw = texture(uTexture, clamp(uv + vec2(-dpx.x,  dpx.y), vec2(0.001), vec2(0.999))).rgb;
  vec3 se = texture(uTexture, clamp(uv + vec2( dpx.x,  dpx.y), vec2(0.001), vec2(0.999))).rgb;

  vec3 medBlur = (nw + ne + sw + se) * 0.25;

  // Edge magnitude for Focus Peaking HUD
  edgeEnergy = abs(getLuma(e) - getLuma(w)) + abs(getLuma(s) - getLuma(n));

  // Skin-tone detection for extra silky low-light skin cleanup
  float centerLuma = getLuma(center);
  float maxC = max(center.r, max(center.g, center.b));
  float minC = min(center.r, min(center.g, center.b));
  float sat = maxC - minC;
  float h = 0.0;
  if (sat > 0.0001) {
    if (maxC == center.r) h = mod((center.g - center.b) / sat, 6.0);
    else if (maxC == center.g) h = (center.b - center.r) / sat + 2.0;
    else h = (center.r - center.g) / sat + 4.0;
    h *= 60.0;
    if (h < 0.0) h += 360.0;
  }
  float skinH = smoothstep(6.0, 16.0, h) * (1.0 - smoothstep(38.0, 48.0, h));
  float skinS = smoothstep(0.03, 0.11, sat) * (1.0 - smoothstep(0.45, 0.68, sat));
  float skinL = smoothstep(0.12, 0.34, centerLuma) * (1.0 - smoothstep(0.84, 0.96, centerLuma));
  float skinProtect = skinH * skinS * skinL;

  // True 9-tap Edge-Preserving Bilateral Filter (eliminates wall/shadow/skin grain while keeping edges crisp)
  float sigma = mix(0.072, 0.042, smoothstep(0.10, 0.55, centerLuma)) + skinProtect * 0.035;
  float inv2Sig2 = 1.0 / (2.0 * sigma * sigma);

  vec3 biAcc = center;
  float biW = 1.0;

  vec3 taps[8];
  taps[0] = n; taps[1] = s; taps[2] = e; taps[3] = w;
  taps[4] = c1; taps[5] = c2; taps[6] = c3; taps[7] = c4;
  float spatialW[8];
  spatialW[0] = 0.85; spatialW[1] = 0.85; spatialW[2] = 0.85; spatialW[3] = 0.85;
  spatialW[4] = 0.55; spatialW[5] = 0.55; spatialW[6] = 0.55; spatialW[7] = 0.55;

  for (int i = 0; i < 8; i++) {
    float dl = getLuma(taps[i]) - centerLuma;
    float rw = exp(-(dl * dl) * inv2Sig2) * spatialW[i];
    biAcc += taps[i] * rw;
    biW += rw;
  }
  vec3 bilateralRgb = biAcc / max(0.001, biW);

  // Clean chrominance noise in YCbCr (removes colored blotches on indoor walls & shadows)
  vec3 biYcc  = rgbToYCbCr(bilateralRgb);
  vec3 medYcc = rgbToYCbCr(medBlur);
  float chromaClean = mix(0.35, 0.72, 1.0 - smoothstep(0.08, 0.48, biYcc.x));
  vec3 cleanRgb = clamp(yCbCrToRgb(vec3(biYcc.x, mix(biYcc.yz, medYcc.yz, chromaClean))), 0.0, 1.0);

  // Deep Fusion Medium-Scale Clarity computed ONLY on denoised signal (never sharpens sensor grain!)
  float cleanLuma = getLuma(cleanRgb);
  float medDiff = cleanLuma - medYcc.x;
  float clarityGate = smoothstep(0.008, 0.036, abs(medDiff));
  float microEdge = cleanLuma - getLuma((n + s + e + w) * 0.25);
  float edgeCrisp = clamp(microEdge * smoothstep(0.018, 0.055, abs(microEdge)), -0.08, 0.08);
  float clarity = clamp(medDiff * clarityGate, -0.10, 0.10);

  float detailGain = (edgeCrisp * 0.65 + clarity * 0.72) * (strength * 1.15) * (1.0 - skinProtect * 0.55);
  detailGain *= (1.0 - smoothstep(0.84, 0.99, cleanLuma));

  vec3 outCol = clamp(cleanRgb + vec3(detailGain), 0.0, 1.0);

  // Pro-Mist / Cinema Halation Specular Glow
  if (halation > 0.01) {
    float hiGlow = smoothstep(0.72, 0.98, getLuma(medBlur));
    vec3 warmBloom = medBlur * vec3(1.08, 1.00, 0.88);
    outCol = clamp(outCol + warmBloom * hiGlow * (halation * 0.22), 0.0, 1.0);
  }

  return outCol;
}

vec3 smartHdr4Shoulder(vec3 c) {
  vec3 t = max(c - 0.62, 0.0);
  vec3 compressed = 0.62 + t / (1.0 + t * 1.35);
  return mix(c, compressed, smoothstep(0.58, 0.72, c));
}

float getHueDeg(vec3 c) {
  float maxC = max(c.r, max(c.g, c.b));
  float minC = min(c.r, min(c.g, c.b));
  float d = maxC - minC;
  if (d < 0.0001) return 0.0;
  float h = 0.0;
  if (maxC == c.r) {
    h = mod((c.g - c.b) / d, 6.0);
  } else if (maxC == c.g) {
    h = (c.b - c.r) / d + 2.0;
  } else {
    h = (c.r - c.g) / d + 4.0;
  }
  h *= 60.0;
  if (h < 0.0) h += 360.0;
  return h;
}

vec3 apply13ProMaxVividColor(
  vec3 col,
  float vibrance,
  float warmth,
  float kelvin,
  float tint,
  float intensity,
  float mono
) {
  float luma = getLuma(col);

  if (mono > 0.001) {
    float bw = dot(col, vec3(0.28, 0.58, 0.14));
    vec3 bwCol = vec3(bw) * vec3(1.0 + warmth * 0.04, 1.0, 1.0 - warmth * 0.04);
    col = mix(col, bwCol, mono);
    if (mono > 0.99) return col;
  }

  // Kelvin White Balance (normalized around 5500K) + Photographic Style Warmth + Tint
  float kelvinDelta = (kelvin - 5500.0) / 2700.0; // approx -1.0 .. +1.0
  float midWeight = smoothstep(0.05, 0.30, luma) * (1.0 - smoothstep(0.82, 0.99, luma));
  float w = (warmth * intensity + kelvinDelta * 0.75) * (0.45 + 0.55 * midWeight);

  col.r *= (1.0 + w * 0.13);
  col.g *= (1.0 + w * 0.025 - tint * 0.08);
  col.b *= (1.0 - w * 0.14 + tint * 0.03);

  float maxC = max(col.r, max(col.g, col.b));
  float minC = min(col.r, min(col.g, col.b));
  float sat = maxC - minC;
  float hue = getHueDeg(col);

  // Skin Tone Protection Mask
  float skinHue = smoothstep(8.0, 16.0, hue) * (1.0 - smoothstep(38.0, 48.0, hue));
  float skinSat = smoothstep(0.04, 0.12, sat) * (1.0 - smoothstep(0.45, 0.68, sat));
  float skinLuma = smoothstep(0.14, 0.38, luma) * (1.0 - smoothstep(0.80, 0.96, luma));
  float skinMask = skinHue * skinSat * skinLuma;

  // Hue-Selective P3 Vivid Targets
  float skyMask = smoothstep(180.0, 200.0, hue) * (1.0 - smoothstep(240.0, 260.0, hue));
  float greenMask = smoothstep(70.0, 92.0, hue) * (1.0 - smoothstep(145.0, 168.0, hue));
  float redMask = max(smoothstep(335.0, 355.0, hue), 1.0 - smoothstep(5.0, 18.0, hue)) * (1.0 - skinMask);

  float hiDesat = 1.0 - smoothstep(0.76, 0.98, luma) * 0.6;
  float selectiveBoost = 1.0 + skyMask * 0.34 + greenMask * 0.28 + redMask * 0.28;
  float vibAmount = vibrance * intensity * selectiveBoost * (1.0 - sat * 0.36) * (1.0 - skinMask * 0.62) * hiDesat;

  vec3 saturated = mix(vec3(luma), col, 1.0 + vibAmount);

  if (vibrance > 0.0 && intensity > 0.01) {
    float p3Amt = clamp(vibrance * intensity * 0.95, 0.0, 1.0);
    saturated.g += greenMask * 0.026 * p3Amt;
    saturated.b += skyMask * 0.030 * p3Amt;
    saturated.r += redMask * 0.024 * p3Amt;
  }

  // Clean luminous iPhone skin finish (slightly brighter & clearer on face without haze)
  saturated *= 1.0 + skinMask * 0.045 * max(0.0, intensity) * (1.0 - mono);

  return saturated;
}

void main() {
  vec2 uv = mapSourceUV(vTexCoord);
  float distFocus = 0.0;
  vec3 raw = sampleBokeh(uv, uPortraitBlur, vTexCoord, distFocus);

  if (uCompareSplit > 0.01 && vTexCoord.x < uCompareSplit) {
    if (abs(vTexCoord.x - uCompareSplit) < 0.003) {
      fragColor = vec4(1.0, 0.84, 0.04, 1.0);
    } else {
      fragColor = vec4(texture(uTexture, uv).rgb, 1.0);
    }
    return;
  }

  float edgeEnergy = 0.0;
  vec3 base = raw;
  if ((uSharpness > 0.01 || uFocusPeaking > 0.5 || uHalation > 0.01) && uPortraitBlur < 0.25) {
    base = applyDeepFusionDetail(raw, uv, uSharpness, uHalation, edgeEnergy);
  }

  vec3 col = max(base, vec3(0.0));

  // 1. Exposure Compensation (EV)
  col *= pow(2.0, uExposureEV);

  // 2. Apple Black-Point Anchor & Dehaze Toe (strips milky webcam haze so blacks stay rich)
  float luma0 = getLuma(col);
  float dehazeAmt = mix(0.012, 0.052, clamp((uContrast + 0.2) * 0.7, 0.0, 1.0)) * uIntensity;
  if (dehazeAmt > 0.001) {
    // Only compress hazy shadow floor without crushing deep dark detail abruptly
    float toeMask = 1.0 - smoothstep(0.04, 0.42, luma0);
    vec3 anchored = max(col - vec3(dehazeAmt * toeMask), vec3(0.0)) / max(0.85, 1.0 - dehazeAmt * 0.65);
    col = mix(col, anchored, 0.85);
  }

  // 3. Smart HDR+ Highlight Roll-Off & Non-Milky Shadow/Brilliance Shaping
  float luma = getLuma(col);
  if (uSmartHdr > 0.5) {
    col = smartHdr4Shoulder(col);
  }

  float hiMask = smoothstep(0.45, 0.95, luma);
  col *= (1.0 + uHighlights * uIntensity * 0.24 * hiMask);

  // Lift ONLY mid-shadows (0.09..0.46) multiplicatively so true blacks (<0.07) stay ink-deep!
  float shMask = (1.0 - smoothstep(0.14, 0.48, luma)) * smoothstep(0.055, 0.16, luma);
  col *= (1.0 + uShadows * uIntensity * 0.46 * shMask);

  // Multiplicative Brilliance boosts luminous midtones/whites without gray haze
  float midMask = clamp(1.0 - abs(luma - 0.50) * 1.45, 0.0, 1.0) * smoothstep(0.08, 0.22, luma);
  col *= (1.0 + uBrilliance * uIntensity * 0.28 * midMask);

  // 4. Tone Axis with Deep-Black Protection
  float toneGamma = pow(2.0, -uTone * uIntensity * 0.30);
  vec3 toned = pow(max(col, vec3(0.0)), vec3(toneGamma));
  float blackProtect = smoothstep(0.05, 0.24, luma);
  col = mix(col, toned, blackProtect);

  // 5. True Filmic Apple S-Curve Contrast (clamp first so >1.0 highlights never invert)
  col = clamp(col, 0.0, 1.0);
  float cAmt = clamp(uContrast * uIntensity * 0.62, -0.45, 0.95);
  vec3 sCurve = col * col * (3.0 - 2.0 * col);
  // Extra shadow anchor in dark quadrant to match iPhone glass contrast
  vec3 richCurve = mix(sCurve, pow(col, vec3(1.16)) * (1.12 - 0.12 * col), 0.35);
  col = mix(col, richCurve, cAmt);

  // 5. P3 Vivid + Kelvin White Balance + Tint
  float monoFlag = uMonochrome;
  if (uPortraitLighting > 3.5) monoFlag = 1.0;
  col = apply13ProMaxVividColor(col, uVibrance, uWarmth, uKelvin, uTint, uIntensity, monoFlag);

  // 5b. 13 Pro Night Split-Tone: Cobalt Blue Night Shadows + Golden Amber Rim Highlights
  if ((uShadowCool > 0.005 || uHighlightGold > 0.005) && monoFlag < 0.5) {
    float postLuma = getLuma(col);
    float postMax = max(col.r, max(col.g, col.b));
    float postMin = min(col.r, min(col.g, col.b));
    float postSat = postMax - postMin;
    float postHue = getHueDeg(col);
    float sProtect = smoothstep(8.0, 16.0, postHue) * (1.0 - smoothstep(38.0, 48.0, postHue))
                   * smoothstep(0.04, 0.12, postSat) * (1.0 - smoothstep(0.45, 0.68, postSat))
                   * smoothstep(0.14, 0.36, postLuma);

    if (uShadowCool > 0.005) {
      float coolSh = (1.0 - smoothstep(0.04, 0.46, postLuma)) * smoothstep(0.015, 0.09, postLuma) * (1.0 - sProtect * 0.88);
      col.r -= coolSh * uShadowCool * 0.042;
      col.g += coolSh * uShadowCool * 0.022;
      col.b += coolSh * uShadowCool * 0.092;
    }

    if (uHighlightGold > 0.005) {
      float warmHue = smoothstep(26.0, 40.0, postHue) * (1.0 - smoothstep(68.0, 88.0, postHue));
      float goldMask = smoothstep(0.42, 0.88, postLuma) * (0.45 + 0.55 * warmHue) * (1.0 - sProtect * 0.65);
      col.r += goldMask * uHighlightGold * 0.088;
      col.g += goldMask * uHighlightGold * 0.062;
      col.b -= goldMask * uHighlightGold * 0.055;
      // Extra vibrant punch for golden-yellow foliage / streetlights
      float yellowBoost = warmHue * smoothstep(0.14, 0.45, postSat) * (1.0 - sProtect * 0.8);
      col = mix(vec3(postLuma), col, 1.0 + yellowBoost * uHighlightGold * 0.28);
    }
  }

  // 6. Portrait Lighting Modes
  if (uPortraitLighting > 0.5) {
    float centerMask = 1.0 - smoothstep(0.18, 0.55, distFocus);
    if (uPortraitLighting < 1.5) {
      col *= (0.94 + centerMask * 0.16);
    } else if (uPortraitLighting < 2.5) {
      col *= (0.82 + centerMask * 0.28);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.18);
    } else {
      float stageMask = 1.0 - smoothstep(0.20, 0.48, distFocus);
      col *= mix(0.04, 1.12, stageMask);
    }
  }

  // 7. Optical Vignette
  if (uVignette > 0.005) {
    float d = distance(vTexCoord, vec2(0.5));
    float vig = smoothstep(0.40, 0.96, d) * (uVignette * 0.48);
    col *= (1.0 - vig);
  }

  col = clamp(col, 0.0, 1.0);

  // 8. Pro Manual HUD: Focus Peaking (cyan edge highlight)
  if (uFocusPeaking > 0.5 && edgeEnergy > 0.19) {
    float peakMix = smoothstep(0.19, 0.42, edgeEnergy) * 0.82;
    col = mix(col, vec3(0.13, 0.83, 0.93), peakMix);
  }

  // 9. Pro Manual HUD: Highlight Clipping Zebras (>97.5% luminance)
  if (uZebras > 0.5 && getLuma(col) > 0.975) {
    float stripe = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y - uTime * 30.0) * 0.09));
    col = mix(col, vec3(1.0, 0.23, 0.19), stripe * 0.72);
  }

  fragColor = vec4(col, 1.0);
}
`;

// Multi-Frame Computational HDR+ Ghost-Rejected Temporal Merge Shader (up to 6 frames)
const HDR_MERGE_FRAGMENT_SRC = `#version 300 es
precision highp float;

in vec2 vTexCoord;
out vec4 fragColor;

uniform sampler2D uFrame0;
uniform sampler2D uFrame1;
uniform sampler2D uFrame2;
uniform sampler2D uFrame3;
uniform sampler2D uFrame4;
uniform sampler2D uFrame5;
uniform int uFrameCount;

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
  vec2 uv = vec2(vTexCoord.x, 1.0 - vTexCoord.y);
  vec3 c0 = texture(uFrame0, uv).rgb;
  vec3 c1 = texture(uFrame1, uv).rgb;
  vec3 c2 = texture(uFrame2, uv).rgb;
  vec3 c3 = texture(uFrame3, uv).rgb;

  float l0 = luma(c0);

  // Ghost rejection: suppress moving pixels whose luma differs > 0.075 from anchor frame 0
  float w1 = 1.0 - smoothstep(0.018, 0.075, abs(luma(c1) - l0));
  float w2 = 1.0 - smoothstep(0.018, 0.075, abs(luma(c2) - l0));
  float w3 = 1.0 - smoothstep(0.018, 0.075, abs(luma(c3) - l0));

  vec3 sum = c0 + c1 * w1 + c2 * w2 + c3 * w3;
  float wSum = 1.0 + w1 + w2 + w3;

  if (uFrameCount >= 5) {
    vec3 c4 = texture(uFrame4, uv).rgb;
    float w4 = 1.0 - smoothstep(0.018, 0.075, abs(luma(c4) - l0));
    sum += c4 * w4;
    wSum += w4;
  }
  if (uFrameCount >= 6) {
    vec3 c5 = texture(uFrame5, uv).rgb;
    float w5 = 1.0 - smoothstep(0.018, 0.075, abs(luma(c5) - l0));
    sum += c5 * w5;
    wSum += w5;
  }

  vec3 merged = sum / wSum;
  fragColor = vec4(clamp(merged, 0.0, 1.0), 1.0);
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
  compareSplit?: number;
  focusPeaking?: boolean;
  zebras?: boolean;
  timeSec?: number;
  uploadTexture?: boolean;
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
      'uKelvin',
      'uTint',
      'uHalation',
      'uShadowCool',
      'uHighlightGold',
      'uSmartHdr',
      'uMonochrome',
      'uPortraitBlur',
      'uPortraitLighting',
      'uFocusPoint',
      'uCompareSplit',
      'uFocusPeaking',
      'uZebras',
      'uTime',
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
    gl.uniform1f(this.uniforms.uKelvin, g.kelvin ?? 5500);
    gl.uniform1f(this.uniforms.uTint, (g.tint ?? 0) / 50.0);
    gl.uniform1f(this.uniforms.uHalation, (g.halation ?? 0) / 100.0);
    gl.uniform1f(this.uniforms.uShadowCool, (g.shadowCool ?? 0) / 100.0);
    gl.uniform1f(this.uniforms.uHighlightGold, (g.highlightGold ?? 0) / 100.0);
    gl.uniform1f(this.uniforms.uSmartHdr, g.smartHdr ? 1.0 : 0.0);
    gl.uniform1f(this.uniforms.uMonochrome, isMono);

    gl.uniform1f(this.uniforms.uPortraitBlur, options.portraitBlur);
    gl.uniform1f(this.uniforms.uPortraitLighting, lightingToFloat(options.portraitLighting));
    gl.uniform2f(this.uniforms.uFocusPoint, options.focusPoint.x, 1.0 - options.focusPoint.y);
    gl.uniform1f(this.uniforms.uCompareSplit, options.compareSplit ?? 0.0);
    gl.uniform1f(this.uniforms.uFocusPeaking, options.focusPeaking ? 1.0 : 0.0);
    gl.uniform1f(this.uniforms.uZebras, options.zebras ? 1.0 : 0.0);
    gl.uniform1f(this.uniforms.uTime, options.timeSec ?? 0.0);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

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
  quality = 0.96
): Promise<Blob> {
  const { canvas, renderer } = getSharedCaptureRenderer();
  renderer.renderSource(source, sourceWidth, sourceHeight, targetWidth, targetHeight, {
    ...options,
    uploadTexture: true,
    compareSplit: 0,
    focusPeaking: false,
    zebras: false,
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

/**
 * Real Computational HDR+ 4-Frame Ghost-Rejected Merge on WebGL2 GPU
 * Slashes sensor noise by ~50% while rejecting motion blur on moving subjects.
 */
export function mergeFramesHDRPlus(frames: ImageBitmap[]): HTMLCanvasElement {
  const anchor = frames[0];
  const mergeCanvas = document.createElement('canvas');
  mergeCanvas.width = anchor.width;
  mergeCanvas.height = anchor.height;

  const gl = mergeCanvas.getContext('webgl2', {
    alpha: false,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  if (!gl) {
    const ctx = mergeCanvas.getContext('2d');
    ctx?.drawImage(anchor, 0, 0);
    return mergeCanvas;
  }

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, HDR_MERGE_FRAGMENT_SRC);
  const prog = gl.createProgram()!;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  const vao = gl.createVertexArray()!;
  gl.bindVertexArray(vao);
  const quad = new Float32Array([-1, -1, 0, 0, 1, -1, 1, 0, -1, 1, 0, 1, 1, 1, 1, 1]);
  const vbo = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
  const posLoc = gl.getAttribLocation(prog, 'aPosition');
  const uvLoc = gl.getAttribLocation(prog, 'aTexCoord');
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(uvLoc);
  gl.vertexAttribPointer(uvLoc, 2, gl.FLOAT, false, 16, 8);

  const textures: WebGLTexture[] = [];
  gl.useProgram(prog);
  const frameCount = Math.min(6, Math.max(1, frames.length));
  gl.uniform1i(gl.getUniformLocation(prog, 'uFrameCount'), frameCount);

  for (let i = 0; i < 6; i++) {
    const bmp = frames[Math.min(i, frames.length - 1)];
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
    gl.uniform1i(gl.getUniformLocation(prog, `uFrame${i}`), i);
    textures.push(tex);
  }

  gl.viewport(0, 0, mergeCanvas.width, mergeCanvas.height);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  textures.forEach((t) => gl.deleteTexture(t));
  gl.deleteBuffer(vbo);
  gl.deleteVertexArray(vao);
  gl.deleteProgram(prog);

  return mergeCanvas;
}
