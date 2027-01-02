import { createOrbMotion, type OrbState } from './orbMotion';
import fragment from './ribbon.frag?raw';

const vertex = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  gl_Position = vec4(p, 0., 1.);
}`;

/**
 * 创建单次绘制的透明丝带球。目标变化仅更新曲面参数，不重新编译材质。
 * @param canvas 主舞台和停靠区复用的画布。
 * @param initial 首帧状态。
 * @returns 绘制、切换状态和释放 GPU 资源的接口；不支持时交给 WebP 降级。
 */
export function createOrbRenderer(canvas: HTMLCanvasElement, initial: OrbState) {
  if (typeof WebGL2RenderingContext === 'undefined') return;
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    powerPreference: 'low-power',
  });
  if (!gl) return;
  const program = linkOrbProgram(gl, vertex, fragment);
  if (!program) return;
  const motion = createOrbMotion(initial);
  const weights = gl.getUniformLocation(program, 'w');
  const phase = gl.getUniformLocation(program, 'phase');
  const theta = gl.getUniformLocation(program, 'theta');
  const beat = gl.getUniformLocation(program, 'beat');
  const size = gl.getUniformLocation(program, 'size');
  gl.useProgram(program);

  return {
    change: motion.change,
    resize(width: number) {
      const pixels = Math.min(512, Math.ceil(width * Math.min(devicePixelRatio || 1, 2)));
      if (!pixels || (canvas.width === pixels && canvas.height === pixels)) return;
      canvas.width = canvas.height = pixels;
      gl.viewport(0, 0, pixels, pixels);
    },
    draw(clock: number) {
      const pose = motion.sample(clock);
      gl.uniform1f(size, canvas.width);
      gl.uniform4fv(weights, pose.weights);
      gl.uniform4fv(phase, pose.phases);
      gl.uniform1f(theta, pose.angle);
      gl.uniform1f(beat, pose.beat);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.useProgram(null);
      gl.deleteProgram(program);
    },
  };
}

function linkOrbProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const program = gl.createProgram();
  if (!program) return undefined;
  const shaders: WebGLShader[] = [];
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(kind);
    if (!shader) break;
    shaders.push(shader);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) break;
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  for (const shader of shaders) gl.deleteShader(shader);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return undefined;
  }
  return program;
}
