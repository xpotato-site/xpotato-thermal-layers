import { formatNumber as fmt, InputError, LAYER_IDS, solveWall } from './model.mjs';

const byId = id => document.getElementById(id);
const editors = byId('editors');
const add = byId('layer-add');
const reverse = byId('reverse-order');
const comparison = byId('comparison');
const results = byId('results');
const resultsJump = byId('results-jump');
const status = byId('status');
const leftInput = byId('temp-left');
const rightInput = byId('temp-right');
const rows = () => Array.from(editors.children);
let currentModel = null;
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
  for (const [selector, action] of [['[data-move=up]', '左へ移動（上へ）'], ['[data-move=down]', '右へ移動（下へ）'], ['[data-remove]', '削除']]) {
    row.querySelector(selector).setAttribute('aria-label', `層 ${id} を${action}`);
  }
  return row;
}

function updateControls(ordered) {
  ordered.forEach((row, index) => {
    row.querySelector('[data-move=up]').disabled = index === 0;
    row.querySelector('[data-move=down]').disabled = index === ordered.length - 1;
    row.querySelector('[data-remove]').disabled = ordered.length === 1;
  });
  add.disabled = ordered.length === LAYER_IDS.length;
}

function html(tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

function svg(tag, attributes, text) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  if (text !== undefined) element.textContent = text;
  return element;
}

function tickText(temperature) {
  const decimal = String(temperature);
  const scientific = temperature.toExponential();
  return decimal.length > 7 && scientific.length < decimal.length ? scientific : decimal;
}

function plot(graph, model, domain, title, description) {
  const leftX = 72;
  const rightX = 380;
  const topY = 86;
  const bottomY = 166;
  const middleY = (topY + bottomY) / 2;
  const points = model.nodes.map((node, i) => {
    const x = i === model.layers.length ? rightX : leftX + (rightX - leftX) * (node.xMm / domain.totalThicknessMm);
    // Resistance fractions retain the profile when endpoint temperatures are nearly equal.
    let y = middleY;
    if (domain.flux > 0) y = topY + (bottomY - topY) * node.fraction;
    if (domain.flux < 0) y = bottomY - (bottomY - topY) * node.fraction;
    return { x, y };
  });
  const [titleId, descId] = graph.getAttribute('aria-labelledby').split(' ');
  const parts = [
    svg('title', { id: titleId }, title),
    svg('desc', { id: descId }, description),
    svg('line', { class: 'axis', x1: leftX, x2: rightX, y1: 194, y2: 194 }),
    svg('polygon', { class: 'axis-arrow', points: '380,191 386,194 380,197' }),
    svg('text', { x: leftX, y: 213 }, '0'),
    svg('text', { x: (leftX + rightX) / 2, y: 213, 'text-anchor': 'middle' }, 'x (mm)'),
    svg('text', { x: rightX, y: 213, 'text-anchor': 'end' }, fmt(domain.totalThicknessMm))
  ];
  for (const point of points) {
    parts.push(svg('line', { class: 'guide', x1: point.x, x2: point.x, y1: 36, y2: 194 }));
  }
  parts.push(svg('text', { x: leftX - 9, y: 58, 'text-anchor': 'end' }, 'T (°C)'));
  parts.push(svg('line', { class: 'axis', x1: leftX, x2: leftX, y1: topY, y2: bottomY }));
  const high = Math.max(domain.left, domain.right);
  const low = Math.min(domain.left, domain.right);
  const ticks = high === low ? [[tickText(high), middleY]] : [[tickText(high), topY], [tickText(low), bottomY]];
  for (const [label, y] of ticks) {
    const wide = label.length > 4;
    parts.push(svg('line', { class: 'axis', x1: leftX - 7, x2: leftX, y1: y, y2: y }));
    parts.push(svg('text', {
      class: 'tick-value', x: wide ? leftX - 7 : leftX - 11, y,
      dy: wide ? (y === bottomY ? 20 : -7) : 5, 'text-anchor': wide ? 'start' : 'end'
    }, label));
  }
  model.layers.forEach((layer, i) => {
    const a = points[i];
    const b = points[i + 1];
    const width = b.x - a.x;
    parts.push(svg('rect', { 'data-wall-band': layer.id, 'data-id': layer.id, x: a.x, width, y: 10, height: 26 }));
    if (i > 0 && width > 3 && a.x - points[i - 1].x > 3) {
      parts.push(svg('line', { class: 'band-seam', x1: a.x, x2: a.x, y1: 10, y2: 36 }));
    }
    const full = `${layer.id} ${fmt(layer.deltaT, true)} K`;
    if (width >= 22) {
      const label = width >= full.length * 11.2 + 8 ? full : layer.id;
      parts.push(svg('text', { class: 'band-label', x: a.x + width / 2, y: 29, 'text-anchor': 'middle' }, label));
    }
    parts.push(svg('line', { 'data-profile-segment': layer.id, 'data-id': layer.id, x1: a.x, x2: b.x, y1: a.y, y2: b.y }));
  });
  for (const point of points) parts.push(svg('circle', { class: 'node', cx: point.x, cy: point.y, r: 3.2 }));
  // Use the open side of a single interface. Longer readouts stay in the HTML list.
  if (model.layers.length === 2 && ticks.every(([label]) => label.length <= 4)) {
    const temperature = fmt(model.nodes[1].temperature);
    if (temperature.length <= 8) {
      const point = points[1];
      const toRight = rightX - point.x >= point.x - leftX;
      const below = toRight ? model.flux < 0 : model.flux > 0;
      parts.push(svg('text', {
        class: 'interface-label', x: point.x + (toRight ? 9 : -9), y: point.y + (below ? 20 : -8),
        'text-anchor': toRight ? 'start' : 'end'
      }, `${temperature} °C`));
    }
  }
  graph.replaceChildren(...parts);
}

