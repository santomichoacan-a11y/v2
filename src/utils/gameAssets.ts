import { Particle } from "../types";

// 1. Procedural pixel art definitions using color index matrices
// Color palette matching the deep-space/neon aesthetic:
// 0 = transparent, 1 = Neon Pink (#ff007f), 2 = Neon Teal (#00ffcc), 3 = Yellow Electric (#ffff00), 
// 4 = Deep Violet (#8b00ff), 5 = Coral Orange (#ff4500), 6 = White (#ffffff)

const PALETTE: { [key: number]: string } = {
  1: "#ff007f", // Neon Pink
  2: "#00ffcc", // Neon Teal
  3: "#ffff00", // Electric Yellow
  4: "#8b00ff", // Deep Violet
  5: "#ff4500", // Coral Orange
  6: "#ffffff", // Pure White
  7: "#a2a2bd", // Metallic Steel Gray
  8: "#4b4b5c", // Shadow Iron Gray
  9: "#be00ff", // Purple Cybernetic Bioenergy Eyes
};

// Boss Biomech Alien Grid Frame 0 (18x12 grid)
const BOSS_GRID_F0 = [
  "......777777......",
  "....7788888877....",
  "...788888888887...",
  "..78899888899887..",
  "..78899888899887..",
  ".7888888888888887.",
  "777888333333888777",
  "7.77888888888877.7",
  "..77777777777777..",
  "...77..7777..77...",
  "..77....77....77..",
  ".77......77......77"
];

// Boss Biomech Alien Grid Frame 1 (18x12 grid)
const BOSS_GRID_F1 = [
  "......777777......",
  "....7788888877....",
  "...788888888887...",
  "..78899888899887..",
  "..78899888899887..",
  ".7888888888888887.",
  "777888333333888777",
  "7.77888888888877.7",
  "..77777777777777..",
  "....77..77..77....",
  "...77....77....77.",
  "..77......77......77"
];

// Retro spaceships and invaders defined as grids of color indices (16x16 or 12x12)
const P1_SHIP_GRID = [
  "....11....",
  "...1221...",
  "..121121..",
  "..122221..",
  ".11233211.",
  "1111661111",
  "11.1111.11",
  ".1..11..1.",
];

const P2_SHIP_GRID = [
  "....22....",
  "...2112...",
  "..212212..",
  "..211112..",
  ".22133122.",
  "2222662222",
  "22.2222.22",
  ".2..22..2.",
];

// Alien 1 (Octopus) - Frame 0 & Frame 1
const ALIEN_OCTOPUS_F0 = [
  "...1111...",
  ".11111111.",
  "1111111111",
  "111..11..1",
  "1111111111",
  "..111111..",
  ".11....11.",
  "11......11",
];
const ALIEN_OCTOPUS_F1 = [
  "...1111...",
  ".11111111.",
  "1111111111",
  "111..11..1",
  "1111111111",
  "..111111..",
  ".11.11.11.",
  ".1.1..1.1.",
];

// Alien 2 (Crab) - Frame 0 & Frame 1
const ALIEN_CRAB_F0 = [
  "..444444..",
  ".44444444.",
  "444644644d",
  "4444444444",
  "..443344..",
  ".4.4444.4.",
  "4.4....4.4",
  ".4......4.",
];
const ALIEN_CRAB_F1 = [
  "..444444..",
  ".44444444.",
  "444644644d",
  "4444444444",
  "..443344..",
  ".4.4444.4.",
  "..4.44.4..",
  "4..4..4..4",
];

// Alien 3 (Squid) - Frame 0 & Frame 1
const ALIEN_SQUID_F0 = [
  "....55....",
  "...5555...",
  "..555555..",
  ".55655655.",
  "5555555555",
  "..5.55.5..",
  ".5......5.",
  "5........5",
];
const ALIEN_SQUID_F1 = [
  "....55....",
  "...5555...",
  "..555555..",
  ".55655655.",
  "5555555555",
  "..555555..",
  ".5.5..5.5.",
  "..5....5..",
];

// Llama (6 animation frames, 12x15 resolution grid)
// Frame 0: Sitting llama
const LLAMA_F0 = [
  ".....33.....",
  "....3333....",
  "....3636....",
  "....3333....",
  "....3333....",
  "....3333....",
  "....3333....",
  "...333333...",
  "..33555533..",
  ".3335555333.",
  "333333333333",
  "333333333333",
  ".444....444.",
  "............",
  "............"
];

// Frame 1: Standing tall (legs together)
const LLAMA_F1 = [
  ".....33.....",
  "....3333....",
  "....3636....",
  "....3333....",
  "....3333....",
  "....3333....",
  "....3333....",
  "...333333...",
  "..33555533..",
  ".3335555333.",
  "333333333333",
  "333333333333",
  "....4..4....",
  "....4..4....",
  "....4..4...."
];

