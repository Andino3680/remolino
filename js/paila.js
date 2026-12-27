// Renderizador WebGL1 de la paila de cobre martillado y su contenido.

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec2 v_uv;

uniform float u_aspect;
uniform float u_px;
uniform float u_angulo;
uniform float u_velocidad;
uniform float u_cuajado;
uniform float u_tiempo;
uniform vec3 u_jugo;
uniform vec3 u_crema;
uniform float u_pepas;

const float PI = 3.14159265;
const float TAU = 6.28318531;
const float R_OUTER = 0.972;
const float R_LIP_IN = 0.932;
const float R_RIM_IN = 0.858;
const float R_CONTENT = 0.782;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// fBM ligero de 3 octavas
float fbm3(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.05 + vec2(13.7, 7.1);
    a *= 0.5;
  }
  return v;
}

float sCurve(float x) {
  x = clamp(x, 0.0, 1.0);
  return x * x * (3.0 - 2.0 * x);
}

// Compresión suave de altas luces preservando la saturación intensa de la fruta
vec3 toneMapFruta(vec3 c) {
  float m = max(c.r, max(c.g, c.b));
  float s = m / (1.0 + max(m - 0.55, 0.0) * 0.34);
  vec3 preservado = c * (s / max(m, 1e-4));
  vec3 aBlanco = c / (c + vec3(0.9)) * 1.42;
  return mix(preservado, aBlanco, sCurve((m - 1.25) * 0.55));
}

// Normal de abolladuras de cobre martillado con proporción casi circular
void martillado(float r, float aRot, out vec2 nTilt, out float ridge, out float facetVar) {
  const float N_ANG = 108.0;
  float uAng = fract(aRot / TAU) * N_ANG;
  float uRad = (r - R_RIM_IN) / (R_LIP_IN - R_RIM_IN) * 2.25;

  float iRad = floor(uRad);

  float minD = 10.0;
  float secD = 10.0;
  vec2 bestVec = vec2(0.0);
  float bestVar = 0.5;
  vec2 bestRnd = vec2(0.5);

  for (int dr = -1; dr <= 1; dr++) {
    float rr = iRad + float(dr);
    float stagger = mod(rr, 2.0) * 0.5;
    float baseAng = floor(uAng - stagger);
    for (int da = -1; da <= 1; da++) {
      float aa = mod(baseAng + float(da) + N_ANG, N_ANG);
      vec2 rnd = hash22(vec2(aa, rr + 19.0));
      float cAng = aa + 0.22 + rnd.x * 0.56;
      float cRad = rr + 0.20 + rnd.y * 0.60;

      float dA = cAng - (uAng - stagger);
      dA -= floor(dA / N_ANG + 0.5) * N_ANG;
      float dR = cRad - uRad;

      // Relación corregida según la circunferencia real del borde (~1.3:1)
      vec2 diff = vec2(dA * 1.22, dR * 0.90);
      float dist = dot(diff, diff);
      if (dist < minD) {
        secD = minD;
        minD = dist;
        bestVec = diff;
        bestVar = hash21(vec2(aa + 41.0, rr + 7.0));
        bestRnd = rnd;
      } else if (dist < secD) {
        secD = dist;
      }
    }
  }

  float edge = sqrt(max(secD, 0.0)) - sqrt(max(minD, 0.0));
  ridge = 1.0 - sCurve(edge * 4.8);
  // Pequeña inclinación propia por cada golpe para que las facetas destellen por separado
  vec2 facetBias = (bestRnd - 0.5) * 0.16;
  nTilt = bestVec * (0.44 + 0.24 * bestVar) + facetBias;
  facetVar = bestVar;
}

