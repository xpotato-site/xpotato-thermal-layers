import { formatNumber as fmt, InputError, LAYER_IDS, solveWall } from './model.mjs';

const byId = id => document.getElementById(id);
const editors = byId('editors');
const add = byId('layer-add');
const results = byId('results');
const resultsJump = byId('results-jump');
const status = byId('status');
const graph = byId('wall-graph');
const leftInput = byId('temp-left');
const rightInput = byId('temp-right');
const rows = () => Array.from(editors.children);
let hoveredId = null;

function editor(id, thickness, conductivity) {
  const row = byId('editor-template').content.firstElementChild.cloneNode(true);
  row.dataset.id = id;
  row.querySelector('legend').textContent = `層 ${id}`;
  for (const [key, value] of [['thickness', thickness], ['conductivity', conductivity]]) {
    const input = row.querySelector(`[data-${key}]`);
    input.id = `${id}-${key}`;
    input.value = value;
  }
  for (const [selector, action] of [['[data-move="up"]', '左へ移動（上へ）'], ['[data-move="down"]', '右へ移動（下へ）'], ['[data-remove]', '削除']]) {
    row.querySelector(selector).setAttribute('aria-label', `層 ${id} を${action}`);
  }
  return row;
}

function updateControls() {
  const ordered = rows();
  ordered.forEach((row, index) => {
    row.querySelector('[data-move="up"]').disabled = index === 0;
    row.querySelector('[data-move="down"]').disabled = index === ordered.length - 1;
    row.querySelector('[data-remove]').disabled = ordered.length === 1;
  });
  add.disabled = ordered.length === LAYER_IDS.length;
}

function svg(tag, attributes = {}, text) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
}

function plot(model) {
  const leftX = 72;
  const rightX = 380;
  const topY = 86;
  const bottomY = 166;
  const points = model.nodes.map(node => {
    const x = leftX + (rightX - leftX) * (node.xMm / model.totalThicknessMm);
    // The temperature interpolation fraction is the cumulative resistance fraction.
    // Using it directly preserves the profile even for nearly equal surface temperatures.
    let y = (topY + bottomY) / 2;
    if (model.flux > 0) y = topY + (bottomY - topY) * node.fraction;
    if (model.flux < 0) y = bottomY - (bottomY - topY) * node.fraction;
    return { x, y };
  });
  const parts = [
    svg('title', { id: 'graph-title' }, '壁の断面と厚さ方向の温度分布'),
    svg('desc', { id: 'graph-desc' }, `層順は ${model.layers.map(layer => layer.id).join('、')}。点は左右の表面と層の境界です。温度と位置の数値は図の下にあります。`),
    svg('line', { class: 'axis', x1: leftX, x2: rightX, y1: 194, y2: 194 }),
    svg('polygon', { class: 'axis-arrow', points: '380,191 386,194 380,197' }),
    svg('text', { x: leftX, y: 213 }, '0'),
    svg('text', { x: 200, y: 213, 'text-anchor': 'middle' }, '位置 x（mm）'),
    svg('text', { x: rightX, y: 213, 'text-anchor': 'end' }, fmt(model.totalThicknessMm))
  ];
  for (const point of points) {
    parts.push(svg('line', { class: 'guide', x1: point.x, x2: point.x, y1: 36, y2: 194 }));
  }
  parts.push(svg('text', { x: 4, y: 58, 'text-anchor': 'start', textLength: leftX - 12, lengthAdjust: 'spacingAndGlyphs' }, '温度（°C）'));
  parts.push(svg('line', { class: 'axis', x1: leftX, x2: leftX, y1: topY, y2: bottomY }));
  const high = Math.max(model.left, model.right);
  const low = Math.min(model.left, model.right);
  const ticks = high === low ? [[high, (topY + bottomY) / 2]] : [[high, topY], [low, bottomY]];
  for (const [temperature, y] of ticks) {
    const decimal = String(temperature);
    const scientific = temperature.toExponential();
    const label = decimal.length > 7 && scientific.length < decimal.length ? scientific : decimal;
    // Use the clear space above or below the profile for values wider than the gutter.
    const wide = label.length > 4;
    const dy = wide ? (y === bottomY ? 18 : -7) : 5;
    parts.push(svg('line', { class: 'axis', x1: leftX - 7, x2: leftX, y1: y, y2: y }));
    parts.push(svg('text', {
      class: 'tick-value', x: wide ? leftX - 7 : leftX - 11, y, dy,
      'text-anchor': wide ? 'start' : 'end'
    }, label));
  }
  model.layers.forEach((layer, i) => {
    const a = points[i];
    const b = points[i + 1];
    const width = b.x - a.x;
    parts.push(svg('rect', { 'data-wall-band': layer.id, 'data-id': layer.id, x: a.x, width, y: 10, height: 26 }));
    if (width >= 22) parts.push(svg('text', { class: 'band-label', x: a.x + width / 2, y: 28, 'text-anchor': 'middle' }, layer.id));
    parts.push(svg('line', { 'data-profile-segment': layer.id, 'data-id': layer.id, x1: a.x, x2: b.x, y1: a.y, y2: b.y }));
  });
  for (const point of points) parts.push(svg('circle', { class: 'node', cx: point.x, cy: point.y, r: 2.8 }));
  graph.replaceChildren(...parts);
  byId('interface-values').replaceChildren(...model.layers.slice(1).map((layer, i) =>
    html('li', `${model.layers[i].id}・${layer.id} の境界（x = ${fmt(layer.xLeftMm)} mm） ${fmt(layer.tLeft)} °C`)
  ));
}

