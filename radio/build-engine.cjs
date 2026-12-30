// Install three@0.180.0 and esbuild@0.25.10 outside the published tree.
// Usage: node radio/build-engine.cjs [woods|radio|all]
const { existsSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');

const localModules = join(__dirname, '..', '.qa-3d', 'build', 'node_modules');
const searchPaths = [
  ...(existsSync(localModules) ? [localModules] : []),
  ...require.resolve.paths('three'),
];

const esbuildPath = require.resolve('esbuild', { paths: searchPaths });
const threeConstantsPath = require.resolve('three/src/constants.js', { paths: searchPaths });
const threeSrc = dirname(threeConstantsPath);
const { build } = require(esbuildPath);

// Avoid undefined powers on NVIDIA. Three embeds scalar and vec3 expressions
// in GLSL strings. Find the outer comma, leaving JS Math methods untouched.
function rewritePow(bundle) {
  const power = /(?<![.\w])pow\(/g;
  let match, start = 0, result = '';
  while ((match = power.exec(bundle))) {
    const left = power.lastIndex;
    let depth = 1, comma, right = left;
    for (; right < bundle.length; right++) {
      if (bundle[right] === '(') depth++;
      if (bundle[right] === ')' && --depth === 0) break;
      if (bundle[right] === ',' && depth === 1) comma = right;
    }
    if (!comma || depth) throw Error('Unexpected shader expression');
    const base = bundle.slice(left, comma);
    const exponent = bundle.slice(comma + 1, right);
    result += bundle.slice(start, match.index) + `exp2(log2(max(${base}, 1e-16)) * (${exponent}))`;
    start = power.lastIndex = right + 1;
  }
  return result + bundle.slice(start);
}

// The woods scene uses custom ShaderMaterials only (no built-in PBR shaders,
// shadows, environment PMREM, or WebXR). Stub those unused WebGLRenderer
// internals so esbuild drops ~200 KB of dead GLSL and XR/PMREM code.
const stripWoodsUnused = {
  name: 'strip-woods-unused',
  setup(b) {
    b.onLoad({ filter: /renderers[\\/]shaders[\\/]ShaderChunk\.js$/ }, () => ({
      contents: [
        "import colorspace_pars_fragment from './ShaderChunk/colorspace_pars_fragment.glsl.js';",
        "import tonemapping_pars_fragment from './ShaderChunk/tonemapping_pars_fragment.glsl.js';",
        'export const ShaderChunk = { colorspace_pars_fragment, tonemapping_pars_fragment };',
      ].join('\n'),
      resolveDir: join(threeSrc, 'renderers', 'shaders'),
    }));
    b.onLoad({ filter: /renderers[\\/]shaders[\\/]ShaderLib\.js$/ }, () => ({
      contents: 'export const ShaderLib = {};',
    }));
    b.onLoad({ filter: /renderers[\\/]shaders[\\/]ShaderLib[\\/]vsm\.glsl\.js$/ }, () => ({
      contents: 'export const vertex = ""; export const fragment = "";',
    }));
    b.onLoad({ filter: /extras[\\/]PMREMGenerator\.js$/ }, () => ({
      contents: 'export class PMREMGenerator { dispose() {} }',
    }));
    b.onLoad({ filter: /renderers[\\/]webxr[\\/]WebXRManager\.js$/ }, () => ({
      contents: [
        'export class WebXRManager {',
        '  constructor() { this.enabled = false; this.isPresenting = false; this.cameraAutoUpdate = true; }',
        '  addEventListener() {}',
        '  removeEventListener() {}',
        '  setAnimationLoop() {}',
        '  getEnvironmentBlendMode() {}',
        '  hasDepthSensing() { return false; }',
        '  dispose() {}',
        '}',
      ].join('\n'),
    }));
    b.onLoad({ filter: /renderers[\\/]webgl[\\/]WebGLShadowMap\.js$/ }, () => ({
      contents: [
        'export class WebGLShadowMap {',
        '  constructor() { this.enabled = false; this.autoUpdate = true; this.needsUpdate = false; this.type = 1; }',
        '  render() {}',
        '}',
      ].join('\n'),
    }));
  },
};

const TARGETS = {
  radio: {
    entry: 'engine.js',
    out: 'engine.min.js',
    globalName: 'RadioEngine',
    plugins: [],
  },
  woods: {
    entry: 'engine-woods.js',
    out: 'engine-woods.min.js',
    globalName: 'WoodsEngine',
    plugins: [stripWoodsUnused],
  },
};

async function run() {
  const args = process.argv.slice(2);
  const selected = args.length === 0 || args.includes('all') ? ['radio', 'woods'] : args;
  for (const name of selected) {
    const target = TARGETS[name];
    if (!target) throw Error(`Unknown target: ${name}`);
    const { outputFiles } = await build({
      absWorkingDir: __dirname,
      nodePaths: searchPaths,
      entryPoints: [target.entry],
      plugins: target.plugins,
      bundle: true,
      minify: true,
      write: false,
      supported: { 'template-literal': false },
      format: 'iife',
      globalName: target.globalName,
      legalComments: 'inline',
    });
    const outPath = join(__dirname, target.out);
    writeFileSync(outPath, rewritePow(outputFiles[0].text));
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
