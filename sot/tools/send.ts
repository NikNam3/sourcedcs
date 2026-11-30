// Sends one change to the SOT by hand, as app admin (DES-SSOT-P05 §5.2). On the server:
//   docker compose exec sot node tools/send.ts theaters all '{"op":"put","key":"Syria","record":{…}}'
// The environment is sot-http.ts's. Prints `seq <n>` and exits 0, or prints the refusal (`<status> <error>[:
// <detail>]`) and exits 1. A wrong invocation exits 2.

import { describeRefusal, readConnection, sendChange, UsageError } from './sot-http.ts';

const USAGE = "usage: node tools/send.ts <domain> <item> '<json body>'";

function parseArgs(args: string[]): { domain: string; item: string; change: unknown } {
  const [domain, item, json, ...rest] = args;
  if (domain === undefined || item === undefined || json === undefined || rest.length > 0) throw new UsageError(USAGE);
  try {
    return { domain, item, change: JSON.parse(json) as unknown };
  } catch {
    throw new UsageError(`the body is not JSON\n${USAGE}`);
  }
}

try {
  const { domain, item, change } = parseArgs(process.argv.slice(2));
  const sent = await sendChange(readConnection(process.env), domain, item, change);
  if (sent.ok) {
    console.log(`seq ${String(sent.seq)}`);
  } else {
    console.error(describeRefusal(sent));
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = error instanceof UsageError ? 2 : 1;
}
