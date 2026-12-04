import type { WebGLRenderer } from 'three';

export interface PerfSnapshot {
  fps: number;
  frameMs: number;
  /** Main-thread time per frame: simulation + render() command submission. */
  cpuMs: number;
  /** Worst frame time in the last sample window. */
  maxFrameMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
}

/**
 * Lightweight frame-time sampler. Values are aggregated over ~0.5 s windows;
 * renderer counters reflect the last rendered frame (incl. the shadow pass).
 */
export class PerfMonitor {
  private frames = 0;
  private accum = 0;
  private worst = 0;
  private cpu = 0;
  private last: PerfSnapshot = {
    fps: 0, frameMs: 0, cpuMs: 0, maxFrameMs: 0, drawCalls: 0, triangles: 0, geometries: 0, textures: 0, programs: 0,
  };
  /** Long-run samples of per-window FPS for benchmarking (cleared by `resetHistory`). */
  readonly history: number[] = [];

  /** `dt` is the real (unclamped) frame delta in seconds. */
  tick(dt: number, renderer: WebGLRenderer, cpuMs = 0): boolean {
    this.frames++;
    this.cpu += cpuMs;
    this.accum += dt;
    this.worst = Math.max(this.worst, dt);
    if (this.accum < 0.5) return false;
    const info = renderer.info;
    this.last = {
      fps: this.frames / this.accum,
      frameMs: (this.accum / this.frames) * 1000,
      cpuMs: this.cpu / this.frames,
      maxFrameMs: this.worst * 1000,
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      programs: info.programs?.length ?? 0,
    };
    this.history.push(this.last.fps);
    if (this.history.length > 600) this.history.shift();
    this.frames = 0;
    this.accum = 0;
    this.worst = 0;
    this.cpu = 0;
    return true;
  }

  snapshot(): PerfSnapshot {
    return { ...this.last };
  }

  resetHistory(): void {
    this.history.length = 0;
  }
}