// Frame 2: Walking frame (legs slightly apart)
const LLAMA_F2 = [
  ".....33.....",
  "....3333....",
  "....3636....",
  "....3333....",
  "....3333....",
  "....3333....",
  "....3333....",
  "...333333...",
  "..33555533..",
  ".3335555333.",
  "333333333333",
  "333333333333",
  "...4....4...",
  "...4....4...",
  "..4......4.."
];

// Frame 3: Standing tall (alternative stand)
const LLAMA_F3 = [
  ".....33.....",
  "....3333....",
  "....3636....",
  "....3333....",
  "....3333....",
  "....3333....",
  "....3333....",
  "...333333...",
  "..33555533..",
  ".3335555333.",
  "333333333332",
  "333333333332",
  "....4..4....",
  "....4..4....",
  "....4..4...."
];

// Frame 4: Walking frame 2 (legs crossing/moving other way)
const LLAMA_F4 = [
  ".....33.....",
  "....3333....",
  "....3636....",
  "....3333....",
  "....3333....",
  "....3333....",
  "....3333....",
  "...333333...",
  "..33555533..",
  ".3335555333.",
  "333333333333",
  "333333333333",
  ".....44.....",
  ".....44.....",
  "....4..4...."
];

// Frame 5: Bending look (eating/looking down)
const LLAMA_F5 = [
  "............",
  "......33....",
  ".....3333...",
  ".....3636...",
  ".....3333...",
  "....3333....",
  "....3333....",
  "...333333...",
  "..33555533..",
  ".3335555333.",
  "333333333333",
  "333333333333",
  "....4..4....",
  "....4..4....",
  "....4..4...."
];

// Fireball sprite (8x8)
const FIREBALL_GRID = [
  "...55...",
  "..5115..",
  ".516615.",
  ".516615.",
  "..5115..",
  "...55..."
];

// Mushroom (Hongo) pixel art (8x8 grid)
const MUSHROOM_GRID = [
  "...555...",
  "..55555..",
  ".5511155.",
  "551616155",
  "555555555",
  "..66666..",
  "..6.6.6..",
  "..66666.."
];

// Helper to paint a pixel matrix to a canvas
function drawMatrixToCanvas(
  ctx: CanvasRenderingContext2D,
  grid: string[],
  startX: number,
  startY: number,
  pixelSize: number = 2
) {
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r];
    for (let c = 0; c < row.length; c++) {
      const colorIndex = row[c];
      if (colorIndex !== "." && colorIndex !== " ") {
        let paletteIndex = parseInt(colorIndex);
        if (colorIndex === "d") paletteIndex = 4; // Dark purple fallback
        const color = PALETTE[paletteIndex] || "#ffffff";
        ctx.fillStyle = color;
        ctx.fillRect(
          startX + c * pixelSize,
          startY + r * pixelSize,
          pixelSize,
          pixelSize
        );
      }
    }
  }
}

// Generates the offscreen spritesheet
export function generateSpritesheetCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  // Set transparency
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // 1. Draw Player 1 Ship (at 0, 0)
  // Designed for 48x32 display (16x16 coordinates with pixelSize = 3)
  drawMatrixToCanvas(ctx, P1_SHIP_GRID, 8, 4, 3);

  // 2. Draw Player 2 Ship (at 48, 0)
  drawMatrixToCanvas(ctx, P2_SHIP_GRID, 56, 4, 3);

  // 3. Draw Alien Octopus Frame 0 & Frame 1 (at 0, 32 and 32, 32)
  drawMatrixToCanvas(ctx, ALIEN_OCTOPUS_F0, 4, 36, 3);
  drawMatrixToCanvas(ctx, ALIEN_OCTOPUS_F1, 36, 36, 3);

  // 4. Draw Alien Crab Frame 0 & Frame 1 (at 64, 32 and 96, 32)
  drawMatrixToCanvas(ctx, ALIEN_CRAB_F0, 68, 36, 3);
  drawMatrixToCanvas(ctx, ALIEN_CRAB_F1, 100, 36, 3);

  // 5. Draw Alien Squid Frame 0 & Frame 1 (at 128, 32 and 160, 32)
  drawMatrixToCanvas(ctx, ALIEN_SQUID_F0, 132, 36, 3);
  drawMatrixToCanvas(ctx, ALIEN_SQUID_F1, 164, 36, 3);

  // 6. Draw Lasers (at 0, 64 - Pink laser; at 16, 64 - Teal laser; at 32, 64 - Yellow laser)
  // Player 1 laser
  ctx.fillStyle = "#ff007f";
  ctx.fillRect(4, 66, 6, 14);
  // Player 2 laser
  ctx.fillStyle = "#00ffcc";
  ctx.fillRect(20, 66, 6, 14);
  // Enemy laser
  ctx.fillStyle = "#ffff00";
  ctx.fillRect(36, 66, 6, 14);

  // 7. Draw Llama 6 frames at y = 80, 2px pixels, each frame takes 32x32 space
  drawMatrixToCanvas(ctx, LLAMA_F0, 4, 84, 2);
  drawMatrixToCanvas(ctx, LLAMA_F1, 36, 84, 2);
  drawMatrixToCanvas(ctx, LLAMA_F2, 68, 84, 2);
  drawMatrixToCanvas(ctx, LLAMA_F3, 100, 84, 2);
  drawMatrixToCanvas(ctx, LLAMA_F4, 132, 84, 2);
  drawMatrixToCanvas(ctx, LLAMA_F5, 164, 84, 2);

  // 8. Draw Fireball sprite at x = 192, y = 80
  drawMatrixToCanvas(ctx, FIREBALL_GRID, 196, 88, 2);

  // 9. Draw Boss Final Frames (at x = 196, y = 4 for Frame 0; y = 40 for Frame 1)
  drawMatrixToCanvas(ctx, BOSS_GRID_F0, 196, 4, 3);
  drawMatrixToCanvas(ctx, BOSS_GRID_F1, 196, 40, 3);

  // 10. Draw Mushroom sprite at x = 56, y = 64
  drawMatrixToCanvas(ctx, MUSHROOM_GRID, 56, 64, 3);

  return canvas;
}

