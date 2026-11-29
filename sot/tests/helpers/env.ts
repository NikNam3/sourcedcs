// The config every test that builds an app needs; a test adds its own SOT_KEY_* to it.
export const BASE_ENV = { SOT_DATABASE_URL: 'postgres://unused', SOT_DCS_GRPC_HOST: 'dcs.invalid:50051' };
