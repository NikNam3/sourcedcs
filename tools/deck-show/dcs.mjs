// The three ways into the running DCS, all over DCS-gRPC: the mission's Lua, the server hook's Lua, and SRS voice.
import { createRequire } from 'node:module';

const DEV = `${process.env.HOME}/dev/personal`;
const require = createRequire(`${DEV}/sourcedcs-sm3/crc-sync/package.json`);
const PROTOS = `${DEV}/sourcedcs/dcs-grpc-protos`;
const HOST = process.env.DCS_GRPC_HOST || '127.0.0.1:55061'; // ../ground-trial/tunnel.sh

export function connect() {
  const grpc = require('@grpc/grpc-js'), loader = require('@grpc/proto-loader');
  const client = (file, path) => {
    const pkg = grpc.loadPackageDefinition(loader.loadSync(file, { keepCase: true, includeDirs: [PROTOS] }));
    const Service = path.split('.').reduce((o, k) => o[k], pkg);
    return new Service(HOST, grpc.credentials.createInsecure());
  };
  const call = (c, method, message, ms) => new Promise((ok, no) => c[method](message, { deadline: Date.now() + ms }, (e, r) => (e ? no(e) : ok(r))));
  const mission = client('dcs/custom/v0/custom.proto', 'dcs.custom.v0.CustomService');
  const hook = client('dcs/hook/v0/hook.proto', 'dcs.hook.v0.HookService');
  const srs = client('dcs/srs/v0/srs.proto', 'dcs.srs.v0.SrsService');
  const parsed = text => { let v = JSON.parse(text); try { v = JSON.parse(v); } catch { /* a plain value */ } return v; };
  return {
    mission: async lua => parsed((await call(mission, 'Eval', { lua }, 9000)).json),
    hook: async lua => parsed((await call(hook, 'Eval', { lua }, 9000)).json),
    radio: (text, mhz, name, position) => call(srs, 'Transmit', { ssml: text, plaintext: text, frequency: Math.round(mhz * 1e6), srs_client_name: name, coalition: 'COALITION_BLUE', position }, 20000),
  };
}
