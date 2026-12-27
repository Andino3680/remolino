// Renderizador WebGL1 de cono de helado mediante mallas 3D (sin raymarching).

const MAX_BOLAS = 3;
const COLOR_DEFECTO = [0.72, 0.06, 0.36];
const TWO_PI = Math.PI * 2;

// Dimensiones del barquillo y las bolas (compatibles con la version original).
const CONO_TIP_Y = -1.78;
const CONO_RIM_Y = -0.10;
const CONO_H = 1.68;
const CONO_R_TIP = 0.068;
const CONO_R_RIM = 0.62;
const CONO_RIM_CENTER_R = 0.585;
const CONO_RIM_TUBE_R = 0.082;

const BOLAS_SPEC = [
  { center: [0.0, 0.15, 0.0], R: 0.64, sy: 0.90, seed: 1.1 },
  { center: [-0.042, 0.80, 0.024], R: 0.58, sy: 0.90, seed: 3.7 },
  { center: [0.036, 1.38, -0.020], R: 0.52, sy: 0.91, seed: 6.4 },
];

// Camara fija para que 3 bolas ocupen ~94% del alto en canvas 3:4 sin recortarse al girar.
const CAM_ELEV = 0.11;
const CAM_DIST = 5.20;
const CAM_TARGET_Y = 0.08;
const CAM_FOCAL = 2.62;

// ---------- Utilidades matematicas y ruido 3D (CPU, ejecutado una vez) ----------

function clamp(x, a, b) {
  return x < a ? a : x > b ? b : x;
}

function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function fract(x) {
  return x - Math.floor(x);
}

function hash31(px, py, pz) {
  let x = fract(px * 0.1031);
  let y = fract(py * 0.1031);
  let z = fract(pz * 0.1031);
  const d = x * (z + 31.32) + y * (y + 31.32) + z * (x + 31.32);
  x += d;
  y += d;
  z += d;
  return fract((x + y) * z);
}

function noise3(px, py, pz) {
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const iz = Math.floor(pz);
  let fx = px - ix;
  let fy = py - iy;
  let fz = pz - iz;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  fz = fz * fz * (3 - 2 * fz);

  const n000 = hash31(ix, iy, iz);
  const n100 = hash31(ix + 1, iy, iz);
  const n010 = hash31(ix, iy + 1, iz);
  const n110 = hash31(ix + 1, iy + 1, iz);
  const n001 = hash31(ix, iy, iz + 1);
  const n101 = hash31(ix + 1, iy, iz + 1);
  const n011 = hash31(ix, iy + 1, iz + 1);
  const n111 = hash31(ix + 1, iy + 1, iz + 1);

  const nx00 = n000 + (n100 - n000) * fx;
  const nx10 = n010 + (n110 - n010) * fx;
  const nx01 = n001 + (n101 - n001) * fx;
  const nx11 = n011 + (n111 - n011) * fx;

  const nxy0 = nx00 + (nx10 - nx00) * fy;
  const nxy1 = nx01 + (nx11 - nx01) * fy;
  return nxy0 + (nxy1 - nxy0) * fz;
}

function fbm2(px, py, pz) {
  const a = 0.62 * noise3(px, py, pz);
  const qx = (px * 0.80 - pz * 0.60) * 2.13 + 7.1;
  const qy = (py * 1.05 + 0.37) * 2.13 + 7.1;
  const qz = (px * 0.60 + pz * 0.80) * 2.13 + 7.1;
  return a + 0.38 * noise3(qx, qy, qz);
}

// Patron de waffle en rombos usando log(r) para evitar estiramiento en la punta.
function evalWaffle(ang, s) {
  const u = 12.0 * (ang / TWO_PI + 0.5);
  const rEff = 0.19 + 0.43 * s;
  const v = 8.4 * Math.log(rEff / 0.19);
  const fx = fract(u + v) - 0.5;
  const fy = fract(u - v) - 0.5;
  const qx = Math.abs(fx) - 0.285;
  const qy = Math.abs(fy) - 0.285;
  const dBox =
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
    Math.min(Math.max(qx, qy), 0) -
    0.075;
  return {
    ridge: smoothstep(-0.065, 0.075, dBox),
    pocket: smoothstep(0.06, -0.14, dBox),
  };
}

// Calcula normales suaves sobre una grilla periodica en U (columnas = segsU + 1).
function calcularNormalesGrilla(pos, segsU, segsV, signo, tienePoloSup = true) {
  const cols = segsU + 1;
  const rows = segsV + 1;
  const norms = new Float32Array(pos.length);

  for (let iv = 0; iv < rows; iv++) {
    const ivPrev = iv > 0 ? iv - 1 : 0;
    const ivNext = iv < segsV ? iv + 1 : segsV;
    const isBottomPole = iv === 0;
    const isTopPole = tienePoloSup && iv === segsV;

    for (let iu = 0; iu < cols; iu++) {
      const iuWrapped = iu === segsU ? 0 : iu;
      const iuPrev = iuWrapped > 0 ? iuWrapped - 1 : segsU - 1;
      const iuNext = iuWrapped < segsU - 1 ? iuWrapped + 1 : 0;

      const iL = (iv * cols + iuPrev) * 3;
      const iR = (iv * cols + iuNext) * 3;
      const iD = (ivPrev * cols + iuWrapped) * 3;
      const iU = (ivNext * cols + iuWrapped) * 3;

      const tux = pos[iR] - pos[iL];
      const tuy = pos[iR + 1] - pos[iL + 1];
      const tuz = pos[iR + 2] - pos[iL + 2];

      const tvx = pos[iU] - pos[iD];
      const tvy = pos[iU + 1] - pos[iD + 1];
      const tvz = pos[iU + 2] - pos[iD + 2];

      let nx = (tuy * tvz - tuz * tvy) * signo;
      let ny = (tuz * tvx - tux * tvz) * signo;
      let nz = (tux * tvy - tuy * tvx) * signo;
      let len = Math.hypot(nx, ny, nz);

      if (len < 1e-7 || isBottomPole || isTopPole) {
        // En los polos se usa el promedio vertical estable.
        const idx = (iv * cols + iu) * 3;
        if (isBottomPole) {
          nx = 0;
          ny = -signo;
          nz = 0;
        } else if (isTopPole) {
          nx = 0;
          ny = signo;
          nz = 0;
        } else {
          nx = pos[idx];
          ny = pos[idx + 1];
          nz = pos[idx + 2];
        }
        len = Math.hypot(nx, ny, nz) || 1;
      }

      const out = (iv * cols + iu) * 3;
      norms[out] = nx / len;
      norms[out + 1] = ny / len;
      norms[out + 2] = nz / len;
    }
  }
  return norms;
}