function renderSection(section, model, domain, phase, paired) {
  const order = model.layers.map(layer => layer.id).join(' → ');
  const signedFlux = fmt(model.flux, true);
  section.querySelector('[data-phase]').textContent = phase;
  section.querySelector('[data-role=order]').textContent = order;
  section.querySelector('[data-flux-label]').textContent = paired ? '共通 q″' : '熱流束 q″';
  const flux = section.querySelector('[data-role=flux]');
  flux.dataset.value = String(model.flux);
  flux.textContent = signedFlux;

  const interfaces = model.layers.slice(1).map((layer, i) => {
    const item = document.createElement('li');
    item.dataset.role = `interface-${i + 1}`;
    item.dataset.xMm = String(layer.xLeftMm);
    item.dataset.temperature = String(layer.tLeft);
    item.append(html('span', `${model.layers[i].id}・${layer.id} 界面`), ' ',
      html('span', `x = ${fmt(layer.xLeftMm)} mm`), ' ', html('strong', `${fmt(layer.tLeft)} °C`));
    return item;
  });
  if (!interfaces.length) interfaces.push(html('li', '1 層のため内部の界面なし'));
  section.querySelector('.interfaces').replaceChildren(...interfaces);
  const description = `左表面 ${model.left} °C、右表面 ${model.right} °C。右向きを正とする熱流束 ${signedFlux} W/m²。${interfaces.map(item => item.textContent).join('。')}。`;
  plot(section.querySelector('svg'), model, domain, `${phase}の壁断面と温度分布　${order}`, description);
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

function refresh(previous = null) {
  const ordered = rows();
  updateControls(ordered);
  byId('before')?.remove();
  comparison.dataset.state = 'single';
  for (const field of document.querySelectorAll('[aria-invalid=true]')) {
    field.removeAttribute('aria-invalid');
    field.setAttribute('aria-describedby', 'limits');
  }
  let model;
  try {
    model = solveWall({ left: leftInput.value, right: rightInput.value, layers: ordered.map(row => ({
      id: row.dataset.id, thicknessMm: row.querySelector('[data-thickness]').value,
      conductivity: row.querySelector('[data-conductivity]').value
    })) });
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    currentModel = null;
    reverse.disabled = true;
    results.hidden = true;
    resultsJump.hidden = true;
    byId('calculation-details').hidden = true;
    byId('heat-flux').removeAttribute('data-value');
    byId('heat-flux').textContent = '';
    byId('wall-graph').replaceChildren();
    byId('interface-values').replaceChildren();
    byId('layer-results').replaceChildren();
    const field = byId(error.field);
    field?.setAttribute('aria-invalid', 'true');
    field?.setAttribute('aria-describedby', 'status limits');
    status.textContent = error.message;
    return;
  }
  status.textContent = '';
  currentModel = model;
  reverse.disabled = model.layers.length === 1;
  const after = byId('after');
  renderSection(after, model, model, previous ? '変更後' : '現在', Boolean(previous));
  if (previous) {
    const before = byId('before-template').content.firstElementChild.cloneNode(true);
    renderSection(before, previous, model, '変更前', true);
    after.before(before);
    comparison.dataset.state = 'paired';
  }
  byId('direction').textContent = model.flux > 0 ? '左から右 →' : model.flux < 0 ? '← 右から左' : '熱流なし（等温）';
  byId('total-r').textContent = fmt(model.totalResistance);
  byId('surface-left').textContent = `${model.left} °C`;
  byId('surface-right').textContent = `${model.right} °C`;
  byId('layer-results').replaceChildren(...model.layers.map(card));
  byId('calculation-details').hidden = false;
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
for (const target of [leftInput, rightInput, editors]) target.addEventListener('input', () => refresh());
reverse.addEventListener('click', () => {
  if (!currentModel || currentModel.layers.length < 2) return;
  const previous = currentModel;
  editors.append(...rows().reverse());
  refresh(previous);
  reverse.focus({ preventScroll: true });
});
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
  refresh();
  row.querySelector('[data-thickness]').focus();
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
    if (button.dataset.move === 'up') editors.insertBefore(row, ordered[index - 1]);
    else editors.insertBefore(ordered[index + 1], row);
    focusTarget = button;
  }
  refresh();
  if (focusTarget.disabled) focusTarget = row.querySelector('[data-move]:enabled');
  focusTarget.focus();
});
editors.append(editor('A', '10', '2'), editor('B', '30', '.5'));
refresh();
