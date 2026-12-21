#!/usr/bin/env node
'use strict';

// The two human-run terrain commands (docs/adr/0133):
//   npm run terrain:build    -- --theater Syria --extent xMin,xMax,zMin,zMax [--spacing 500] [--chunk 4000] [--pause 500]
//                               [--out <dir>] [--dry-run] [--max-chunks <n>]
//   npm run terrain:validate -- --theater Syria --extent xMin,xMax,zMin,zMax [--spacings 1000,500,250] [--pairs 200]
//                               [--seed 1] [--pause 500]
//   npm run terrain:surface  -- --theater Syria --box latMin,lonMin,latMax,lonMax --out <file> [--spacing 5]
//                               [--chunk 8000] [--pause 500]
//     (land.getSurfaceType over one airfield's box, for tracing its taxiways: tools/terrain/surface-core.js)
// --extent is the DCS map rectangle in its own metres (x north, z east): pydcs dcs/terrain/<map>/<map>.py
// `bounds = mapping.Rectangle(top, left, bottom, right)`, so xMin = bottom, xMax = top, zMin = left, zMax = right. The
// same values go into the theater's SOT record (`terrainExtent`) with sot/tools/send.ts (infra/RUNBOOK.md,
// docs/wip/DES-SSOT-P05.md §5.4).
// Both talk to the DCS server CRCSYNC_DCS_GRPC_HOST (else DCS_GRPC_HOST) names, through CustomService.Eval, and need a
// mission running on that theater. Run them only against a server you may load: each Eval runs on the sim thread.

require('dotenv').config({ quiet: true });
const { validTerrainExtent } = require('../../src/theaters');
const { terrainCacheDir } = require('../../src/terrain-grid');
const { buildTerrain, DEFAULTS: BUILD } = require('./build-core');
const { validateTerrain, DEFAULTS: VALIDATE } = require('./validate-core');
const { sampleSurface, parseBox, DEFAULTS: SURFACE } = require('./surface-core');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const m = /^--([a-z-]+)(?:=(.*))?$/.exec(argv[i]);
    if (!m) throw new Error(`unexpected argument ${argv[i]}`);
    out[m[1]] = m[2] !== undefined ? m[2] : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true');
  }
  return out;
}

const NO_EXTENT = 'pass --extent (and push the same values to the SOT: infra/RUNBOOK.md)';

/** `--extent xMin,xMax,zMin,zMax`: four numbers, each min below its max. */
function parseExtent(v) {
  const parts = String(v).split(',');
  const [xMin, xMax, zMin, zMax] = parts.map((p) => (p.trim() === '' ? NaN : Number(p)));
  const extent = { xMin, xMax, zMin, zMax };
  if (parts.length !== 4 || !validTerrainExtent(extent)) {
    throw new Error(`--extent must be xMin,xMax,zMin,zMax in DCS metres, each min below its max (got ${v})`);
  }
  return extent;
}

const int = (v, name) => {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) throw new Error(`--${name} must be a whole number`);
  return n;
};

async function main([command, ...rest], env = process.env) {
  const args = parseArgs(rest);
  if (!args.theater || args.theater === 'true') throw new Error('--theater <name> is required (the name DCS-gRPC GetTheatre returns, e.g. Syria)');
  if (command === 'surface') {
    if (!args.box || args.box === 'true') throw new Error('--box latMin,lonMin,latMax,lonMax is required');
    if (!args.out || args.out === 'true') throw new Error('--out <file> is required');
    const box = parseBox(args.box);
    const { createEvalClient } = require('./eval-client');
    const client = createEvalClient(env);
    process.stdout.write(`DCS-gRPC at ${client.host}\n`);
    try {
      await sampleSurface({
        evalLua: client.evalLua, theater: args.theater, box, out: args.out,
        spacingM: args.spacing !== undefined ? Number(args.spacing) : SURFACE.spacingM,
        chunkPoints: int(args.chunk, 'chunk') ?? SURFACE.chunkPoints,
        pauseMs: int(args.pause, 'pause') ?? SURFACE.pauseMs,
      });
    } finally {
      client.close();
    }
    return;
  }
  if (args.extent === undefined || args.extent === 'true') throw Object.assign(new Error(NO_EXTENT), { exitCode: 2 });
  const extent = parseExtent(args.extent);
  const { createEvalClient } = require('./eval-client');
  const client = createEvalClient(env);
  process.stdout.write(`DCS-gRPC at ${client.host}\n`);
  try {
    if (command === 'build') {
      await buildTerrain({
        evalLua: client.evalLua, theater: args.theater, extent,
        outDir: args.out || terrainCacheDir(env),
        spacingM: int(args.spacing, 'spacing') ?? BUILD.spacingM,
        chunkPoints: int(args.chunk, 'chunk') ?? BUILD.chunkPoints,
        pauseMs: int(args.pause, 'pause') ?? BUILD.pauseMs,
        dryRun: args['dry-run'] === 'true',
        maxChunks: int(args['max-chunks'], 'max-chunks'),
      });
    } else if (command === 'validate') {
      await validateTerrain({
        evalLua: client.evalLua, theater: args.theater, extent,
        spacings: args.spacings ? args.spacings.split(',').map((s) => int(s, 'spacings')) : VALIDATE.spacings,
        pairs: int(args.pairs, 'pairs'), seed: int(args.seed, 'seed'), pauseMs: int(args.pause, 'pause'),
      });
    } else {
      throw new Error('usage: cli.js build|validate|surface --theater <name> ...');
    }
  } finally {
    client.close();
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((e) => { process.stderr.write(`terrain: ${e.message}\n`); process.exit(e.exitCode || 1); });
}

module.exports = { parseArgs, parseExtent, main };