// ---------- Generacion de geometria de una bola de sorbete ----------

function crearGeometriaBola(spec) {
  const { R, sy, seed } = spec;
  const segsU = 140;
  const segsV = 100;
  const cols = segsU + 1;
  const rows = segsV + 1;
  const numVerts = cols * rows;

  const pos = new Float32Array(numVerts * 3);
  const indices = new Uint16Array(segsU * segsV * 6);

  const ySkirtBase = -R * 0.29;
  const rEllip = (y) => {
    const t = clamp(y / (R * sy), -1, 1);
    return R * Math.sqrt(Math.max(0, 1 - t * t));
  };
  const rBaseAtSkirt = rEllip(ySkirtBase);

  for (let iv = 0; iv < rows; iv++) {
    // Muestreo mas fino cerca de la falda para capturar el borde ondulado.
    const tLin = iv / segsV;
    const phi = tLin * Math.PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);
    const poleFade = smoothstep(0.0, 0.20, sinP);

    for (let iu = 0; iu < cols; iu++) {
      const iuW = iu === segsU ? 0 : iu;
      const ang = (iuW / segsU) * TWO_PI;
      const sa = Math.sin(ang);
      const ca = Math.cos(ang);

      // Posicion base en el elipsoide.
      let x = R * sinP * sa;
      let y = R * sy * cosP;
      let z = R * sinP * ca;

      // Falda irregular en la base de la bola (mismas frecuencias que el SDF original).
      const wave =
        Math.sin(ang * 5.0 + seed * 1.7) * 0.42 +
        Math.sin(ang * 9.0 - seed * 2.3 + y * 5.0) * 0.30 +
        Math.sin(ang * 14.0 + seed * 0.9) * 0.18;
      const nSkirt = noise3(ca * 2.6 + seed, y * 3.8, sa * 2.6 - seed);
      const ruffle = clamp(0.5 + 0.5 * wave + (nSkirt - 0.5) * 0.65, 0.0, 1.15);

      const ySkirt = ySkirtBase + 0.038 * wave;
      const skirtR = R * 0.84 + 0.055 * ruffle;
      const tubeR = 0.044 + 0.028 * ruffle;
      const dySkirt = (y - ySkirt) * 1.38;
      const halfBand = tubeR * 1.55 + 0.042;
      const bandT = dySkirt / halfBand;
      const skirtBell = Math.exp(-bandT * bandT * 1.75) * poleFade;

      // Empuje lateral del labio + ligera caida ondulada + suave recorte debajo.
      const rTarget = Math.max(rBaseAtSkirt, skirtR + tubeR * 0.96);
      const extraR = Math.max(0.0, rTarget - rBaseAtSkirt) + 0.018 * ruffle;
      const rAdd = extraR * skirtBell;
      const lipDrop = -0.028 * (0.45 + 0.55 * ruffle) * smoothstep(-0.2, -1.1, bandT) * skirtBell;

      // Ligera hendidura encima del labio para que la falda se lea voluptuosa.
      const crease = -0.016 * Math.exp(-Math.pow((dySkirt - halfBand * 0.68) / 0.068, 2)) * poleFade;

      const rCur = Math.hypot(x, z);
      if (rCur > 1e-6) {
        const rNew = rCur + rAdd + crease;
        const scaleR = rNew / rCur;
        x *= scaleR;
        z *= scaleR;
      }
      y += lipDrop;

      // Suave recogida bajo la falda para asentar limpio sobre el barquillo / bola inferior.
      const underMask = smoothstep(ySkirt - 0.015, ySkirt - 0.14, y);
      const tuck = 1.0 - 0.08 * underMask;
      x *= tuck;
      z *= tuck;

      // Ruido organico de bultos (2 octavas 3D sin costuras) + estrias de cuchara.
      const npX = x * 3.4 + seed * 2.1;
      const npY = y * 3.4 + seed * 1.3;
      const npZ = z * 3.4 - seed * 1.7;
      const lumps = fbm2(npX, npY, npZ) - 0.5;
      const drag1 = Math.sin(ang * 3.0 + y * 9.5 + lumps * 3.2 + seed) * 0.0085;
      const drag2 = Math.sin(ang * 5.0 - y * 15.0 + lumps * 2.1 - seed * 0.8) * 0.0032;
      const rough = lumps * 0.056 + (drag1 + drag2) * poleFade;

      // Desplazamiento a lo largo de la normal del elipsoide.
      let nx = x / (R * R);
      let ny = y / (R * R * sy * sy);
      let nz = z / (R * R);
      const nLen = Math.hypot(nx, ny, nz) || 1;
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;

      const idx = (iv * cols + iu) * 3;
      pos[idx] = x + nx * rough;
      pos[idx + 1] = y + ny * rough;
      pos[idx + 2] = z + nz * rough;
    }
  }

  let k = 0;
  for (let iv = 0; iv < segsV; iv++) {
    for (let iu = 0; iu < segsU; iu++) {
      const a = iv * cols + iu;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices[k++] = a;
      indices[k++] = c;
      indices[k++] = d;
      indices[k++] = a;
      indices[k++] = d;
      indices[k++] = b;
    }
  }

  // Normales CCW mirando hacia afuera: tV x tU = -(tU x tV) -> signo -1.
  const norms = calcularNormalesGrilla(pos, segsU, segsV, -1);

  return { pos, norms, indices };
}

// ---------- Generacion de geometria del barquillo ----------

