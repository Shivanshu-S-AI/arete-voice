'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useWebTheme } from '@/components/ThemeProvider';

export type AreteOrbPhase = 'idle' | 'listening' | 'thinking' | 'speaking';

interface AreteOrbProps {
  size?: number;
  phase?: AreteOrbPhase;
  energy?: number;
  interactive?: boolean;
  showRings?: boolean;
  showHalo?: boolean;
  className?: string;
}

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision mediump float;
varying vec2 v_uv;

uniform float u_time;
uniform float u_energy;
uniform float u_phase; // 0: idle, 1: listening, 2: thinking, 3: speaking
uniform float u_dark;
uniform float u_mobile; // 1.0 on compact devices to keep fragment cost lighter

float gyroid(vec3 p) {
  return dot(sin(p), cos(p.yzx));
}

float fbmSwirl(vec3 p, float t) {
  float v = 0.0;
  float a = 0.54;
  vec3 shift = vec3(t * 0.20, -t * 0.15, t * 0.12);
  for (int i = 0; i < 3; i++) {
    v += a * gyroid(p + shift);
    p = p * 1.82 + vec3(1.5, -1.1, 0.8);
    shift *= 1.12;
    a *= 0.5;
  }
  if (u_mobile < 0.5) {
    v += a * gyroid(p + shift);
  }
  return v;
}

