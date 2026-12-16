/**
 * Reads the hand-read checkpoints (`extraction/checkpoints/<spec id>.yaml`): for a chart with no sample problem,
 * values a person read off the printed page, each with the tolerance of that reading. The file name is the spec id;
 * each file is a non-empty list of checkpoints in the format below, and any other key, a missing key or a
 * non-finite number throws naming the file. A checkpoint carries exactly one tolerance: `tolerance_kias` (step 1's
 * files, in kt) or `tolerance` (absolute, in the unit of the expected key; 0 for a cell of a printed table, read
 * exactly).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

import { exactKeys, isFiniteNumber, isRecord } from './specs.ts';

interface CheckpointBase {
  /** Sample-runner input keys (`takeoff_factor`, `gross_weight_lb`, …): numbers, and flags (`to_ceiling`) as booleans. */
  inputs: Record<string, number | boolean>;
  /** Sample-runner output keys (`refusal_rcr23_kias`, …). */
  expected: Record<string, number>;
  source: 'hand';
  read_by: string;
  /** YYYY-MM-DD. */
  date: string;
}

export type Checkpoint = CheckpointBase &
  (
    | {
        /** How far the computed value may lie from `expected`, in kt (step 1's files). */
        tolerance_kias: number;
      }
    | {
        /** How far the computed value may lie from `expected`, in the expected key's own unit. */
        tolerance: number;
      }
  );

/** `perf/extraction/checkpoints/`, from this file rather than the working directory (R14). */
export const CHECKPOINTS_DIR = fileURLToPath(new URL('../../extraction/checkpoints/', import.meta.url));

const KEYS = ['inputs', 'expected', 'source', 'read_by', 'date'] as const;
const TOLERANCE_KEYS = ['tolerance_kias', 'tolerance'] as const;

function numbers(value: unknown, where: string): Record<string, number> {
  if (!isRecord(value) || Object.keys(value).length === 0) throw new Error(`${where} is not a non-empty mapping`);
  const out: Record<string, number> = {};
  for (const [key, v] of Object.entries(value)) {
    if (!isFiniteNumber(v)) throw new Error(`${where}.${key} is not a finite number`);
    out[key] = v;
  }
  return out;
}

function inputsOf(value: unknown, where: string): Record<string, number | boolean> {
  if (!isRecord(value) || Object.keys(value).length === 0) throw new Error(`${where} is not a non-empty mapping`);
  const out: Record<string, number | boolean> = {};
  for (const [key, v] of Object.entries(value)) {
    if (!isFiniteNumber(v) && typeof v !== 'boolean')
      throw new Error(`${where}.${key} is not a finite number or a boolean`);
    out[key] = v;
  }
  return out;
}

function checkpointOf(value: unknown, where: string): Checkpoint {
  if (!isRecord(value)) throw new Error(`${where}: not a mapping`);
  const tolerances = TOLERANCE_KEYS.filter((key) => key in value);
  const [toleranceKey] = tolerances;
  if (toleranceKey === undefined || tolerances.length > 1) {
    throw new Error(`${where}: needs exactly one of tolerance_kias and tolerance`);
  }
  exactKeys(value, [...KEYS, toleranceKey], where);
  const { source, read_by: readBy, date } = value;
  const tolerance = value[toleranceKey];
  const positive = toleranceKey === 'tolerance_kias';
  if (!isFiniteNumber(tolerance) || tolerance < 0 || (positive && tolerance === 0)) {
    throw new Error(`${where}: ${toleranceKey} is not a ${positive ? 'positive finite number' : 'finite number >= 0'}`);
  }
  if (source !== 'hand') throw new Error(`${where}: source is not hand`);
  if (typeof readBy !== 'string' || readBy.trim() === '')
    throw new Error(`${where}: read_by is not a non-empty string`);
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`${where}: date is not YYYY-MM-DD`);
  }
  const base: CheckpointBase = {
    inputs: inputsOf(value.inputs, `${where}: inputs`),
    expected: numbers(value.expected, `${where}: expected`),
    source,
    read_by: readBy,
    date,
  };
  return toleranceKey === 'tolerance_kias' ? { ...base, tolerance_kias: tolerance } : { ...base, tolerance };
}

/**
 * Whether `value` lies within the checkpoint's tolerance of its expected `key` (float noise on a decimal bound
 * allowed, as in `sampleWithin`); a key it does not expect throws.
 */
export function checkpointWithin(checkpoint: Checkpoint, key: string, value: number): boolean {
  if (!Object.hasOwn(checkpoint.expected, key)) throw new Error(`the checkpoint expects no ${key}`);
  const expected = checkpoint.expected[key] ?? NaN;
  const tolerance = 'tolerance' in checkpoint ? checkpoint.tolerance : checkpoint.tolerance_kias;
  return Math.abs(value - expected) <= tolerance + 1e-9 * Math.max(1, Math.abs(expected));
}

/**
 * Every `*.yaml` in `dir`, sorted by file name, keyed by spec id (the file name without `.yaml`); none when the
 * directory is missing.
 */
export function loadCheckpoints(dir: string = CHECKPOINTS_DIR): Map<string, Checkpoint[]> {
  const out = new Map<string, Checkpoint[]>();
  if (!existsSync(dir)) return out;
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.yaml'))
    .sort();
  for (const file of files) {
    const raw: unknown = parse(readFileSync(join(dir, file), 'utf8'));
    if (!Array.isArray(raw) || raw.length === 0) throw new Error(`${file}: not a non-empty list`);
    out.set(
      file.slice(0, -'.yaml'.length),
      raw.map((entry, i) => checkpointOf(entry, `${file}: checkpoint ${String(i)}`)),
    );
  }
  return out;
}