// Campo de alturas del contenido (líquido -> sorbete espeso)
float alturaContenido(
  vec2 p,
  float freezeBase,
  float vFactor,
  float t,
  out float surco,
  out float cresta,
  out float nBase,
  out float aSwirlOut
) {
  float r = length(p);
  float rNorm = clamp(r / R_CONTENT, 0.0, 1.0);
  float theta = atan(p.y + 1e-6, p.x);

  // Giro rígido con u_angulo y retraso acotado hacia el centro (sin enrollarse con angulo grande)
  float aBase = theta + u_angulo;
  float lagPerfil = (1.0 - rNorm) * (1.0 - rNorm) * (0.90 + 0.35 * (1.0 - rNorm));
  float giroEspiral = mix(1.55, 3.85, u_cuajado) + vFactor * 2.15;
  float aSwirl = aBase + lagPerfil * giroEspiral;
  aSwirlOut = aSwirl;

  // Coordenadas cartesianas giradas: estrictamente periódicas en 2π y sin costura
  vec2 q = rNorm * vec2(cos(aSwirl), sin(aSwirl));
  float envCentro = sCurve(rNorm / 0.14);

  // Con velocidad alta los surcos se estiran tangencialmente
  vec2 qEst = q * mix(1.0, 0.68, vFactor);
  float n1 = vnoise(q * 3.1 + vec2(t * 0.06, -t * 0.04));
  float n2 = vnoise(qEst * 6.8 + vec2(11.3, 4.7));
  nBase = n1 * 0.68 + n2 * 0.32;

  // Fracción de cuajado local: empieza pegado a la pared fría
  float empujePared = sCurve((rNorm - 0.14) / 0.84);
  float umbral = (1.0 - freezeBase) * 1.44 - 0.14;
  float freeze = sCurve((empujePared + (nBase - 0.5) * 0.26 - (umbral - 0.23)) / 0.44);

  // --- Componente líquido (cuajado = 0): ondas concéntricas finas y sedosas ---
  float ondasFinas = sin(rNorm * 42.0 - t * 3.4 + n1 * 1.8) * (0.55 + 0.45 * vFactor);
  float ondasMed = sin(rNorm * 22.0 - t * 2.1 + n1 * 1.4);
  float estela = sin(3.0 * aSwirl + rNorm * 5.2 + n1 * 0.9) * envCentro;
  float menisco = sCurve((rNorm - 0.86) / 0.14) * 0.48;
  float hLiq =
    (ondasFinas * 0.0048 + ondasMed * 0.0042 + estela * 0.0065) *
    (1.0 - 0.30 * sCurve((rNorm - 0.88) / 0.12)) * (0.25 + 0.75 * envCentro) +
    menisco * 0.036;

  // --- Componente sorbete (cuajado = 1): cintas y surcos amplios marcados por la cuchara ---
  float faseCuchara = rNorm * 11.8 + aSwirl * 2.0 + n1 * 1.25 - vFactor * 0.9;
  // Perfil asimétrico suave: lado regordete y valle marcado como cuchara real
  float ondaPliegue = sin(faseCuchara) + 0.36 * sin(2.0 * faseCuchara - 0.95);
  float pliegues = ondaPliegue * envCentro;

  // Estrías paralelas finas dejadas por el filo de la cuchara (más largas con velocidad)
  float faseFina = rNorm * 28.0 + aSwirl * 2.0 + n1 * 1.65;
  float estrias = sin(faseFina) * (0.22 + 0.40 * vFactor) * envCentro;

  // Onda envolvente secundaria para riqueza de pliegues sin desorden
  float ondaLoma = sin(rNorm * 6.4 + aSwirl + n1 * 0.85);
  float lomaCrema = (1.0 - sqrt(ondaLoma * ondaLoma + 0.08)) * envCentro;

  // Copete central esculpido en remolino (sin punto pellizcado)
  float centroCopete = (1.0 - sCurve(rNorm / 0.22)) * (0.58 + 0.42 * sin(rNorm * 14.0 + n1 * 2.4));

  // Reborde grueso de helado raspado contra la pared fría
  float bordePegado = sCurve((rNorm - 0.82) / 0.18) * (0.65 + 0.35 * n2);

  // Relieve orgánico muy sutil para que las cintas se lean limpias y cremosas
  float grumo = (fbm3(q * 6.2 + vec2(3.1, 8.7)) - 0.5) * 0.22;

  float hSorb =
    pliegues * 0.084 +
    estrias * 0.017 +
    lomaCrema * 0.052 +
    centroCopete * 0.072 +
    bordePegado * 0.072 +
    grumo * 0.030;

  float h = mix(hLiq, hSorb, freeze);

  // Máscaras de valle y cresta para contraste de luz y variación de color
  float valleSorb = sCurve((-ondaPliegue - 0.02) * 0.92) * envCentro;
  float crestaSorb = mix(0.68, sCurve((ondaPliegue + 0.18) * 0.78 + lomaCrema * 0.32 - 0.10), envCentro);
  surco = mix(sCurve(-estela * 0.55 - ondasMed * 0.25), valleSorb, freeze);
  cresta = mix(sCurve(estela * 0.45 + ondasMed * 0.20 + 0.12), crestaSorb, freeze);

  return h;
}