void main() {
  vec2 p = v_uv;
  float r2 = dot(p, p);
  if (r2 > 1.0) {
    gl_FragColor = vec4(0.0);
    return;
  }

  float r = sqrt(r2);
  float z = sqrt(max(0.0, 1.0 - r2));
  vec3 n = normalize(vec3(p, z));

  // Slow organic rotation
  float rot = u_time * (0.24 + u_phase * 0.05);
  float c = cos(rot);
  float s = sin(rot);
  vec3 nr = vec3(n.x * c + n.z * s, n.y, -n.x * s + n.z * c);

  // Delicate pearl-surface ripple driven by vocal energy
  float rippleAmp = 0.035 + u_energy * 0.11;
  float wave = sin(nr.y * 4.5 - u_time * 2.1) * cos(nr.x * 3.8 + u_time * 1.6) * rippleAmp;
  vec3 nw = normalize(nr + vec3(wave * 0.3, wave * 0.22, 0.0));

  float swirl = fbmSwirl(nw * 2.05, u_time * (0.72 + u_energy * 0.65));
  float flow = clamp(swirl * 0.42 + 0.54, 0.0, 1.0);

  // Unified Pearl-White & Lavender-Purple palette (zero dominant blue or cyan)
  vec3 pearlWhite = vec3(0.99, 0.985, 1.0);
  vec3 silverMist = u_dark > 0.5 ? vec3(0.89, 0.87, 0.95) : vec3(0.84, 0.80, 0.93);
  vec3 softLavender = u_dark > 0.5 ? vec3(0.76, 0.67, 0.97) : vec3(0.69, 0.58, 0.94);
  vec3 mutedViolet = u_dark > 0.5 ? vec3(0.55, 0.36, 0.88) : vec3(0.49, 0.30, 0.82);
  vec3 orchidTint = vec3(0.86, 0.72, 0.96);

  float isThinking = smoothstep(1.5, 2.0, u_phase) * (1.0 - smoothstep(2.0, 2.5, u_phase));
  float isSpeaking = smoothstep(2.5, 3.0, u_phase);

  // Predominantly luminous pearl-white core with soft internal lavender folds
  vec3 baseCol = mix(silverMist, pearlWhite, smoothstep(0.28, 0.78, flow));
  baseCol = mix(baseCol, softLavender, smoothstep(0.32, 0.86, 1.0 - flow) * (0.58 + isThinking * 0.22));
  baseCol = mix(baseCol, orchidTint, smoothstep(0.68, 0.96, swirl * 0.5 + 0.5) * (0.28 + isSpeaking * 0.16));

  // Bright pearl inner illumination near the center
  float centerGlow = pow(max(0.0, 1.0 - r * 0.95), 1.55);
  baseCol = mix(baseCol, pearlWhite, centerGlow * (u_dark > 0.5 ? 0.64 : 0.46));

  // Translucent glass Fresnel rim with soft lavender-to-violet reflection
  float fresnel = pow(1.0 - max(dot(n, vec3(0.0, 0.0, 1.0)), 0.0), 2.35);
  vec3 rimColor = mix(softLavender, mutedViolet, clamp(-n.y * 0.45 + 0.55, 0.0, 1.0));
  rimColor = mix(rimColor, pearlWhite, smoothstep(0.15, 0.9, n.y - n.x * 0.4) * 0.55);

  // Crisp studio lighting + pearl sheen
  vec3 lightDir = normalize(vec3(-0.46, 0.64, 0.62));
  vec3 halfVec = normalize(lightDir + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(n, halfVec), 0.0), 46.0);
  float softSpec = pow(max(dot(n, halfVec), 0.0), 7.0);

  vec3 col = baseCol * (u_dark > 0.5 ? (0.88 + 0.20 * softSpec) : (0.85 + 0.18 * softSpec));
  col = mix(col, rimColor, fresnel * (u_dark > 0.5 ? 0.62 : 0.72));
  col += rimColor * fresnel * (0.28 + u_energy * 0.24);
  col += vec3(1.0, 0.99, 1.0) * spec * 0.85;

  // Delicate outer glass contour in light mode so the pearl reads cleanly on white/off-white
  if (u_dark < 0.5) {
    float rimContour = smoothstep(0.86, 0.985, r);
    col = mix(col, mutedViolet * 0.88, rimContour * 0.28);
  }

  float edgeAlpha = smoothstep(1.0, 0.962, r);
  float interiorAlpha = mix(u_dark > 0.5 ? 0.90 : 0.92, 0.99, fresnel + softSpec * 0.35);

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), edgeAlpha * interiorAlpha);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function drawFallback2D(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  energy: number,
  phaseNum: number,
  isDark: boolean
) {
  ctx.clearRect(0, 0, w, h);
  const cx = w / 2;
  const cy = h / 2;
  const radius = Math.min(w, h) * 0.48;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();

  // Pearl-white core fading into silver mist and muted lavender rim
  const baseGrad = ctx.createRadialGradient(
    cx - radius * 0.24,
    cy - radius * 0.28,
    radius * 0.06,
    cx,
    cy,
    radius
  );
  baseGrad.addColorStop(0, '#FFFFFF');
  baseGrad.addColorStop(0.45, isDark ? '#F3EEFF' : '#EDE6FF');
  baseGrad.addColorStop(0.78, phaseNum === 2 ? '#C4B5FD' : '#D8CCF8');
  baseGrad.addColorStop(1, isDark ? '#7C5AC8' : '#8B5CF6');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Soft floating lavender caustic
  const ox1 = Math.cos(t * 0.65) * radius * (0.26 + energy * 0.1);
  const oy1 = Math.sin(t * 0.5) * radius * 0.22;
  const swirl1 = ctx.createRadialGradient(
    cx + ox1,
    cy + oy1,
    radius * 0.04,
    cx + ox1,
    cy + oy1,
    radius * 0.78
  );
  swirl1.addColorStop(0, 'rgba(196, 181, 253, 0.52)');
  swirl1.addColorStop(0.55, 'rgba(167, 139, 250, 0.24)');
  swirl1.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = swirl1;
  ctx.fillRect(0, 0, w, h);

  // Secondary pearl-orchid reflection
  const ox2 = Math.sin(t * 0.55 + 1.7) * radius * 0.28;
  const oy2 = Math.cos(t * 0.44 + 0.8) * radius * 0.26;
  const swirl2 = ctx.createRadialGradient(
    cx + ox2,
    cy + oy2,
    radius * 0.04,
    cx + ox2,
    cy + oy2,
    radius * 0.62
  );
  swirl2.addColorStop(0, 'rgba(255, 255, 255, 0.7)');
  swirl2.addColorStop(0.55, 'rgba(216, 180, 254, 0.26)');
  swirl2.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = swirl2;
  ctx.fillRect(0, 0, w, h);

  // Soft translucent rim
  const rimGrad = ctx.createRadialGradient(cx, cy, radius * 0.58, cx, cy, radius);
  rimGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
  rimGrad.addColorStop(0.84, 'rgba(196, 181, 253, 0.34)');
  rimGrad.addColorStop(1, 'rgba(139, 92, 246, 0.56)');
  ctx.fillStyle = rimGrad;
  ctx.fillRect(0, 0, w, h);

  // Specular highlight
  const specGrad = ctx.createRadialGradient(
    cx - radius * 0.34,
    cy - radius * 0.36,
    0,
    cx - radius * 0.34,
    cy - radius * 0.36,
    radius * 0.42
  );
  specGrad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
  specGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.22)');
  specGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = specGrad;
  ctx.fillRect(0, 0, w, h);

  ctx.restore();
}

