// The unit kinds the units domain knows (DES-SSOT-P05 §5.1), one entry each: its check and, optionally, its rules.
// Only SAM so far; AIRPLANE, HELICOPTER, GROUND and SHIP join as fields are needed, each by one entry here.

import { SAM_KIND } from './sam.ts';
import type { KindTable } from './validate.ts';

export const UNIT_KINDS: KindTable = { SAM: SAM_KIND };
