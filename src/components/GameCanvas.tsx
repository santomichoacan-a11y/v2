import React, { useEffect, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";
import { PlayerState, EnemyState, BulletState, LlamaState, MushroomState } from "../types";
import { generateSpritesheetCanvas, SpriteAnimator, ParticleEmitter } from "../utils/gameAssets";
import { Zap, Shield, Trophy, Users, Star, Play, CircleAlert } from "lucide-react";

// Logical size matching server physics
const LOGICAL_WIDTH = 1000;
const LOGICAL_HEIGHT = 600;

interface FloatingText {
  id: string;
  x: number;
  y: number;
  text: string;
  color: string;
  alpha: number;
  vy: number;
}

export default function GameCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const socketRef = useRef<Socket | null>(null);

  // States for HUD & Overlay UI
  const [roomId, setRoomId] = useState<string>("");
  const [playerNum, setPlayerNum] = useState<1 | 2 | null>(null);
  const [myId, setMyId] = useState<string>("");
  const [gameState, setGameState] = useState<"lobby" | "connecting" | "waiting" | "active" | "gameover">("lobby");
  const [nickname, setNickname] = useState<string>("PILOTO_" + Math.floor(100 + Math.random() * 900));
  const [isMulti, setIsMulti] = useState<boolean>(false);
  const [players, setPlayers] = useState<PlayerState[]>([]);
  const [wave, setWave] = useState<number>(1);
  const [winnerId, setWinnerId] = useState<string | null>(null);
  const [gameoverReason, setGameoverReason] = useState<string>("");
  const [readyStatus, setReadyStatus] = useState<boolean>(false);
  const [lobbyPlayers, setLobbyPlayers] = useState<PlayerState[]>([]);
  const [roomSettings, setRoomSettings] = useState<{
    shootSpeed: "slow" | "normal" | "fast";
    moveSpeed: "slow" | "normal" | "fast";
    difficulty: "easy" | "intermediate" | "hardcore";
    defaultLives: number;
  }>({
    shootSpeed: "normal",
    moveSpeed: "normal",
    difficulty: "intermediate",
    defaultLives: 3,
  });

  // Refs for rendering loop to avoid React re-render lag
  const playersRef = useRef<PlayerState[]>([]);
  const enemiesRef = useRef<EnemyState[]>([]);
  const bulletsRef = useRef<BulletState[]>([]);
  const llamasRef = useRef<LlamaState[]>([]);
  const mushroomsRef = useRef<MushroomState[]>([]);
  const bossRef = useRef<any>(null);
  const floatingTextsRef = useRef<FloatingText[]>([]);

  // Asset managers
  const animatorRef = useRef<SpriteAnimator | null>(null);
  const particlesRef = useRef<ParticleEmitter>(new ParticleEmitter());

  // Input states
  const keysPressedRef = useRef<{ [key: string]: boolean }>({});

  // Background stars
  const starsRef = useRef<{ x: number; y: number; size: number; color: string; speed: number }[]>([]);

  // 8-Bit Web Audio Synthesizer
  const synthSound = (type: "shoot" | "shoot_fire" | "shoot_pierce" | "explosion" | "hit" | "nextWave") => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      if (type === "shoot") {
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(450, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(80, ctx.currentTime + 0.15);
        gain.gain.setValueAtTime(0.1, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.15);
        osc.start();
        osc.stop(ctx.currentTime + 0.15);
      } else if (type === "shoot_fire") {
        // High-energy crackling wave
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(200, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(800, ctx.currentTime + 0.25);
        gain.gain.setValueAtTime(0.15, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.25);
        osc.start();
        osc.stop(ctx.currentTime + 0.25);
      } else if (type === "shoot_pierce") {
        // High pitched laser synth sound
        osc.type = "square";
        osc.frequency.setValueAtTime(600, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(300, ctx.currentTime + 0.18);
        gain.gain.setValueAtTime(0.12, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.18);
        osc.start();
        osc.stop(ctx.currentTime + 0.18);
      } else if (type === "explosion") {
        // Noise-like low rumble
        osc.type = "triangle";
        osc.frequency.setValueAtTime(180, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(10, ctx.currentTime + 0.35);
        gain.gain.setValueAtTime(0.2, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
        osc.start();
        osc.stop(ctx.currentTime + 0.35);
      } else if (type === "hit") {
        osc.type = "square";
        osc.frequency.setValueAtTime(120, ctx.currentTime);
        osc.frequency.linearRampToValueAtTime(300, ctx.currentTime + 0.1);
        gain.gain.setValueAtTime(0.15, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.12);
        osc.start();
        osc.stop(ctx.currentTime + 0.12);
      } else if (type === "nextWave") {
        // Futuristic double sweep
        osc.type = "sine";
        osc.frequency.setValueAtTime(300, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(900, ctx.currentTime + 0.2);
        gain.gain.setValueAtTime(0.1, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.25);
        osc.start();
        osc.stop(ctx.currentTime + 0.25);
      }
    } catch (e) {
      // Audio context block by browser security is expected, swallow safely
    }
  };

  // Generate background space stars
  useEffect(() => {
    const starColors = ["#ff007f", "#00ffcc", "#ffff00", "#ffffff", "#8b00ff"];
    const stars = Array.from({ length: 60 }).map(() => ({
      x: Math.random() * LOGICAL_WIDTH,
      y: Math.random() * LOGICAL_HEIGHT,
      size: 1 + Math.random() * 2,
      color: starColors[Math.floor(Math.random() * starColors.length)],
      speed: 0.1 + Math.random() * 0.4,
    }));
    starsRef.current = stars;
  }, []);

  const startGame = (mode: "single" | "multi") => {
    setGameState("connecting");

    const socket = io();
    socketRef.current = socket;

    socket.on("connect", () => {
      console.log("Connected to server socket");
      // Send nickname and initial client-configured settings
      socket.emit("join_game", { mode, name: nickname, settings: roomSettings });
    });

    socket.on("registered", (data: { roomId: string; playerNum: 1 | 2; playerId: string; isMulti: boolean; settings?: any }) => {
      setRoomId(data.roomId);
      setPlayerNum(data.playerNum);
      setMyId(data.playerId);
      setIsMulti(data.isMulti);
      if (data.settings) {
        setRoomSettings(data.settings);
      }
      if (data.isMulti) {
        setGameState("waiting");
      } else {
        setGameState("active");
      }
    });

    socket.on("lobby_update", (data: { players: PlayerState[]; settings: any }) => {
      setLobbyPlayers(data.players);
      if (data.settings) {
        setRoomSettings(data.settings);
      }
      // Sync local ready status with what the server has
      const me = data.players.find(p => p.id === socketRef.current?.id);
      if (me) {
        setReadyStatus(!!me.ready);
      }
    });

    socket.on("settings_updated", (newSettings: any) => {
      setRoomSettings(newSettings);
    });

    socket.on("game_start", (data: { players: PlayerState[]; enemies: EnemyState[]; wave: number }) => {
      setGameState("active");
      setPlayers(data.players);
      setWave(data.wave);
      playersRef.current = data.players;
      enemiesRef.current = data.enemies;
      llamasRef.current = [];
      mushroomsRef.current = [];
      bossRef.current = null;
      setWinnerId(null);
    });

    socket.on("state_update", (data: { players: PlayerState[]; enemies: EnemyState[]; bullets: BulletState[]; llamas: LlamaState[]; mushrooms?: MushroomState[]; boss: any }) => {
      playersRef.current = data.players;
      enemiesRef.current = data.enemies;
      bulletsRef.current = data.bullets;
      llamasRef.current = data.llamas || [];
      mushroomsRef.current = data.mushrooms || [];
      bossRef.current = data.boss;
      setPlayers(data.players);
    });

    socket.on("boss_hit", (data: { damage: number; hp: number; maxHp: number; x: number; y: number; playerId: string }) => {
      synthSound("hit");
      particlesRef.current.spawnExplosion(data.x, data.y, "#ffff00", 8);
      
      const shooter = playersRef.current.find(p => p.id === data.playerId);
      const shooterName = shooter ? shooter.name : "PILOTO";

      floatingTextsRef.current.push({
        id: `boss_hit_${Date.now()}_${Math.random()}`,
        x: data.x,
        y: data.y - 10,
        text: `-${data.damage}`,
        color: "#ffff00",
        alpha: 1.0,
        vy: -1.3,
      });
    });

    socket.on("boss_killed", (data: { wave: number; enemies: EnemyState[] }) => {
      synthSound("explosion");
      setWave(data.wave);
      enemiesRef.current = data.enemies;
      bossRef.current = null;
      
      // Spawn huge purple celebration fireworks particles!
      particlesRef.current.spawnExplosion(LOGICAL_WIDTH / 2, 120, "#be00ff", 60);

      floatingTextsRef.current.push({
        id: `boss_killed_${Date.now()}`,
        x: LOGICAL_WIDTH / 2,
        y: LOGICAL_HEIGHT / 2 - 30,
        text: "💥 ¡JEFE ELIMINADO! BIENVENIDO A OLA " + data.wave + " 💥",
        color: "#be00ff",
        alpha: 1.2,
        vy: -0.4,
      });
    });

    socket.on("shoot_sound", (data?: { type?: string }) => {
      const type = data?.type || "normal";
      if (type === "fire") {
        synthSound("shoot_fire");
      } else if (type === "pierce") {
        synthSound("shoot_pierce");
      } else {
        synthSound("shoot");
      }
    });

    socket.on("llama_spawned", (data: { count?: number; isSuper: boolean }) => {
      synthSound("nextWave");
      floatingTextsRef.current.push({
        id: `llama_spawn_${Date.now()}`,
        x: LOGICAL_WIDTH / 2,
        y: 80,
        text: data.isSuper ? "🔥 ¡LLAMA SUPREMA APARECIDA! 🔥" : "🦙 ¡LLAMA DE PODER APARECIDA! 🦙",
        color: data.isSuper ? "#ff4500" : "#ffff00",
        alpha: 1.0,
        vy: -0.5,
      });
    });

    socket.on("powerup_collected", (data: { playerId: string; powerupType: string; x: number; y: number }) => {
      synthSound("nextWave");
      const isSuper = data.powerupType === "tripleFire";
      const color = isSuper ? "#ff4500" : "#00ff00";
      particlesRef.current.spawnExplosion(data.x, data.y, color, 25);
      
      const owner = playersRef.current.find(p => p.id === data.playerId);
      const name = owner ? owner.name : "PILOTO";
      const powerupName = isSuper ? "DISPARO DE FUEGO TRIPLE (5s)" : "LASER PERFORADOR (5s)";
      
      floatingTextsRef.current.push({
        id: `powerup_${Date.now()}`,
        x: LOGICAL_WIDTH / 2,
        y: 120,
        text: `💥 ${name} OBTUVO: ${powerupName}`,
        color: color,
        alpha: 1.0,
        vy: -0.6,
      });
    });

    socket.on("powerup_expired", (data: { playerId: string }) => {
      if (data.playerId === socketRef.current?.id) {
        const owner = playersRef.current.find(p => p.id === data.playerId);
        floatingTextsRef.current.push({
          id: `expired_${Date.now()}`,
          x: owner ? owner.x + owner.width / 2 : LOGICAL_WIDTH / 2,
          y: owner ? owner.y - 25 : 450,
          text: "PODER EXPIRADO",
          color: "#ff3333",
          alpha: 1.0,
          vy: -1.0,
        });
      }
    });

    socket.on("speed_up", (data: { interval: number; message: string }) => {
      synthSound("hit");
      floatingTextsRef.current.push({
        id: `speed_up_${Date.now()}`,
        x: LOGICAL_WIDTH / 2,
        y: LOGICAL_HEIGHT / 2 - 40,
        text: data.message,
        color: "#ff0055",
        alpha: 1.0,
        vy: -0.4,
      });
    });

    socket.on("player_hit", (data: { playerId: string; livesLeft: number; x: number; y: number; hitByPlayer?: string }) => {
      synthSound("hit");
      // Trigger a localized yellow and white flash particle effect
      particlesRef.current.spawnExplosion(data.x, data.y, "#ffff00", 12);

      // Create floating hit indicator
      const p = playersRef.current.find(pl => pl.id === data.playerId);
      floatingTextsRef.current.push({
        id: `hit_${Date.now()}_${Math.random()}`,
        x: data.x,
        y: data.y - 15,
        text: data.hitByPlayer ? "STEAL!" : "-1 HP",
        color: "#ff0000",
        alpha: 1.0,
        vy: -1.2,
      });
    });

    socket.on("enemy_killed", (data: { enemyId: string; x: number; y: number; points: number; playerId: string; isFire?: boolean }) => {
      synthSound("explosion");

      // Spawn a massive burst of neon glowing particles matching weapon type
      const color = data.isFire ? "#ff4500" : (data.playerId === socket.id ? "#00ffcc" : "#ff007f");
      particlesRef.current.spawnExplosion(data.x, data.y, color, data.isFire ? 24 : 16);

      // Create a clean floating point popup
      floatingTextsRef.current.push({
        id: `pop_${data.enemyId}_${Date.now()}`,
        x: data.x,
        y: data.y,
        text: `+${data.points}`,
        color: color,
        alpha: 1.0,
        vy: -1.5,
      });
    });

    socket.on("next_wave", (data: { wave: number; enemies: EnemyState[] }) => {
      synthSound("nextWave");
      setWave(data.wave);
      enemiesRef.current = data.enemies;
      
      // Floating wave notification
      floatingTextsRef.current.push({
        id: `wave_${Date.now()}`,
        x: LOGICAL_WIDTH / 2,
        y: LOGICAL_HEIGHT / 2,
        text: `WAVE ${data.wave}!`,
        color: "#ffff00",
        alpha: 1.0,
        vy: -0.8,
      });
    });

    socket.on("game_over", (data: { reason: string; winnerId: string | null; scores: { id: string; score: number }[] }) => {
      setGameState("gameover");
      setWinnerId(data.winnerId);
      setGameoverReason(data.reason);
      synthSound("explosion");
    });

    socket.on("opponent_disconnected", (data: { winnerId: string }) => {
      setGameState("gameover");
      setWinnerId(data.winnerId);
      setGameoverReason("opponent_disconnected");
    });

    socket.on("mushroom_spawned", (data: { x: number }) => {
      synthSound("nextWave");
      floatingTextsRef.current.push({
        id: `mush_spawn_${Date.now()}`,
        x: LOGICAL_WIDTH / 2,
        y: 100,
        text: "🍄 ¡HONGO PIXEL ART REGENERADOR APARECIDO! 🍄",
        color: "#00ffcc",
        alpha: 1.0,
        vy: -0.5,
      });
    });

    socket.on("mushroom_collected", (data: { playerId: string; lives: number; x: number; y: number }) => {
      synthSound("nextWave");
      // Bright green pixel explosion!
      particlesRef.current.spawnExplosion(data.x, data.y, "#00ffcc", 28);
      
      const coll = playersRef.current.find(p => p.id === data.playerId);
      const label = coll ? coll.name : "PILOTO";
      
      floatingTextsRef.current.push({
        id: `mush_coll_${Date.now()}`,
        x: data.x,
        y: data.y - 15,
        text: `🍄 ${label} +1 VIDA!`,
        color: "#00ffcc",
        alpha: 1.0,
        vy: -1.0,
      });
    });

    socket.on("extra_life_awarded", (data: { playerId: string; lives: number; score: number }) => {
      synthSound("nextWave");
      // Celebrate with golden fireworks
      const p = playersRef.current.find(pl => pl.id === data.playerId);
      if (p) {
        particlesRef.current.spawnExplosion(p.x + p.width / 2, p.y + p.height / 2, "#ffff00", 25);
        floatingTextsRef.current.push({
          id: `extra_life_${Date.now()}`,
          x: p.x + p.width / 2,
          y: p.y - 20,
          text: "⭐ ¡VIDA EXTRA! ⭐",
          color: "#ffff00",
          alpha: 1.0,
          vy: -1.2,
        });
      }
    });

    socket.on("special_enemy_hit", (data: { enemyId: string; hp: number; maxHp: number; x: number; y: number }) => {
      synthSound("hit");
      // Cyan defensive shield flash
      particlesRef.current.spawnExplosion(data.x, data.y, "#00ffcc", 6);
      
      floatingTextsRef.current.push({
        id: `special_hit_${data.enemyId}_${Date.now()}`,
        x: data.x,
        y: data.y - 20,
        text: `${data.hp}/${data.maxHp} HP`,
        color: "#00ffcc",
        alpha: 0.9,
        vy: -1.0,
      });
    });
  };

  useEffect(() => {
    // Generate offscreen Spritesheet on startup
    const spritesheet = generateSpritesheetCanvas();
    animatorRef.current = new SpriteAnimator(spritesheet);

    // Keyboard handlers
    const handleKeyDown = (e: KeyboardEvent) => {
      keysPressedRef.current[e.key] = true;
      // Prevent browser default scrolling for spaces and arrows while focused in game
      if (["Space", "ArrowLeft", "ArrowRight", " "].includes(e.key)) {
        e.preventDefault();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      keysPressedRef.current[e.key] = false;
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);

    return () => {
      if (socketRef.current) {
        socketRef.current.disconnect();
      }
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, []);

  // Main high-performance 60FPS local game rendering loop
  useEffect(() => {
    let animationFrameId: number;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Scale canvas properly for 4K resolutions (retina/devicePixelRatio matching) without blur
    const resizeCanvas = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = containerRef.current?.getBoundingClientRect() || { width: LOGICAL_WIDTH, height: LOGICAL_HEIGHT };
      
      // Fit logical aspect ratio inside container
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;

      ctx.setTransform(1, 0, 0, 1, 0, 0); // Reset transform
      ctx.scale((rect.width / LOGICAL_WIDTH) * dpr, (rect.height / LOGICAL_HEIGHT) * dpr);
    };

    resizeCanvas();
    window.addEventListener("resize", resizeCanvas);

    // Render logic
    const render = () => {
      // Clear with dark-space midnight blue
      ctx.fillStyle = "#020215";
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

      // Draw scrolling ambient grid and stars
      ctx.strokeStyle = "rgba(139, 0, 255, 0.08)";
      ctx.lineWidth = 1;
      const gridSize = 40;
      for (let x = 0; x < LOGICAL_WIDTH; x += gridSize) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, LOGICAL_HEIGHT);
        ctx.stroke();
      }
      for (let y = 0; y < LOGICAL_HEIGHT; y += gridSize) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(LOGICAL_WIDTH, y);
        ctx.stroke();
      }

      // Update and draw stars
      for (const star of starsRef.current) {
        star.y += star.speed;
        if (star.y > LOGICAL_HEIGHT) {
          star.y = 0;
          star.x = Math.random() * LOGICAL_WIDTH;
        }
        ctx.fillStyle = star.color;
        ctx.fillRect(star.x, star.y, star.size, star.size);
      }

      // Check current keyboard input state and emit events to server
      if (gameState === "active") {
        if (keysPressedRef.current["a"] || keysPressedRef.current["ArrowLeft"]) {
          socketRef.current?.emit("move", "left");
        }
        if (keysPressedRef.current["d"] || keysPressedRef.current["ArrowRight"]) {
          socketRef.current?.emit("move", "right");
        }
        if (keysPressedRef.current[" "] || keysPressedRef.current["Enter"]) {
          socketRef.current?.emit("shoot");
        }
      }

      // Render players using SpriteAnimator
      const currentPlayers = playersRef.current;
      for (const p of currentPlayers) {
        const type = p.playerNum === 1 ? "player1" : "player2";
        
        // Render powerup glow aura
        if (p.powerup && p.powerup !== "none") {
          ctx.save();
          ctx.beginPath();
          ctx.arc(p.x + p.width / 2, p.y + p.height / 2, Math.max(p.width, p.height) * 0.7, 0, Math.PI * 2);
          ctx.strokeStyle = p.powerup === "tripleFire" ? "#ff4500" : "#00ff00";
          ctx.lineWidth = 2 + Math.sin(Date.now() / 60) * 1.5;
          ctx.shadowBlur = 10;
          ctx.shadowColor = p.powerup === "tripleFire" ? "#ff4500" : "#00ff00";
          ctx.stroke();
          ctx.restore();
        }

        // Draw player ship
        let drawShip = true;
        if (p.powerup === "tripleFire") {
          // Mario super mushroom blink effect
          drawShip = Math.floor(Date.now() / 80) % 2 === 0;
        }
        if (drawShip) {
          animatorRef.current?.draw(ctx, type, 0, p.x, p.y, p.width, p.height);
        }

        // Draw Player indicator tag under player
        ctx.fillStyle = p.color;
        ctx.font = "bold 9px monospace";
        ctx.textAlign = "center";
        ctx.fillText(p.name, p.x + p.width / 2, p.y + p.height + 12);
      }

      // Render Llamas (multiple)
      const currentLlamas = llamasRef.current;
      for (const llama of currentLlamas) {
        let drawLlama = true;
        if (llama.isSuper) {
          // Mario mushroom flashing / blinking
          drawLlama = Math.floor(Date.now() / 100) % 2 === 0;
        }
        if (drawLlama) {
          animatorRef.current?.draw(ctx, "llama", llama.frame, llama.x, llama.y, llama.width, llama.height);
        }
      }

      // Render Mushrooms (multiple descending power-ups)
      const currentMushrooms = mushroomsRef.current;
      for (const mushroom of currentMushrooms) {
        // Subtle pixel heartbeat pulsing glow
        ctx.save();
        ctx.shadowBlur = 10;
        ctx.shadowColor = "#00ffcc";
        animatorRef.current?.draw(ctx, "mushroom", mushroom.frame, mushroom.x, mushroom.y, mushroom.width, mushroom.height);
        ctx.restore();
      }

      // Render Final Boss
      const boss = bossRef.current;
      if (boss) {
        // Draw boss sprite
        animatorRef.current?.draw(ctx, "boss", boss.frame, boss.x, boss.y, boss.width, boss.height);

        // Draw Boss Cybernetic HP bar at top center of screen
        const barWidth = 360;
        const barHeight = 14;
        const barX = (LOGICAL_WIDTH - barWidth) / 2;
        const barY = 16;

        // Glow behind health bar
        ctx.save();
        ctx.shadowBlur = 12;
        ctx.shadowColor = "#be00ff";
        
        // Background container
        ctx.fillStyle = "rgba(10, 2, 28, 0.8)";
        ctx.fillRect(barX, barY, barWidth, barHeight);
        ctx.strokeStyle = "#be00ff";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(barX, barY, barWidth, barHeight);

        // Fill proportional to health
        const pct = Math.max(0, Math.min(1, boss.hp / boss.maxHp));
        const fillWidth = (barWidth - 4) * pct;

        if (fillWidth > 0) {
          // Gradient fill fuchsia to bright yellow
          const gradient = ctx.createLinearGradient(barX + 2, barY + 2, barX + 2 + fillWidth, barY + 2);
          gradient.addColorStop(0, "#be00ff");
          gradient.addColorStop(0.5, "#ff007f");
          gradient.addColorStop(1, "#ffff00");
          ctx.fillStyle = gradient;
          ctx.fillRect(barX + 2, barY + 2, fillWidth, barHeight - 4);
        }
        ctx.restore();

        // HP Text label
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 9px monospace";
        ctx.textAlign = "center";
        ctx.fillText(`ALIEN OVERLORD BOSS: ${boss.hp} / ${boss.maxHp} HP`, LOGICAL_WIDTH / 2, barY + 10);
      }

      // Render enemies
      const currentEnemies = enemiesRef.current;
      for (const e of currentEnemies) {
        // Draw special minion defensive shield aura
        if (e.isSpecial) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(e.x + e.width / 2, e.y + e.height / 2, Math.max(e.width, e.height) * 0.75, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(0, 255, 204, 0.65)";
          ctx.lineWidth = 2 + Math.sin(Date.now() / 80) * 0.8;
          ctx.shadowBlur = 10;
          ctx.shadowColor = "#00ffcc";
          ctx.stroke();
          ctx.restore();
        }

        const enemyTypeStr = `enemy_${e.type}` as any;
        animatorRef.current?.draw(ctx, enemyTypeStr, e.frame, e.x, e.y, e.width, e.height);
      }

      // Render bullets
      const currentBullets = bulletsRef.current;
      for (const b of currentBullets) {
        let spriteType: "laser_p1" | "laser_p2" | "laser_enemy" | "laser_fire" = "laser_enemy";
        if (b.ownerId !== "enemies") {
          if (b.isFire) {
            spriteType = "laser_fire";
          } else {
            const owner = currentPlayers.find((p) => p.id === b.ownerId);
            spriteType = owner?.playerNum === 1 ? "laser_p1" : "laser_p2";
          }
        }
        animatorRef.current?.draw(ctx, spriteType, 0, b.x, b.y, b.width, b.height);
      }

      // Update and Draw floating popups
      const fTexts = floatingTextsRef.current;
      for (let i = fTexts.length - 1; i >= 0; i--) {
        const t = fTexts[i];
        t.y += t.vy;
        t.alpha -= 0.02;

        ctx.save();
        ctx.globalAlpha = t.alpha;
        ctx.fillStyle = t.color;
        ctx.font = "bold 13px monospace";
        ctx.textAlign = "center";
        ctx.fillText(t.text, t.x, t.y);
        ctx.restore();

        if (t.alpha <= 0) {
          fTexts.splice(i, 1);
        }
      }

      // Update and Draw low-latency high-performance client particle systems
      particlesRef.current.update();
      particlesRef.current.draw(ctx);

      animationFrameId = requestAnimationFrame(render);
    };

    render();

    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener("resize", resizeCanvas);
    };
  }, [gameState]);

  // UI Handlers
  const getPlayer1 = () => players.find(p => p.playerNum === 1);
  const getPlayer2 = () => players.find(p => p.playerNum === 2);
  const myPlayer = players.find(p => p.id === myId);

  return (
    <div className="flex flex-col h-full bg-[#03031a] text-white select-none">
      {/* 1. Header with floating modern HUD */}
      <header className="border-b border-[#2a1b5c] bg-[#050524] px-6 py-3 flex items-center justify-between shadow-lg">
        <div className="flex items-center gap-2">
          <Star className="text-[#ff007f] animate-pulse" size={24} />
          <h1 className="font-mono text-xl font-bold tracking-wider bg-gradient-to-r from-[#ff007f] via-[#ffff00] to-[#00ffcc] bg-clip-text text-transparent">
            NEON SPACE INVADERS
          </h1>
        </div>

        {/* Room & Match Information */}
        <div className="flex items-center gap-6 font-mono text-xs">
          <div className="flex items-center gap-2 bg-[#0d0d38] px-3 py-1.5 rounded border border-[#2a1b5c]">
            <Users size={14} className="text-[#00ffcc]" />
            <span>MODE: <span className="text-[#00ffcc] font-bold">{gameState === "lobby" ? "MAIN MENU" : isMulti ? "MULTIPLAYER" : "SOLO"}</span></span>
          </div>

          <div className="flex items-center gap-2 bg-[#0d0d38] px-3 py-1.5 rounded border border-[#2a1b5c]">
            <Trophy size={14} className="text-[#ffff00]" />
            <span>WAVE: <span className="text-[#ffff00] font-bold">{wave}</span></span>
          </div>
        </div>
      </header>

      {/* 2. Main Game Stage Area */}
      <main className="flex-1 relative flex flex-col items-center justify-center p-4">
        {gameState === "lobby" ? (
          <div className="w-full max-w-4xl mb-3 px-2 font-mono text-center text-xs tracking-wider text-gray-500 animate-pulse">
            🛸 INGRESA TU FIRMA DE PILOTO Y SELECCIONA TU MODO DE COMBATE 🛸
          </div>
        ) : (
          /* Real-time score HUD */
          <div className="w-full max-w-4xl grid grid-cols-2 gap-4 mb-3 px-2 font-mono">
            {/* Player 1 HUD Card */}
            <div className={`p-2.5 rounded-lg border transition-all ${
              getPlayer1() ? "bg-[#050524]/80 border-[#ff007f]/50 shadow-[0_0_12px_rgba(255,0,127,0.15)]" : "bg-[#04041a] border-dashed border-[#2a1b5c]"
            }`}>
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#ff007f] animate-ping" />
                  <span className="text-[#ff007f] font-bold text-sm">{getPlayer1()?.name ?? "PLAYER 1"} (ROJO)</span>
                  {getPlayer1()?.id === myId && <span className="text-[10px] bg-[#ff007f]/20 text-[#ff007f] px-1.5 py-0.5 rounded">TÚ</span>}
                </div>
                <div className="text-right">
                  <span className="text-gray-400 text-xs mr-2">PUNTOS:</span>
                  <span className="text-lg font-extrabold text-[#ff007f]">{getPlayer1()?.score ?? 0}</span>
                </div>
              </div>
              
              {/* Lives Indicators */}
              {getPlayer1() && (
                <div className="flex flex-col gap-1 mt-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-gray-400 mr-2">VIDAS:</span>
                    {Array.from({ length: 3 }).map((_, idx) => (
                      <Shield
                        key={idx}
                        size={15}
                        className={`${
                          idx < (getPlayer1()?.lives ?? 0)
                            ? "fill-[#ff007f] text-[#ff007f]"
                            : "text-gray-700"
                        }`}
                      />
                    ))}
                  </div>

                  {getPlayer1()?.powerup && getPlayer1()?.powerup !== "none" && (
                    <div className="mt-1 flex items-center gap-1.5 text-xs">
                      <span className="text-[#ff007f] font-extrabold">PODER:</span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase animate-pulse border ${
                        getPlayer1()?.powerup === "tripleFire" 
                          ? "bg-[#ff4500]/20 text-[#ff4500] border-[#ff4500]/50" 
                          : "bg-green-500/20 text-green-400 border-green-500/50"
                      }`}>
                        {getPlayer1()?.powerup === "tripleFire" ? "🔥 Fuego Triple" : "⚡ Perforador"}
                      </span>
                      <span className="text-gray-500 text-[10px] font-bold">({Math.ceil((getPlayer1()?.powerupTimeLeft || 0) / 1000)}s)</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Player 2 HUD Card or OFFLINE Card */}
            {isMulti ? (
              <div className={`p-2.5 rounded-lg border transition-all ${
                getPlayer2() ? "bg-[#050524]/80 border-[#00ffcc]/50 shadow-[0_0_12px_rgba(0,255,204,0.15)]" : "bg-[#04041a] border-dashed border-[#2a1b5c]"
              }`}>
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#00ffcc] animate-ping" />
                    <span className="text-[#00ffcc] font-bold text-sm">{getPlayer2()?.name ?? "PLAYER 2"} (TEAL)</span>
                    {getPlayer2()?.id === myId && <span className="text-[10px] bg-[#00ffcc]/20 text-[#00ffcc] px-1.5 py-0.5 rounded">TÚ</span>}
                  </div>
                  <div className="text-right">
                    <span className="text-gray-400 text-xs mr-2">PUNTOS:</span>
                    <span className="text-lg font-extrabold text-[#00ffcc]">{getPlayer2()?.score ?? 0}</span>
                  </div>
                </div>

                {/* Lives Indicators */}
                {getPlayer2() ? (
                  <div className="flex flex-col gap-1 mt-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-gray-400 mr-2">VIDAS:</span>
                      {Array.from({ length: 3 }).map((_, idx) => (
                        <Shield
                          key={idx}
                          size={15}
                          className={`${
                            idx < (getPlayer2()?.lives ?? 0)
                              ? "fill-[#00ffcc] text-[#00ffcc]"
                              : "text-gray-700"
                          }`}
                        />
                      ))}
                    </div>

                    {getPlayer2()?.powerup && getPlayer2()?.powerup !== "none" && (
                      <div className="mt-1 flex items-center gap-1.5 text-xs">
                        <span className="text-[#00ffcc] font-extrabold">PODER:</span>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase animate-pulse border ${
                          getPlayer2()?.powerup === "tripleFire" 
                            ? "bg-[#ff4500]/20 text-[#ff4500] border-[#ff4500]/50" 
                            : "bg-green-500/20 text-green-400 border-green-500/50"
                        }`}>
                          {getPlayer2()?.powerup === "tripleFire" ? "🔥 Fuego Triple" : "⚡ Perforador"}
                        </span>
                        <span className="text-gray-500 text-[10px] font-bold">({Math.ceil((getPlayer2()?.powerupTimeLeft || 0) / 1000)}s)</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-[#00ffcc]/60 text-xs italic mt-2 animate-pulse flex items-center gap-1">
                    <CircleAlert size={12} /> Esperando rival...
                  </div>
                )}
              </div>
            ) : (
              <div className="p-2.5 rounded-lg border bg-[#030310] border-dashed border-[#2a1b5c]/40 flex flex-col justify-center">
                <div className="flex justify-between items-center opacity-40">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-gray-600" />
                    <span className="text-gray-400 font-bold text-sm">SECTOR 2 (VACÍO)</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-gray-500">OFFLINE</span>
                </div>
                <span className="text-[10px] text-gray-600 font-mono mt-1">MODO INDIVIDUAL: BATALLA POR PUNTAJE SOLITARIO</span>
              </div>
            )}
          </div>
        )}

        {/* 3. The Canvas Frame Container */}
        <div 
          ref={containerRef}
          className="relative w-full max-w-4xl aspect-[4/3] bg-black border-2 border-[#2a1b5c] rounded-xl overflow-hidden shadow-[0_0_30px_rgba(139,0,255,0.25)]"
        >
          <canvas 
            id="retro-canvas"
            ref={canvasRef} 
            className="block"
            style={{ imageRendering: "pixelated" }}
          />

          {/* Lobby Screen Overlay */}
          {gameState === "lobby" && (
            <div className="absolute inset-0 bg-black/90 flex flex-col items-center justify-center p-4 backdrop-blur-sm z-10 font-mono overflow-y-auto">
              <div className="max-w-2xl w-full bg-[#050524]/95 border-2 border-[#2a1b5c] rounded-2xl p-5 shadow-[0_0_40px_rgba(139,0,255,0.35)] relative overflow-hidden">
                {/* Glow effects */}
                <div className="absolute -top-10 -left-10 w-24 h-24 bg-[#ff007f] rounded-full blur-2xl opacity-10" />
                <div className="absolute -bottom-10 -right-10 w-24 h-24 bg-[#00ffcc] rounded-full blur-2xl opacity-10" />

                <div className="text-center mb-4">
                  <Star className="mx-auto text-[#ffff00] animate-bounce mb-1" size={28} />
                  <h2 className="text-2xl font-black tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-[#ff007f] via-[#ffff00] to-[#00ffcc]">
                    NEON SPACE WAR
                  </h2>
                  <div className="text-[9px] text-gray-500 uppercase tracking-[0.25em] border-b border-[#2a1b5c]/60 pb-1.5">
                    Space Battle Force • Pixel Art Arcade
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4 text-left">
                  {/* Left Column: Player & Game Modes */}
                  <div className="space-y-4">
                    <div>
                      <label className="block text-[10px] font-bold text-gray-400 mb-1 uppercase tracking-wider">
                        ✍️ FIRMA DEL PILOTO
                      </label>
                      <input
                        type="text"
                        maxLength={14}
                        value={nickname}
                        onChange={(e) => setNickname(e.target.value.toUpperCase().replace(/\s/g, "_"))}
                        className="w-full bg-[#0c0c2d] border border-[#2a1b5c] rounded-lg px-3 py-1.5 text-xs text-[#00ffcc] focus:outline-none focus:border-[#ff007f] focus:shadow-[0_0_8px_rgba(255,0,127,0.2)] transition-all uppercase tracking-wider font-bold text-center"
                      />
                    </div>

                    <div className="p-3 bg-[#0c0c2d]/50 border border-[#2a1b5c]/60 rounded-xl space-y-2">
                      <div className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">🎮 MODOS DE COMBATE</div>
                      
                      <button
                        onClick={() => startGame("single")}
                        className="w-full group relative flex flex-col items-center justify-center bg-[#ff007f]/10 hover:bg-[#ff007f]/20 border border-[#ff007f]/40 hover:border-[#ff007f] rounded-lg p-2.5 text-center transition-all cursor-pointer active:scale-[0.98]"
                      >
                        <div className="flex items-center gap-1.5 text-[#ff007f] font-black tracking-wider text-xs">
                          <Play size={12} className="group-hover:translate-x-0.5 transition-transform" />
                          1 JUGADOR (SOLITARIO)
                        </div>
                        <div className="text-[9px] text-gray-500 mt-0.5">
                          Inicia con tus reglas personalizadas.
                        </div>
                      </button>

                      <button
                        onClick={() => startGame("multi")}
                        className="w-full group relative flex flex-col items-center justify-center bg-[#00ffcc]/10 hover:bg-[#00ffcc]/20 border border-[#00ffcc]/40 hover:border-[#00ffcc] rounded-lg p-2.5 text-center transition-all cursor-pointer active:scale-[0.98]"
                      >
                        <div className="flex items-center gap-1.5 text-[#00ffcc] font-black tracking-wider text-xs">
                          <Users size={12} className="group-hover:scale-105 transition-transform" />
                          2 JUGADORES (COOPERATIVO)
                        </div>
                        <div className="text-[9px] text-gray-500 mt-0.5">
                           Matchmaking en vivo con listo y reglas sincronizadas.
                        </div>
                      </button>
                    </div>
                  </div>

                  {/* Right Column: Game Configurations Panel */}
                  <div className="p-3 bg-[#08082c] border border-[#2a1b5c] rounded-xl space-y-3.5">
                    <div className="text-[10px] font-extrabold text-[#ffff00] border-b border-[#2a1b5c] pb-1 uppercase tracking-wider flex items-center gap-1">
                      ⚙️ PANEL DE CONFIGURACIÓN
                    </div>

                    {/* Difficulty */}
                    <div>
                      <div className="text-[9px] font-bold text-gray-400 uppercase mb-1">NIVEL DE DIFICULTAD</div>
                      <div className="grid grid-cols-3 gap-1">
                        {(["easy", "intermediate", "hardcore"] as const).map((d) => (
                          <button
                            key={d}
                            onClick={() => setRoomSettings({ ...roomSettings, difficulty: d })}
                            className={`py-1 text-[9px] font-black rounded border transition-all cursor-pointer uppercase ${
                              roomSettings.difficulty === d
                                ? "bg-[#be00ff]/25 text-[#be00ff] border-[#be00ff] shadow-[0_0_6px_rgba(190,0,255,0.3)]"
                                : "bg-[#04041a] text-gray-500 border-[#2a1b5c] hover:text-gray-300"
                            }`}
                          >
                            {d === "easy" ? "Fácil" : d === "intermediate" ? "Medio" : "Hardcore"}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Shot speed */}
                    <div>
                      <div className="text-[9px] font-bold text-gray-400 uppercase mb-1">VELOCIDAD DE DISPARO</div>
                      <div className="grid grid-cols-3 gap-1">
                        {(["slow", "normal", "fast"] as const).map((s) => (
                          <button
                            key={s}
                            onClick={() => setRoomSettings({ ...roomSettings, shootSpeed: s })}
                            className={`py-1 text-[9px] font-black rounded border transition-all cursor-pointer uppercase ${
                              roomSettings.shootSpeed === s
                                ? "bg-[#ff007f]/25 text-[#ff007f] border-[#ff007f] shadow-[0_0_6px_rgba(255,0,127,0.3)]"
                                : "bg-[#04041a] text-gray-500 border-[#2a1b5c] hover:text-gray-300"
                            }`}
                          >
                            {s === "slow" ? "Lento" : s === "normal" ? "Normal" : "Rápido"}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Move speed */}
                    <div>
                      <div className="text-[9px] font-bold text-gray-400 uppercase mb-1">VELOCIDAD DE MOVIMIENTO</div>
                      <div className="grid grid-cols-3 gap-1">
                        {(["slow", "normal", "fast"] as const).map((m) => (
                          <button
                            key={m}
                            onClick={() => setRoomSettings({ ...roomSettings, moveSpeed: m })}
                            className={`py-1 text-[9px] font-black rounded border transition-all cursor-pointer uppercase ${
                              roomSettings.moveSpeed === m
                                ? "bg-[#00ffcc]/25 text-[#00ffcc] border-[#00ffcc] shadow-[0_0_6px_rgba(0,255,204,0.3)]"
                                : "bg-[#04041a] text-gray-500 border-[#2a1b5c] hover:text-gray-300"
                            }`}
                          >
                            {m === "slow" ? "Lento" : m === "normal" ? "Normal" : "Rápido"}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Default Lives */}
                    <div>
                      <div className="text-[9px] font-bold text-gray-400 uppercase mb-1 flex justify-between">
                        <span>VIDAS INICIALES POR DEFECTO</span>
                        <span className="text-[#ffff00] font-extrabold">{roomSettings.defaultLives} VIDAS</span>
                      </div>
                      <div className="flex items-center justify-between bg-[#04041a] border border-[#2a1b5c] rounded px-2 py-0.5">
                        <button
                          onClick={() => setRoomSettings({ ...roomSettings, defaultLives: Math.max(1, roomSettings.defaultLives - 1) })}
                          className="text-[#ff007f] hover:text-white font-extrabold text-xs px-2 cursor-pointer"
                        >
                          -
                        </button>
                        <span className="text-xs font-bold">{roomSettings.defaultLives}</span>
                        <button
                          onClick={() => setRoomSettings({ ...roomSettings, defaultLives: Math.min(5, roomSettings.defaultLives + 1) })}
                          className="text-[#00ffcc] hover:text-white font-extrabold text-xs px-2 cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="text-[9px] text-gray-500 text-center leading-relaxed max-w-lg mx-auto bg-[#0d0d38]/40 px-3 py-1.5 rounded border border-[#2a1b5c]/30">
                  🛸 <span className="text-gray-400 font-bold">REGLAS GENERALES:</span> Avanza derrotando enemigos. Cada 5 olas aparece un Jefe Final letal. Recoge las llamas de poder que descienden para desbloquear ataques potenciados (¡Fuego Triple o Láser Perforador!).
                </div>
              </div>
            </div>
          )}

          {/* Connected Waiting State Overlay / Active Multiplayer Lobby */}
          {gameState === "waiting" && (
            <div className="absolute inset-0 bg-black/92 flex flex-col items-center justify-center p-4 backdrop-blur-sm z-10 font-mono">
              <div className="max-w-2xl w-full bg-[#050524]/95 border-2 border-[#2a1b5c] rounded-2xl p-5 shadow-[0_0_40px_rgba(0,255,204,0.25)] relative overflow-hidden flex flex-col gap-4">
                
                {/* Header Lobby info */}
                <div className="text-center border-b border-[#2a1b5c]/80 pb-2 flex justify-between items-center">
                  <div className="text-left">
                    <span className="text-[10px] text-gray-400 font-bold block uppercase tracking-wider">LOBBY MULTIJUGADOR</span>
                    <span className="text-[#00ffcc] font-black text-sm uppercase tracking-widest">SALA: {roomId}</span>
                  </div>
                  <div className="flex items-center gap-1.5 bg-[#0d0d38] px-3 py-1 rounded border border-[#2a1b5c] text-[10px]">
                    <span className="w-2 h-2 rounded-full bg-[#00ffcc] animate-ping" />
                    <span>MATCHMAKING ONLINE</span>
                  </div>
                </div>

                {/* Content grid: Players lists on left, settings on right */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-left">
                  
                  {/* Left panel: Active Players statuses */}
                  <div className="space-y-3">
                    <div className="text-[10px] font-extrabold text-gray-300 uppercase tracking-wider">👥 PILOTOS EN SINTONÍA</div>
                    
                    <div className="space-y-2">
                      {/* Player 1 Slot */}
                      <div className={`p-2.5 rounded-lg border flex items-center justify-between ${
                        lobbyPlayers.some(p => p.playerNum === 1) 
                          ? "bg-[#ff007f]/5 border-[#ff007f]/30" 
                          : "bg-[#04041a] border-dashed border-[#2a1b5c] text-gray-600"
                      }`}>
                        <div className="flex items-center gap-2">
                          <span className={`w-2 h-2 rounded-full ${lobbyPlayers.some(p => p.playerNum === 1) ? "bg-[#ff007f]" : "bg-gray-700"}`} />
                          <div>
                            <span className="text-[10px] text-gray-400 block font-bold">PILOTO 1 (ANFITRIÓN)</span>
                            <span className="font-extrabold text-xs text-white">
                              {lobbyPlayers.find(p => p.playerNum === 1)?.name || "ESPERANDO JUGADOR..."}
                            </span>
                          </div>
                        </div>
                        {lobbyPlayers.some(p => p.playerNum === 1) && (
                          <span className={`text-[9px] font-black px-2 py-0.5 rounded border ${
                            lobbyPlayers.find(p => p.playerNum === 1)?.ready
                              ? "bg-green-500/20 text-green-400 border-green-500/50"
                              : "bg-red-500/20 text-red-400 border-red-500/50 animate-pulse"
                          }`}>
                            {lobbyPlayers.find(p => p.playerNum === 1)?.ready ? "¡LISTO!" : "PENDIENTE"}
                          </span>
                        )}
                      </div>

                      {/* Player 2 Slot */}
                      <div className={`p-2.5 rounded-lg border flex items-center justify-between ${
                        lobbyPlayers.some(p => p.playerNum === 2) 
                          ? "bg-[#00ffcc]/5 border-[#00ffcc]/30" 
                          : "bg-[#04041a] border-dashed border-[#2a1b5c] text-gray-600 animate-pulse"
                      }`}>
                        <div className="flex items-center gap-2">
                          <span className={`w-2 h-2 rounded-full ${lobbyPlayers.some(p => p.playerNum === 2) ? "bg-[#00ffcc]" : "bg-gray-700"}`} />
                          <div>
                            <span className="text-[10px] text-gray-400 block font-bold">PILOTO 2 (OPONENTE)</span>
                            <span className="font-extrabold text-xs text-white">
                              {lobbyPlayers.find(p => p.playerNum === 2)?.name || "BUSCANDO RIVAL..."}
                            </span>
                          </div>
                        </div>
                        {lobbyPlayers.some(p => p.playerNum === 2) && (
                          <span className={`text-[9px] font-black px-2 py-0.5 rounded border ${
                            lobbyPlayers.find(p => p.playerNum === 2)?.ready
                              ? "bg-green-500/20 text-green-400 border-green-500/50"
                              : "bg-red-500/20 text-red-400 border-red-500/50 animate-pulse"
                          }`}>
                            {lobbyPlayers.find(p => p.playerNum === 2)?.ready ? "¡LISTO!" : "PENDIENTE"}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="bg-[#0b0b2e] border border-[#2a1b5c] rounded-lg p-2.5 space-y-1.5 text-[9px] text-gray-400 leading-relaxed">
                      <span className="text-[#ffff00] font-bold block mb-1">🎮 CONTROLES MULTIJUGADOR (ONLINE):</span>
                      <p>Cada jugador maniobra cómodamente en su propia pantalla con las mismas teclas. El servidor unifica los estados para un combate competitivo sincronizado:</p>
                      <ul className="list-disc list-inside space-y-0.5 mt-1 font-bold text-gray-300">
                        <li><span className="text-[#00ffcc]">A / D / Flechas:</span> Moverse a la izquierda / derecha</li>
                        <li><span className="text-[#00ffcc]">ESPACIO / ENTER:</span> Lanzar ráfaga láser</li>
                      </ul>
                    </div>
                  </div>

                  {/* Right panel: Sychronized Game Settings */}
                  <div className="p-3 bg-[#08082c] border border-[#2a1b5c] rounded-xl flex flex-col justify-between">
                    <div className="space-y-3">
                      <div className="text-[10px] font-extrabold text-[#ffff00] border-b border-[#2a1b5c]/60 pb-1 uppercase tracking-wider flex items-center justify-between">
                        <span>⚙️ PARÁMETROS DE SALA</span>
                        {playerNum === 2 && (
                          <span className="text-[8px] text-red-400 font-normal italic lowercase">(host controla)</span>
                        )}
                      </div>

                      {/* Difficulty configuration */}
                      <div>
                        <div className="text-[8px] font-bold text-gray-400 uppercase mb-0.5">DIFICULTAD:</div>
                        <div className="grid grid-cols-3 gap-1">
                          {(["easy", "intermediate", "hardcore"] as const).map((d) => {
                            const isSelected = roomSettings.difficulty === d;
                            const isHost = playerNum === 1;
                            return (
                              <button
                                key={d}
                                disabled={!isHost}
                                onClick={() => {
                                  if (!isHost) return;
                                  const s = { ...roomSettings, difficulty: d };
                                  setRoomSettings(s);
                                  socketRef.current?.emit("update_settings", s);
                                }}
                                className={`py-1 text-[8px] font-bold rounded border uppercase cursor-pointer ${
                                  isSelected
                                    ? "bg-[#be00ff]/25 text-[#be00ff] border-[#be00ff]"
                                    : "bg-[#04041a] text-gray-600 border-[#2a1b5c] hover:text-gray-400"
                                } ${!isHost ? "opacity-90 cursor-not-allowed" : ""}`}
                              >
                                {d === "easy" ? "Fácil" : d === "intermediate" ? "Medio" : "Hardcore"}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Shot speed configuration */}
                      <div>
                        <div className="text-[8px] font-bold text-gray-400 uppercase mb-0.5">CADENCIA DISPARO:</div>
                        <div className="grid grid-cols-3 gap-1">
                          {(["slow", "normal", "fast"] as const).map((s) => {
                            const isSelected = roomSettings.shootSpeed === s;
                            const isHost = playerNum === 1;
                            return (
                              <button
                                key={s}
                                disabled={!isHost}
                                onClick={() => {
                                  if (!isHost) return;
                                  const settings = { ...roomSettings, shootSpeed: s };
                                  setRoomSettings(settings);
                                  socketRef.current?.emit("update_settings", settings);
                                }}
                                className={`py-1 text-[8px] font-bold rounded border uppercase cursor-pointer ${
                                  isSelected
                                    ? "bg-[#ff007f]/25 text-[#ff007f] border-[#ff007f]"
                                    : "bg-[#04041a] text-gray-600 border-[#2a1b5c] hover:text-gray-400"
                                } ${!isHost ? "opacity-90 cursor-not-allowed" : ""}`}
                              >
                                {s === "slow" ? "Lento" : s === "normal" ? "Normal" : "Rápido"}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Move speed configuration */}
                      <div>
                        <div className="text-[8px] font-bold text-gray-400 uppercase mb-0.5">VELOCIDAD MÓVIL:</div>
                        <div className="grid grid-cols-3 gap-1">
                          {(["slow", "normal", "fast"] as const).map((m) => {
                            const isSelected = roomSettings.moveSpeed === m;
                            const isHost = playerNum === 1;
                            return (
                              <button
                                key={m}
                                disabled={!isHost}
                                onClick={() => {
                                  if (!isHost) return;
                                  const settings = { ...roomSettings, moveSpeed: m };
                                  setRoomSettings(settings);
                                  socketRef.current?.emit("update_settings", settings);
                                }}
                                className={`py-1 text-[8px] font-bold rounded border uppercase cursor-pointer ${
                                  isSelected
                                    ? "bg-[#00ffcc]/25 text-[#00ffcc] border-[#00ffcc]"
                                    : "bg-[#04041a] text-gray-600 border-[#2a1b5c] hover:text-gray-400"
                                } ${!isHost ? "opacity-90 cursor-not-allowed" : ""}`}
                              >
                                {m === "slow" ? "Lento" : m === "normal" ? "Normal" : "Rápido"}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Default Lives configuration */}
                      <div>
                        <div className="text-[8px] font-bold text-gray-400 uppercase mb-0.5 flex justify-between">
                          <span>VIDAS INICIALES</span>
                          <span className="text-[#ffff00] font-extrabold">{roomSettings.defaultLives} VIDAS</span>
                        </div>
                        <div className="flex items-center justify-between bg-[#04041a] border border-[#2a1b5c] rounded px-2 py-0.5">
                          <button
                            disabled={playerNum !== 1}
                            onClick={() => {
                              const s = { ...roomSettings, defaultLives: Math.max(1, roomSettings.defaultLives - 1) };
                              setRoomSettings(s);
                              socketRef.current?.emit("update_settings", s);
                            }}
                            className={`text-[#ff007f] font-extrabold text-xs px-1 hover:text-white cursor-pointer ${playerNum !== 1 ? "opacity-50 cursor-not-allowed" : ""}`}
                          >
                            -
                          </button>
                          <span className="text-xs font-bold text-white">{roomSettings.defaultLives}</span>
                          <button
                            disabled={playerNum !== 1}
                            onClick={() => {
                              const s = { ...roomSettings, defaultLives: Math.min(5, roomSettings.defaultLives + 1) };
                              setRoomSettings(s);
                              socketRef.current?.emit("update_settings", s);
                            }}
                            className={`text-[#00ffcc] font-extrabold text-xs px-1 hover:text-white cursor-pointer ${playerNum !== 1 ? "opacity-50 cursor-not-allowed" : ""}`}
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* READY ACTION BUTTON FOR MULTIPLAYER */}
                    <button
                      onClick={() => {
                        const nextReady = !readyStatus;
                        setReadyStatus(nextReady);
                        socketRef.current?.emit("set_ready", { name: nickname, ready: nextReady });
                      }}
                      className={`w-full py-2.5 rounded-lg font-black text-xs uppercase cursor-pointer tracking-wider shadow-md transition-all active:scale-[0.98] mt-3 ${
                        readyStatus
                          ? "bg-green-500 hover:bg-green-400 text-black shadow-[0_0_12px_rgba(34,197,94,0.4)]"
                          : "bg-gradient-to-r from-[#ff007f] to-[#00ffcc] text-black hover:brightness-110 shadow-[0_0_12px_rgba(255,0,127,0.3)] animate-pulse"
                      }`}
                    >
                      {readyStatus ? "✅ ¡ESTÁS LISTO!" : "🔥 MARCAR COMO LISTO"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Game Connecting State Overlay */}
          {gameState === "connecting" && (
            <div className="absolute inset-0 bg-black flex flex-col items-center justify-center text-center p-6 z-10 font-mono">
              <Zap className="text-[#ffff00] animate-bounce mb-3" size={40} />
              <h2 className="text-xl font-bold tracking-widest text-gray-300">CONECTANDO CON EL SERVIDOR</h2>
              <p className="text-xs text-gray-500 mt-2">Iniciando protocolo de baja latencia a 30Hz...</p>
            </div>
          )}

          {/* Game Over Screen Overlay */}
          {gameState === "gameover" && (
            <div className="absolute inset-0 bg-black/90 flex flex-col items-center justify-center text-center p-6 backdrop-blur-sm z-10 font-mono">
              <Trophy className="text-[#ffff00] mb-3 animate-pulse" size={56} />
              
              <h2 className="text-3xl font-black tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-[#ff007f] via-[#ffff00] to-[#00ffcc] animate-pulse">
                FIN DE LA PARTIDA
              </h2>

              <p className="text-gray-400 text-sm mt-2 max-w-sm">
                {gameoverReason === "invaders_landed" && "⚠️ ¡Los invasores espaciales traspasaron la línea defensiva!"}
                {gameoverReason === "opponent_disconnected" && "🔌 ¡Tu oponente se desconectó de la batalla!"}
                {gameoverReason === "player_eliminated" && "💥 ¡Destrucción de nave de combate!"}
              </p>

              {/* Match Result announcement */}
              <div className="mt-6 p-4 rounded-xl border border-[#2a1b5c] bg-[#0c0c2d] min-w-[280px]">
                {isMulti ? (
                  <>
                    {winnerId === myId ? (
                      <div className="text-[#00ffcc] text-xl font-black animate-bounce">
                        🏆 ¡VICTORIA TOTAL!
                      </div>
                    ) : winnerId ? (
                      <div className="text-[#ff007f] text-xl font-black">
                        💀 DERROTA
                      </div>
                    ) : (
                      <div className="text-gray-300 text-xl font-black">
                        EMPATE
                      </div>
                    )}

                    <div className="mt-4 pt-4 border-t border-[#2a1b5c] text-xs text-left space-y-2">
                      <div className="flex justify-between">
                        <span className="text-[#ff007f] font-bold">{getPlayer1()?.name ?? "P1"}:</span>
                        <span className="font-mono font-bold">{getPlayer1()?.score ?? 0}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#00ffcc] font-bold">{getPlayer2()?.name ?? "P2"}:</span>
                        <span className="font-mono font-bold">{getPlayer2()?.score ?? 0}</span>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-[#ffff00] text-xl font-black animate-pulse">
                      FIN DE LA BATALLA
                    </div>
                    <div className="mt-4 pt-4 border-t border-[#2a1b5c] text-xs text-left space-y-2">
                      <div className="flex justify-between font-mono">
                        <span className="text-[#ff007f] font-bold">PUNTAJE FINAL:</span>
                        <span className="font-mono font-extrabold text-sm text-[#ffff00]">{getPlayer1()?.score ?? 0}</span>
                      </div>
                      <div className="flex justify-between font-mono">
                        <span className="text-[#00ffcc] font-bold">OLA ALCANZADA:</span>
                        <span className="font-mono font-bold text-[#00ffcc]">{wave}</span>
                      </div>
                    </div>
                  </>
                )}
              </div>

              <button
                onClick={() => window.location.reload()}
                className="mt-6 flex items-center gap-2 bg-gradient-to-r from-[#ff007f] to-[#00ffcc] text-black font-extrabold px-6 py-2.5 rounded-lg shadow-lg hover:brightness-110 active:scale-95 transition-all text-sm uppercase"
              >
                <Play size={16} /> Volver al Menú
              </button>
            </div>
          )}
        </div>
      </main>

      {/* 4. Controls Instructions Footer */}
      <footer className="border-t border-[#2a1b5c] bg-[#050524] px-6 py-3 flex items-center justify-between text-xs font-mono text-gray-400">
        <div className="flex items-center gap-4">
          <span className="text-[#ff007f] font-bold">CONTROLES DE JUEGO:</span>
          <span className="flex items-center gap-1 bg-[#0c0c2d] px-2 py-0.5 rounded border border-[#2a1b5c]">
            A / <kbd>←</kbd> Mover Izquierda
          </span>
          <span className="flex items-center gap-1 bg-[#0c0c2d] px-2 py-0.5 rounded border border-[#2a1b5c]">
            D / <kbd>→</kbd> Mover Derecha
          </span>
          <span className="flex items-center gap-1 bg-[#0c0c2d] px-2 py-0.5 rounded border border-[#2a1b5c]">
            <kbd>ESPACIO</kbd> / <kbd>ENTER</kbd> Disparar Láser
          </span>
        </div>

        <div className="text-right text-[10px] text-gray-500 font-mono">
          Diseñado para 4K UHD. Servidor Source of Truth @ 30Hz
        </div>
      </footer>
    </div>
  );
}
