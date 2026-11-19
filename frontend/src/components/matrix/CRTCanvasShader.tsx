'use client';

import React, { useEffect, useRef } from 'react';
import { useReducedMotion } from '../../lib/motion';
import { useCasinoStore } from '../../lib/store';

export const CRTCanvasShader: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const crtEnabled = useCasinoStore((s) => s.crtEnabled);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (!crtEnabled || reducedMotion) return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl', { alpha: true, antialias: false, preserveDrawingBuffer: false });
    if (!gl) return;

    let animationId: number;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const handleResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
      gl.viewport(0, 0, width, height);
    };

    window.addEventListener('resize', handleResize);

    const vsSource = `
      attribute vec2 a_position;
      varying vec2 v_uv;
      void main() {
        v_uv = (a_position + 1.0) * 0.5;
        gl_Position = vec4(a_position, 0.0, 1.0);
      }
    `;

    const fsSource = `
      precision mediump float;
      uniform float u_time;
      uniform vec2 u_resolution;
      varying vec2 v_uv;

      vec2 curve(vec2 uv) {
        uv = (uv - 0.5) * 2.0;
        uv *= 1.0 + pow((abs(uv.yx) / 6.0), vec2(2.0));
        uv = (uv / 2.0) + 0.5;
        return uv;
      }

      void main() {
        vec2 uv = curve(v_uv);
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
          gl_FragColor = vec4(0.0, 0.0, 0.0, 0.4);
          return;
        }

        // Scanline modulation
        float scanline = sin(uv.y * u_resolution.y * 1.5 + u_time * 2.0) * 0.035;

        // Subtle phosphor vignette
        float vig = uv.x * uv.y * (1.0 - uv.x) * (1.0 - uv.y);
        vig = clamp(pow(16.0 * vig, 0.25), 0.0, 1.0);

        // Edge chromatic shift
        float distFromCenter = length(uv - 0.5);
        float aberration = distFromCenter * 0.003;

        vec3 tint = vec3(0.0, 0.03, 0.015);
        float alpha = (1.0 - vig) * 0.22 + scanline + aberration;

        gl_FragColor = vec4(tint, clamp(alpha, 0.0, 0.28));
      }
    `;

    function createShader(glCtx: WebGLRenderingContext, type: number, source: string) {
      const shader = glCtx.createShader(type);
      if (!shader) return null;
      glCtx.shaderSource(shader, source);
      glCtx.compileShader(shader);
      if (!glCtx.getShaderParameter(shader, glCtx.COMPILE_STATUS)) {
        glCtx.deleteShader(shader);
        return null;
      }
      return shader;
    }

    const vertexShader = createShader(gl, gl.VERTEX_SHADER, vsSource);
    const fragmentShader = createShader(gl, gl.FRAGMENT_SHADER, fsSource);
    if (!vertexShader || !fragmentShader) return;

    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);

    // Fullscreen quad
    const positionBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const aPos = gl.getAttribLocation(program, 'a_position');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const uTimeLoc = gl.getUniformLocation(program, 'u_time');
    const uResLoc = gl.getUniformLocation(program, 'u_resolution');

    gl.viewport(0, 0, width, height);

    let startTime = performance.now();
    const render = (time: number) => {
      const elapsed = (time - startTime) / 1000.0;
      gl.uniform1f(uTimeLoc, elapsed);
      gl.uniform2f(uResLoc, width, height);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      animationId = requestAnimationFrame(render);
    };

    animationId = requestAnimationFrame(render);

    return () => {
      window.removeEventListener('resize', handleResize);
      cancelAnimationFrame(animationId);
      gl.deleteProgram(program);
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);
    };
  }, [crtEnabled, reducedMotion]);

  if (!crtEnabled || reducedMotion) return null;

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none z-30 opacity-75 mix-blend-screen"
    />
  );
};

export default CRTCanvasShader;
