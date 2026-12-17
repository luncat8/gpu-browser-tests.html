/* webgl.js - WebGL helpers for browser-test pages: context init (WebGL2 first), shader
   compile/link checks, and readPixels for screenshots and pixel gates. Pixel math lives in
   harness.js (analyzePixels / diffPixels) so both GPU APIs share it.
   Note: a WebGL canvas without preserveDrawingBuffer only keeps its pixels until the next
   compositing step - capture screenshots in the same task as the draw, or read back with
   readPixels() immediately. */
'use strict';

(function () {
	/* ---------- context init ---------- */
	// Returns { gl, isWebGL2, renderer, version }. Throws with a readable message when no
	// context exists - the page turns that into a [FAIL] line, not a crash.
	function gpuClass(renderer) {
		var text = String(renderer || '').toLowerCase();
		if (/swiftshader|llvmpipe|lavapipe|software rasterizer/.test(text)) {
			var implementation = /swiftshader/.test(text) ? 'swiftshader'
				: (/llvmpipe/.test(text) ? 'llvmpipe' : (/lavapipe/.test(text) ? 'lavapipe' : 'software'));
			return 'software ' + implementation;
		}
		var vendors = [
			[/nvidia/, 'nvidia'], [/amd|radeon/, 'amd'], [/intel/, 'intel'], [/apple/, 'apple'],
			[/qualcomm|adreno/, 'qualcomm'], [/\barm\b|mali/, 'arm'], [/mesa/, 'mesa']
		];
		for (var i = 0; i < vendors.length; i++) if (vendors[i][0].test(text)) return 'hardware ' + vendors[i][1];
		return 'hardware unknown';
	}
	function initContext(canvas, opts) {
		opts = opts || {};
		var gl = null, isWebGL2 = false;
		gl = canvas.getContext('webgl2', opts);
		isWebGL2 = !!gl;
		if (!gl) gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
		if (!gl) throw new Error('no WebGL context - open in a browser with WebGL enabled');
		var renderer = '';
		var ext = gl.getExtension('WEBGL_debug_renderer_info');
		if (ext) renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
		var version = String(gl.getParameter(gl.VERSION) || 'unknown');
		// Do not log the raw renderer string: it often includes the exact GPU model.
		return { gl: gl, isWebGL2: isWebGL2, gpu: gpuClass(renderer), version: version };
	}

	/* ---------- shader compile / link checks ---------- */
	function compileShader(gl, type, source, label) {
		var shader = gl.createShader(type);
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		var ok = !!gl.getShaderParameter(shader, gl.COMPILE_STATUS);
		var log = gl.getShaderInfoLog(shader) || '';
		if (!ok) gl.deleteShader(shader);
		return { ok: ok, log: log, shader: ok ? shader : null, label: label || '' };
	}
	function linkProgram(gl, shaders) {
		var program = gl.createProgram();
		for (var i = 0; i < shaders.length; i++) gl.attachShader(program, shaders[i]);
		gl.linkProgram(program);
		var ok = !!gl.getProgramParameter(program, gl.LINK_STATUS);
		var log = gl.getProgramInfoLog(program) || '';
		if (!ok) gl.deleteProgram(program);
		return { ok: ok, log: log, program: ok ? program : null };
	}

	/* ---------- readback ---------- */
	// Must be called in the same task as the draw (no preserveDrawingBuffer). Returns
	// { rgba, width, height } with rows flipped to top-down image order.
	function readPixels(gl, width, height) {
		var rgba = new Uint8Array(width * height * 4);
		gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
		var flipped = new Uint8Array(rgba.length);
		for (var y = 0; y < height; y++) {
			flipped.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), (height - 1 - y) * width * 4);
		}
		return { rgba: flipped, width: width, height: height };
	}
	function drainErrors(gl, limit) {
		if (!gl || typeof gl.getError !== 'function') return [];
		limit = limit || 32;
		var labels = {};
		labels[gl.INVALID_ENUM] = 'INVALID_ENUM';
		labels[gl.INVALID_VALUE] = 'INVALID_VALUE';
		labels[gl.INVALID_OPERATION] = 'INVALID_OPERATION';
		labels[gl.OUT_OF_MEMORY] = 'OUT_OF_MEMORY';
		if (gl.CONTEXT_LOST_WEBGL !== undefined) labels[gl.CONTEXT_LOST_WEBGL] = 'CONTEXT_LOST_WEBGL';
		var errors = [];
		for (var i = 0; i < limit; i++) {
			var code = gl.getError();
			if (code === gl.NO_ERROR) return errors;
			errors.push((labels[code] || 'GL_ERROR') + ' 0x' + Number(code).toString(16));
		}
		errors.push('error queue did not drain within ' + limit + ' reads');
		return errors;
	}

	/* ---------- optional GPU elapsed timer ----------
	   EXT_disjoint_timer_query measures GPU execution time, not CPU submit time. It is
	   optional and may report a disjoint sample; callers must label it as such and keep
	   their performance.now() wall time as a separate measurement. */
	function createGpuTimer(gl, isWebGL2) {
		var webgl2 = !!isWebGL2 && typeof gl.createQuery === 'function';
		var ext = gl.getExtension(webgl2 ? 'EXT_disjoint_timer_query_webgl2' : 'EXT_disjoint_timer_query');
		if (!ext) return null;
		var active = null;
		function remove(query) {
			if (webgl2) gl.deleteQuery(query);
			else if (typeof ext.deleteQueryEXT === 'function') ext.deleteQueryEXT(query);
		}
		return {
			begin: function () {
				if (active) throw new Error('GPU timer query already active');
				var query = webgl2 ? gl.createQuery() : ext.createQueryEXT();
				if (!query) throw new Error('could not create GPU timer query');
				active = query;
				if (webgl2) gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
				else ext.beginQueryEXT(ext.TIME_ELAPSED_EXT, query);
				return query;
			},
			end: function (query) {
				if (!query || query !== active) throw new Error('GPU timer query is not active');
				if (webgl2) gl.endQuery(ext.TIME_ELAPSED_EXT);
				else ext.endQueryEXT(ext.TIME_ELAPSED_EXT);
				active = null;
			},
			wait: function (query, timeoutMs) {
				timeoutMs = timeoutMs === undefined ? 3000 : timeoutMs;
				var started = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
				return new Promise(function (resolve) {
					function poll() {
						var available = webgl2
							? gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)
							: ext.getQueryObjectEXT(query, ext.QUERY_RESULT_AVAILABLE_EXT);
						if (available) {
							var disjoint = !!gl.getParameter(ext.GPU_DISJOINT_EXT);
							var ns = disjoint ? NaN : (webgl2
								? gl.getQueryParameter(query, gl.QUERY_RESULT)
								: ext.getQueryObjectEXT(query, ext.QUERY_RESULT_EXT));
							remove(query);
							resolve(disjoint
								? { available: false, disjoint: true }
								: { available: true, disjoint: false, milliseconds: Number(ns) / 1000000 });
							return;
						}
						var now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
						if (now - started >= timeoutMs) {
							remove(query);
							resolve({ available: false, timeout: true });
							return;
						}
						setTimeout(poll, 16);
					}
					poll();
				});
			}
		};
	}

	var WebGLHarness = {
		gpuClass: gpuClass,
		initContext: initContext,
		compileShader: compileShader,
		linkProgram: linkProgram,
		readPixels: readPixels,
		drainErrors: drainErrors,
		createGpuTimer: createGpuTimer
	};
	if (typeof module !== 'undefined' && module.exports) module.exports = WebGLHarness;
	if (typeof window !== 'undefined') window.WebGLHarness = WebGLHarness;
})();
