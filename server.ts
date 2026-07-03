import express from "express";
import path from "path";
import { createServer } from "http";
import { Server, Socket } from "socket.io";
import { createServer as createViteServer } from "vite";

interface PlayerState {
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
  powerup: "none" | "pierce" | "tripleFire";
  powerupTimeLeft: number;
  ready?: boolean;
  lastExtraLifeScore?: number;
}

interface EnemyState {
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

interface BulletState {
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

interface LlamaState {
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

interface MushroomState {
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

interface GameSettings {
  shootSpeed: "slow" | "normal" | "fast";
  moveSpeed: "slow" | "normal" | "fast";
  difficulty: "easy" | "intermediate" | "hardcore";
  defaultLives: number;
}

interface BossState {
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
  lastShootTime?: number;
  lastMinionTime?: number;
  bossType?: number;
  criticalTriggered?: boolean;
}

interface GameRoom {
  id: string;
  players: { [socketId: string]: PlayerState };
  enemies: EnemyState[];
  bullets: BulletState[];
  llamas: LlamaState[];
  llamaSpawnTimer: number;
  mushrooms: MushroomState[];
  mushroomSpawnTimer: number;
  enemyDirection: number; // 1 = right, -1 = left
  enemySpeed: number;
  enemyMoveTimer: number;
  enemyMoveInterval: number; // ms between moves
  enemyStepDownCount: number;
  enemyShootCooldown: number;
  status: "waiting" | "active" | "gameover";
  winner: string | null;
  wave: number;
  waveTime: number;
  isMulti: boolean;
  boss: BossState | null;
  bossSpawnedThisWave: boolean;
  specialShootTimer?: number;
  settings: GameSettings;
}

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: "*",
  },
});

const PORT = process.env.PORT ? parseInt(process.env.PORT) : 4000;

// GAME CONFIGURATION (Source of truth logical coordinates: 1000 x 600)
const WIDTH = 1000;
const HEIGHT = 600;
const PLAYER_Y = 520;
const PLAYER_SPEED = 6;
const BULLET_SPEED = 8;
const PLAYER_COOLDOWN = 400; // ms between shots

const rooms: { [roomId: string]: GameRoom } = {};

function createDefaultSettings(): GameSettings {
  return {
    shootSpeed: "normal",
    moveSpeed: "normal",
    difficulty: "intermediate",
    defaultLives: 3,
  };
}

function addScore(room: GameRoom, player: PlayerState, points: number) {
  player.score += points;
  const nextThreshold = Math.floor(player.score / 1000) * 1000;
  if (nextThreshold > (player.lastExtraLifeScore || 0) && nextThreshold >= 1000) {
    player.lastExtraLifeScore = nextThreshold;
    player.lives++;
    io.to(room.id).emit("extra_life_awarded", {
      playerId: player.id,
      lives: player.lives,
      score: player.score,
    });
  }
}

function createNewRoom(roomId: string, isMulti: boolean = false): GameRoom {
  return {
    id: roomId,
    players: {},
    enemies: [],
    bullets: [],
    llamas: [],
    llamaSpawnTimer: 4000 + Math.random() * 3000, // Spawn first llama 4-7 seconds after start
    mushrooms: [],
    mushroomSpawnTimer: 8000 + Math.random() * 6000,
    enemyDirection: 1,
    enemySpeed: 12,
    enemyMoveTimer: 0,
    enemyMoveInterval: 800, // Move every 800ms initially
    enemyStepDownCount: 0,
    enemyShootCooldown: 1500, // Alien shoot cooldown in ms
    status: "waiting",
    winner: null,
    wave: 1,
    waveTime: 0,
    isMulti,
    boss: null,
    bossSpawnedThisWave: false,
    settings: createDefaultSettings(),
  };
}

function initBossForWave(room: GameRoom) {
  room.enemies = [];
  room.bullets = [];
  room.llamas = [];
  room.mushrooms = [];

  const baseHp = 60 + room.wave * 40;
  const hpMultiplier = room.isMulti ? 2.5 : 1.0;
  const maxHp = Math.round(baseHp * hpMultiplier);

  room.boss = {
    x: Math.round((WIDTH - 108) / 2),
    y: 80,
    width: 108, // Large display size
    height: 72,
    vx: room.settings.difficulty === "hardcore" ? 4.5 : (room.settings.difficulty === "easy" ? 2.0 : 3.2),
    vy: 0,
    hp: maxHp,
    maxHp: maxHp,
    frame: 0,
    shootCooldown: room.settings.difficulty === "hardcore" ? 900 : (room.settings.difficulty === "easy" ? 1700 : 1300),
    direction: 1,
    bossType: room.wave,
    criticalTriggered: false,
  };
}

function initEnemiesForWave(room: GameRoom) {
  room.waveTime = 0; // reset wave time
  room.boss = null;
  room.bullets = [];
  room.llamas = [];
  room.mushrooms = [];
  room.specialShootTimer = 0;

  room.enemies = [];

  // Determine grid bounds based on difficulty settings (expanded columns and rows for wider play area)
  let baseCols = 10;
  let baseRows = 5;
  let moveInterval = 800;
  let shootCooldown = 1500;

  if (room.settings.difficulty === "easy") {
    baseCols = 8;
    baseRows = 4;
    moveInterval = 950;
    shootCooldown = 2000;
  } else if (room.settings.difficulty === "hardcore") {
    baseCols = 12;
    baseRows = 6;
    moveInterval = 550;
    shootCooldown = 1000;
  }

  const cols = Math.min(16, baseCols + Math.floor((room.wave - 1) / 2));
  const rows = Math.min(8, baseRows + Math.floor((room.wave - 1) / 3));

  const enemyWidth = 32;
  const enemyHeight = 32;

  const spacingX = Math.min(55, Math.floor(750 / (cols - 1 || 1)));
  const spacingY = 40;
  const totalGridWidth = (cols - 1) * spacingX + enemyWidth;
  const startX = Math.floor((WIDTH - totalGridWidth) / 2);
  const startY = 70;

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      let type = 2; // squid
      let points = 10;
      if (row < 2) {
        type = 0; // octopus
        points = 30;
      } else if (row < 4) {
        type = 1; // crab
        points = 20;
      }

      room.enemies.push({
        id: `enemy_${row}_${col}_${Date.now()}`,
        x: startX + col * spacingX,
        y: startY + row * spacingY,
        type,
        width: enemyWidth,
        height: enemyHeight,
        points,
        frame: 0,
      });
    }
  }

  room.enemyMoveInterval = Math.max(120, moveInterval - (room.wave - 1) * 80);
  room.enemyShootCooldown = Math.max(300, shootCooldown - (room.wave - 1) * 100);
  room.enemyDirection = 1;
}

