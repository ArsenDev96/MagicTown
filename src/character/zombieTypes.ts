import { DEFAULT_LOOKS, type Look } from '../../shared/cosmetics.ts';
import { SURVIVAL, type BossKind, type ZombieKind } from '../../shared/survival.ts';
import type { Gait } from './PlayerCharacter';

/** What the crowd can show: a zombie type, a boss (Phase 3.19.9), or the Golden Zombie of a wave event (Phase 3.21.10). */
export type CrowdKind = ZombieKind | BossKind | 'golden';

/**
 * How Survival's zombie types look and move (Phase 3.19.7). The same zombie model, rig, materials and animations as every
 * zombie; a type changes only what it wears (a jacket made for it, a hairstyle), its size (shared/survival.ts `scale`, so the
 * server's hit area and spacing agree) and its gait. All of it is geometry with vertex colours, so the far-detail merge
 * (PlayerCharacter.setFarDetail) draws exactly the same clothes and hair at every distance and graphics preset.
 *
 *   Normal: the purple jacket and messy tufts, the familiar wobbly shuffle.
 *   Runner: smaller, a bright orange hoodie (its hood bunched behind the neck) and a mohawk; leans in, quick short steps,
 *           arms pumping, hardly any wobble.
 *   Tank:   much bigger, bald, a closed quilted dark-red coat; slow heavy strides, a deep bob and side roll, arms hanging.
 *   Golden: a Normal zombie in every way but its colours (Phase 3.21.10): golden skin and hair, and a shiny golden jacket.
 *   King:   Survival's boss (Phase 3.19.9), twice the size: dark purple plate armour with glowing green seams, a dark gold crown with
 *           green stones, a purple cape edged in green; a slow, swaggering stride, a big roll and swinging arms.
 */
export interface ZombieLook {
  look: Look;
  scale: number;
  gait: Gait | null;
  /** The walk pose is at full strength at this speed (m/s): the type's own chase speed, so a Tank walks with its whole body. */
  walkSpeedRef: number;
}

const base = DEFAULT_LOOKS.zombie;
/** A jacket made for a zombie type (src/character/cosmetics/jackets.ts): a model with no player item, shown with setAppearance(look, true). */
const crowdJacket = (id: 'runner-hoodie' | 'tank-coat' | 'golden-jacket') => id as string as Look['jacket'];

export const ZOMBIE_LOOKS: Record<CrowdKind, ZombieLook> = {
  normal: { look: { ...base }, scale: SURVIVAL.zombieTypes.normal.scale, gait: null, walkSpeedRef: 4.2 },
  golden: { look: { ...base, body: 'golden', jacket: crowdJacket('golden-jacket'), hair: 'golden-tufts' as string as Look['hair'] }, scale: SURVIVAL.zombieTypes.normal.scale, gait: null, walkSpeedRef: 4.2 },
  runner: {
    look: { ...base, jacket: crowdJacket('runner-hoodie'), hair: 'mohawk' },
    scale: SURVIVAL.zombieTypes.runner.scale,
    gait: { stride: SURVIVAL.zombieTypes.runner.scale, leg: 1.25, arm: 1.3, bob: 1.35, lean: 0.2, waddle: 0.4 },
    walkSpeedRef: 4.2,
  },
  tank: {
    look: { ...base, jacket: crowdJacket('tank-coat'), hair: 'none' },
    scale: SURVIVAL.zombieTypes.tank.scale,
    gait: { stride: SURVIVAL.zombieTypes.tank.scale, leg: 0.85, arm: 0.5, bob: 1.9, lean: 0.06, waddle: 1.6 },
    walkSpeedRef: SURVIVAL.zombieTypes.tank.speed,
  },
  king: {
    look: { ...base, jacket: 'king-armor' as string as Look['jacket'], hat: 'king-crown' as string as Look['hat'], clothing: 'king-cape' as string as Look['clothing'], hair: 'none' },
    scale: SURVIVAL.boss.king.scale,
    gait: { stride: SURVIVAL.boss.king.scale, leg: 0.8, arm: 0.8, bob: 1.5, lean: 0.12, waddle: 1.3 },
    walkSpeedRef: SURVIVAL.boss.king.speed,
  },
};
