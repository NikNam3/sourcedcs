'use strict';

// The three real cycles in the composition root (ARCH-S #9), each closed through one named late binding.
//
//   wsHub            WsHub is built from the kept EFSP stores, the flight runtime, the radar picture and the monitors, while
//                    the producers of server-originated frames (the flight wire's sink, the frequencies answer) must deliver through the hub. They hold `hubLink` from the start and call it only after
//                    `createApp` has bound it, which is before any socket exists.
//   flight           the flight runtime (src/flight-runtime/index.js) is built after the radar picture, whose transponder
//                    model its track view reads, while the picture's identity reads the flight records, and after the kept
//                    EFSP stores, whose sign-ons run the flight store's staffingChanged (P5). Both read it only once a
//                    contact is identified or a controller signs on, after `createApp` has bound it.
//
//   voices           the simulated pilots' voices read the flight store, while a controller's SAY on a strip goes to them.
//
// Everything else the old createApp closed with a `set...` call is a plain constructor dependency now. A link that is
// used before it is bound, or bound twice, throws naming itself: the old `regimeLocation` answered "unknown" forever.

/**
 * @param {string} name what the link carries, for the error
 * @returns {{bind: (value: any) => void, get: () => any, isBound: boolean}}
 */
function lateBinding(name) {
  let value;
  let bound = false;
  return {
    /** Binds the link, once. `null` is a value. */
    bind(v) {
      if (bound) throw new Error(`late binding "${name}" is already bound`);
      value = v;
      bound = true;
    },
    get() {
      if (!bound) throw new Error(`late binding "${name}" was used before it was bound`);
      return value;
    },
    get isBound() { return bound; },
  };
}

module.exports = { lateBinding };