function crearGeometriaCono() {
  const segsU = 192; // 16 segmentos por cada uno de los 12 rombos horizontales.
  const nTip = 10;
  const nBody = 136;
  const nRim = 24;
  const nInner = 10;
  const segsV = nTip + nBody + nRim + nInner; // 180 -> 193 * 181 = 34,933 vertices (< 65535).

  const cols = segsU + 1;
  const rows = segsV + 1;
  const numVerts = cols * rows;

  const pos = new Float32Array(numVerts * 3);
  const coneData = new Float32Array(numVerts * 4); // ridge, pocket, s, interiorMask
  const indices = new Uint16Array(segsU * segsV * 6);

  // Construye las estaciones del perfil en (s, tipo, anguloTubo).
  // 0: punta redondeada, 1: cuerpo con waffle, 2: borde grueso enrollado, 3: pared interior.
  const sStartBody = 0.035;
  const sEndBody = 0.945;
  const vMin = Math.log((0.19 + 0.43 * sStartBody) / 0.19);
  const vMax = Math.log((0.19 + 0.43 * sEndBody) / 0.19);

  // Angulo del tronco de cono para empalmar suavemente la punta y el borde.
  const dR = CONO_R_RIM - CONO_R_TIP;
  const slopeLen = Math.hypot(dR, CONO_H);
  const cosSlope = CONO_H / slopeLen;
  const sinSlope = dR / slopeLen;
  const phiTipEnd = Math.atan2(cosSlope, -sinSlope); // ~1.88 rad desde -Y

  const profile = [];

  // 1) Punta redondeada (desde el polo inferior hasta la tangente del cono).
  for (let i = 0; i <= nTip; i++) {
    const t = i / nTip;
    const angTip = t * (Math.PI - phiTipEnd); // 0 en polo inferior -> angulo de tangencia
    profile.push({ kind: 0, t, angTip });
  }

  // 2) Pared exterior con espaciado logaritmico para densidad uniforme en los rombos.
  for (let i = 1; i <= nBody; i++) {
    const t = i / nBody;
    const rEff = 0.19 * Math.exp(vMin + (vMax - vMin) * t);
    const s = (rEff - 0.19) / 0.43;
    profile.push({ kind: 1, s, t });
  }

  // 3) Borde grueso enrollado (de la pared exterior hacia la pared interior).
  for (let i = 1; i <= nRim; i++) {
    const t = i / nRim;
    // De -0.25 rad (bajo el ecuador exterior) hasta PI + 0.08 rad (interior).
    const rimA = -0.30 + t * (Math.PI + 0.36);
    profile.push({ kind: 2, t, rimA });
  }

  // 4) Pared interior descendente (oscurecida para dar profundidad real).
  for (let i = 1; i <= nInner; i++) {
    const t = i / nInner;
    profile.push({ kind: 3, t });
  }

  for (let iv = 0; iv < rows; iv++) {
    const st = profile[iv];
    for (let iu = 0; iu < cols; iu++) {
      const iuW = iu === segsU ? 0 : iu;
      const ang = (iuW / segsU) * TWO_PI;
      const sa = Math.sin(ang);
      const ca = Math.cos(ang);

      const rimWave = 0.014 * Math.sin(ang + 0.45);
      const rimY = CONO_RIM_Y + rimWave;

      let r = 0;
      let y = 0;
      let s = 0;
      let exteriorMask = 1.0;
      let interiorMask = 0.0;
      let dispMask = 0.0;

      if (st.kind === 0) {
        // Punta redondeada.
        const a = st.angTip;
        const rTip = CONO_R_TIP * Math.sin(a);
        const yTip = CONO_TIP_Y - CONO_R_TIP * Math.cos(a);
        r = rTip;
        y = yTip;
        s = clamp01((y - CONO_TIP_Y) / CONO_H);
        dispMask = smoothstep(0.02, 0.09, s);
      } else if (st.kind === 1) {
        // Pared conica exterior.
        s = st.s;
        y = CONO_TIP_Y + s * CONO_H + rimWave * smoothstep(0.65, 1.0, s);
        r = CONO_R_TIP + s * (CONO_R_RIM - CONO_R_TIP);
        const bodyMask = smoothstep(0.03, 0.13, s) * smoothstep(0.0, 0.085, 1.0 - s);
        dispMask = bodyMask;
      } else if (st.kind === 2) {
        // Borde grueso redondeado.
        const a = st.rimA;
        r = CONO_RIM_CENTER_R + CONO_RIM_TUBE_R * Math.cos(a);
        y = rimY + CONO_RIM_TUBE_R * Math.sin(a);
        // Empalme suave con la pared exterior al principio del borde.
        if (st.t < 0.25) {
          const blend = smoothstep(0.0, 0.25, st.t);
          const sMatch = clamp01((y - CONO_TIP_Y - rimWave) / CONO_H);
          const rWall = CONO_R_TIP + sMatch * (CONO_R_RIM - CONO_R_TIP);
          r = rWall + (r - rWall) * blend;
        }
        s = clamp01((y - CONO_TIP_Y) / CONO_H);
        exteriorMask = smoothstep(Math.PI * 0.92, Math.PI * 0.42, a);
        interiorMask = (1.0 - exteriorMask) * 0.72;
        dispMask = exteriorMask * 0.28 * smoothstep(0.95, 0.35, a / Math.PI);
      } else {
        // Interior hueco (no se ve desde abajo pero cierra si cae la primera bola).
        const t = st.t;
        const rTopIn = CONO_RIM_CENTER_R - CONO_RIM_TUBE_R * 0.99;
        r = rTopIn * (1.0 - t * 0.85);
        y = rimY - 0.01 - t * 0.92;
        s = clamp01((y - CONO_TIP_Y) / CONO_H);
        exteriorMask = 0.0;
        interiorMask = 0.78 + 0.22 * t;
        dispMask = 0.0;
      }

      const wf = evalWaffle(ang, s);

      // Costura diagonal suave tipica de barquillo enrollado.
      const seamAng = ((((ang + s * 1.15 + Math.PI) % TWO_PI) + TWO_PI) % TWO_PI) - Math.PI;
      const seam =
        smoothstep(0.08, 0.0, Math.abs(seamAng - 0.9)) *
        smoothstep(0.10, 0.25, s) *
        smoothstep(0.98, 0.88, s);

      // Relieve geometrico real de los rombos de waffle + costura.
      const disp = (wf.ridge - 0.5) * 0.030 * dispMask + seam * 0.008 * exteriorMask;
      r += disp * cosSlope;
      y -= disp * sinSlope * 0.55;

      const i3 = (iv * cols + iu) * 3;
      pos[i3] = r * sa;
      pos[i3 + 1] = y;
      pos[i3 + 2] = r * ca;

      const i4 = (iv * cols + iu) * 4;
      const ridgeOut = 0.65 + (wf.ridge - 0.65) * exteriorMask * Math.max(dispMask > 0.2 ? 1.0 : dispMask * 3.0, 0.0);
      coneData[i4] = ridgeOut;
      coneData[i4 + 1] = wf.pocket * exteriorMask * smoothstep(0.03, 0.13, s) * smoothstep(0.0, 0.085, 1.0 - s);
      coneData[i4 + 2] = s;
      coneData[i4 + 3] = interiorMask;
    }
  }

  let k = 0;
  for (let iv = 0; iv < segsV; iv++) {
    for (let iu = 0; iu < segsU; iu++) {
      const a = iv * cols + iu;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices[k++] = a;
      indices[k++] = b;
      indices[k++] = d;
      indices[k++] = a;
      indices[k++] = d;
      indices[k++] = c;
    }
  }

  // Normales CCW mirando hacia afuera: tU x tV -> signo +1 (sin polo superior en pared interior).
  const norms = calcularNormalesGrilla(pos, segsU, segsV, 1, false);

  return { pos, norms, coneData, indices };
}