// Capa de semillitas oscuras en el plano girado en remolino
vec4 capaPepas(vec2 q, float escala, float cantidad, float freeze, vec3 jugoLin, vec3 L) {
  if (cantidad <= 0.005) return vec4(0.0);

  vec2 uv = q * escala;
  vec2 id = floor(uv);
  vec2 f = fract(uv) - 0.5;
  vec2 rnd = hash22(id + 3.7);
  float vis = hash21(id + 17.3);

  // Umbral de densidad de semillas
  if (vis > cantidad * 0.78) return vec4(0.0);

  vec2 center = (rnd - 0.5) * 0.52;
  vec2 d = f - center;

  // Orientar la semilla a lo largo de la tangente del remolino
  float ang = atan(q.y + 1e-5, q.x) + PI * 0.5 + (rnd.x - 0.5) * 0.9;
  float ca = cos(ang);
  float sa = sin(ang);
  vec2 dr = vec2(ca * d.x + sa * d.y, -sa * d.x + ca * d.y);

  // Forma de gota / óvalo pequeño
  float radio = 0.095 + 0.045 * rnd.y;
  dr.x *= 0.68;
  dr.y *= 1.18;
  float dist = length(dr);
  float mask = 1.0 - sCurve((dist - radio * 0.80) / (radio * 0.35));
  if (mask <= 0.001) return vec4(0.0);

  // Sombreado húmedo de la semilla con pequeño brillo puntual
  vec3 nPepa = normalize(vec3(dr / max(radio, 1e-4) * 0.85, 1.0));
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(nPepa, H), 0.0), 48.0);
  vec3 basePepa = jugoLin * 0.11 + vec3(0.012, 0.006, 0.004);
  vec3 col = basePepa * (0.65 + 0.55 * max(dot(nPepa, L), 0.0)) + vec3(1.0, 0.96, 0.90) * spec * 0.72;

  // En sorbete espeso parte de las pepas quedan semi-hundidas; en jugo algunas se hunden más
  float hundida = mix(0.45 + 0.50 * hash21(id + 61.1), 0.40 + 0.55 * hash21(id + 61.1), freeze);
  return vec4(col, mask * hundida);
}

