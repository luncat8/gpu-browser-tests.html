'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Env = require('../harness/env.js');
const BrowserTest = require('../harness/harness.js');
const WebGPUHarness = require('../harness/webgpu.js');
const WebGLHarness = require('../harness/webgl.js');
const LogFile = require('../harness/log-file.js');

test('environment header uses compact local time, readable browser major, OS/arch, and GPU class', () => {
  const stamp = Env.stamp(new Date(2026, 11, 17, 1, 48, 3, 516));
  assert.equal(stamp, '01:48:03.516');
  assert.equal(Env.fileStamp(new Date(2026, 11, 17, 1, 51, 28, 0)), '2026-12-17-01-51-28');
  assert.equal(Env.browser('Mozilla/5.0 Chrome/123.4.5.6 Safari/537.36 Edg/123.4'), 'Edge 123');
  assert.equal(Env.browser('Mozilla/5.0 Chrome/123.4.5.6 Safari/537.36'), 'Chrome 123');
  assert.equal(Env.browser('Mozilla/5.0 Firefox/141.0'), 'Firefox 141');
  assert.equal(Env.platform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/123'), 'win x86_64');
  assert.equal(Env.platform('Mozilla/5.0 (X11; Linux aarch64) Chrome/123'), 'linux arm64');
  assert.equal(Env.gpu({ info: { vendor: 'NVIDIA Corporation', device: 'Sensitive model string' } }), 'hardware nvidia');
  assert.equal(Env.gpu({ info: { vendor: 'Google Inc.', description: 'ANGLE SwiftShader' } }), 'software swiftshader');
  assert.equal(Env.gpu(null), 'none');
});

test('pixel analysis and diff helpers expose visual evidence metrics', () => {
  const pixels = new Uint8Array([
    0, 0, 0, 255,
    255, 255, 255, 255,
  ]);
  const stats = BrowserTest.analyzePixels(pixels, 2, 1);
  assert.equal(stats.litPixels, 1);
  assert.equal(stats.nonFinite, 0);
	assert.ok(stats.totalLuma > 250);
  assert.equal(BrowserTest.diffPixels(pixels, pixels).diffPx, 0);
  const changed = new Uint8Array(pixels);
  changed[0] = 1;
  const diff = BrowserTest.diffPixels(pixels, changed);
  assert.equal(diff.diffPx, 1);
  assert.equal(diff.maxAbs, 1);
});

test('runSuite wires notes, checks, timing, and runtime errors into a report', async () => {
  const report = await BrowserTest.runSuite('sample', async (kind, ctx) => {
    ctx.note('suite', kind + ' began');
    ctx.check('sample', 'oracle matches', true, 'expected value');
    ctx.check('sample', 'intentional failure', false, 'example of a failing gate');
  }, { errors: ['uncaptured GPU error'] });
  assert.equal(report.ok, false);
  assert.equal(report.total, 3); // two supplied gates plus the standard runtime-error gate
  assert.equal(report.failed, 2);
  assert.match(report.text, /\[suite\] sample began/);
  assert.match(report.text, /no uncaught browser or GPU errors/);
});

test('offscreen readback uses row-padded RGBA pixels and can run against the recording facade', async () => {
  global.GPUTextureUsage = { RENDER_ATTACHMENT: 1, COPY_SRC: 2 };
  global.GPUBufferUsage = { COPY_DST: 1, MAP_READ: 2 };
  global.GPUMapMode = { READ: 1 };
  const device = WebGPUHarness.createFallbackDevice();
  const target = WebGPUHarness.createOffscreenTarget(device, 'rgba8unorm', 64, 64);
  const result = await target.readPixels();
  assert.equal(result.width, 64);
  assert.equal(result.height, 64);
  assert.equal(result.rgba.length, 64 * 64 * 4);
  const center = (32 * 64 + 32) * 4;
  const corner = 0;
  assert.equal(result.rgba[center], 160);
  assert.equal(result.rgba[corner], 12);
  assert.equal(device.calls.some((call) => call.name === 'copyTextureToBuffer'), true);
  target.dispose();
});

test('WebGPU timestamp helper resolves a pass duration in milliseconds', async () => {
  global.GPUBufferUsage = { QUERY_RESOLVE: 1, COPY_SRC: 2, COPY_DST: 4, MAP_READ: 8 };
  global.GPUMapMode = { READ: 1 };
  const querySet = { destroy() {} };
  const readback = {
    async mapAsync() {},
    getMappedRange() {
      const data = new ArrayBuffer(16);
      const view = new DataView(data);
      view.setBigUint64(0, 2000000n, true);
      view.setBigUint64(8, 3500000n, true);
      return data;
    },
    unmap() {},
    destroy() {},
  };
  let buffers = 0;
  const device = {
    features: { has: (feature) => feature === 'timestamp-query' },
    createQuerySet() { return querySet; },
    createBuffer() { buffers += 1; return buffers === 1 ? { destroy() {} } : readback; },
    createCommandEncoder() {
      return {
        resolveQuerySet() {},
        copyBufferToBuffer() {},
        finish() { return {}; },
      };
    },
    queue: { submit() {}, onSubmittedWorkDone: async () => {} },
  };
  const timer = WebGPUHarness.createTimestampTimer(device);
  assert.ok(timer);
  assert.equal(timer.writes.querySet, querySet);
  assert.equal(await timer.resolveMs(), 1.5);
  timer.dispose();
});

test('WebGL renderer classification omits the exact model string', () => {
  assert.equal(WebGLHarness.gpuClass('ANGLE (NVIDIA GeForce RTX 4090)'), 'hardware nvidia');
  assert.equal(WebGLHarness.gpuClass('ANGLE (Google, SwiftShader Device)'), 'software swiftshader');
});

test('mounted harness hooks uncaptured WebGPU errors into the active run state', () => {
  const oldWindow = global.window;
  const oldLocation = global.location;
  const oldError = console.error;
  global.window = { addEventListener() {} };
  global.location = { search: '?autorun=0' };
  try {
    const mounted = BrowserTest.mount({ run: async () => {} });
    const device = {};
    assert.equal(BrowserTest.hookDevice(device), true);
    device.onuncapturederror({ error: { message: 'validation test' } });
    assert.match(mounted.errors[0], /webgpu uncaptured: validation test/);
  } finally {
    console.error = oldError;
    if (oldWindow === undefined) delete global.window; else global.window = oldWindow;
    if (oldLocation === undefined) delete global.location; else global.location = oldLocation;
  }
});

test('WebGL error queue drain translates GL error enums', () => {
  const values = [0x0500, 0];
  const gl = {
    NO_ERROR: 0,
    INVALID_ENUM: 0x0500,
    INVALID_VALUE: 0x0501,
    INVALID_OPERATION: 0x0502,
    OUT_OF_MEMORY: 0x0505,
    getError: () => values.shift(),
  };
  assert.deepEqual(WebGLHarness.drainErrors(gl), ['INVALID_ENUM 0x500']);
});

test('WebGL readPixels flips bottom-up rows for image display', () => {
  const gl = {
    RGBA: 1,
    UNSIGNED_BYTE: 2,
    readPixels(x, y, width, height, format, type, out) {
      out.set([10, 0, 0, 255, 20, 0, 0, 255]); // GL bottom row, then top row
    },
  };
  const pixels = WebGLHarness.readPixels(gl, 1, 2).rgba;
  assert.deepEqual(Array.from(pixels), [20, 0, 0, 255, 10, 0, 0, 255]);
});

test('JSON evidence skips writes when the only changed field is the top-level date', () => {
  const before = { date: 'old', checks: [{ name: 'render', pass: true }], metric: 17 };
  const after = { date: 'new', checks: [{ name: 'render', pass: true }], metric: 17 };
  assert.equal(LogFile.differsOnlyInDate(after, JSON.stringify(before)), true);
  assert.equal(LogFile.differsOnlyInDate({ ...after, metric: 18 }, JSON.stringify(before)), false);
  assert.deepEqual(LogFile.withoutDate({ nested: { date: 'keep' }, date: 'drop' }), { nested: { date: 'keep' } });
});