// ---------- Shaders WebGL1 cortos (compilacion rapida, sin bucles) ----------

const GLSL_NOISE_2OCT = `
float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(hash31(i), hash31(i + vec3(1.0, 0.0, 0.0)), f.x),
      mix(hash31(i + vec3(0.0, 1.0, 0.0)), hash31(i + vec3(1.0, 1.0, 0.0)), f.x),
      f.y
    ),
    mix(
      mix(hash31(i + vec3(0.0, 0.0, 1.0)), hash31(i + vec3(1.0, 0.0, 1.0)), f.x),
      mix(hash31(i + vec3(0.0, 1.0, 1.0)), hash31(i + vec3(1.0, 1.0, 1.0)), f.x),
      f.y
    ),
    f.z
  );
}

float fbm2(vec3 p) {
  float a = 0.62 * noise3(p);
  p = vec3(
    p.x * 0.80 - p.z * 0.60,
    p.y * 1.05 + 0.37,
    p.x * 0.60 + p.z * 0.80
  ) * 2.13 + 7.1;
  return a + 0.38 * noise3(p);
}
`;

const GLSL_COLOR = `
vec3 srgbToLinear(vec3 c) {
  return pow(max(c, 0.0), vec3(2.2));
}

vec3 linearToSrgb(vec3 c) {
  return pow(max(c, 0.0), vec3(1.0 / 2.2));
}

vec3 toneMapJuicy(vec3 linCol) {
  float lum = dot(linCol, vec3(0.2126, 0.7152, 0.0722));
  float lumMapped = lum / (1.0 + 0.45 * lum);
  vec3 mapped = (lum > 0.0001) ? linCol * (lumMapped / lum) : vec3(0.0);
  float maxC = max(mapped.r, max(mapped.g, mapped.b));
  float minC = min(mapped.r, min(mapped.g, mapped.b));
  float satBoost = 1.0 + 0.14 * (1.0 - (maxC - minC));
  return clamp(linearToSrgb(max(mix(vec3(lumMapped), mapped, satBoost), vec3(0.0))), 0.0, 1.0);
}
`;

const VS_CONO = `
attribute vec3 aPos;
attribute vec3 aNorm;
attribute vec4 aConeData;

uniform mat4 uViewProj;
uniform float uGiro;

varying vec3 vWorldPos;
varying vec3 vWorldNorm;
varying vec3 vObjPos;
varying vec4 vConeData;

vec3 rotY(vec3 v, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z);
}

void main() {
  vec3 wp = rotY(aPos, uGiro);
  vObjPos = aPos;
  vWorldPos = wp;
  vWorldNorm = normalize(rotY(aNorm, uGiro));
  vConeData = aConeData;
  gl_Position = uViewProj * vec4(wp, 1.0);
}
`;

const FS_CONO = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform vec3 uCamPos;
uniform float uGiro;
uniform vec3 uScoop0Center;
uniform float uScoop0R;
uniform float uScoop0Sy;
uniform float uScoop0Fade;

varying vec3 vWorldPos;
varying vec3 vWorldNorm;
varying vec3 vObjPos;
varying vec4 vConeData;

${GLSL_NOISE_2OCT}
${GLSL_COLOR}

vec3 rotY(vec3 v, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z);
}