function html(tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

function card(layer) {
  const article = document.createElement('article');
  article.className = 'layer-result';
  article.tabIndex = 0;
  Object.assign(article.dataset, {
    layer: layer.id, id: layer.id, thicknessMm: layer.thicknessMm,
    interfaceLeft: layer.tLeft, interfaceRight: layer.tRight, gradient: layer.gradient,
    flux: layer.flux, deltaT: layer.deltaT
  });
  const heading = html('h4', `層 ${layer.id}`);
  heading.id = `result-${layer.id}`;
  article.setAttribute('aria-labelledby', heading.id);
  const position = html('p', `位置 ${fmt(layer.xLeftMm)} 〜 ${fmt(layer.xRightMm)} mm`);
  position.className = 'position';
  const list = document.createElement('dl');
  for (const [label, value] of [
    ['厚さ L', `${fmt(layer.thicknessMm)} mm`], ['熱伝導率 k', `${fmt(layer.conductivity)} W/(m·K)`],
    ['左端温度', `${fmt(layer.tLeft)} °C`], ['右端温度', `${fmt(layer.tRight)} °C`],
    ['温度変化 ΔT', `${fmt(layer.deltaT, true)} K`], ['傾き −q″/k', `${fmt(layer.gradient, true)} K/m`],
    ['熱流束 q″', `${fmt(layer.flux, true)} W/m²`], ['熱抵抗 R″', `${fmt(layer.resistance)} m²·K/W`]
  ]) {
    const group = document.createElement('div');
    group.append(html('dt', label), html('dd', value));
    list.append(group);
  }
  article.append(heading, position, list);
  return article;
}

function layerIdOf(target) {
  return target?.closest?.('[data-id]')?.dataset.id ?? null;
}

function highlight(id = hoveredId ?? layerIdOf(document.activeElement)) {
  for (const element of document.querySelectorAll('[data-id]')) {
    element.classList.toggle('is-linked', element.dataset.id === id);
  }
}

function refresh() {
  for (const input of document.querySelectorAll('input[aria-invalid]')) {
    input.removeAttribute('aria-invalid');
    input.setAttribute('aria-describedby', 'limits');
  }
  let model;
  try {
    model = solveWall({ left: leftInput.value, right: rightInput.value, layers: rows().map(row => ({
      id: row.dataset.id, thicknessMm: row.querySelector('[data-thickness]').value,
      conductivity: row.querySelector('[data-conductivity]').value
    })) });
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    results.hidden = true;
    resultsJump.hidden = true;
    const field = byId(error.field);
    field?.setAttribute('aria-invalid', 'true');
    field?.setAttribute('aria-describedby', 'status limits');
    status.textContent = error.message;
    return;
  }
  status.textContent = '';
  const flux = byId('heat-flux');
  flux.dataset.value = String(model.flux);
  flux.textContent = fmt(model.flux, true);
  byId('direction').textContent = model.flux > 0 ? '左から右 →' : model.flux < 0 ? '← 右から左' : '熱流なし（等温）';
  byId('total-r').textContent = fmt(model.totalResistance);
  byId('surface-left').textContent = `${model.left} °C`;
  byId('surface-right').textContent = `${model.right} °C`;
  plot(model);
  byId('layer-results').replaceChildren(...model.layers.map(card));
  results.hidden = false;
  resultsJump.hidden = false;
  highlight();
}

for (const event of ['pointerover', 'pointerout']) {
  document.addEventListener(event, e => {
    hoveredId = layerIdOf(event === 'pointerover' ? e.target : e.relatedTarget);
    highlight();
  });
}
document.addEventListener('focusin', e => { hoveredId = null; highlight(layerIdOf(e.target)); });
document.addEventListener('focusout', e => highlight(layerIdOf(e.relatedTarget)));
for (const target of [leftInput, rightInput, editors]) target.addEventListener('input', refresh);
byId('swap-sides').addEventListener('click', () => {
  [leftInput.value, rightInput.value] = [rightInput.value, leftInput.value];
  refresh();
});
add.addEventListener('click', () => {
  const used = new Set(rows().map(row => row.dataset.id));
  const id = LAYER_IDS.find(letter => !used.has(letter));
  if (!id) return;
  const row = editor(id, '10', '1');
  editors.append(row);
  updateControls();
  row.querySelector('[data-thickness]').focus();
  refresh();
});
editors.addEventListener('click', e => {
  const button = e.target.closest('button');
  if (!button || button.disabled) return;
  const row = button.closest('[data-editor-row]');
  const ordered = rows();
  const index = ordered.indexOf(row);
  let focusTarget;
  if (button.hasAttribute('data-remove')) {
    const neighbor = ordered[index + 1] ?? ordered[index - 1];
    row.remove();
    focusTarget = neighbor.querySelector('[data-thickness]');
  } else {
    const up = button.dataset.move === 'up';
    if (up) editors.insertBefore(row, ordered[index - 1]);
    else editors.insertBefore(ordered[index + 1], row);
    focusTarget = button;
  }
  updateControls();
  if (focusTarget.disabled) focusTarget = row.querySelector('[data-move]:enabled');
  focusTarget.focus();
  refresh();
});
editors.append(editor('A', '10', '2'), editor('B', '30', '.5'));
updateControls();
refresh();