// 2. SpriteAnimator class to manage slicing the offscreen spritesheet
export class SpriteAnimator {
  private spritesheet: HTMLCanvasElement;

  constructor(spritesheet: HTMLCanvasElement) {
    this.spritesheet = spritesheet;
  }

  /**
   * Draws a specific frame of an entity
   * @param ctx - Target CanvasRenderingContext2D
   * @param type - Entity type name
   * @param frame - Animation frame index (0 or 1)
   * @param x - Canvas dest X
   * @param y - Canvas dest Y
   * @param w - Canvas dest width
   * @param h - Canvas dest height
   */
  draw(
    ctx: CanvasRenderingContext2D,
    type: "player1" | "player2" | "enemy_0" | "enemy_1" | "enemy_2" | "laser_p1" | "laser_p2" | "laser_enemy" | "llama" | "laser_fire" | "boss" | "mushroom",
    frame: number,
    x: number,
    y: number,
    w: number,
    h: number
  ) {
    let sx = 0;
    let sy = 0;
    let sw = 48;
    let sh = 32;

    switch (type) {
      case "player1":
        sx = 0;
        sy = 0;
        sw = 48;
        sh = 32;
        break;
      case "player2":
        sx = 48;
        sy = 0;
        sw = 48;
        sh = 32;
        break;
      case "enemy_0": // Octopus
        sx = frame === 0 ? 0 : 32;
        sy = 32;
        sw = 32;
        sh = 32;
        break;
      case "enemy_1": // Crab
        sx = frame === 0 ? 64 : 96;
        sy = 32;
        sw = 32;
        sh = 32;
        break;
      case "enemy_2": // Squid
        sx = frame === 0 ? 128 : 160;
        sy = 32;
        sw = 32;
        sh = 32;
        break;
      case "laser_p1":
        sx = 0;
        sy = 64;
        sw = 16;
        sh = 16;
        break;
      case "laser_p2":
        sx = 16;
        sy = 64;
        sw = 16;
        sh = 16;
        break;
      case "laser_enemy":
        sx = 32;
        sy = 64;
        sw = 16;
        sh = 16;
        break;
      case "llama":
        sx = frame * 32;
        sy = 80;
        sw = 32;
        sh = 32;
        break;
      case "laser_fire":
        sx = 192;
        sy = 80;
        sw = 16;
        sh = 16;
        break;
      case "boss":
        sx = 196;
        sy = frame === 0 ? 4 : 40;
        sw = 54;
        sh = 36;
        break;
      case "mushroom":
        sx = 56;
        sy = 64;
        sw = 24;
        sh = 24;
        break;
    }

    // Disable smoothing to render crystal-clear retro pixels even when scaled up
    ctx.imageSmoothingEnabled = false;

    ctx.drawImage(this.spritesheet, sx, sy, sw, sh, x, y, w, h);
  }
}

// 3. ParticleEmitter class for low-latency neon debris explosion effect
export class ParticleEmitter {
  private particles: Particle[] = [];

  /**
   * Spawns an explosion cluster of glowing retro particles
   */
  spawnExplosion(x: number, y: number, color: string, count: number = 18) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.5 + Math.random() * 4.5;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (1 + Math.random() * 2), // upward initial burst
        size: 2 + Math.random() * 4,
        color,
        alpha: 1.0,
        decay: 0.02 + Math.random() * 0.03,
        gravity: 0.12,
      });
    }
  }

  /**
   * Updates all particles frame-by-frame
   */
  update() {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += p.gravity; // Gravity pull
      p.alpha -= p.decay; // Fade out

      if (p.alpha <= 0) {
        this.particles.splice(i, 1);
      }
    }
  }

  /**
   * Draws each active particle onto the target Canvas
   */
  draw(ctx: CanvasRenderingContext2D) {
    ctx.save();
    for (const p of this.particles) {
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      // Retro square-pixels particles
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.restore();
  }
}