export function AreteOrb({
  size = 340,
  phase = 'idle',
  energy = 0.2,
  interactive = true,
  showRings = true,
  showHalo = true,
  className = '',
}: AreteOrbProps) {
  const { isDark } = useWebTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const phaseRef = useRef(phase);
  const energyRef = useRef(energy);
  const darkRef = useRef(isDark);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    energyRef.current = energy;
  }, [energy]);

  useEffect(() => {
    darkRef.current = isDark;
  }, [isDark]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const isCompactDevice = window.innerWidth < 640 || size <= 120;
    const dpr = Math.min(window.devicePixelRatio || 1, isCompactDevice ? 1.5 : 2);
    const px = Math.round(size * dpr);
    canvas.width = px;
    canvas.height = px;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let isVisible = true;

    const gl = canvas.getContext('webgl', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: false,
    });
    let program: WebGLProgram | null = null;
    let uTime: WebGLUniformLocation | null = null;
    let uEnergy: WebGLUniformLocation | null = null;
    let uPhase: WebGLUniformLocation | null = null;
    let uDark: WebGLUniformLocation | null = null;
    let uMobile: WebGLUniformLocation | null = null;
    let ctx2d: CanvasRenderingContext2D | null = null;

    if (gl) {
      const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
      if (vs && fs) {
        program = gl.createProgram();
        if (program) {
          gl.attachShader(program, vs);
          gl.attachShader(program, fs);
          gl.linkProgram(program);
          if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
            gl.useProgram(program);
            const buf = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.bufferData(
              gl.ARRAY_BUFFER,
              new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
              gl.STATIC_DRAW
            );
            const loc = gl.getAttribLocation(program, 'a_pos');
            gl.enableVertexAttribArray(loc);
            gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

            uTime = gl.getUniformLocation(program, 'u_time');
            uEnergy = gl.getUniformLocation(program, 'u_energy');
            uPhase = gl.getUniformLocation(program, 'u_phase');
            uDark = gl.getUniformLocation(program, 'u_dark');
            uMobile = gl.getUniformLocation(program, 'u_mobile');
            gl.viewport(0, 0, px, px);
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
          } else {
            program = null;
          }
        }
      }
    }

    if (!program) {
      ctx2d = canvas.getContext('2d');
    }

    let smoothEnergy = energyRef.current;
    let smoothPhase = 0;
    const startTs = performance.now();
    let rafId = 0;

    const getTargetPhase = () => {
      switch (phaseRef.current) {
        case 'listening':
          return 1;
        case 'thinking':
          return 2;
        case 'speaking':
          return 3;
        default:
          return 0;
      }
    };

    const renderFrame = (now: number) => {
      const elapsed = (now - startTs) / 1000;
      const targetPhase = getTargetPhase();
      const breath =
        phaseRef.current === 'idle'
          ? 0.14 + Math.sin(elapsed * 1.25) * 0.06
          : phaseRef.current === 'thinking'
          ? 0.42 + Math.sin(elapsed * 2.8) * 0.16
          : energyRef.current;

      smoothEnergy += (breath - smoothEnergy) * 0.08;
      smoothPhase += (targetPhase - smoothPhase) * 0.08;

      if (gl && program) {
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform1f(uTime, reducedMotion ? 1.8 : elapsed);
        gl.uniform1f(uEnergy, smoothEnergy);
        gl.uniform1f(uPhase, smoothPhase);
        gl.uniform1f(uDark, darkRef.current ? 1 : 0);
        gl.uniform1f(uMobile, isCompactDevice ? 1 : 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      } else if (ctx2d) {
        drawFallback2D(
          ctx2d,
          px,
          px,
          reducedMotion ? 1.8 : elapsed,
          smoothEnergy,
          Math.round(smoothPhase),
          darkRef.current
        );
      }
    };

    const tick = (now: number) => {
      if (isVisible && !reducedMotion) {
        renderFrame(now);
        rafId = requestAnimationFrame(tick);
      }
    };

    renderFrame(startTs);

    const observer = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
        if (isVisible && !reducedMotion) {
          cancelAnimationFrame(rafId);
          rafId = requestAnimationFrame(tick);
        } else {
          cancelAnimationFrame(rafId);
        }
      },
      { threshold: 0.05 }
    );
    observer.observe(container);

    if (!reducedMotion) {
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [size, isDark]);

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!interactive) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    setTilt({ x: nx * 5, y: ny * 5 });
  }

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={() => interactive && setTilt({ x: 0, y: 0 })}
      className={`relative flex items-center justify-center select-none ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {/* Soft breathing pearl-lavender atmospheric halo */}
      {showHalo ? (
        <div
          className="arete-halo-pulse pointer-events-none absolute rounded-full"
          style={{
            inset: '-14%',
            background: isDark
              ? 'radial-gradient(circle, rgba(255,255,255,0.13) 0%, rgba(196,181,253,0.16) 38%, rgba(139,92,246,0.08) 58%, rgba(0,0,0,0) 74%)'
              : 'radial-gradient(circle, rgba(237,233,254,0.45) 0%, rgba(167,139,250,0.16) 44%, rgba(250,250,250,0) 72%)',
          }}
        />
      ) : null}

      {/* Restrained orbital hairline rings matching Arete pearl-silver aesthetic */}
      {showRings ? (
        <>
          <div
            className="arete-ring-spin pointer-events-none absolute inset-0 rounded-full border border-dashed"
            style={{
              borderColor: isDark ? 'rgba(244, 244, 245, 0.14)' : 'rgba(139, 92, 246, 0.16)',
            }}
          />
          <div
            className="arete-ring-spin-reverse pointer-events-none absolute rounded-full border"
            style={{
              inset: '7%',
              borderColor: isDark ? 'rgba(196, 181, 253, 0.20)' : 'rgba(124, 58, 237, 0.14)',
            }}
          />
        </>
      ) : null}

      {/* Floating luminous pearl-white sphere with lavender reflections */}
      <div
        className="arete-orb-float relative transition-transform duration-300 ease-out"
        style={{
          width: showRings ? '80%' : '94%',
          height: showRings ? '80%' : '94%',
          transform: `translate3d(${tilt.x}px, ${tilt.y}px, 0)`,
        }}
      >
        <canvas
          ref={canvasRef}
          className="h-full w-full rounded-full"
          style={{
            boxShadow: isDark
              ? '0 0 44px -10px rgba(233, 213, 255, 0.36), inset 0 0 24px rgba(196, 181, 253, 0.22)'
              : '0 16px 40px -14px rgba(124, 58, 237, 0.22), inset 0 0 18px rgba(167, 139, 250, 0.18)',
          }}
        />
      </div>
    </div>
  );
}
