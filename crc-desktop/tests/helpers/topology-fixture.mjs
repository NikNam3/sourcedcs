/* The snapshot's `facilityTopology` as the shipped crc-sync config sends it (docs/wip/DES-ROLES.md §4.7, the plan's
   topology table), written by hand. tests/facility-topology-parity.test.mjs holds it to crc-sync/config's
   efsp-facility-*.json (positions, roles, displayOrder, consolidation, receivers); departureHandoff, arrivalFrom and
   tofiPartners are the table's values. A fresh copy per call, so a test may add to it.

   shippedTopology({ ranges: ['RNG1'] }) gives RANGES those derived Positions (the shipped airspace list has none). */

const pos = (ids, roles = {}) => ids.map(positionId => ({ positionId, role: roles[positionId] || positionId }));

export function shippedTopology({ ranges = [] } = {}) {
  return [
    {
      facilityId: 'INCIRLIK', displayOrder: 1,
      positions: pos(['OPS', 'CD', 'GC', 'LC', 'AP', 'PAR']),
      departureHandoff: { AP: ['CTR'] }, arrivalFrom: { AP: ['CTR'] }, tofiPartners: {},
      consolidation: { CD: ['GC', 'LC', 'AP'], GC: ['LC', 'AP'], LC: ['AP'], PAR: ['AP'] }, receivers: {},
    },
    {
      facilityId: 'CENTER', displayOrder: 2,
      positions: pos(['CTR']),
      departureHandoff: {}, arrivalFrom: {}, tofiPartners: { CTR: ['TAC_C2', 'GCI'] },
      consolidation: {}, receivers: {},
    },
    {
      facilityId: 'TACTICAL', displayOrder: 3,
      positions: pos(['TAC_C2', 'AIC', 'GCI', 'JTAC']),
      departureHandoff: {}, arrivalFrom: {}, tofiPartners: { TAC_C2: ['CTR'], GCI: ['CTR'] },
      consolidation: {}, receivers: {},
    },
    {
      facilityId: 'CARRIER', displayOrder: 4,
      positions: pos(['CV_MARSHAL', 'CV_PRIFLY', 'CV_APP1', 'CV_APP2', 'CV_DEP'], { CV_APP1: 'CV_APP', CV_APP2: 'CV_APP' }),
      departureHandoff: {}, arrivalFrom: { CV_MARSHAL: ['CTR', 'AP'] }, tofiPartners: {},
      consolidation: {
        CV_APP1: ['CV_MARSHAL', 'CV_APP2', 'CV_DEP', 'CV_PRIFLY'],
        CV_APP2: ['CV_MARSHAL', 'CV_APP1', 'CV_DEP', 'CV_PRIFLY'],
        CV_PRIFLY: ['CV_MARSHAL', 'CV_APP1', 'CV_APP2', 'CV_DEP'],
        CV_MARSHAL: ['CV_APP1', 'CV_APP2', 'CV_DEP', 'CV_PRIFLY'],
        CV_DEP: ['CV_MARSHAL', 'CV_APP1', 'CV_APP2', 'CV_PRIFLY'],
      },
      receivers: { CV_MARSHAL: { CV_APP: { alternate: ['CV_APP1', 'CV_APP2'] } } },
    },
    {
      facilityId: 'RANGES', displayOrder: null,
      positions: ranges.map(positionId => ({ positionId, role: 'RANGE' })),
      departureHandoff: {}, arrivalFrom: {}, tofiPartners: {}, consolidation: {}, receivers: {},
    },
  ];
}
