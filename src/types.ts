export interface PlayerState {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  score: number;
  lives: number;
  name: string;
  color: string;
  playerNum: 1 | 2;
  lastShootTime: number;
  powerup?: "none" | "pierce" | "tripleFire";
  powerupTimeLeft?: number;
  ready?: boolean; // Lobby ready state
}

export interface GameSettings {
  shootSpeed: "slow" | "normal" | "fast";
  moveSpeed: "slow" | "normal" | "fast";
  difficulty: "easy" | "intermediate" | "hardcore";
  defaultLives: number;
}

export interface BossState {
  x: number;
  y: number;
  width: number;
  height: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  frame: number;
  shootCooldown: number;
  direction: number;
  bossType?: number;
  criticalTriggered?: boolean;
}

export interface EnemyState {
  id: string;
  x: number;
  y: number;
  type: number; // 0 = octopus, 1 = crab, 2 = squid
  width: number;
  height: number;
  points: number;
  frame: number;
  hp?: number;
  maxHp?: number;
  isSpecial?: boolean;
}

export interface BulletState {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  vy: number;
  vx?: number;
  ownerId: string;
  color: string;
  isFire?: boolean;
  isPierce?: boolean;
  hitCount?: number;
}

export interface LlamaState {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  isSuper: boolean;
  frame: number;
  direction: number;
  tickCount?: number;
}

export interface MushroomState {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  frame: number;
  direction: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  decay: number;
  gravity: number;
}