void main() {
  float s = vConeData.z;
  float interiorMask = vConeData.w;
  float rObj = length(vObjPos.xz);
  float ang = (rObj > 0.0001) ? atan(vObjPos.x, vObjPos.z) : 0.0;

  // Patron analitico de waffle para bordes nitidos sin costo geometrico extra.
  float u = 12.0 * (ang / 6.2831853 + 0.5);
  float rEff = 0.19 + 0.43 * s;
  float vCoord = 8.4 * log(rEff / 0.19);
  vec2 g = vec2(u + vCoord, u - vCoord);
  vec2 f = fract(g) - 0.5;
  vec2 q = abs(f) - vec2(0.285);
  float dBox = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.075;
  float wfRidge = smoothstep(-0.065, 0.075, dBox);
  float wfPocket = smoothstep(0.06, -0.14, dBox);

  float extMask = 1.0 - smoothstep(0.15, 0.60, interiorMask);
  float bodyMask = smoothstep(0.03, 0.13, s) * smoothstep(0.0, 0.085, 1.0 - s);
  float rimMask = smoothstep(0.92, 0.99, s) * smoothstep(-0.14, -0.02, vObjPos.y) * extMask;
  float wfMask = extMask * max(bodyMask, rimMask * 0.45);

  float ridge = mix(0.65, wfRidge, wfMask);
  float pocket = wfPocket * extMask * bodyMask;

  // Micro-grano del horneado (una sola llamada de ruido de 2 octavas).
  float grain = fbm2(vObjPos * 24.0);

  vec3 n = normalize(vWorldNorm);
  // Realce analitico de la pendiente del borde de cada rombo (sin ruido extra).
  vec2 maxQ = max(q, 0.0);
  vec2 dBoxG = (maxQ.x + maxQ.y > 0.0001)
    ? normalize(maxQ) * sign(f)
    : ((q.x > q.y) ? vec2(sign(f.x), 0.0) : vec2(0.0, sign(f.y)));
  float slopeMask = smoothstep(-0.065, 0.005, dBox) * smoothstep(0.075, 0.005, dBox);
  vec2 gGrad = dBoxG * slopeMask * 2.4;
  float du = gGrad.x + gGrad.y;
  float dv = gGrad.x - gGrad.y;
  vec3 tU = rotY(vec3(cos(ang), 0.0, -sin(ang)), uGiro);
  vec3 tV = rotY(normalize(vec3(sin(ang) * 0.31, 0.95, cos(ang) * 0.31)), uGiro);
  n = normalize(n - (tU * du + tV * dv) * 0.12 * wfMask);

  vec3 vDir = normalize(uCamPos - vWorldPos);
  vec3 keyDir = normalize(vec3(-0.62, 0.72, 0.56));
  vec3 fillDir = normalize(vec3(0.76, 0.20, 0.52));
  vec3 rimDir = normalize(vec3(0.74, 0.36, -0.58));
  vec3 rimLeftDir = normalize(vec3(-0.78, 0.22, -0.56));

  vec3 keyCol = vec3(1.00, 0.94, 0.80) * 1.32;
  vec3 fillCol = vec3(0.95, 0.88, 0.92) * 0.28;
  vec3 rimCol = vec3(1.00, 0.93, 0.78) * 0.88;

  // Oclusion analitica y sombra suave bajo la primera bola.
  vec3 rel = (vObjPos - uScoop0Center) / vec3(uScoop0R, uScoop0R * uScoop0Sy, uScoop0R);
  float dScoop = (length(rel) - 1.0) * uScoop0R;
  float aoScoop = mix(1.0, smoothstep(-0.04, 0.22, dScoop), uScoop0Fade);
  float underLip = mix(1.0, 0.42 + 0.58 * smoothstep(-0.30, -0.10, vObjPos.y), (1.0 - smoothstep(-0.08, 0.16, dScoop)) * uScoop0Fade);
  float ao = mix(0.46, 1.0, aoScoop) * mix(0.65, 1.0, underLip);
  float shadow = mix(0.32, 1.0, smoothstep(-0.02, 0.20, dScoop)) * aoScoop;
  shadow = mix(1.0, shadow, uScoop0Fade);

  vec3 ridgeCol = srgbToLinear(vec3(0.89, 0.61, 0.24));
  vec3 pocketCol = srgbToLinear(vec3(0.55, 0.28, 0.09));
  vec3 tipToast = srgbToLinear(vec3(0.62, 0.34, 0.11));

  vec3 albedo = mix(pocketCol, ridgeCol, ridge);
  albedo = mix(tipToast, albedo, smoothstep(0.0, 0.28, s));
  albedo *= mix(0.88, 1.09, grain);
  albedo *= mix(1.0, 0.32, interiorMask);

  float pocketAO = mix(1.0, 0.52, pocket);
  float diff = max(dot(n, keyDir), 0.0);
  float wrapDiff = max((dot(n, keyDir) + 0.18) / 1.18, 0.0);
  float fill = max(dot(n, fillDir), 0.0);
  float fresnel = pow(1.0 - max(dot(n, vDir), 0.0), 3.4);
  float rim = pow(max(dot(n, rimDir), 0.0), 2.2) * fresnel;
  float rimL = pow(max(dot(n, rimLeftDir), 0.0), 2.6) * fresnel;

  vec3 h = normalize(keyDir + vDir);
  float spec = pow(max(dot(n, h), 0.0), 26.0) * mix(0.03, 0.14, ridge);

  vec3 shadeColor = albedo * vec3(0.52, 0.30, 0.16);
  float lit = wrapDiff * (0.28 + 0.72 * shadow);
  vec3 linCol = mix(shadeColor, albedo, lit) * pocketAO * (0.50 + 0.50 * ao);
  linCol += albedo * keyCol * diff * shadow * 0.58 * pocketAO;
  linCol += albedo * fillCol * fill * pocketAO;
  linCol += vec3(1.0, 0.78, 0.42) * spec * shadow;
  linCol += rimCol * (rim * 0.65 + rimL * 0.32) * mix(0.35, 1.0, ao);

  gl_FragColor = vec4(toneMapJuicy(linCol), 1.0);
}
`;

const VS_BOLA = `
attribute vec3 aPos;
attribute vec3 aNorm;

uniform mat4 uViewProj;
uniform float uGiro;
uniform vec3 uCenter;
uniform float uPivotY;
uniform float uOffY;
uniform float uScaleXZ;
uniform float uScaleY;

varying vec3 vWorldPos;
varying vec3 vWorldNorm;
varying vec3 vLocalPos;
varying vec3 vObjPos;

vec3 rotY(vec3 v, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z);
}

