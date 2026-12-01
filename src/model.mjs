export const LAYER_IDS = Object.freeze(['A', 'B', 'C', 'D', 'E', 'F']);
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u;
const MAX_LENGTH = 64;

export class InputError extends Error {
  constructor(field, message) {
    super(message);
    this.name = 'InputError';
    this.field = field;
  }
}

function bounded(value, min, max, field, label) {
  if (typeof value !== 'number' && typeof value !== 'string') {
    throw new InputError(field, `${label}に数値を入力してください。`);
  }
  const text = String(value);
  if (text.length > MAX_LENGTH || text.trim() !== text || !DECIMAL.test(text)) {
    throw new InputError(field, `${label}は半角の数値で入力してください（${MAX_LENGTH}文字以内）。`);
  }
  const number = Number(text);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new InputError(field, `${label}は ${min}〜${max} の範囲で入力してください。`);
  }
  if (number === 0 && /[1-9]/u.test(text.split(/[eE]/u, 1)[0])) {
    throw new InputError(field, `${label}が小さすぎて数値で表現できません。`);
  }
  return number === 0 ? 0 : number;
}

// A fixed summation order keeps the total independent of physical layer order.
function resistanceSum(layers) {
  return layers.map(layer => layer.resistance).sort((a, b) => a - b).reduce((sum, r) => sum + r, 0);
}

export function solveWall({ left, right, layers }) {
  const tl = bounded(left, -273.15, 10000, 'temp-left', '左表面温度（°C）');
  const tr = bounded(right, -273.15, 10000, 'temp-right', '右表面温度（°C）');
  if (!Array.isArray(layers) || layers.length < 1 || layers.length > LAYER_IDS.length) {
    throw new InputError('layer-add', '層数は 1〜6 にしてください。');
  }
  const seen = new Set();
  const parsed = layers.map((layer, index) => {
    const id = layer?.id;
    if (!LAYER_IDS.includes(id) || seen.has(id)) {
      throw new InputError('layer-add', `${index + 1} 番目の層の識別子を確認してください。`);
    }
    seen.add(id);
    const thicknessMm = bounded(layer.thicknessMm, 0.1, 1000, `${id}-thickness`, `層 ${id} の厚さ（mm）`);
    const conductivity = bounded(layer.conductivity, 0.001, 5000, `${id}-conductivity`, `層 ${id} の熱伝導率（W/(m·K)）`);
    return { id, thicknessMm, conductivity, resistance: (thicknessMm / 1000) / conductivity };
  });
  const totalResistance = resistanceSum(parsed);
  const equal = tl === tr;
  const flux = equal ? 0 : (tl - tr) / totalResistance;
  if (!equal && flux === 0) {
    throw new InputError('temp-right', '左右の温度差が小さすぎて熱流束を表現できません。');
  }
  const nodes = [{ xMm: 0, temperature: tl, fraction: 0 }];
  let cumulative = 0;
  const solved = parsed.map((layer, index) => {
    const start = nodes[index];
    const last = index === parsed.length - 1;
    const xMm = start.xMm + layer.thicknessMm;
    cumulative += layer.resistance;
    const fraction = last ? 1 : cumulative / totalResistance;
    let temperature = tr;
    if (!equal && !last) {
      // Evaluate from the nearer end in resistance coordinates to reduce cancellation.
      temperature = fraction <= 0.5
        ? tl - flux * cumulative
        : tr + flux * resistanceSum(parsed.slice(index + 1));
    }
    const gradient = equal ? 0 : -flux / layer.conductivity;
    const deltaT = equal ? 0 : -flux * layer.resistance;
    if (!equal && (gradient === 0 || deltaT === 0)) {
      throw new InputError('temp-right', `左右の温度差が小さすぎて層 ${layer.id} の変化を表現できません。`);
    }
    nodes.push({ xMm, temperature, fraction });
    return { ...layer, xLeftMm: start.xMm, xRightMm: xMm, tLeft: start.temperature, tRight: temperature, gradient, deltaT, flux };
  });
  return { left: tl, right: tr, totalResistance, totalThicknessMm: nodes.at(-1).xMm, flux, nodes, layers: solved };
}

export function formatNumber(value, signed = false) {
  if (value === 0) return '0';
  const magnitude = Math.abs(value);
  const compact = Number(value.toPrecision(7));
  const text = magnitude < 0.001 || magnitude >= 1e6 ? compact.toExponential() : String(compact);
  return signed && value > 0 ? `+${text}` : text;
}
