import { CanvasTexture, Group, SRGBColorSpace, Sprite, SpriteMaterial, type Object3D } from 'three';

/**
 * Cartoon "seeing stars" effect for a knockout (Phase 3.1): a ring of little yellow stars
 * pops out around the character's head, spins, drifts up and fades. Friendly and non-graphic.
 *
 * Pooled: a few bursts are created up front and reused; starting or animating one
 * allocates nothing. Each burst is STARS sprites sharing one material (for the fade).
 */
const POOL = 6;
const STARS = 6;
/** Seconds. */
const DURATION = 1.1;

let texture: CanvasTexture | null = null;

function starTexture(): CanvasTexture {
  if (texture) return texture;
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const star = (r: number, inner: number) => {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 ? inner : r;
      g.lineTo(size / 2 + Math.cos(a) * rr, size / 2 + Math.sin(a) * rr);
    }
    g.closePath();
  };
  // Soft rounded star: orange outline, yellow fill, a white shine.
  g.lineJoin = 'round';
  star(28, 13);
  g.fillStyle = '#ffd23f';
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = '#f08a24';
  g.stroke();
  g.beginPath();
  g.ellipse(26, 25, 5, 3.2, -0.6, 0, Math.PI * 2);
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.fill();
  texture = new CanvasTexture(c);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

interface Burst {
  group: Group;
  material: SpriteMaterial;
  stars: Sprite[];
  start: number;
  active: boolean;
}

export class StarBursts {
  private readonly bursts: Burst[] = [];
  private next = 0;

  constructor(private readonly scene: Object3D) {
    const map = starTexture();
    for (let i = 0; i < POOL; i++) {
      const material = new SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false });
      const group = new Group();
      group.name = 'StarBurst';
      const stars: Sprite[] = [];
      for (let k = 0; k < STARS; k++) {
        const s = new Sprite(material);
        s.renderOrder = 2;
        stars.push(s);
        group.add(s);
      }
      this.bursts.push({ group, material, stars, start: 0, active: false });
    }
  }

  /** Starts a burst at a character's feet position; `now` in seconds. */
  play(x: number, y: number, z: number, now: number): void {
    const b = this.bursts[this.next];
    this.next = (this.next + 1) % POOL;
    b.group.position.set(x, y + 0.95, z);
    b.start = now;
    if (!b.active) this.scene.add(b.group);
    b.active = true;
    this.update(now);
  }

  /** Animates active bursts (wall-clock based, so a hidden tab never replays old ones). */
  update(now: number): void {
    for (const b of this.bursts) {
      if (!b.active) continue;
      const t = (now - b.start) / DURATION;
      if (t >= 1 || t < 0) {
        b.active = false;
        this.scene.remove(b.group);
        continue;
      }
      const pop = Math.min(1, t / 0.15); // quick pop-out
      const ease = 1 - (1 - pop) * (1 - pop);
      const radius = 0.18 + 0.42 * ease + 0.12 * t;
      const spin = t * 5.5;
      for (let k = 0; k < STARS; k++) {
        const a = spin + (k / STARS) * Math.PI * 2;
        const s = b.stars[k];
        s.position.set(Math.cos(a) * radius, 0.35 * t + Math.sin(a * 2 + t * 6) * 0.05, Math.sin(a) * radius);
        const size = (0.2 + 0.07 * Math.sin(t * 20 + k)) * ease;
        s.scale.set(size, size, 1);
      }
      b.material.rotation = -spin * 1.5;
      b.material.opacity = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
    }
  }
}