void main() {
  vec3 q = aPos;
  q.xz *= uScaleXZ;
  q.y = (q.y - uPivotY) * uScaleY + uPivotY + uOffY;
  vec3 objPos = q + uCenter;

  vec3 nLocal = normalize(vec3(aNorm.x / uScaleXZ, aNorm.y / uScaleY, aNorm.z / uScaleXZ));
  vec3 wp = rotY(objPos, uGiro);

  vLocalPos = aPos;
  vObjPos = objPos;
  vWorldPos = wp;
  vWorldNorm = normalize(rotY(nLocal, uGiro));
  gl_Position = uViewProj * vec4(wp, 1.0);
}
`;

const FS_BOLA = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform vec3 uCamPos;
uniform float uGiro;
uniform vec3 uColor;
uniform float uSeed;
uniform float uScoopR;

uniform vec3 uBelowCenter;
uniform float uBelowR;
uniform float uBelowSy;
uniform float uBelowMode;
uniform float uContactFade;

uniform vec3 uAboveCenter;
uniform float uAboveR;
uniform float uAboveSy;
uniform float uAboveFade;

varying vec3 vWorldPos;
varying vec3 vWorldNorm;
varying vec3 vLocalPos;
varying vec3 vObjPos;

${GLSL_NOISE_2OCT}
${GLSL_COLOR}

vec3 rotY(vec3 v, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z);
}

void main() {
  vec3 albedo = srgbToLinear(uColor);
  // Sombra propia coloreada y saturada para evitar tonos grises o lavados.
  vec3 deepCol = pow(max(albedo, vec3(0.0005)), vec3(1.58)) * 0.72;

  // Micro-grano cristalino de sorbete (una sola llamada de ruido de 2 octavas).
  float crystal = fbm2(vLocalPos * 26.0 + vec3(uSeed * 4.3, uSeed * 2.1, -uSeed * 3.7));
  vec3 microTint = albedo * mix(0.91, 1.10, crystal);

  vec3 n = normalize(vWorldNorm);
  vec3 v = normalize(uCamPos - vWorldPos);

  vec3 keyDir = normalize(vec3(-0.62, 0.72, 0.56));
  vec3 fillDir = normalize(vec3(0.76, 0.20, 0.52));
  vec3 rimDir = normalize(vec3(0.74, 0.36, -0.58));
  vec3 rimLeftDir = normalize(vec3(-0.78, 0.22, -0.56));

  vec3 keyCol = vec3(1.00, 0.94, 0.80) * 1.32;
  vec3 fillCol = vec3(0.95, 0.88, 0.92) * 0.28;
  vec3 rimCol = vec3(1.00, 0.93, 0.78) * 0.88;

  // Oclusion analitica donde la bola toca el barquillo o la bola inferior.
  float hNorm = vLocalPos.y / max(uScoopR, 0.001);
  float aoSelf = smoothstep(-0.56, -0.05, hNorm);

  vec3 dBelow = (vObjPos - uBelowCenter) / vec3(uBelowR, uBelowR * uBelowSy, uBelowR);
  float distScoop = (length(dBelow) - 1.0) * uBelowR;
  float distRim = length(vec2(length(vObjPos.xz) - 0.585, vObjPos.y + 0.10)) - 0.082;
  float distSupport = mix(distRim, distScoop, uBelowMode);
  float aoContact = mix(1.0, smoothstep(-0.02, 0.20, distSupport), uContactFade);
  float ao = mix(0.36, 1.0, aoContact * (0.48 + 0.52 * aoSelf));

  // Sombra suave proyectada por la bola superior (analitica, sin bucles).
  vec3 keyObj = rotY(keyDir, -uGiro);
  vec3 oc = uAboveCenter - vObjPos;
  float proj = max(dot(oc, keyObj), 0.0);
  vec3 perp = oc - keyObj * proj;
  perp.y /= max(uAboveSy, 0.1);
  float dRay = length(perp) / max(uAboveR, 0.001);
  float shRay = smoothstep(0.68, 1.16, dRay);
  float shAbove = mix(1.0, shRay, step(0.02, proj) * uAboveFade);
  float aoAbove = mix(1.0, smoothstep(-0.02, 0.20, (length((vObjPos - uAboveCenter) / vec3(uAboveR, uAboveR * uAboveSy, uAboveR)) - 1.0) * uAboveR), uAboveFade);

  float shadow = shAbove * mix(0.42, 1.0, aoContact);
  ao *= mix(0.48, 1.0, aoAbove);

  float ndl = dot(n, keyDir) + (crystal - 0.5) * 0.10;
  float wrapDiff = max((ndl + 0.44) / 1.44, 0.0);
  float directDiff = max(ndl, 0.0);
  float fill = max((dot(n, fillDir) + 0.30) / 1.30, 0.0);

  float fresnel = pow(1.0 - max(dot(n, v), 0.0), 3.4);
  float backSSS = pow(clamp(dot(-v, keyDir), 0.0, 1.0), 2.5);
  float edgeSSS = fresnel * (0.35 + 0.65 * clamp(dot(n, keyDir) + 0.65, 0.0, 1.0));
  float sssAmt = clamp((1.0 - directDiff) * 0.34 + backSSS * 0.55 + edgeSSS * 0.46, 0.0, 1.0);
  vec3 sssCol = pow(max(albedo, vec3(0.001)), vec3(0.84)) * vec3(1.12, 1.04, 0.98);

  vec3 h = normalize(keyDir + v);
  float spec = pow(max(dot(n, h), 0.0), 34.0) * (0.14 + 0.16 * crystal);
  float sparkle = pow(max(dot(n, h), 0.0), 110.0) * smoothstep(0.64, 0.86, crystal) * 0.68;

  float rimR = pow(max(dot(n, rimDir), 0.0), 1.8) * fresnel;
  float rimL = pow(max(dot(n, rimLeftDir), 0.0), 2.4) * fresnel;

  float keyLit = wrapDiff * (0.30 + 0.70 * shadow);
  float aoCol = 0.42 + 0.58 * ao;

  vec3 linCol = mix(deepCol, microTint, keyLit) * aoCol;
  linCol += microTint * keyCol * directDiff * shadow * 0.28;
  linCol += microTint * fillCol * fill * (0.65 + 0.35 * ao);
  linCol += sssCol * sssAmt * (0.18 + 0.24 * shadow) * mix(0.55, 1.0, ao);
  linCol += vec3(1.0, 0.96, 0.88) * (spec + sparkle) * (0.25 + 0.75 * shadow);
  linCol += mix(sssCol, rimCol, 0.32) * (rimR * 0.72 + rimL * 0.34) * (0.45 + 0.55 * ao);

  gl_FragColor = vec4(toneMapJuicy(linCol), 1.0);
}
`;

// ---------- Matrices de camara (perspective + lookAt en columnas) ----------

function crearViewProj(aspect) {
  const safeAspect = Math.max(aspect, 0.1);
  const sinE = Math.sin(CAM_ELEV);
  const cosE = Math.cos(CAM_ELEV);

  const eyeX = 0;
  const eyeY = CAM_TARGET_Y + CAM_DIST * sinE;
  const eyeZ = CAM_DIST * cosE;

  // Base de camara mirando a (0, CAM_TARGET_Y, 0).
  const fx = 0, fy = -sinE, fz = -cosE;
  const rx = 1, ry = 0, rz = 0;
  const ux = 0, uy = cosE, uz = -sinE;

  // View = [R^T | -R^T * eye]
  const tx = -(rx * eyeX + ry * eyeY + rz * eyeZ);
  const ty = -(ux * eyeX + uy * eyeY + uz * eyeZ);
  const tz = fx * eyeX + fy * eyeY + fz * eyeZ;

  // Perspective con focal = CAM_FOCAL (tan(fovY/2) = 1 / CAM_FOCAL).
  const near = 1.0;
  const far = 16.0;
  const p0 = CAM_FOCAL / safeAspect;
  const p5 = CAM_FOCAL;
  const p10 = (far + near) / (near - far);
  const p14 = (2 * far * near) / (near - far);

  // Column-major viewProj = P * V
  const out = new Float32Array(16);
  out[0] = p0 * rx;
  out[1] = p5 * ux;
  out[2] = p10 * -fx;
  out[3] = fx;

  out[4] = p0 * ry;
  out[5] = p5 * uy;
  out[6] = p10 * -fy;
  out[7] = fy;

  out[8] = p0 * rz;
  out[9] = p5 * uz;
  out[10] = p10 * -fz;
  out[11] = fz;

  out[12] = p0 * tx;
  out[13] = p5 * ty;
  out[14] = p10 * tz + p14;
  out[15] = -tz;

  return { mat: out, eye: [eyeX, eyeY, eyeZ] };
}

// ---------- Helpers WebGL1 ----------

function normalizarColor(c) {
  if (!Array.isArray(c) || c.length < 3) return COLOR_DEFECTO.slice();
  return [clamp01(Number(c[0]) || 0), clamp01(Number(c[1]) || 0), clamp01(Number(c[2]) || 0)];
}

