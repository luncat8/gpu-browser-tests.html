# Real-browser test harness kit

## Copy this prompt into an agent chat in another project

```text
Read this repository, https://github.com/luncat8/gpu-browser-tests.html (clone it into the workspace if it is not already available). Adapt its small Python COOP/COEP server, browser-page harness, and evidence flow to this project; do not blindly copy the GPU demo as the test oracle. Add project-specific suites that run in a real browser on real hardware when needed, record the environment and timer precision, measure CPU and GPU work separately (label queue-wait/readback overhead honestly), capture browser and GPU errors, assert meaningful correctness/performance/visual checks, and show PASS/FAIL with a copyable/savable log and screenshots. Use compact timestamps (`HH:MM:SS.mmm` in logs; `YYYY-MM-DD-HH-MM-SS` in filenames) and readable browser labels such as `Chrome 123` instead full agent, and do not print whole gpu spec or name - it is useless, enough is eg nvidia/ampere. Keep a stdlib runner such as `_run_webgpu-smoke.py` / `_run_webgl-smoke.py` (or `_run_common.py --page ...`) with same-origin COOP/COEP headers, no permissive CORS setup, document limits, run the tests, and summarize what is measured and what still needs a human visual check.
```

This repository is a **copy-and-adapt starter kit**, not a WebGPU-only test suite. Use it for tests that need an actual browser, GPU/driver performance, browser APIs, or a screenshot a person can inspect. The two smoke pages are small working examples; replace their demo shaders and gates with checks for the target project.

## Run the examples

Python 3's standard library is all the server needs; there are no npm packages or build step. Node 18+ is only needed for the optional JavaScript unit tests.

```sh
python3 run_webgpu-smoke.py
# or
python3 run_webgl-smoke.py
```

The runner serves this directory at `http://127.0.0.1:8000`, adds the cross-origin-isolation headers, opens the page in the default browser, and stays up until Ctrl+C. If port 8000 is already in use, add `--port 8001`. Useful options:

```sh
python3 run_webgpu-smoke.py --query 'run=render' --no-open
python3 run_webgl-smoke.py --query 'run=device' --port 8001
python3 run_common.py --page path/to/my-browser-test.html --name my-test --query 'run=all'
```

`--query` is forwarded to the page. In the examples, `?run=all` (the default) runs every suite; use `?run=device`, `?run=render`, etc. to select a suite, and `?autorun=0` to load without starting a run. The generic `run_common.py` is the same runner and accepts any project-local HTML page via `--page`.

Each page has **Copy log**, **Save log**, and an on-screen PASS/FAIL report. The WebGPU example shows readback thumbnails and a **Save screenshots** button. The WebGL example has **Save screenshots** for its readback filmstrip (the demo keeps `preserveDrawingBuffer` off to avoid changing the render path). When served by the runner, **Send log** stores the report and any filmstrip frames under `experiments/logs/`; on `file://` it is hidden, but Copy/Save and screenshots still work. Log headers use local `HH:MM:SS.mmm` time; saved evidence filenames use sortable local `YYYY-MM-DD-HH-MM-SS` stamps. Generated evidence is git-ignored by default.

You can open an example page with `file://` for a quick functional check, but use the Python runner for timing and evidence uploads. `file://` cannot use the runner's Send-log endpoint and is generally not cross-origin isolated; the page reports the observed timer quantum instead of pretending timing remains equivalent.

## Why a local COOP/COEP server?

The local runner serves the project on one origin and returns:

- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Embedder-Policy: require-corp`
- `Cache-Control: no-store`

Cross-origin isolation allows supporting browsers to provide finer `performance.now()` resolution; the page reports both `crossOriginIsolated` and the smallest timer step it actually observed. It also serves HTML and sibling assets from the same origin, so no permissive CORS configuration is needed. COEP can block remote images/scripts/other resources that do not opt in with suitable CORS/CORP headers; prefer same-origin test assets and account for that if the project loads third-party content. Timer resolution still depends on browser policy and environment—always retain the measured quantum with the result.

## What the kit captures

- **Environment header first:** local time as `HH:MM:SS.mmm`, browser name + major version (for example `Chrome 123`), OS/CPU architecture where reliably exposed, then GPU class/vendor and timestamp-query support when known. macOS is recorded as `mac` rather than inferring an architecture from a UA that may be Rosetta-misreported. The header deliberately omits a full user-agent string and GPU adapter model.
- **Runtime failures:** `console.error`, `window.error`, unhandled promise rejections, WebGPU `device.onuncapturederror` / `device.lost`, and the WebGL API error queue are checked so silent GPU/API failures become visible report failures.
- **Timing:** timer quantum and isolation state; wall time for each suite; sample CPU submit/wait/readback timing; optional WebGPU `timestamp-query` and WebGL `EXT_disjoint_timer_query` timings when enabled. GPU timestamps are informational and may be unavailable or disjoint. `queue.onSubmittedWorkDone()` measures completion/queue wait plus driver scheduling—not GPU execution time by itself. Report CPU, GPU, and readback costs separately, and do not compare unlike measurements.
- **Visual evidence:** use a dedicated offscreen WebGPU texture with `COPY_SRC` and a row-padded staging buffer, or WebGL `readPixels`; measure pixels and compare repeat runs. The filmstrip can be saved locally or attached to a log sent to the local runner.
- **Copy/save/run flow:** named suites, single-flight run lock, elapsed status, PASS/FAIL banner, `?run=<suite>`/`?autorun=0`, clipboard fallback, downloadable `.log`, screenshots, and an optional local evidence POST endpoint.

The examples are deliberately synthetic: their CPU oracle and pixel checks verify that the harness path itself works. Replace them with the application's real invariants, reference comparisons, numeric tolerances, and performance budgets. A passing smoke page is not proof that the production application is correct.

## Adapt it to another project

1. Copy `harness/`, `run_common.py`, and the small `run_webgpu-smoke.py` / `run_webgl-smoke.py` wrappers. Keep the wrappers where `run_common.py` can find them, or run `run_common.py --page ...` directly.
2. Add a project-specific page. Plain classic scripts and inline WGSL make the starter work both over `file://` and from this local server; use the target project's normal build/load path if it needs modules or a bundler.
3. Implement suites with `BrowserTest.mount({ suites, run, ... })`. The `run(kind, ctx)` function can use `ctx.check(tag, name, pass, detail)`, `ctx.note(tag, text)`, and `ctx.onProgress(phase)`. A runner does not have to use a GPU: DOM, canvas, audio, input, layout, and screenshot checks use the same report/error/evidence UI.
4. For WebGPU, call `BrowserTest.hookDevice(device)` after creating the device; use `WebGPUHarness.createOffscreenTarget`, `compileCheck`, and `createTimestampTimer` as applicable. For WebGL, use `WebGLHarness.compileShader`, `readPixels`, and the optional GPU timer. Share `BrowserTest.analyzePixels` and `diffPixels` for image gates.
5. Record what each timing number includes. Keep real-hardware/manual visual runs distinct from Node mocks or headless software-renderer runs. A mock can validate harness plumbing, not GPU correctness or production performance.
6. Keep project-specific pass criteria and log parameters explicit, run both the lightweight unit tests and the real-browser suite, then attach the log and screenshots to the change/review.

A minimal suite shape:

```js
BrowserTest.mount({
  suites: [{ id: 'all', label: 'Run checks' }],
  run: async (kind, ctx) => {
    const start = performance.now();
    const actual = await runProjectCheck();
    ctx.check('project', 'invariant holds', actual.ok, actual.detail);
    ctx.note('timing', `project check wall time: ${(performance.now() - start).toFixed(3)} ms`);
  },
  controls: 'controls', out: 'out', status: 'status',
  banner: 'summary-banner', filmstrip: 'filmstrip',
  copyBtn: 'copy', saveBtn: 'save', sendBtn: 'send', logPrefix: 'project-test'
});
```

The page should load `harness/env.js`, `harness/clipboard.js`, and `harness/harness.js` before calling `mount`. Add `harness/webgpu.js` or `harness/webgl.js` only when needed. See `webgpu-smoke.html` and `webgl-smoke.html` for complete pages and suite examples.

## Checks for this kit

```sh
node --test tests/harness.test.js
python3 -m unittest discover -s tests -p 'test_*.py'
```

These tests cover report/pixel helpers, offscreen/mock plumbing, readback orientation, the COOP/COEP response headers, and evidence-file validation. They do **not** replace running the page in the browser and GPU that matter to the project.

## Layout

| Path | Purpose |
|---|---|
| `run_common.py` | stdlib same-origin server, COOP/COEP headers, optional `/__evidence` receiver, generic `--page` entrypoint |
| `run_webgpu-smoke.py`, `run_webgl-smoke.py` | short launchers for each example |
| `webgpu-smoke.html`, `webgl-smoke.html` | runnable demo suites to replace/adapt |
| `harness/harness.js` | suite controls, log/report, error capture, timer precision, pixel stats, thumbnails and evidence flow |
| `harness/env.js`, `harness/clipboard.js` | privacy-conscious environment stamps and file://-capable clipboard helper |
| `harness/webgpu.js`, `harness/webgl.js` | API-specific setup, shader checks, readback and optional GPU timers |
| `harness/log-file.js` | optional Node-side JSON log writer that avoids rewrites for date-only changes |
| `tests/` | Node and Python plumbing tests |
