// Phase 3.18.2A: an EMULATED weak-GPU cost model for testing Auto graphics on a fast GPU (benchmark only).
//
// The page gets one extra, invisible full-screen pass (additive, alpha 0: it changes no pixel) whose fragment shader
// burns a chosen amount of GPU arithmetic per pixel. Each frame the amount is set from what is being rendered right now
// (canvas size, shadows on/off, antialiasing, effect detail), following the AMD HD 5450 costs measured in the audit
// (docs/performance/results/isolate.json, Medium/Low at two canvas sizes and shadows off):
//
//     GPU ms = fixed + slope × canvas megapixels
//     Low features:  fixed 1.7 ms, slope 16.7 ms/Mpx   (Low at 720×405 = 6.58 ms, at 960×540 = 10.37 ms)
//     Medium:        fixed 4.35 ms, slope 26.5 ms/Mpx  (Medium at 960×540 = 18.09 ms, at 1280×720 = 28.78 ms)
//     of the Medium − Low difference: shadows 1.2 ms + 7.3 ms/Mpx (≈ 8.0 ms at 1280×720; measured 8.41 ms),
//     the rest (1.4 ms + 2.5 ms/Mpx) is split as an ASSUMPTION: antialiasing 1.25 ms/Mpx, effect detail 1.4 ms + 1.25 ms/Mpx
//     (the audit did not isolate antialiasing or detail on that GPU).
//
// What this is NOT: a weak GPU. It reproduces the size and the feature sensitivity of the measured frame cost so that
// the real Auto controller, in the real game, faces realistic pressure; memory bandwidth, driver behaviour, shader
// compile times, thermal limits and everything else about a real weak GPU are absent. The loop matches the WHOLE frame
// (the scene's own cost on this GPU included) to the model, while the timer query works; results obtained with it are
// labelled "emulated" everywhere.

export const HD5450_MODEL = {
  name: 'emulated AMD HD 5450 (audit isolate.json)',
  base: { fixed: 1.7, slope: 16.7 },
  shadows: { fixed: 1.2, slope: 7.3 },
  antialias: { fixed: 0, slope: 1.25 },
  detail: { fixed: 1.4, slope: 1.25 },
  high: { fixed: 4.0, slope: 4.0 }, // High's extra (2048 dynamic shadows, ratio 2): from High 36.8 − Medium 28.8 ms at 1280×720
};

/**
 * Installs the load pass (off until setGpuModel). CLOSED LOOP: the game's main scene render is timed with
 * EXT_disjoint_timer_query_webgl2 every frame, and the per-pixel work is corrected continuously so that the WHOLE
 * frame's GPU time (this GPU's own cost of the scene included) matches the model. A fixed calibration does not work:
 * a modern GPU changes its clocks with load. The timings are also published to the client benchmark probe (WebGL allows
 * one timer query at a time), via window.__gpuModel.listeners.
 */
export async function installGpuModel(page) {
  return page.evaluate(() => {
    const scene = window.koreez.scene;
    const sky = scene.children.find((c) => c.name === 'sky');
    const Mesh = sky.constructor, ShaderMaterial = sky.material.constructor;
    const BufferGeometry = Object.getPrototypeOf(sky.geometry.constructor.prototype).constructor;
    const Attr = sky.geometry.attributes.position.constructor;
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Attr(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const mat = new ShaderMaterial({
      name: 'benchmark_gpu_model',
      uniforms: { uIter: { value: 0 }, uZero: { value: 0 } },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform int uIter; uniform float uZero;
void main() {
  vec2 p = gl_FragCoord.xy * 0.0013;
  float a = p.x + p.y;
  for (int i = 0; i < 400000; i++) { if (i >= uIter) break; a = sin(a * 1.0001 + p.x) * cos(a + p.y) + a * 0.5; }
  gl_FragColor = vec4(vec3(a * uZero), 0.0);
}`,
      transparent: true, depthTest: false, depthWrite: false, blending: 2 /* AdditiveBlending */, fog: false, toneMapped: false,
    });
    const mesh = new Mesh(geo, mat);
    mesh.name = 'benchmark-gpu-model';
    mesh.frustumCulled = false;
    mesh.renderOrder = 100000;
    mesh.visible = false;
    // c: GPU ms per (iteration × megapixel), corrected from measurements. Starting guess for a fast desktop GPU.
    const st = (window.__gpuModel = { model: null, c: 0.0025, target: 0, lastMs: 0, lastIter: 0, lastGpuMs: 0, mesh, listeners: [], corrections: 0 });
    const targetMs = (r) => {
      const m = st.model;
      const c = r.domElement, mpx = (c.width * c.height) / 1e6;
      const aa = !!r.getContext().getContextAttributes()?.antialias;
      const q = window.koreez.quality();
      const parts = [m.base];
      if (r.shadowMap.enabled) parts.push(m.shadows);
      if (aa) parts.push(m.antialias);
      if (q.features !== 'low') parts.push(m.detail);
      if (q.features === 'high') parts.push(m.high);
      return { ms: parts.reduce((s, x) => s + x.fixed + x.slope * mpx, 0), mpx };
    };
    mesh.onBeforeRender = (r) => {
      if (!st.model) { mat.uniforms.uIter.value = 0; return; }
      const t = targetMs(r);
      st.target = st.lastMs = t.ms;
      st.lastIter = mat.uniforms.uIter.value = Math.max(0, Math.round(t.ms / (t.mpx * st.c)));
    };
    scene.add(mesh);
    // Timing of the main scene render (one query in flight at a time), following a recreated renderer.
    let r = null, gl = null, ext = null, busy = null;
    const pending = [];
    const hook = () => {
      r = window.koreez.renderer(); gl = r.getContext(); ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
      pending.length = 0; busy = null;
      const orig = r.render.bind(r), own = r;
      r.render = (s, cam) => {
        if (own !== r || !ext || busy || s !== scene) return orig(s, cam);
        const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); busy = q;
        orig(s, cam);
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        pending.push([q, st.model ? st.target : 0]);
      };
    };
    hook();
    setInterval(() => {
      if (window.koreez.renderer() !== r) hook();
      if (!ext || gl.isContextLost()) return;
      const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
      while (pending.length) {
        const [q, target] = pending[0];
        if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
        pending.shift();
        const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
        gl.deleteQuery(q);
        if (busy === q) busy = null;
        if (disjoint) continue;
        st.lastGpuMs = ms;
        for (const fn of st.listeners) fn(ms);
        // Damped correction toward measured == target (the scene's own cost is absorbed by the loop).
        if (target > 2 && ms > 0) { st.c *= Math.min(1.15, Math.max(0.87, Math.sqrt(ms / target))); st.corrections++; }
      }
      if (!pending.length) busy = null;
    }, 20);
    return { closedLoop: true, timer: !!ext };
  });
}

/** Switches the emulated cost model on (`model`) or off (`null`). */
export function setGpuModel(page, model) {
  return page.evaluate((m) => { const g = window.__gpuModel; g.model = m; g.mesh.visible = !!m; }, model);
}

/** The model's target for the last frame (ms), the measured GPU ms of the last timed frame, iterations per pixel. */
export function gpuModelState(page) {
  return page.evaluate(() => { const g = window.__gpuModel; return g ? { targetMs: +g.lastMs.toFixed(2), measuredMs: +g.lastGpuMs.toFixed(2), iter: g.lastIter, corrections: g.corrections } : null; });
}
