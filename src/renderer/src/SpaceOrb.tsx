/**
 * A space's symbol: a small lit sphere in the space's hue.
 *
 * A fragment shader draws each sphere once, at 96px, into a shared WebGL
 * canvas; the result is cached as an image, so rows only ever show an <img>.
 */

const SIZE = 96

const VERT = `attribute vec2 pos; varying vec2 v;
void main() { v = pos * 0.5 + 0.5; gl_Position = vec4(pos, 0.0, 1.0); }`

const FRAG = `
precision highp float;
varying vec2 v;
uniform vec3 base, deep, light;
uniform float seed;
void main() {
  vec2 p = v * 2.0 - 1.0;
  float r = length(p);
  float a = smoothstep(1.0, 0.95, r);
  if (a <= 0.0) { gl_FragColor = vec4(0.0); return; }
  vec3 n = vec3(p, sqrt(max(0.0, 1.0 - r * r)));
  vec3 L = normalize(vec3(-0.55, 0.65, 0.75));
  // A slow marble swirl, different for every hue.
  float s = sin(3.1 * p.x + 2.3 * p.y + seed) * cos(2.7 * p.y - 1.9 * p.x + seed * 1.37);
  vec3 body = mix(base, light, 0.5 + 0.35 * s);
  float diff = clamp(dot(n, L), 0.0, 1.0);
  vec3 col = mix(deep, body, 0.3 + 0.7 * diff);
  float spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 28.0);
  col += spec * 0.6;
  col += light * pow(1.0 - n.z, 3.0) * 0.35; // rim light
  gl_FragColor = vec4(col * a, a);
}`

/** CSS color → RGB in 0–1, resolved by a 2D canvas. */
function rgb(css: string): [number, number, number] {
  const c = document.createElement('canvas').getContext('2d')!
  c.fillStyle = css
  c.fillRect(0, 0, 1, 1)
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data
  return [r / 255, g / 255, b / 255]
}

const cache = new Map<number, string>()
let gl: WebGLRenderingContext | null = null
let prog: WebGLProgram | null = null

function setup(): boolean {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  gl = canvas.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true })
  if (!gl) return false
  const shader = (type: number, src: string): WebGLShader => {
    const s = gl!.createShader(type)!
    gl!.shaderSource(s, src)
    gl!.compileShader(s)
    return s
  }
  prog = gl.createProgram()!
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT))
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG))
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false
  gl.useProgram(prog)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const loc = gl.getAttribLocation(prog, 'pos')
  gl.enableVertexAttribArray(loc)
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
  return true
}

/** The orb for a hue as an image URL, or null when WebGL isn't available. */
function orb(hue: number): string | null {
  const hit = cache.get(hue)
  if (hit) return hit
  if (!gl && !setup()) return null
  const u = (name: string): WebGLUniformLocation | null => gl!.getUniformLocation(prog!, name)
  gl!.uniform3fv(u('base'), rgb(`oklch(0.68 0.15 ${hue})`))
  gl!.uniform3fv(u('deep'), rgb(`oklch(0.38 0.12 ${hue + 25})`))
  gl!.uniform3fv(u('light'), rgb(`oklch(0.88 0.1 ${hue - 30})`))
  gl!.uniform1f(u('seed'), hue * 0.37)
  gl!.clearColor(0, 0, 0, 0)
  gl!.clear(gl!.COLOR_BUFFER_BIT)
  gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, 4)
  const url = (gl!.canvas as HTMLCanvasElement).toDataURL()
  cache.set(hue, url)
  return url
}

export function SpaceOrb({ hue }: { hue: number }): React.JSX.Element {
  const src = orb(hue)
  if (src) return <img className="space-orb" src={src} alt="" draggable={false} />
  // No WebGL: a flat disc in the same hue.
  return <span className="space-orb" style={{ background: `oklch(0.62 0.12 ${hue})`, borderRadius: '50%' }} />
}
