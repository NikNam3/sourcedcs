// env.mission.weather as a mission written by the DCS mission editor carries it (the fields the SOT reads).
export const RAW = {
  wind: { atGround: { speed: 5, dir: 90 }, at2000: { speed: 10, dir: 100 }, at8000: { speed: 20, dir: 120 } },
  groundTurbulence: 2,
  season: { temperature: 20 },
  qnh: 760,
  visibility: { distance: 80000 },
  enable_fog: false,
  fog: { thickness: 0, visibility: 0 },
  enable_dust: false,
  dust_density: 0,
  clouds: { base: 900, thickness: 300, density: 6, iprecptns: 1 },
  name: 'Summer, clean sky',
};