void main() {
  vec2 p = v_uv * vec2(max(u_aspect, 1.0), max(1.0 / u_aspect, 1.0));
  float r = length(p);

  if (r > R_OUTER + u_px * 1.6) {
    gl_FragColor = vec4(0.0);
    return;
  }

  float alpha = 1.0 - sCurve((r - (R_OUTER - u_px * 0.95)) / (u_px * 1.9));
  vec2 dir = p / max(r, 1e-5);
  vec2 tanDir = vec2(-dir.y, dir.x);
  float theta = atan(p.y + 1e-6, p.x);

  // Iluminación fija arriba a la izquierda
  vec3 L = normalize(vec3(-0.56, 0.62, 0.55));
  vec3 L2 = normalize(vec3(0.68, -0.52, 0.52));
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 H = normalize(L + V);
  vec3 H2 = normalize(L2 + V);

  vec3 col = vec3(0.0);
  float c = clamp(u_cuajado, 0.0, 1.0);
  float vFactor = clamp(u_velocidad / 12.0, 0.0, 1.0);

  // =========================================================================
  // 1. Cobre exterior: labio enrollado, borde martillado y pared interior
  // =========================================================================
  float aRot = theta + u_angulo;
  float nBorde = vnoise(vec2(cos(aRot), sin(aRot)) * 5.0 + 2.0);
  float rContenidoBorde = R_CONTENT + (nBorde - 0.5) * 0.011 * c;

  if (r >= rContenidoBorde) {

    // Paleta cálida y profunda de cobre bruñido en espacio lineal
    vec3 cobreF0 = vec3(1.00, 0.51, 0.245);
    vec3 cobreOsc = vec3(0.065, 0.014, 0.004);
    vec3 cobreMed = vec3(0.46, 0.135, 0.036);

    vec3 N = vec3(0.0, 0.0, 1.0);
    float ao = 1.0;
    float rugosidad = 0.24;
    float factorEscarcha = 0.0;
    float reboteFruta = 0.0;

    if (r >= R_LIP_IN) {
      // Labio exterior enrollado brillante
      float t = (r - R_LIP_IN) / (R_OUTER - R_LIP_IN);
      float curva = (t - 0.44) * 2.0;
      float nz = sqrt(max(1.0 - curva * curva * 0.85, 0.12));
      N = normalize(vec3(dir * curva * 1.15, nz));
      rugosidad = 0.14;
      // Sombra fina donde el labio se une al borde martillado
      ao = 0.52 + 0.48 * sCurve(t / 0.20);
      // Canto externo definido para separar con nitidez del fondo transparente
      ao *= 0.72 + 0.28 * (1.0 - sCurve((t - 0.78) / 0.22));
    } else if (r >= R_RIM_IN) {
      // Borde ancho de cobre martillado
      float t = (r - R_RIM_IN) / (R_LIP_IN - R_RIM_IN);
      vec2 tilt;
      float crest;
      float fVar;
      martillado(r, aRot, tilt, crest, fVar);

      // Perfil suavemente abombado del borde
      float dome = (t - 0.5) * 0.44;
      vec2 tiltMundo = dir * (tilt.y + dome) + tanDir * tilt.x;
      N = normalize(vec3(tiltMundo, 1.0));

      // Estrías concéntricas sutiles de torno
      float torno = sin(r * 520.0 + fVar * 4.0) * 0.028;
      N = normalize(N + vec3(dir * torno, 0.0));

      rugosidad = 0.18 + 0.12 * (1.0 - fVar);
      // Sombra en las uniones entre golpes de martillo y junto a ambos labios
      float sombraLabio = sCurve(t / 0.15) * sCurve((1.0 - t) / 0.17);
      ao = (0.68 + 0.32 * sombraLabio) * (0.82 + 0.18 * (1.0 - crest));
    } else {
      // Pared interior inclinada de cobre + escarcha fina que trepa con cuajado
      float t = (r - rContenidoBorde) / max(R_RIM_IN - rContenidoBorde, 1e-3);
      // La pared interior apunta hacia el centro de la paila
      N = normalize(vec3(-dir * (0.82 - 0.22 * t), 0.57 + 0.24 * t));
      rugosidad = 0.22;

      // Sombra real proyectada por el borde superior izquierdo sobre la pared interior
      float recibeLuz = sCurve((dot(-dir, L.xy) + 0.34) / 0.85);
      ao = mix(0.24, 1.0, recibeLuz) * (0.58 + 0.42 * t);

      // Rebote cálido del color de la fruta sobre la pared baja de cobre
      reboteFruta = (1.0 - t) * (0.30 + 0.70 * recibeLuz) * 0.46;

      // Escarcha blanca tenue e irregular que deja asomar el cobre oscuro
      vec2 qWall = vec2(cos(aRot), sin(aRot)) * (r * 3.8);
      float nEsc1 = fbm3(qWall * 4.2 + vec2(4.2, 1.9));
      float nEsc2 = vnoise(qWall * 18.0 + vec2(9.1, 2.7));
      float alcance = mix(0.05, 0.72, c * c * 0.4 + c * 0.6);
      float mascara = sCurve((alcance - t + (nEsc1 - 0.5) * 0.62) / 0.30);
      float agujeros = sCurve((nEsc2 - 0.24) / 0.66);
      factorEscarcha = mascara * sCurve(c * 2.2) * (0.30 + 0.70 * agujeros);
    }

    // Reflexión anisótropa cálida fija (no gira con angulo)
    vec3 T = normalize(vec3(tanDir, 0.0) - N * dot(vec3(tanDir, 0.0), N));
    float ndl = max(dot(N, L), 0.0);
    float ndl2 = max(dot(N, L2), 0.0);
    float ndh = max(dot(N, H), 0.0);
    float ndh2 = max(dot(N, H2), 0.0);
    float ndv = max(dot(N, V), 0.01);

    // Lóbulo anisótropo tangencial (brillo sedoso propio del cobre torneado)
    float th = dot(T, H);
    float aniso = pow(max(1.0 - th * th, 0.0), mix(20.0, 8.0, rugosidad)) * pow(ndh, 5.5);
    float th2 = dot(T, H2);
    float aniso2 = pow(max(1.0 - th2 * th2, 0.0), 11.0) * pow(ndh2, 5.0);

    // Entorno con alto contraste cálido/oscuro para aspecto metálico realista
    float dirLuz = dot(reflect(-V, N).xy, normalize(L.xy));
    vec3 env = mix(vec3(0.09, 0.022, 0.006), vec3(1.12, 0.54, 0.25), sCurve(dirLuz * 0.62 + 0.46));
    env += vec3(0.95, 0.52, 0.24) * pow(max(dirLuz, 0.0), 4.5) * 0.58;

    float fresnel = 0.22 + 0.78 * pow(1.0 - ndv, 4.0);
    vec3 specKey = mix(cobreF0, vec3(1.0, 0.86, 0.68), 0.28) * pow(ndh, mix(115.0, 28.0, rugosidad)) * 2.25;
    vec3 specFill = cobreF0 * pow(ndh2, 24.0) * 0.36;
    vec3 specAniso = mix(cobreF0, vec3(1.0, 0.84, 0.60), 0.22) * (aniso * 1.05 + aniso2 * 0.24);

    col = mix(cobreOsc, cobreMed, ndl * 0.78 + ndl2 * 0.22 + 0.05);
    col = mix(col, env * cobreF0, 0.56 * fresnel + 0.20);
    col += (specKey + specFill + specAniso) * (0.40 + 0.60 * ao);
    col *= ao;

    // Color reflejado del jugo/sorbete en la pared inferior de cobre
    if (reboteFruta > 0.001) {
      vec3 frutaBounce = mix(u_jugo, u_crema, 0.25 * c);
      col += frutaBounce * reboteFruta * (0.45 + 0.55 * ndl);
    }

    // Mezcla con escarcha blanca cristalina sobre la pared interior
    if (factorEscarcha > 0.001) {
      float luzEsc = sCurve((dot(-dir, L.xy) + 0.50) / 1.0);
      vec2 qChispa = vec2(cos(aRot), sin(aRot)) * (r * 165.0);
      float chispa = pow(hash21(floor(qChispa)), 20.0);
      vec3 colEsc = mix(vec3(0.46, 0.56, 0.68), vec3(0.98, 0.97, 0.96), luzEsc);
      colEsc += vec3(1.0) * chispa * (0.42 + 0.82 * luzEsc);
      col = mix(col, colEsc, clamp(factorEscarcha, 0.0, 0.76));
    }

    // Borde interior biselado brillante entre el martillado y la pared
    float bisel = exp(-pow((r - R_RIM_IN) / 0.009, 2.0));
    float luzBisel = 0.26 + 0.74 * sCurve(dot(dir, -L.xy) * 0.72 + 0.48);
    col += mix(cobreF0, vec3(1.0, 0.85, 0.62), 0.25) * bisel * luzBisel * 0.52;

    // Sombra interior fina junto al borde del contenido
    float sombraContenido = sCurve((r - rContenidoBorde) / 0.015);
    col *= mix(0.54, 1.0, sombraContenido);
  } else {
    // =========================================================================
    // 2. Contenido: jugo líquido -> sorbete espeso con relieve real
    // =========================================================================
    float rNorm = clamp(r / R_CONTENT, 0.0, 1.0);

    float surco0, cresta0, n0, aSwirl;
    float h0 = alturaContenido(p, c, vFactor, u_tiempo, surco0, cresta0, n0, aSwirl);

    // Normal calculada por diferencias finitas (3 evaluaciones totales)
    float eps = max(u_px * 1.45, 0.0042);
    float dummy1, dummy2, dummy3, dummy4;
    float hx = alturaContenido(p + vec2(eps, 0.0), c, vFactor, u_tiempo, dummy1, dummy2, dummy3, dummy4);
    float hy = alturaContenido(p + vec2(0.0, eps), c, vFactor, u_tiempo, dummy1, dummy2, dummy3, dummy4);

    // Fracción local de cuajado (igual que en alturaContenido) para sombrear
    float empujePared = sCurve((rNorm - 0.14) / 0.84);
    float umbral = (1.0 - c) * 1.44 - 0.14;
    float freeze = sCurve((empujePared + (n0 - 0.5) * 0.28 - (umbral - 0.23)) / 0.46);

    float fuerzaRelieve = mix(0.92, 1.72, freeze);
    vec2 grad = vec2(hx - h0, hy - h0) / eps;
    vec3 N = normalize(vec3(-grad * fuerzaRelieve, 1.0));

    // Coordenada de remolino periódica para micro-cristales y pepas
    vec2 q = rNorm * vec2(cos(aSwirl), sin(aSwirl));

    // Variación rica de color dentro de la misma fruta (nunca gris ni apagado)
    float veta = vnoise(q * 5.8 + vec2(n0 * 1.4, -n0 * 0.9));
    float mezclaCremaLiq = sCurve(cresta0 * 0.55 + veta * 0.35 - 0.36) * 0.24;
    float mezclaCremaSorb = clamp(cresta0 * 0.82 + veta * 0.28 - surco0 * 0.52, 0.0, 1.0);
    float mezclaCrema = mix(mezclaCremaLiq, mezclaCremaSorb, freeze);

    // Las orillas pegadas a la pared son ligeramente más escarchadas/cremosas
    mezclaCrema = clamp(mezclaCrema + sCurve((rNorm - 0.86) / 0.14) * freeze * 0.18, 0.0, 1.0);

    vec3 baseColor = mix(u_jugo, u_crema, mezclaCrema);
    // Vetas y sombras oscuras saturadas (evita que tonos cálidos se vuelvan marrones)
    vec3 deepColor = mix(u_jugo * 0.46, pow(max(u_jugo, vec3(1e-4)), vec3(1.26)) * 0.54, 0.65);
    baseColor = mix(baseColor, pow(max(baseColor, vec3(1e-4)), vec3(1.16)) * 0.82, surco0 * mix(0.22, 0.48, freeze));

    // Semillitas oscuras que siguen el remolino
    vec4 pepa1 = capaPepas(q, 8.6, u_pepas, freeze, u_jugo, L);
    vec4 pepa2 = capaPepas(q * 1.08 + vec2(2.7, -1.9), 11.4, u_pepas * 0.65, freeze, u_jugo, L);
    if (pepa2.a > 0.001) {
      baseColor = mix(baseColor, pepa2.rgb, pepa2.a * mix(0.55, 0.48, freeze));
    }
    if (pepa1.a > 0.001) {
      baseColor = mix(baseColor, pepa1.rgb, pepa1.a * mix(0.86, 0.94, freeze));
    }

    // Luz envuelta (wrap lighting) para aspecto jugoso y translúcido
    float ndlRaw = dot(N, L);
    float wrap = mix(0.26, 0.48, freeze);
    float diff = clamp((ndlRaw + wrap) / (1.0 + wrap), 0.0, 1.0);
    float ndl2 = max(dot(N, L2), 0.0);
    float ndh = max(dot(N, H), 0.0);
    float ndv = max(dot(N, V), 0.01);

    // Oclusión suave en los surcos y sombra de la pared superior izquierda
    float aoSurco = 1.0 - surco0 * mix(0.10, 0.42, freeze);
    float sombraPared = 1.0 - sCurve((rNorm - 0.66) / 0.34) * sCurve((dot(dir, L.xy) + 0.12) / 0.95) * 0.48;
    float luzTotal = clamp(diff * 0.92 + ndl2 * 0.12, 0.0, 1.15) * aoSurco * sombraPared;

    col = mix(deepColor, baseColor * 1.10, sCurve(luzTotal));

    // Dispersión subsuperficial cálida en crestas iluminadas del sorbete
    float sss = pow(clamp(1.0 - abs(ndlRaw - 0.16), 0.0, 1.0), 2.2) * cresta0 * freeze * sombraPared;
    col += mix(u_jugo, u_crema, 0.58) * sss * 0.34;

    // Reflejo cálido discreto del cobre junto al borde inferior derecho
    float reboteCobre = sCurve((rNorm - 0.84) / 0.16) * sCurve(dot(-dir, L.xy) * 0.6 + 0.48);
    col += vec3(0.95, 0.42, 0.16) * reboteCobre * mix(0.14, 0.10, freeze);

    // Reflejos especulares: espejo nítido en jugo líquido, brillo húmedo doble en sorbete
    float fresnel = pow(1.0 - ndv, 4.0);
    vec3 R = reflect(-V, N);

    // Ventana/softbox fija arriba a la izquierda para reflejo líquido apetitoso
    vec2 winDir = R.xy - vec2(-0.34, 0.38);
    float ventana = exp(-dot(winDir, winDir) * mix(26.0, 32.0, freeze));
    float specDuro = pow(ndh, mix(260.0, 145.0, freeze));
    float specHumedo = pow(ndh, mix(58.0, 28.0, freeze));

    float brilloPepa = max(pepa1.a, pepa2.a);
    vec3 tintHumedo = mix(vec3(1.0, 0.96, 0.90), mix(vec3(1.0), u_crema, 0.32), freeze);

    vec3 specLiq = vec3(1.0, 0.97, 0.93) * (specDuro * 1.85 + ventana * 0.72 + fresnel * 0.24);
    vec3 specSorb =
      vec3(1.0, 0.98, 0.94) * (specDuro * 0.92 + ventana * 0.14) +
      tintHumedo * (specHumedo * 0.26 + fresnel * 0.14);

    col += mix(specLiq, specSorb, freeze) * (0.48 + 0.52 * sombraPared) * (1.0 - 0.35 * brilloPepa);

    // Cristales finos de hielo sobre las crestas del sorbete
    if (freeze > 0.08) {
      float cel = hash21(floor(q * 102.0));
      float chispa = pow(cel, 28.0) * cresta0 * sCurve(ndlRaw * 1.2 + 0.25);
      col += vec3(1.0, 0.99, 0.97) * chispa * freeze * 1.05 * sombraPared;
    }

    // Sutil reborde helado justo donde el contenido toca la pared interior
    float escarchaContacto = sCurve((rNorm - 0.942) / 0.058) * sCurve(c * 1.8) * (0.50 + 0.50 * n0);
    col = mix(col, mix(u_crema, vec3(0.98, 0.97, 0.96), 0.42), escarchaContacto * 0.38);

    // Transición suave (antialias) contra la pared de cobre
    float bordeSuave = sCurve((rContenidoBorde - r) / (u_px * 1.8));
    col = mix(col * 0.84, col, bordeSuave);
  }

  vec3 finalLin = toneMapFruta(max(col, vec3(0.0)));
  vec3 finalSrgb = pow(max(finalLin, vec3(1e-4)), vec3(1.0 / 2.2));
  gl_FragColor = vec4(clamp(finalSrgb, 0.0, 1.0) * alpha, alpha);
}
`;

const TAU = Math.PI * 2;
const TIEMPO_CICLO = TAU * 100;

function srgbALineal(c) {
  return [
    Math.pow(Math.min(1, Math.max(0, c[0])), 2.2),
    Math.pow(Math.min(1, Math.max(0, c[1])), 2.2),
    Math.pow(Math.min(1, Math.max(0, c[2])), 2.2),
  ];
}

function compilarShader(gl, tipo, fuente) {
  const shader = gl.createShader(tipo);
  if (!shader) return null;
  gl.shaderSource(shader, fuente);
  gl.compileShader(shader);
  return shader; // el error se detecta al enlazar: consultar aquí bloquearía la página
}

export function crearPaila(canvas) {
  if (!canvas) return null;

  const opciones = {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
  };
  const gl = canvas.getContext('webgl', opciones) || canvas.getContext('experimental-webgl', opciones);
  if (!gl) return null;

  let programa = null;
  let buffer = null;
  let uniformes = null;
  let perdido = false;
  let compilando = null;
  const paralelo = gl.getExtension('KHR_parallel_shader_compile');

  const estadoSabor = {
    jugo: srgbALineal([0.62, 0.03, 0.30]),
    crema: srgbALineal([0.80, 0.12, 0.44]),
    pepas: 0.5,
  };

  function crearRecursos() {
    const vs = compilarShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compilarShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return false;
    }

    const prog = gl.createProgram();
    if (!prog) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return false;
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    compilando = prog;
    return true;
  }

  // Compilar tarda unos 2 s en Windows; se espera sin congelar la página
  function terminarRecursos() {
    const prog = compilando;
    if (paralelo && !gl.getProgramParameter(prog, paralelo.COMPLETION_STATUS_KHR)) return false;
    compilando = null;
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('Paila:', gl.getProgramInfoLog(prog));
      gl.deleteProgram(prog);
      return false;
    }

    const buf = gl.createBuffer();
    if (!buf) {
      gl.deleteProgram(prog);
      return false;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    const aPos = gl.getAttribLocation(prog, 'a_pos');
    gl.useProgram(prog);
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    programa = prog;
    buffer = buf;
    uniformes = {
      aspect: gl.getUniformLocation(prog, 'u_aspect'),
      px: gl.getUniformLocation(prog, 'u_px'),
      angulo: gl.getUniformLocation(prog, 'u_angulo'),
      velocidad: gl.getUniformLocation(prog, 'u_velocidad'),
      cuajado: gl.getUniformLocation(prog, 'u_cuajado'),
      tiempo: gl.getUniformLocation(prog, 'u_tiempo'),
      jugo: gl.getUniformLocation(prog, 'u_jugo'),
      crema: gl.getUniformLocation(prog, 'u_crema'),
      pepas: gl.getUniformLocation(prog, 'u_pepas'),
    };

    gl.disable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.viewport(0, 0, canvas.width || 1, canvas.height || 1);
    return true;
  }

  if (!crearRecursos()) return null;

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    perdido = true;
    compilando = null;
    programa = null;
    buffer = null;
    uniformes = null;
  });

  canvas.addEventListener('webglcontextrestored', () => {
    perdido = false;
    crearRecursos();
  });

  function setSabor({ jugo, crema, pepas } = {}) {
    if (jugo) estadoSabor.jugo = srgbALineal(jugo);
    if (crema) estadoSabor.crema = srgbALineal(crema);
    if (typeof pepas === 'number') estadoSabor.pepas = Math.min(1, Math.max(0, pepas));
  }

  function redimensionar(cssAncho, cssAlto, dpr = 1) {
    const escala = Math.min(Math.max(Number(dpr) || 1, 0.5), 1.5);
    const w = Math.max(1, Math.round(cssAncho * escala));
    const h = Math.max(1, Math.round(cssAlto * escala));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    if (!perdido) {
      gl.viewport(0, 0, w, h);
    }
  }

  function dibujar({ angulo = 0, velocidad = 0, cuajado = 0, tiempo = 0 } = {}) {
    if (perdido) return false;
    if (compilando) terminarRecursos();
    if (!programa) return false;

    const w = Math.max(1, canvas.width);
    const h = Math.max(1, canvas.height);
    const angMod = ((angulo % TAU) + TAU) % TAU;
    const tMod = ((tiempo % TIEMPO_CICLO) + TIEMPO_CICLO) % TIEMPO_CICLO;
    const vel = Math.min(16, Math.max(0, velocidad));
    const cuaj = Math.min(1, Math.max(0, cuajado));

    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(programa);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);

    gl.uniform1f(uniformes.aspect, w / h);
    gl.uniform1f(uniformes.px, 2 / Math.min(w, h));
    gl.uniform1f(uniformes.angulo, angMod);
    gl.uniform1f(uniformes.velocidad, vel);
    gl.uniform1f(uniformes.cuajado, cuaj);
    gl.uniform1f(uniformes.tiempo, tMod);
    gl.uniform3fv(uniformes.jugo, estadoSabor.jugo);
    gl.uniform3fv(uniformes.crema, estadoSabor.crema);
    gl.uniform1f(uniformes.pepas, estadoSabor.pepas);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return true;
  }

  return { setSabor, dibujar, redimensionar };
}