function compilarShader(gl, tipo, fuente) {
  const shader = gl.createShader(tipo);
  if (!shader) return null;
  gl.shaderSource(shader, fuente);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function crearPrograma(gl, vsSrc, fsSrc, attribs) {
  const vs = compilarShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compilarShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  for (let i = 0; i < attribs.length; i++) {
    gl.bindAttribLocation(prog, i, attribs[i]);
  }
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

function crearBuffer(gl, target, data, usage = gl.STATIC_DRAW) {
  const buf = gl.createBuffer();
  if (!buf) return null;
  gl.bindBuffer(target, buf);
  gl.bufferData(target, data, usage);
  return buf;
}

// Calcula desplazamiento y aplastamiento elastico de la ultima bola (0..1).
function estadoCaida(caida) {
  const c = clamp01(Number.isFinite(caida) ? caida : 1);
  if (c >= 1) {
    return { offY: 0, scaleXZ: 1, scaleY: 1, contactFade: 1 };
  }

  let offY = 0;
  let stretch = 0;
  const impacto = 0.58;

  if (c < impacto) {
    const t = c / impacto;
    offY = (1 - t * t) * 1.18;
    stretch = 0.10 * Math.sin(t * Math.PI);
  } else {
    const u = (c - impacto) / (1 - impacto);
    const amort = Math.pow(1 - u, 1.55);
    stretch = -0.18 * Math.sin(u * Math.PI * 2.35) * amort;
    offY = Math.min(stretch * 0.22, 0);
  }

  const scaleY = Math.max(0.76, 1 + stretch);
  const scaleXZ = 1 / Math.sqrt(scaleY);
  const contactFade = clamp01(1 - Math.max(offY - 0.02, 0) / 0.34);

  return { offY, scaleXZ, scaleY, contactFade };
}

// ---------- API publica ----------

export function crearCono(canvas) {
  if (!canvas || typeof canvas.getContext !== 'function') return null;

  const opts = {
    alpha: true,
    premultipliedAlpha: true,
    antialias: true,
    depth: true,
    stencil: false,
    preserveDrawingBuffer: false,
  };
  const gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
  if (!gl) return null;

  // Mallas generadas UNA sola vez en JavaScript (se conservan ante perdida de contexto).
  const geoCono = crearGeometriaCono();
  const geoBolas = BOLAS_SPEC.map((spec) => crearGeometriaBola(spec));

  let bolas = [COLOR_DEFECTO.slice()];
  let perdido = gl.isContextLost();

  let progCono = null;
  let progBola = null;
  let uCono = null;
  let uBola = null;
  let gpuCono = null;
  let gpuBolas = null;

  function liberarRecursos() {
    if (gpuCono) {
      gl.deleteBuffer(gpuCono.pos);
      gl.deleteBuffer(gpuCono.norm);
      gl.deleteBuffer(gpuCono.data);
      gl.deleteBuffer(gpuCono.idx);
      gpuCono = null;
    }
    if (gpuBolas) {
      for (const m of gpuBolas) {
        gl.deleteBuffer(m.pos);
        gl.deleteBuffer(m.norm);
        gl.deleteBuffer(m.idx);
      }
      gpuBolas = null;
    }
    if (progCono) {
      gl.deleteProgram(progCono);
      progCono = null;
    }
    if (progBola) {
      gl.deleteProgram(progBola);
      progBola = null;
    }
    uCono = null;
    uBola = null;
  }

  function iniciarRecursos() {
    liberarRecursos();
    if (gl.isContextLost()) return false;

    const pCono = crearPrograma(gl, VS_CONO, FS_CONO, ['aPos', 'aNorm', 'aConeData']);
    const pBola = crearPrograma(gl, VS_BOLA, FS_BOLA, ['aPos', 'aNorm']);
    if (!pCono || !pBola) {
      if (pCono) gl.deleteProgram(pCono);
      if (pBola) gl.deleteProgram(pBola);
      return false;
    }

    const bufCono = {
      pos: crearBuffer(gl, gl.ARRAY_BUFFER, geoCono.pos),
      norm: crearBuffer(gl, gl.ARRAY_BUFFER, geoCono.norms),
      data: crearBuffer(gl, gl.ARRAY_BUFFER, geoCono.coneData),
      idx: crearBuffer(gl, gl.ELEMENT_ARRAY_BUFFER, geoCono.indices),
      count: geoCono.indices.length,
    };
    if (!bufCono.pos || !bufCono.norm || !bufCono.data || !bufCono.idx) {
      progCono = pCono;
      progBola = pBola;
      gpuCono = bufCono;
      liberarRecursos();
      return false;
    }

    const bufBolas = [];
    for (let i = 0; i < geoBolas.length; i++) {
      const g = geoBolas[i];
      const m = {
        pos: crearBuffer(gl, gl.ARRAY_BUFFER, g.pos),
        norm: crearBuffer(gl, gl.ARRAY_BUFFER, g.norms),
        idx: crearBuffer(gl, gl.ELEMENT_ARRAY_BUFFER, g.indices),
        count: g.indices.length,
      };
      bufBolas.push(m);
      if (!m.pos || !m.norm || !m.idx) {
        progCono = pCono;
        progBola = pBola;
        gpuCono = bufCono;
        gpuBolas = bufBolas;
        liberarRecursos();
        return false;
      }
    }

    progCono = pCono;
    progBola = pBola;
    gpuCono = bufCono;
    gpuBolas = bufBolas;

    uCono = {
      viewProj: gl.getUniformLocation(pCono, 'uViewProj'),
      giro: gl.getUniformLocation(pCono, 'uGiro'),
      camPos: gl.getUniformLocation(pCono, 'uCamPos'),
      scoop0Center: gl.getUniformLocation(pCono, 'uScoop0Center'),
      scoop0R: gl.getUniformLocation(pCono, 'uScoop0R'),
      scoop0Sy: gl.getUniformLocation(pCono, 'uScoop0Sy'),
      scoop0Fade: gl.getUniformLocation(pCono, 'uScoop0Fade'),
    };

    uBola = {
      viewProj: gl.getUniformLocation(pBola, 'uViewProj'),
      giro: gl.getUniformLocation(pBola, 'uGiro'),
      camPos: gl.getUniformLocation(pBola, 'uCamPos'),
      center: gl.getUniformLocation(pBola, 'uCenter'),
      pivotY: gl.getUniformLocation(pBola, 'uPivotY'),
      offY: gl.getUniformLocation(pBola, 'uOffY'),
      scaleXZ: gl.getUniformLocation(pBola, 'uScaleXZ'),
      scaleY: gl.getUniformLocation(pBola, 'uScaleY'),
      color: gl.getUniformLocation(pBola, 'uColor'),
      seed: gl.getUniformLocation(pBola, 'uSeed'),
      scoopR: gl.getUniformLocation(pBola, 'uScoopR'),
      belowCenter: gl.getUniformLocation(pBola, 'uBelowCenter'),
      belowR: gl.getUniformLocation(pBola, 'uBelowR'),
      belowSy: gl.getUniformLocation(pBola, 'uBelowSy'),
      belowMode: gl.getUniformLocation(pBola, 'uBelowMode'),
      contactFade: gl.getUniformLocation(pBola, 'uContactFade'),
      aboveCenter: gl.getUniformLocation(pBola, 'uAboveCenter'),
      aboveR: gl.getUniformLocation(pBola, 'uAboveR'),
      aboveSy: gl.getUniformLocation(pBola, 'uAboveSy'),
      aboveFade: gl.getUniformLocation(pBola, 'uAboveFade'),
    };

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.viewport(0, 0, canvas.width, canvas.height);

    return true;
  }

  if (!perdido && !iniciarRecursos()) {
    return null;
  }

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    perdido = true;
    liberarRecursos();
  });

  canvas.addEventListener('webglcontextrestored', () => {
    perdido = false;
    iniciarRecursos();
  });

  function setBolas(lista) {
    if (!Array.isArray(lista) || lista.length === 0) return;
    bolas = lista.slice(0, MAX_BOLAS).map(normalizarColor);
  }

  function redimensionar(cssAncho, cssAlto, dpr = 1) {
    const ancho = Math.max(1, Number(cssAncho) || 1);
    const alto = Math.max(1, Number(cssAlto) || 1);
    const dprLimitado = Math.min(Math.max(Number(dpr) || 1, 1), 1.5);

    const w = Math.max(1, Math.round(ancho * dprLimitado));
    const h = Math.max(1, Math.round(alto * dprLimitado));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;

    if (!perdido && !gl.isContextLost()) {
      gl.viewport(0, 0, canvas.width, canvas.height);
    }
  }

  function dibujar({ giro = 0, caida = 1 } = {}) {
    if (perdido || gl.isContextLost()) return;
    if ((!progCono || !progBola) && !iniciarRecursos()) return;

    const w = Math.max(1, canvas.width);
    const h = Math.max(1, canvas.height);
    const gVal = Number.isFinite(giro) ? giro : 0;
    const n = bolas.length;
    const fall = estadoCaida(caida);
    const cam = crearViewProj(w / h);

    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1) Barquillo de waffle.
    const s0 = BOLAS_SPEC[0];
    const s0OffY = n === 1 ? fall.offY : 0;
    const s0Fade = n === 1 ? fall.contactFade : 1;

    gl.useProgram(progCono);
    gl.bindBuffer(gl.ARRAY_BUFFER, gpuCono.pos);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, gpuCono.norm);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, gpuCono.data);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gpuCono.idx);

    gl.uniformMatrix4fv(uCono.viewProj, false, cam.mat);
    gl.uniform1f(uCono.giro, gVal);
    gl.uniform3f(uCono.camPos, cam.eye[0], cam.eye[1], cam.eye[2]);
    gl.uniform3f(uCono.scoop0Center, s0.center[0], s0.center[1] + s0OffY, s0.center[2]);
    gl.uniform1f(uCono.scoop0R, s0.R);
    gl.uniform1f(uCono.scoop0Sy, s0.sy);
    gl.uniform1f(uCono.scoop0Fade, s0Fade);

    gl.drawElements(gl.TRIANGLES, gpuCono.count, gl.UNSIGNED_SHORT, 0);

    // 2) Bolas de sorbete (hasta 3).
    gl.useProgram(progBola);
    gl.disableVertexAttribArray(2);
    gl.uniformMatrix4fv(uBola.viewProj, false, cam.mat);
    gl.uniform1f(uBola.giro, gVal);
    gl.uniform3f(uBola.camPos, cam.eye[0], cam.eye[1], cam.eye[2]);

    for (let i = 0; i < n; i++) {
      const spec = BOLAS_SPEC[i];
      const mesh = gpuBolas[i];
      const col = bolas[i] || COLOR_DEFECTO;
      const isFalling = i === n - 1;

      const offY = isFalling ? fall.offY : 0;
      const scaleXZ = isFalling ? fall.scaleXZ : 1;
      const scaleY = isFalling ? fall.scaleY : 1;
      const contactFade = isFalling ? fall.contactFade : 1;

      const hasBelow = i > 0;
      const below = hasBelow ? BOLAS_SPEC[i - 1] : spec;
      const hasAbove = i < n - 1;
      const above = hasAbove ? BOLAS_SPEC[i + 1] : spec;
      const aboveIsFalling = hasAbove && i + 1 === n - 1;
      const aboveOffY = aboveIsFalling ? fall.offY : 0;
      const aboveFade = hasAbove ? (aboveIsFalling ? fall.contactFade : 1) : 0;

      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.pos);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.norm);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.idx);

      gl.uniform3f(uBola.center, spec.center[0], spec.center[1], spec.center[2]);
      gl.uniform1f(uBola.pivotY, -spec.R * 0.26);
      gl.uniform1f(uBola.offY, offY);
      gl.uniform1f(uBola.scaleXZ, scaleXZ);
      gl.uniform1f(uBola.scaleY, scaleY);
      gl.uniform3f(uBola.color, col[0], col[1], col[2]);
      gl.uniform1f(uBola.seed, spec.seed);
      gl.uniform1f(uBola.scoopR, spec.R);

      gl.uniform3f(uBola.belowCenter, below.center[0], below.center[1], below.center[2]);
      gl.uniform1f(uBola.belowR, below.R);
      gl.uniform1f(uBola.belowSy, below.sy);
      gl.uniform1f(uBola.belowMode, hasBelow ? 1.0 : 0.0);
      gl.uniform1f(uBola.contactFade, contactFade);

      gl.uniform3f(uBola.aboveCenter, above.center[0], above.center[1] + aboveOffY, above.center[2]);
      gl.uniform1f(uBola.aboveR, above.R);
      gl.uniform1f(uBola.aboveSy, above.sy);
      gl.uniform1f(uBola.aboveFade, aboveFade);

      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    }
  }

  return { setBolas, dibujar, redimensionar };
}