// Simple AABB Collision Detection
function checkAABB(
  rect1: { x: number; y: number; width: number; height: number },
  rect2: { x: number; y: number; width: number; height: number }
): boolean {
  return (
    rect1.x < rect2.x + rect2.width &&
    rect1.x + rect1.width > rect2.x &&
    rect1.y < rect2.y + rect2.height &&
    rect1.y + rect1.height > rect2.y
  );
}

io.on("connection", (socket: Socket) => {
  console.log(`Player socket connected: ${socket.id}`);
  let currentRoomId: string | null = null;

  socket.on("join_game", (data: { mode: "single" | "multi"; name?: string; settings?: GameSettings }) => {
    const mode = data.mode;
    const isMulti = mode === "multi";
    
    let room: GameRoom;
    let playerNum: 1 | 2 = 1;

    if (isMulti) {
      // Find or create a waiting multiplayer room
      let foundRoom = null;
      for (const rId in rooms) {
        const r = rooms[rId];
        if (r.status === "waiting" && r.isMulti && Object.keys(r.players).length < 2) {
          foundRoom = r;
          break;
        }
      }
      if (foundRoom) {
        room = foundRoom;
        playerNum = 2;
      } else {
        const newId = `room_multi_${Math.random().toString(36).substring(2, 9)}`;
        room = createNewRoom(newId, true);
        rooms[newId] = room;
        playerNum = 1;
      }
    } else {
      // Single player - create dedicated room immediately
      const newId = `room_single_${Math.random().toString(36).substring(2, 9)}`;
      room = createNewRoom(newId, false);
      if (data.settings) {
        room.settings = { ...room.settings, ...data.settings };
      }
      rooms[newId] = room;
      playerNum = 1;
    }

    currentRoomId = room.id;

    const playerColor = playerNum === 1 ? "#ff007f" : "#00ffcc"; // Neon Pink for P1, Neon Teal for P2
    const startX = playerNum === 1 ? 250 : 550;

    room.players[socket.id] = {
      id: socket.id,
      x: startX,
      y: PLAYER_Y,
      width: 48,
      height: 32,
      score: 0,
      lives: room.settings.defaultLives,
      name: data.name || (isMulti ? `PILOTO_${playerNum}` : `PILOTO_1`),
      color: playerColor,
      playerNum,
      lastShootTime: 0,
      powerup: "none",
      powerupTimeLeft: 0,
      ready: !isMulti, // Single player is ready automatically
      lastExtraLifeScore: 0,
    };

    socket.join(room.id);
    console.log(`Player ${socket.id} joined room ${room.id} as P${playerNum} (Mode: ${mode})`);

    // Inform the client about registration
    socket.emit("registered", {
      roomId: room.id,
      playerNum,
      playerId: socket.id,
      isMulti: room.isMulti,
      settings: room.settings,
    });

    // Broadcast updated player states immediately so lobbies reflect names/status
    io.to(room.id).emit("lobby_update", {
      players: Object.values(room.players),
      settings: room.settings,
    });

    // Start single player instantly
    if (!room.isMulti) {
      room.status = "active";
      initEnemiesForWave(room);
      io.to(room.id).emit("game_start", {
        players: Object.values(room.players),
        enemies: room.enemies,
        wave: room.wave,
      });
    }
  });

  // Handle client player ready-up state
  socket.on("set_ready", (data: { name: string; ready: boolean }) => {
    if (!currentRoomId) return;
    const room = rooms[currentRoomId];
    if (!room || room.status !== "waiting") return;

    const player = room.players[socket.id];
    if (!player) return;

    player.name = data.name.toUpperCase().substring(0, 14);
    player.ready = data.ready;

    console.log(`Player ${socket.id} set ready status to ${data.ready} as ${player.name}`);

    // Broadcast updated lobby status
    io.to(room.id).emit("lobby_update", {
      players: Object.values(room.players),
      settings: room.settings,
    });

    // Start multiplayer when BOTH players connect and BOTH are ready
    const playersArr = Object.values(room.players);
    if (room.isMulti && playersArr.length === 2 && playersArr.every(p => p.ready)) {
      // Set default lives from settings for both players
      playersArr.forEach(p => {
        p.lives = room.settings.defaultLives;
      });

      room.status = "active";
      initEnemiesForWave(room);
      io.to(room.id).emit("game_start", {
        players: Object.values(room.players),
        enemies: room.enemies,
        wave: room.wave,
      });
    }
  });

  // Handle host configuration setting adjustments in Lobby
  socket.on("update_settings", (newSettings: GameSettings) => {
    if (!currentRoomId) return;
    const room = rooms[currentRoomId];
    if (!room || room.status !== "waiting") return;

    const player = room.players[socket.id];
    // Only Player 1 (the Room creator / Host) can adjust configurations
    if (!player || player.playerNum !== 1) return;

    room.settings = { ...room.settings, ...newSettings };
    console.log(`Room ${room.id} settings updated by Host:`, room.settings);

    // Synchronize and broadcast the adjusted configurations to everyone in the lobby
    io.to(room.id).emit("settings_updated", room.settings);
  });

  // Handle client player movement input
  socket.on("move", (direction: "left" | "right") => {
    if (!currentRoomId) return;
    const room = rooms[currentRoomId];
    if (!room || room.status !== "active") return;
    const player = room.players[socket.id];
    if (!player) return;

    let moveSpeed = PLAYER_SPEED;
    if (room.settings.moveSpeed === "slow") {
      moveSpeed = 4;
    } else if (room.settings.moveSpeed === "fast") {
      moveSpeed = 9;
    }

    if (direction === "left") {
      player.x = Math.max(10, player.x - moveSpeed);
    } else if (direction === "right") {
      player.x = Math.min(WIDTH - player.width - 10, player.x + moveSpeed);
    }
  });

  // Handle client shooting
  socket.on("shoot", () => {
    if (!currentRoomId) return;
    const room = rooms[currentRoomId];
    if (!room || room.status !== "active") return;
    const player = room.players[socket.id];
    if (!player) return;

    const now = Date.now();
    
    let baseCooldown = PLAYER_COOLDOWN;
    if (room.settings.shootSpeed === "slow") {
      baseCooldown = 600;
    } else if (room.settings.shootSpeed === "fast") {
      baseCooldown = 250;
    }

    const cooldown = player.powerup === "tripleFire" ? baseCooldown / 1.5 : baseCooldown;
    
    if (now - player.lastShootTime >= cooldown) {
      player.lastShootTime = now;
      
      if (player.powerup === "tripleFire") {
        // Spawn 3 fireballs!
        const angles = [0, -Math.PI / 4, Math.PI / 4];
        angles.forEach((angle, idx) => {
          const vx = Math.sin(angle) * BULLET_SPEED;
          const vy = -Math.cos(angle) * BULLET_SPEED;
          room.bullets.push({
            id: `bullet_${socket.id}_${now}_${idx}`,
            x: player.x + player.width / 2 - 5,
            y: player.y - 10,
            width: 10,
            height: 10,
            vx,
            vy,
            ownerId: socket.id,
            color: "#ff4500", // Coral orange fire
            isFire: true,
          });
        });
        io.to(room.id).emit("shoot_sound", { x: player.x + player.width / 2, y: player.y, type: "fire" });
      } else if (player.powerup === "pierce") {
        // Spawn 1 heavy green piercing laser bullet (kills 2 consecutive enemies)
        room.bullets.push({
          id: `bullet_${socket.id}_${now}`,
          x: player.x + player.width / 2 - 4,
          y: player.y - 12,
          width: 8,
          height: 22,
          vy: -BULLET_SPEED * 1.2, // slightly faster
          ownerId: socket.id,
          color: "#00ff00", // Green heavy plasma
          isPierce: true,
          hitCount: 0,
        });
        io.to(room.id).emit("shoot_sound", { x: player.x + player.width / 2, y: player.y, type: "pierce" });
      } else {
        // Standard bullet
        room.bullets.push({
          id: `bullet_${socket.id}_${now}`,
          x: player.x + player.width / 2 - 3,
          y: player.y - 10,
          width: 6,
          height: 16,
          vy: -BULLET_SPEED,
          ownerId: socket.id,
          color: player.color,
        });
        io.to(room.id).emit("shoot_sound", { x: player.x + player.width / 2, y: player.y, type: "normal" });
      }
    }
  });

  socket.on("disconnect", () => {
    console.log(`Player disconnected: ${socket.id}`);
    if (!currentRoomId) return;
    const room = rooms[currentRoomId];
    if (room) {
      delete room.players[socket.id];
      
      if (room.status === "active") {
        room.status = "gameover";
        // Find remaining player
        const remainingSockets = Object.keys(room.players);
        if (remainingSockets.length > 0) {
          room.winner = remainingSockets[0];
          io.to(room.id).emit("opponent_disconnected", { winnerId: room.winner });
        } else {
          delete rooms[room.id];
        }
      } else if (Object.keys(room.players).length === 0) {
        delete rooms[room.id];
      }
    }
  });
});

