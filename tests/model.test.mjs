import assert from 'node:assert/strict';
import test from 'node:test';
import { formatNumber, InputError, LAYER_IDS, solveWall } from '../src/model.mjs';

const layer = (id, thicknessMm, conductivity) => ({ id, thicknessMm, conductivity });
const a = layer('A', '10', '2');
const b = layer('B', '30', '.5');
const wall = (left = 80, right = 15, layers = [a, b]) => solveWall({ left, right, layers });

function close(actual, expected, allowance = 0) {
  const tolerance = 2e-12 * Math.max(Math.abs(actual), Math.abs(expected)) + allowance;
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance, `${actual} ≠ ${expected}（許容差 ${tolerance}）`);
}

function checkPhysics(model) {
  assert.equal(model.nodes.length, model.layers.length + 1);
  assert.equal(model.nodes[0].temperature, model.left);
  assert.equal(model.nodes.at(-1).temperature, model.right);
  assert.equal(model.nodes[0].xMm, 0);
  assert.equal(model.nodes.at(-1).xMm, model.totalThicknessMm);
  let change = 0;
  let resistance = 0;
  for (const [i, item] of model.layers.entries()) {
    const before = model.nodes[i];
    const after = model.nodes[i + 1];
    assert.equal(item.tLeft, before.temperature);
    assert.equal(item.tRight, after.temperature);
    assert.equal(item.xLeftMm, before.xMm);
    assert.equal(item.xRightMm, after.xMm);
    assert.ok(after.xMm > before.xMm && after.fraction > before.fraction);
    assert.equal(item.flux, model.flux);
    const dx = (after.xMm - before.xMm) / 1000;
    close(dx, item.thicknessMm / 1000, Number.EPSILON * model.totalThicknessMm / 1000);
    const dT = after.temperature - before.temperature;
    // Subtracting two absolute temperatures can lose precision for a very thin layer.
    const temperatureError = 8 * Number.EPSILON * Math.max(Math.abs(model.left), Math.abs(model.right));
    close(item.deltaT, dT, temperatureError);
    close(-item.conductivity * dT / dx, model.flux, temperatureError * item.conductivity / dx);
    close(item.gradient * dx, item.deltaT, 2e-12 * Math.abs(item.deltaT));
    if (model.flux !== 0) {
      assert.equal(Math.sign(item.gradient), -Math.sign(model.flux));
      assert.equal(Math.sign(item.deltaT), -Math.sign(model.flux));
    }
    change += item.deltaT;
    resistance += dx / item.conductivity;
  }
  close(change, model.right - model.left);
  close(model.totalResistance, resistance);
}

test('初期条件の抵抗・温度・傾き・位置', () => {
  const m = wall();
  checkPhysics(m);
  close(m.totalResistance, 0.065);
  close(m.flux, 1000);
  assert.deepEqual(m.nodes.map(n => n.temperature), [80, 75, 15]);
  assert.deepEqual(m.nodes.map(n => n.xMm), [0, 10, 40]);
  close(m.layers[0].gradient, -500);
  close(m.layers[1].gradient, -2000);
  close(m.layers[0].deltaT, -5);
  close(m.layers[1].deltaT, -60);
});

test('層の交換では熱流束が保存され、境界位置と温度が移る', () => {
  const m = wall(80, 15, [b, a]);
  checkPhysics(m);
  assert.equal(m.flux, wall().flux);
  assert.deepEqual(m.layers.map(item => item.id), ['B', 'A']);
  assert.deepEqual(m.nodes.map(n => n.temperature), [80, 20, 15]);
  assert.equal(m.nodes[1].xMm / m.totalThicknessMm, 0.75);
});

test('表面温度の交換で熱流と傾きが逆転する', () => {
  const m = wall(15, 80);
  checkPhysics(m);
  close(m.flux, -1000);
  assert.deepEqual(m.nodes.map(n => n.temperature), [15, 20, 80]);
  assert.deepEqual(m.nodes.map(n => n.xMm), [0, 10, 40]);
  close(m.layers[0].gradient, 500);
  close(m.layers[1].gradient, 2000);
});

test('等温なら全点が同温で熱流束・傾き・温度変化はいずれも正規化した 0', () => {
  for (const t of [0, -0, 0.1, -273.15, 9999.987654, 10000]) {
    const m = wall(t, t);
    checkPhysics(m);
    assert.equal(m.flux, 0);
    for (const n of m.nodes) assert.equal(n.temperature, t === 0 ? 0 : t);
    for (const item of m.layers) {
      assert.equal(item.gradient, 0);
      assert.equal(item.deltaT, 0);
    }
  }
  assert.equal(formatNumber(-0, true), '0');
});

test('単層と同一熱伝導率の複層', () => {
  const single = wall(50, 10, [layer('F', 20, 0.5)]);
  checkPhysics(single);
  close(single.flux, 1000);
  close(single.layers[0].gradient, -2000);
  const m = wall(50, 10, [a, layer('B', 30, 2)]);
  checkPhysics(m);
  close(m.layers[0].gradient, m.layers[1].gradient);
  close(m.layers[0].deltaT, -10);
  close(m.layers[1].deltaT, -30);
});

test('範囲両端と 6 層、順序によらない合計', () => {
  const layers = LAYER_IDS.map((id, i) => i % 2 ? layer(id, 1000, 0.001) : layer(id, 0.1, 5000));
  const m = wall(10000, -273.15, layers);
  checkPhysics(m);
  assert.equal(m.flux, wall(10000, -273.15, [...layers].reverse()).flux);
});

test('符号付き指数表記を受け付け、小さい温度変化を丸めて消さない', () => {
  const m = wall('+1.0e-12', '-.5E-12', [layer('C', '+2.e1', '5e-1')]);
  checkPhysics(m);
  close(m.flux, 3.75e-11);
  assert.match(formatNumber(m.flux, true), /^\+.*e-/u);
  assert.match(formatNumber(m.layers[0].deltaT, true), /^-.*e-/u);
  const near = wall(10000, 9999.999999999998, [layer('A', 0.1, 5000), layer('B', 1000, 0.001)]);
  assert.ok(near.layers[0].deltaT < 0);
  assert.notEqual(Number(formatNumber(near.layers[0].deltaT)), 0);
});

function rejects(fn, field) {
  assert.throws(fn, e => e instanceof InputError && e.field === field);
}

test('不正な入力を項目ごとに特定する', () => {
  for (const value of ['', ' ', ' 2', '2\n', 'Infinity', Infinity, NaN, '0x10', '1,2', '1e', '1e400', '1e-999', '1'.repeat(65)]) {
    rejects(() => wall(value, 0), 'temp-left');
  }
  rejects(() => wall(-273.16, 0), 'temp-left');
  rejects(() => wall(0, 10001), 'temp-right');
  for (const value of [0, -1, '', 'Infinity']) {
    rejects(() => wall(10, 0, [a, layer('B', value, 1)]), 'B-thickness');
    rejects(() => wall(10, 0, [layer('C', 1, value)]), 'C-conductivity');
  }
  rejects(() => wall(10, 0, [layer('D', 1001, 1)]), 'D-thickness');
  rejects(() => wall(10, 0, [layer('D', 1, 5001)]), 'D-conductivity');
  rejects(() => wall(10, 0, []), 'layer-add');
  rejects(() => wall(10, 0, Array(7).fill(a)), 'layer-add');
});
