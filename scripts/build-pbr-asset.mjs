#!/usr/bin/env node
/**
 * Unified photo-to-KTX2 PBR 3D hardware asset pipeline CLI for 3D PC Builder.
 *
 * Subcommands:
 *   1. `pack`  — QA-audit any Blender raw GLB + encode UASTC KTX2 maps + pack quantized GLB
 *                into `assets/<category>/<sku>/model.glb` and sync `assets/manifest.json`.
 *   2. `build` — End-to-end scripted rebuild for real-photo Blender hardware SKUs
 *                (`cpu`, `storage`, or `all`): delit PBR PNGs -> Blender raw GLB -> QA + UV
 *                bleed audit -> basisu KTX2 -> quantized GLB -> manifest -> validate:assets.
 *
 * Examples:
 *   npm run asset:build -- --target all --dry-run
 *   npm run asset:build -- --target cpu --sources-dir 2dimage
 *   npm run asset:pack -- \
 *     --category memory --sku gskill-trident-z5-rgb --name "G.SKILL Trident Z5 RGB" \
 *     --raw-glb /tmp/ram_raw.glb --tex-dir /tmp/ram_tex \
 *     --required-nodes ram_Body,ram_Contacts --expect-mm 135x44x8
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bakeBlenderPbr } from './bake-part-models.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS_DIR = path.join(ROOT, 'assets');
const MANIFEST_PATH = path.join(ASSETS_DIR, 'manifest.json');
const BLENDER_SCRIPTS = path.join(ROOT, 'scripts', 'blender');

const BUILTIN_TARGETS = {
  cpu: {
    category: 'cpu',
    sku: 'amd-ryzen-7-9800x3d',
    name: 'AMD Ryzen 7 9800X3D',
    rawFile: 'cpu_raw.glb',
    texSubdir: 'cpu',
    materialName: 'M_CPU_9800X3D_PBR',
    source: 'scripts/blender/build_cpu_ssd_glb.py',
    requiredNodes: ['CPU_IHS', 'CPU_Substrate'],
    expectMm: '40.0x3.91x40.0',
    tolMm: 0.5,
    uvRules: [
      // Every non-top face of CPU_IHS (side walls, flange shelf, chamfer) must stay inside pure nickel swatch
      'obj=CPU_IHS,max_z_mm=3.20,u_min=0.484,u_max=0.516,v_min=0.52,v_max=0.97',
      // No CPU_IHS polygon (excluding dark laser-etched text on top plateau) may sample dark teal PCB pixels
      'obj=CPU_IHS,max_z_mm=3.20,min_luma=110,max_b_minus_r=12',
    ],
  },
  storage: {
    category: 'storage',
    sku: 'samsung-990-evo-1tb',
    name: 'Samsung 990 EVO 1TB',
    rawFile: 'ssd_raw.glb',
    texSubdir: 'ssd',
    materialName: 'M_SSD_990EVO_PBR',
    source: 'scripts/blender/build_cpu_ssd_glb.py',
    requiredNodes: ['ssd_Body_pcb', 'ssd_Body_gold'],
    expectMm: '80.0x2.18x22.0',
    tolMm: 0.5,
    uvRules: [
      // Every vertical wall/chamfer on ssd_Body_pcb must stay strictly inside the dedicated center swatch strip
      'obj=ssd_Body_pcb,max_abs_nz=0.85,v_min=0.474,v_max=0.526',
      // Every vertical FR-4 edge on ssd_Body_gold must stay strictly inside the FR-4 swatch
      'obj=ssd_Body_gold,max_abs_nz=0.85,u_min=0.015,u_max=0.310,v_min=0.474,v_max=0.526',
    ],
  },
};

function parseArgs(argv) {
  const cmd = argv[0];
  if (!cmd || cmd === '--help' || cmd === '-h') {
    printHelp();
    process.exit(0);
  }
  const opts = { uvRules: [] };
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    }
    if (!arg.startsWith('--')) {
      throw new Error(`Unexpected positional argument: ${arg}`);
    }
    const eqIdx = arg.indexOf('=');
    const key = eqIdx >= 0 ? arg.slice(2, eqIdx) : arg.slice(2);
    const hasInline = eqIdx >= 0;
    const isFlag = ['dry-run', 'skip-qa', 'skip-validate'].includes(key);
    const val = isFlag
      ? true
      : hasInline
        ? arg.slice(eqIdx + 1)
        : argv[++i];
    if (!isFlag && val === undefined) {
      throw new Error(`Missing value for --${key}`);
    }
    if (key === 'uv-rule') opts.uvRules.push(val);
    else opts[key] = val;
  }
  return { cmd, opts };
}

function printHelp() {
  console.log(`3D PC Builder — Photo-to-KTX2 PBR Asset Pipeline

Usage:
  npm run asset:build -- [--target all|cpu|storage] [--sources-dir 2dimage] [--work-dir <dir>] [--dry-run] [--skip-validate]
  npm run asset:pack  -- --category <cat> --sku <sku> --name "<Name>" --raw-glb <glb> --tex-dir <dir> [options]

Pack options:
  --material-name <name>   glTF material name (default: M_<SKU>_PBR)
  --source <ref>           Source script/path written to assets/manifest.json
  --required-nodes <a,b>   Comma-separated mesh node names required in GLB
  --expect-mm <WxHxD>      Expected glTF Y-up dimensions in mm (e.g. 40x3.91x40)
  --tol-mm <n>             Dimension tolerance in mm (default: 1.0)
  --uv-rule <spec>         Repeatable UV/pixel-leak rule passed to qa_audit_glb.py
  --rdo-base <n>           UASTC RDO lambda for basecolor.ktx2 (default: 0.8)
  --rdo-orm <n>            UASTC RDO lambda for orm.ktx2 (default: 0.5)
  --rdo-normal <n>         UASTC RDO lambda for normal.ktx2 (default: 0.4)
  --skip-qa                Skip Blender qa_audit_glb.py gate
  --skip-validate          Skip final npm run validate:assets
  --dry-run                Run full pipeline & verify output without writing assets/ or manifest.json

Tool binary overrides (optional; auto-detected by default):
  --blender <path>  (or BLENDER_BIN)
  --python  <path>  (or PYTHON_BIN)
  --basisu  <path>  (or BASISU_BIN)`);
}

function resolveBin(name, explicit, envKey, fallbacks) {
  const candidates = [explicit, process.env[envKey], ...fallbacks].filter(Boolean);
  for (const cand of candidates) {
    if (cand.includes('/') && fs.existsSync(cand)) return cand;
    const probe = spawnSync('which', [cand], { encoding: 'utf8' });
    if (probe.status === 0 && probe.stdout.trim()) return probe.stdout.trim();
  }
  throw new Error(
    `Required tool "${name}" not found. Checked: ${candidates.join(', ')}. Set --${name} or ${envKey}.`,
  );
}

function runCmd(bin, args, label) {
  console.log(`\n▶ ${label}`);
  const res = spawnSync(bin, args, { cwd: ROOT, stdio: 'inherit' });
  if (res.status !== 0) {
    throw new Error(`${label} failed with exit code ${res.status ?? 1}`);
  }
}

function encodeKtx2Dir(basisuBin, texDir, outDir, { rdoBase, rdoOrm, rdoNormal }) {
  fs.mkdirSync(outDir, { recursive: true });
  const maps = [
    ['basecolor.png', 'basecolor.ktx2', '-srgb', rdoBase],
    ['orm.png', 'orm.ktx2', '-linear', rdoOrm],
    ['normal.png', 'normal.ktx2', '-linear', rdoNormal],
  ];
  for (const [srcName, dstName, colorFlag, rdo] of maps) {
    const srcPath = path.join(texDir, srcName);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Missing PBR texture map: ${srcPath}`);
    }
    const dstPath = path.join(outDir, dstName);
    runCmd(
      basisuBin,
      [
        '-ktx2',
        '-uastc',
        '-uastc_level',
        '2',
        '-uastc_rdo_l',
        String(rdo),
        '-mipmap',
        colorFlag,
        '-output_file',
        dstPath,
        srcPath,
      ],
      `basisu KTX2 UASTC (${srcName} -> ${dstName}, ${colorFlag}, rdo=${rdo})`,
    );
  }
}

function encodeKtx2Root(basisuBin, texDir, outDir, rdoCfg) {
  if (fs.existsSync(path.join(texDir, 'basecolor.png'))) {
    encodeKtx2Dir(basisuBin, texDir, outDir, rdoCfg);
    return;
  }
  const subdirs = fs
    .readdirSync(texDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(texDir, e.name, 'basecolor.png')));
  if (subdirs.length === 0) {
    throw new Error(`No basecolor.png found in ${texDir} (or its material subdirectories)`);
  }
  for (const d of subdirs) {
    encodeKtx2Dir(basisuBin, path.join(texDir, d.name), path.join(outDir, d.name), rdoCfg);
  }
}

async function packSingleAsset({
  category,
  sku,
  name,
  rawGlb,
  texDir,
  workKtxDir,
  materialName,
  source,
  requiredNodes,
  expectMm,
  tolMm,
  uvRules,
  rdoCfg,
  blenderBin,
  basisuBin,
  skipQa,
  dryRun,
}) {
  // 1. Headless Blender QA + UV-bleed audit on raw GLB
  if (!skipQa) {
    const qaArgs = [
      '--background',
      '--factory-startup',
      '--python',
      path.join(BLENDER_SCRIPTS, 'qa_audit_glb.py'),
      '--',
      '--glb',
      path.resolve(rawGlb),
    ];
    if (requiredNodes?.length) qaArgs.push('--required-nodes', requiredNodes.join(','));
    if (expectMm) qaArgs.push('--expect-mm', expectMm, '--tol-mm', String(tolMm ?? 1.0));
    const singleBase = path.join(texDir, 'basecolor.png');
    if (fs.existsSync(singleBase)) qaArgs.push('--basecolor', path.resolve(singleBase));
    for (const r of uvRules || []) qaArgs.push('--uv-rule', r);
    runCmd(blenderBin, qaArgs, `Blender QA + UV-bleed audit (${category}/${sku})`);
  }

  // 2. Encode PBR PNGs -> UASTC KTX2 with mipmaps
  encodeKtx2Root(basisuBin, path.resolve(texDir), workKtxDir, rdoCfg);

  // 3. Pack quantized glTF 2.0 + KHR_texture_basisu GLB
  const matLabel =
    materialName || `M_${sku.replace(/[^a-zA-Z0-9]+/g, '_').toUpperCase()}_PBR`;
  const { baked, nodes, images, sha256 } = await bakeBlenderPbr(
    path.resolve(rawGlb),
    workKtxDir,
    matLabel,
  );
  console.log(
    `\n✓ Packed ${category}/${sku} | ${(baked.length / 1024 / 1024).toFixed(2)} MB | nodes=${nodes} | ktx2=${images} | sha256=${sha256.slice(0, 12)}${dryRun ? ' [DRY RUN]' : ''}`,
  );

  if (dryRun) return { bytes: baked.length, sha256, nodes, images };

  // 4. Write GLB + update assets/manifest.json
  const relPath = `${category}/${sku}/model.glb`;
  const targetPath = path.join(ASSETS_DIR, relPath);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, baked);

  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  let entry = manifest.find((e) => e.category === category && e.sku === sku);
  if (!entry) {
    entry = {
      category,
      sku,
      name,
      interactive: true,
      model: { path: relPath, bytes: baked.length, sha256, source: source || 'blender-pbr' },
      baked: true,
    };
    manifest.push(entry);
  } else {
    entry.name = name || entry.name;
    entry.model.path = relPath;
    entry.model.bytes = baked.length;
    entry.model.sha256 = sha256;
    if (source) entry.model.source = source;
    entry.baked = true;
  }

  // Re-verify all manifest digests before writing
  for (const item of manifest) {
    const full = path.join(ASSETS_DIR, item.model.path);
    const data = fs.readFileSync(full);
    item.model.bytes = data.length;
    item.model.sha256 = crypto.createHash('sha256').update(data).digest('hex');
  }
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Updated ${path.relative(ROOT, targetPath)} & assets/manifest.json.`);
  return { bytes: baked.length, sha256, nodes, images };
}

async function main() {
  const { cmd, opts } = parseArgs(process.argv.slice(2));
  const dryRun = Boolean(opts['dry-run']);
  const skipQa = Boolean(opts['skip-qa']);
  const skipValidate = Boolean(opts['skip-validate']);
  const rdoCfg = {
    rdoBase: Number(opts['rdo-base'] ?? 0.8),
    rdoOrm: Number(opts['rdo-orm'] ?? 0.5),
    rdoNormal: Number(opts['rdo-normal'] ?? 0.4),
  };

  const blenderBin = skipQa && cmd === 'pack'
    ? null
    : resolveBin('blender', opts.blender, 'BLENDER_BIN', [
        '/Applications/Blender.app/Contents/MacOS/Blender',
        'blender',
      ]);
  const basisuBin = resolveBin('basisu', opts.basisu, 'BASISU_BIN', [
    '/opt/homebrew/bin/basisu',
    '/usr/local/bin/basisu',
    'basisu',
  ]);

  const ownTemp = !opts['work-dir'];
  const workDir = opts['work-dir']
    ? path.resolve(opts['work-dir'])
    : fs.mkdtempSync(path.join(os.tmpdir(), 'pc-builder-pbr-'));
  fs.mkdirSync(workDir, { recursive: true });

  try {
    if (cmd === 'pack') {
      for (const req of ['category', 'sku', 'raw-glb', 'tex-dir']) {
        if (!opts[req]) throw new Error(`pack requires --${req}`);
      }
      await packSingleAsset({
        category: opts.category,
        sku: opts.sku,
        name: opts.name || opts.sku,
        rawGlb: opts['raw-glb'],
        texDir: opts['tex-dir'],
        workKtxDir: path.join(workDir, 'ktx2', opts.sku),
        materialName: opts['material-name'],
        source: opts.source || 'scripts/blender',
        requiredNodes: (opts['required-nodes'] || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        expectMm: opts['expect-mm'] || '',
        tolMm: opts['tol-mm'] ? Number(opts['tol-mm']) : 1.0,
        uvRules: opts.uvRules,
        rdoCfg,
        blenderBin,
        basisuBin,
        skipQa,
        dryRun,
      });
    } else if (cmd === 'build') {
      const target = opts.target || 'all';
      if (!['all', 'cpu', 'storage'].includes(target)) {
        throw new Error(`Invalid --target "${target}". Expected: all, cpu, storage`);
      }
      const pythonBin = resolveBin('python', opts.python, 'PYTHON_BIN', [
        '/opt/anaconda3/bin/python3',
        '/opt/homebrew/bin/python3',
        'python3',
      ]);
      const sourcesDir = path.resolve(opts['sources-dir'] || path.join(ROOT, '2dimage'));
      const texOutDir = path.join(workDir, 'textures');
      const rawOutDir = path.join(workDir, 'raw');

      // Stage 1: Generate delit PBR texture maps
      runCmd(
        pythonBin,
        [
          path.join(BLENDER_SCRIPTS, 'generate_pbr_textures.py'),
          '--sources-dir',
          sourcesDir,
          '--out-dir',
          texOutDir,
          '--target',
          target,
        ],
        `Generate delit PBR maps (target=${target})`,
      );

      // Stage 2: Build concave-safe stepped Blender raw GLBs
      runCmd(
        blenderBin,
        [
          '--background',
          '--factory-startup',
          '--python',
          path.join(BLENDER_SCRIPTS, 'build_cpu_ssd_glb.py'),
          '--',
          '--tex-dir',
          texOutDir,
          '--out-dir',
          rawOutDir,
          '--target',
          target,
        ],
        `Build Blender raw GLBs (target=${target})`,
      );

      // Stage 3-5: QA audit -> basisu KTX2 -> quantized GLB pack
      const keys = target === 'all' ? ['cpu', 'storage'] : [target];
      for (const k of keys) {
        const spec = BUILTIN_TARGETS[k];
        await packSingleAsset({
          category: spec.category,
          sku: spec.sku,
          name: spec.name,
          rawGlb: path.join(rawOutDir, spec.rawFile),
          texDir: path.join(texOutDir, spec.texSubdir),
          workKtxDir: path.join(workDir, 'ktx2', spec.texSubdir),
          materialName: spec.materialName,
          source: spec.source,
          requiredNodes: spec.requiredNodes,
          expectMm: spec.expectMm,
          tolMm: spec.tolMm,
          uvRules: spec.uvRules,
          rdoCfg,
          blenderBin,
          basisuBin,
          skipQa,
          dryRun,
        });
      }
    } else {
      throw new Error(`Unknown subcommand "${cmd}". Use "build" or "pack".`);
    }

    if (!dryRun && !skipValidate) {
      runCmd('node', [path.join(ROOT, 'scripts', 'validate-assets.mjs')], 'Validate all unified KTX2 assets');
    }
  } finally {
    if (ownTemp && fs.existsSync(workDir)) {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  }
}

main().catch((err) => {
  console.error(`\nPipeline FAILED: ${err.message}`);
  process.exit(1);
});
