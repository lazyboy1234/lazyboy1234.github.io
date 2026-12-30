// Install three@0.180.0 and esbuild@0.25.10 outside the published tree.
const { buildSync } = require('esbuild');
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');

const { outputFiles } = buildSync({
  absWorkingDir: __dirname,
  nodePaths: require.resolve.paths('three'),
  entryPoints: ['engine.js'],
  bundle: true,
  minify: true,
  write: false,
  supported: { 'template-literal': false },
  format: 'iife',
  globalName: 'RadioEngine',
  legalComments: 'inline',
});

// Avoid undefined powers on NVIDIA. Three embeds scalar and vec3 expressions
// in GLSL strings. Find the outer comma, leaving JS Math methods untouched.
const bundle = outputFiles[0].text;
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
writeFileSync(join(__dirname, 'engine.min.js'), result + bundle.slice(start));
