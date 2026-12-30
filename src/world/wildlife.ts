import type { MarineSpecies } from './species';

export type FoodKind = 'baitfish' | 'plankton' | 'shrimp' | 'jelly' | 'squid';

export const FOOD_LABELS: Record<FoodKind, string> = {
  baitfish: 'small fish',
  plankton: 'plankton',
  shrimp: 'shrimp',
  jelly: 'jellies',
  squid: 'squid',
};

const DIET: Record<string, FoodKind> = {
  sailfish: 'baitfish', mako: 'baitfish', tuna: 'baitfish', orca: 'baitfish',
  sperm_whale: 'squid', humpback: 'shrimp', manta: 'plankton', oarfish: 'shrimp',
  sunfish: 'jelly', anglerfish: 'shrimp', snailfish: 'shrimp', greenland_shark: 'baitfish',
};

export const SPAWN_NUTRITION = 75;
const SHALLOW_SPAWNERS = new Set(['sailfish', 'tuna', 'sunfish']);

export interface WildlifeStatus {
  diet: FoodKind;
  energy: number;
  threat: 'calm' | 'nearby' | 'chasing';
  spawnReady: boolean;
  partnerNearby: boolean;
  canSpawn: boolean;
  spawned: number;
}

export function foodForSpecies(species: MarineSpecies): FoodKind | undefined {
  return DIET[species.id];
}

export function canBroadcastSpawn(species: MarineSpecies, depth: number): boolean {
  return depth > 2 && depth < 65 && SHALLOW_SPAWNERS.has(species.id);
}

export function wildlifeHabitatDepth(species: MarineSpecies): number | undefined {
  if (species.id === 'snailfish') return 6900;
  if (species.id === 'anglerfish') return 740;
  if (species.id === 'greenland_shark') return 430;
  if (species.id === 'oarfish') return 260;
  if (species.id === 'sperm_whale') return 520;
}