// Main Server Physics and Sync Loop running at 30Hz
const TICK_RATE = 30;
const TICK_INTERVAL = 1000 / TICK_RATE;

setInterval(() => {
  for (const roomId in rooms) {
    const room = rooms[roomId];
    if (room.status !== "active") continue;

    const now = Date.now();
    const playerIds = Object.keys(room.players);

    // 1. Decrease player powerup timers and handle expiration
    for (const pId of playerIds) {
      const player = room.players[pId];
      if (player.powerup && player.powerup !== "none") {
        if (!player.powerupTimeLeft) player.powerupTimeLeft = 0;
        player.powerupTimeLeft -= TICK_INTERVAL;
        if (player.powerupTimeLeft <= 0) {
          player.powerup = "none";
          player.powerupTimeLeft = 0;
          io.to(room.id).emit("powerup_expired", { playerId: pId });
        }
      }
    }

    // 2. Move and sync Llamas
    for (let lIdx = room.llamas.length - 1; lIdx >= 0; lIdx--) {
      const llama = room.llamas[lIdx];
      llama.x += llama.vx;
      llama.y += llama.vy;

      // Bounce on boundary walls horizontally
      if (llama.x <= 15) {
        llama.x = 15;
        llama.vx *= -1;
        llama.direction = 1;
      } else if (llama.x + llama.width >= WIDTH - 15) {
        llama.x = WIDTH - llama.width - 15;
        llama.vx *= -1;
        llama.direction = -1;
      }

      // Descend downwards: remove safely if it goes out of screen
      if (llama.y > HEIGHT) {
        room.llamas.splice(lIdx, 1);
        continue;
      }

      // Smooth random horizontal jittering to make movement erratic and playful
      if (Math.random() < 0.03) {
        llama.vx = (Math.random() - 0.5) * 5;
      }

      // Animate Llama walking frames (0 to 5)
      if (!llama.tickCount) llama.tickCount = 0;
      llama.tickCount++;
      if (llama.tickCount >= 5) {
        llama.tickCount = 0;
        llama.frame = (llama.frame + 1) % 6;
      }

      // Player vs Llama collision check
      let llamaCollected = false;
      for (const pId of playerIds) {
        const player = room.players[pId];
        if (checkAABB(player, llama)) {
          const isSuper = llama.isSuper;
          player.powerup = isSuper ? "tripleFire" : "pierce";
          player.powerupTimeLeft = 5000; // 5 seconds powerup duration

          // Broadcast collection event
          io.to(room.id).emit("powerup_collected", {
            playerId: pId,
            powerupType: player.powerup,
            x: llama.x + llama.width / 2,
            y: llama.y + llama.height / 2,
          });

          room.llamas.splice(lIdx, 1);
          llamaCollected = true;
          break;
        }
      }
      if (llamaCollected) continue;
    }

    // Spawn new llamas based on spawn timer countdown
    room.llamaSpawnTimer -= TICK_INTERVAL;
    if (room.llamaSpawnTimer <= 0) {
      // Create a fresh spawn timer (10 to 18 seconds)
      room.llamaSpawnTimer = 10000 + Math.random() * 8000;

      if (room.isMulti) {
        // Spawn TWO llamas for multiplayer so both players can grab one!
        const isSuper1 = Math.random() < 0.35;
        const isSuper2 = Math.random() < 0.35;

        room.llamas.push({
          id: `llama_${Date.now()}_1`,
          x: Math.random() * 250 + 75, // left half
          y: -30, // enter from top
          vx: (Math.random() - 0.5) * 3,
          vy: 1.5 + Math.random() * 1.5, // descending
          width: 32,
          height: 32,
          isSuper: isSuper1,
          frame: 0,
          direction: 1,
        });

        room.llamas.push({
          id: `llama_${Date.now()}_2`,
          x: Math.random() * 250 + 475, // right half
          y: -30, // enter from top
          vx: (Math.random() - 0.5) * 3,
          vy: 1.5 + Math.random() * 1.5, // descending
          width: 32,
          height: 32,
          isSuper: isSuper2,
          frame: 0,
          direction: 1,
        });

        io.to(room.id).emit("llama_spawned", { count: 2, isSuper: isSuper1 || isSuper2 });
      } else {
        // Spawn ONE llama descending from top for single player
        const isSuper = Math.random() < 0.35;
        room.llamas.push({
          id: `llama_${Date.now()}`,
          x: Math.random() * (WIDTH - 150) + 75,
          y: -30, // enter from top
          vx: (Math.random() - 0.5) * 3,
          vy: 1.5 + Math.random() * 1.5, // descending
          width: 32,
          height: 32,
          isSuper,
          frame: 0,
          direction: 1,
        });

        io.to(room.id).emit("llama_spawned", { count: 1, isSuper });
      }
    }

    // 2b. Move and sync Mushrooms
    for (let mIdx = room.mushrooms.length - 1; mIdx >= 0; mIdx--) {
      const mushroom = room.mushrooms[mIdx];
      mushroom.x += mushroom.vx;
      mushroom.y += mushroom.vy;

      // Bounce on boundary walls horizontally
      if (mushroom.x <= 15) {
        mushroom.x = 15;
        mushroom.vx *= -1;
        mushroom.direction = 1;
      } else if (mushroom.x + mushroom.width >= WIDTH - 15) {
        mushroom.x = WIDTH - mushroom.width - 15;
        mushroom.vx *= -1;
        mushroom.direction = -1;
      }

      // Descend downwards: remove safely if it goes out of screen
      if (mushroom.y > HEIGHT) {
        room.mushrooms.splice(mIdx, 1);
        continue;
      }

      // Smooth random horizontal jittering
      if (Math.random() < 0.04) {
        mushroom.vx = (Math.random() - 0.5) * 4;
      }

      // Player vs Mushroom collision check
      let mushroomCollected = false;
      for (const pId of playerIds) {
        const player = room.players[pId];
        if (checkAABB(player, mushroom)) {
          // Add life!
          player.lives++;

          // Broadcast collection event
          io.to(room.id).emit("mushroom_collected", {
            playerId: pId,
            lives: player.lives,
            x: mushroom.x + mushroom.width / 2,
            y: mushroom.y + mushroom.height / 2,
          });

          room.mushrooms.splice(mIdx, 1);
          mushroomCollected = true;
          break;
        }
      }
      if (mushroomCollected) continue;
    }

    // Spawn new mushrooms based on spawn timer countdown
    room.mushroomSpawnTimer -= TICK_INTERVAL;
    if (room.mushroomSpawnTimer <= 0) {
      // Create a fresh spawn timer (12 to 22 seconds)
      room.mushroomSpawnTimer = 12000 + Math.random() * 10000;

      room.mushrooms.push({
        id: `mushroom_${Date.now()}`,
        x: Math.random() * (WIDTH - 150) + 75,
        y: -30, // enter from top
        vx: (Math.random() - 0.5) * 2.5,
        vy: 1.2 + Math.random() * 1.2, // descending
        width: 24,
        height: 24,
        frame: 0,
        direction: 1,
      });

      io.to(room.id).emit("mushroom_spawned", { x: room.mushrooms[room.mushrooms.length - 1].x });
    }

    // 3. Move bullets
    for (let i = room.bullets.length - 1; i >= 0; i--) {
      const b = room.bullets[i];
      if (b.vx) {
        b.x += b.vx;
      }
      b.y += b.vy;

      // Check boundary limits
      if (b.y < -30 || b.y > HEIGHT + 30 || b.x < -30 || b.x > WIDTH + 30) {
        room.bullets.splice(i, 1);
        continue;
      }
    }

    // 4. Update Boss if active
    if (room.boss) {
      const boss = room.boss;
      boss.x += boss.vx * boss.direction;

      // Reverse direction at horizontal borders
      if (boss.x <= 20) {
        boss.x = 20;
        boss.direction = 1;
      } else if (boss.x + boss.width >= WIDTH - 20) {
        boss.x = WIDTH - boss.width - 20;
        boss.direction = -1;
      }

      // Alternate visual frame every 300ms
      boss.frame = Math.floor(now / 300) % 2;

      // Check Boss HP Critical State (<= 45% max HP)
      if (boss.hp <= boss.maxHp * 0.45 && !boss.criticalTriggered) {
        boss.criticalTriggered = true;
        
        // 1. Regenerate half of max life!
        const regenAmount = Math.round(boss.maxHp * 0.5);
        boss.hp = Math.min(boss.maxHp, boss.hp + regenAmount);

        // 2. Summon special shield invaders!
        // These are special minions with HP = 3 + (wave-1)*2
        const minionHp = 3 + (room.wave - 1) * 2;
        const count = 4;
        const startMinionX = boss.x + boss.width / 2 - ((count - 1) * 45) / 2;

        for (let idx = 0; idx < count; idx++) {
          const mX = Math.max(40, Math.min(WIDTH - 72, startMinionX + idx * 45));
          room.enemies.push({
            id: `special_minion_${now}_${idx}`,
            x: mX,
            y: boss.y + boss.height + 25,
            type: 2, // Squid
            width: 32,
            height: 32,
            points: 100 * room.wave,
            frame: 0,
            hp: minionHp,
            maxHp: minionHp,
            isSpecial: true,
          });
        }

        io.to(room.id).emit("speed_up", {
          interval: room.enemyMoveInterval,
          message: `🚨 ¡JEFE EN ESTADO CRÍTICO! REGENERÓ VIDA Y CONVOCÓ MINIONS ESPECIALES DE ${minionHp} IMPACTOS 🚨`,
        });
      }

      // Boss shooting mechanism (Level-specific customized attack patterns!)
      if (!boss.lastShootTime) boss.lastShootTime = 0;
      if (now - boss.lastShootTime >= boss.shootCooldown) {
        boss.lastShootTime = now;
        
        const waveNum = room.wave;
        
        if (waveNum === 1) {
          // Level 1: Standard 3 downward-pointing lasers: straight, left-diagonal, right-diagonal
          const angles = [0, -Math.PI / 8, Math.PI / 8];
          angles.forEach((angle, idx) => {
            const vx = Math.sin(angle) * (BULLET_SPEED - 2);
            const vy = Math.cos(angle) * (BULLET_SPEED - 2);
            room.bullets.push({
              id: `boss_bullet_${now}_${idx}`,
              x: boss.x + boss.width / 2 - 3,
              y: boss.y + boss.height,
              width: 6,
              height: 14,
              vx,
              vy,
              ownerId: "enemies",
              color: "#ffff00", // Yellow electric lasers
            });
          });
        } else if (waveNum === 2) {
          // Level 2: Wave of 4 purple lasers spreading wide, plus a straight orange fireball!
          const angles = [-Math.PI / 6, -Math.PI / 18, Math.PI / 18, Math.PI / 6];
          angles.forEach((angle, idx) => {
            const vx = Math.sin(angle) * (BULLET_SPEED - 1.5);
            const vy = Math.cos(angle) * (BULLET_SPEED - 1.5);
            room.bullets.push({
              id: `boss_bullet_${now}_${idx}`,
              x: boss.x + boss.width / 2 - 3,
              y: boss.y + boss.height,
              width: 6,
              height: 14,
              vx,
              vy,
              ownerId: "enemies",
              color: "#be00ff", // Purple
            });
          });
          // Fireball straight down
          room.bullets.push({
            id: `boss_bullet_${now}_fb`,
            x: boss.x + boss.width / 2 - 5,
            y: boss.y + boss.height,
            width: 10,
            height: 10,
            vx: 0,
            vy: BULLET_SPEED,
            ownerId: "enemies",
            color: "#ff4500", // Orange fire
            isFire: true,
          });
        } else if (waveNum === 3) {
          // Level 3: 5-laser neon cyan fan spreading wide
          const angles = [-Math.PI / 5, -Math.PI / 10, 0, Math.PI / 10, Math.PI / 5];
          angles.forEach((angle, idx) => {
            const vx = Math.sin(angle) * BULLET_SPEED;
            const vy = Math.cos(angle) * BULLET_SPEED;
            room.bullets.push({
              id: `boss_bullet_${now}_${idx}`,
              x: boss.x + boss.width / 2 - 3,
              y: boss.y + boss.height,
              width: 6,
              height: 14,
              vx,
              vy,
              ownerId: "enemies",
              color: "#00ffcc", // Neon cyan
            });
          });
        } else {
          // Level 4 and above: Storm of bullets
          const isEvenShoot = Math.floor(now / boss.shootCooldown) % 2 === 0;
          if (isEvenShoot) {
            // Wide circle sector
            for (let angle = -Math.PI / 4; angle <= Math.PI / 4; angle += Math.PI / 12) {
              const vx = Math.sin(angle) * (BULLET_SPEED - 1);
              const vy = Math.cos(angle) * (BULLET_SPEED - 1);
              room.bullets.push({
                id: `boss_bullet_${now}_${angle}`,
                x: boss.x + boss.width / 2 - 3,
                y: boss.y + boss.height,
                width: 6,
                height: 14,
                vx,
                vy,
                ownerId: "enemies",
                color: "#ff007f", // Neon pink
              });
            }
          } else {
            // Fireballs from boss corners!
            room.bullets.push({
              id: `boss_bullet_${now}_f1`,
              x: boss.x,
              y: boss.y + boss.height - 10,
              vx: -2.2,
              vy: BULLET_SPEED,
              width: 10,
              height: 10,
              ownerId: "enemies",
              color: "#ff4500",
              isFire: true,
            });
            room.bullets.push({
              id: `boss_bullet_${now}_f2`,
              x: boss.x + boss.width,
              y: boss.y + boss.height - 10,
              vx: 2.2,
              vy: BULLET_SPEED,
              width: 10,
              height: 10,
              ownerId: "enemies",
              color: "#ff4500",
              isFire: true,
            });
          }
        }

        io.to(room.id).emit("shoot_sound", { x: boss.x + boss.width / 2, y: boss.y + boss.height, type: "normal" });
      }

      // Special invaders rapid fire check (rapid firing laser turret)
      const specialMinions = room.enemies.filter(e => e.isSpecial);
      if (specialMinions.length > 0) {
        if (!room.specialShootTimer) room.specialShootTimer = 0;
        room.specialShootTimer -= TICK_INTERVAL;
        if (room.specialShootTimer <= 0) {
          const shooter = specialMinions[Math.floor(Math.random() * specialMinions.length)];
          room.bullets.push({
            id: `special_bullet_${now}_${Math.random()}`,
            x: shooter.x + shooter.width / 2 - 3,
            y: shooter.y + shooter.height,
            width: 6,
            height: 14,
            vy: BULLET_SPEED - 1, // slightly faster projectile!
            ownerId: "enemies",
            color: "#00ffcc", // cyan glowing lasers
          });
          room.specialShootTimer = Math.max(300, 1000 - room.wave * 100); // very fast fire rate!
        }
      }

      // Boss standard minion summon fallback (spawns defensive escorts if too few enemies)
      if (!boss.lastMinionTime) boss.lastMinionTime = 0;
      if (now - boss.lastMinionTime >= 7000) {
        boss.lastMinionTime = now;
        const normalEnemiesCount = room.enemies.filter(e => !e.isSpecial).length;
        if (normalEnemiesCount < 3) {
          // Spawn two minions left and right of the Boss!
          const minionY = boss.y + boss.height + 20;
          room.enemies.push({
            id: `minion_${now}_left`,
            x: Math.max(40, boss.x - 50),
            y: minionY,
            type: 1, // Crab
            width: 32,
            height: 32,
            points: 40,
            frame: 0,
          });
          room.enemies.push({
            id: `minion_${now}_right`,
            x: Math.min(WIDTH - 80, boss.x + boss.width + 10),
            y: minionY,
            type: 0, // Octopus
            width: 32,
            height: 32,
            points: 40,
            frame: 0,
          });
          io.to(room.id).emit("speed_up", {
            interval: room.enemyMoveInterval,
            message: "👾 ¡EL JEFE HA CONVOCADO ESBIRROS DE ESCOLTA! 👾",
          });
        }
      }
    }

    // 5. Move standard Enemies and handle difficulty-scaling acceleration
    if (room.enemies.length > 0) {
      room.waveTime += TICK_INTERVAL;
      
      // Speed up invaders by 15% every 15 seconds
      const accelerationInterval = 15000;
      if (Math.floor(room.waveTime / accelerationInterval) > Math.floor((room.waveTime - TICK_INTERVAL) / accelerationInterval)) {
        room.enemyMoveInterval = Math.max(100, Math.floor(room.enemyMoveInterval * 0.85));
        io.to(room.id).emit("speed_up", {
          interval: room.enemyMoveInterval,
          message: "⚠️ ¡ALERTA! INVASORES ACELERADOS ⚠️"
        });
      }

      room.enemyMoveTimer += TICK_INTERVAL;
      let reverseDirection = false;
      let reachedBottom = false;

      if (room.enemyMoveTimer >= room.enemyMoveInterval) {
        room.enemyMoveTimer = 0;

        // Check boundary limits
        for (const enemy of room.enemies) {
          enemy.frame = enemy.frame === 0 ? 1 : 0;
          const nextX = enemy.x + room.enemyDirection * room.enemySpeed;
          if (nextX <= 10 || nextX + enemy.width >= WIDTH - 10) {
            reverseDirection = true;
          }
          if (enemy.y + enemy.height >= PLAYER_Y) {
            reachedBottom = true;
          }
        }

        if (reverseDirection) {
          room.enemyDirection *= -1;
          for (const enemy of room.enemies) {
            enemy.y += 20; // drop down a row
          }
          room.enemyStepDownCount++;
        } else {
          for (const enemy of room.enemies) {
            enemy.x += room.enemyDirection * room.enemySpeed;
          }
        }
      }

      // Check if enemies reached defenses
      if (reachedBottom) {
        room.status = "gameover";
        let topScorer = null;
        let maxScore = -1;
        for (const pId of playerIds) {
          const p = room.players[pId];
          if (p.score > maxScore) {
            maxScore = p.score;
            topScorer = pId;
          }
        }
        room.winner = topScorer;
        io.to(room.id).emit("game_over", {
          reason: "invaders_landed",
          winnerId: room.winner,
          scores: Object.values(room.players).map(p => ({ id: p.id, score: p.score })),
        });
        continue;
      }

      // Alien automated shoot logic
      room.enemyShootCooldown -= TICK_INTERVAL;
      if (room.enemyShootCooldown <= 0) {
        const randomEnemy = room.enemies[Math.floor(Math.random() * room.enemies.length)];
        room.bullets.push({
          id: `enemy_bullet_${Date.now()}_${Math.random()}`,
          x: randomEnemy.x + randomEnemy.width / 2 - 3,
          y: randomEnemy.y + randomEnemy.height,
          width: 6,
          height: 14,
          vy: BULLET_SPEED - 2, // slightly slower alien laser
          ownerId: "enemies",
          color: "#ffff00",
        });

        const baseCooldown = 1500 - (room.wave - 1) * 200;
        room.enemyShootCooldown = Math.max(400, baseCooldown * (room.enemies.length / 40));
      }
    }

    // 6. Bullet Collision Resolution Loop
    for (let bIdx = room.bullets.length - 1; bIdx >= 0; bIdx--) {
      const bullet = room.bullets[bIdx];
      let bulletRemoved = false;

      if (bullet.ownerId === "enemies") {
        // Alien bullet vs Players
        for (const pId of playerIds) {
          const player = room.players[pId];
          if (checkAABB(bullet, player)) {
            player.lives--;
            io.to(room.id).emit("player_hit", {
              playerId: pId,
              livesLeft: player.lives,
              x: bullet.x,
              y: bullet.y,
            });

            room.bullets.splice(bIdx, 1);
            bulletRemoved = true;

            if (player.lives <= 0) {
              room.status = "gameover";
              const otherPId = playerIds.find((id) => id !== pId);
              room.winner = otherPId || pId;
              io.to(room.id).emit("game_over", {
                reason: `player_eliminated`,
                eliminatedId: pId,
                winnerId: room.winner,
                scores: Object.values(room.players).map(p => ({ id: p.id, score: p.score })),
              });
            }
            break;
          }
        }
      } else {
        // Player bullet vs Boss
        if (room.boss && checkAABB(bullet, room.boss)) {
          const boss = room.boss;
          const damage = bullet.isFire ? 15 : (bullet.isPierce ? 12 : 8);
          boss.hp -= damage;

          // Grant shooter immediate score feedback
          const shooter = room.players[bullet.ownerId];
          if (shooter) {
            addScore(room, shooter, 20);
          }

          io.to(room.id).emit("boss_hit", {
            damage,
            hp: boss.hp,
            maxHp: boss.maxHp,
            x: bullet.x,
            y: bullet.y,
            playerId: bullet.ownerId,
          });

          if (boss.hp <= 0) {
            // Defeated!
            if (shooter) {
              addScore(room, shooter, 500); // Big boss kill bonus!
            }
            room.boss = null;
            room.bossSpawnedThisWave = false;
            room.bullets = [];
            room.wave++;
            initEnemiesForWave(room);
            io.to(room.id).emit("boss_killed", {
              wave: room.wave,
              enemies: room.enemies,
            });
          }

          room.bullets.splice(bIdx, 1);
          bulletRemoved = true;
          continue;
        }

        if (bulletRemoved) continue;

        // Player bullet vs standard & special Invaders
        for (let eIdx = room.enemies.length - 1; eIdx >= 0; eIdx--) {
          const enemy = room.enemies[eIdx];
          if (checkAABB(bullet, enemy)) {
            const player = room.players[bullet.ownerId];

            if (enemy.isSpecial && enemy.hp !== undefined) {
              // Special minion with health hits
              const damage = bullet.isFire ? 3 : (bullet.isPierce ? 2 : 1);
              enemy.hp -= damage;

              if (player) {
                addScore(room, player, 15); // Hit bonus points
              }

              if (enemy.hp > 0) {
                // Minion still alive: emit hit event
                io.to(room.id).emit("special_enemy_hit", {
                  enemyId: enemy.id,
                  hp: enemy.hp,
                  maxHp: enemy.maxHp,
                  x: enemy.x + enemy.width / 2,
                  y: enemy.y + enemy.height / 2,
                });

                if (bullet.isPierce) {
                  bullet.hitCount = (bullet.hitCount || 0) + 1;
                  if (bullet.hitCount >= 2) {
                    room.bullets.splice(bIdx, 1);
                    bulletRemoved = true;
                  }
                } else {
                  room.bullets.splice(bIdx, 1);
                  bulletRemoved = true;
                }
                break; // Break enemies loop, bullet consumed
              }
            }

            // Standard enemy killed or special minion depleted
            if (player) {
              addScore(room, player, enemy.points);
            }

            io.to(room.id).emit("enemy_killed", {
              enemyId: enemy.id,
              x: enemy.x + enemy.width / 2,
              y: enemy.y + enemy.height / 2,
              points: enemy.points,
              playerId: bullet.ownerId,
              isFire: bullet.isFire,
            });

            room.enemies.splice(eIdx, 1);

            if (bullet.isPierce) {
              bullet.hitCount = (bullet.hitCount || 0) + 1;
              if (bullet.hitCount >= 2) {
                room.bullets.splice(bIdx, 1);
                bulletRemoved = true;
              }
            } else {
              room.bullets.splice(bIdx, 1);
              bulletRemoved = true;
            }
            break;
          }
        }

        if (bulletRemoved) continue;

        // Player vs Player competitive bullets (deathmatch)
        for (const pId of playerIds) {
          if (pId === bullet.ownerId) continue;
          const otherPlayer = room.players[pId];
          if (checkAABB(bullet, otherPlayer)) {
            otherPlayer.lives--;
            const shooter = room.players[bullet.ownerId];
            if (shooter) {
              addScore(room, shooter, 50);
            }

            io.to(room.id).emit("player_hit", {
              playerId: pId,
              livesLeft: otherPlayer.lives,
              x: bullet.x,
              y: bullet.y,
              hitByPlayer: bullet.ownerId,
            });

            room.bullets.splice(bIdx, 1);
            bulletRemoved = true;

            if (otherPlayer.lives <= 0) {
              room.status = "gameover";
              room.winner = bullet.ownerId;
              io.to(room.id).emit("game_over", {
                reason: `player_eliminated`,
                eliminatedId: pId,
                winnerId: room.winner,
                scores: Object.values(room.players).map(p => ({ id: p.id, score: p.score })),
              });
            }
            break;
          }
        }
      }
    }

    // 7. Check standard wave clear (no boss left, and no standard enemies left)
    if (!room.boss && room.enemies.length === 0 && room.status === "active") {
      if (!room.bossSpawnedThisWave) {
        room.bossSpawnedThisWave = true;
        initBossForWave(room);
        io.to(room.id).emit("boss_alert", {
          wave: room.wave,
          message: `⚠️ ¡ALERTA! DETECTADA SEÑAL DE JEFE FINAL DE OLA ${room.wave} ⚠️`
        });
      } else {
        // Fallback or backup: advance wave
        room.wave++;
        room.bossSpawnedThisWave = false;
        room.bullets = [];
        initEnemiesForWave(room);
        io.to(room.id).emit("next_wave", {
          wave: room.wave,
          enemies: room.enemies,
        });
      }
    }

    // 8. Broadcast state update at 30Hz to the clients
    io.to(room.id).emit("state_update", {
      players: Object.values(room.players),
      enemies: room.enemies,
      bullets: room.bullets,
      llamas: room.llamas,
      mushrooms: room.mushrooms,
      boss: room.boss,
      settings: room.settings,
    });
  }
}, TICK_INTERVAL);

// Start our full-stack server
async function startServer() {
  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`[Server] running on http://localhost:${PORT}`);
  });
}

startServer();
