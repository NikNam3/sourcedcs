'use strict';

// A jet another controller gives to this session, and its first call, in one press each, so that nobody at a ship needs its strip. No rule here:
// the server takes or refuses each message.
//   offersTo(ship)   [{ id, flight, hat, request, isTaken, tag }]   the flights offered to a Position of this session that works the ship, or taken and
//                    not called in yet; `id` the flight's
//   take(offer, isKnown, say)      accepts it; one the ship has under way already (`isKnown`) has nothing left to be asked, so it is on this frequency too
//   refuseOffer(offer, say)        unable
//   checkIn(aircraft, fuel, { ship, order })   it calls: on this frequency, friendly where this session may say so, checked in with its fuel ('': not said).
//                    `aircraft` ship-reads.js's; the ship has no record of a visitor before it calls
//   undoOf(aircraft)               () => ack of the last thing this session did to it, or null

import { flightHats, flightRecords, itemsOf, openRequestsFor, shipAircraft } from '../flight/flight-store.js';
import { sendAnswer, sendUndo } from '../flight/flight-ws.js';
import { positionsOfShip } from '../efsp/facility-topology.js';
import { sendOrder } from './ship-orders.js';
import { wordsNow } from './aircraft-words.js';

const inShort = (callsign) => callsign.replace(/^([A-Z]{2})[A-Z]*(?=\d)/, '$1');
export const tagOf = (side, flight) => side ?? (flight ? inShort(flight.callsign) : null);

/** The Position of this session it is to call and has not, or null. */
export function calledFor(flight) {
  const { state, values } = flight?.facts.frequency ?? {};
  return state === 'SENT' && flightHats().includes(values.position) ? values.position : null;
}

export function offersTo(ship) {
  const hats = flightHats().filter(hat => positionsOfShip(ship).includes(hat));
  return flightRecords().flatMap((flight) => {
    const request = openRequestsFor(flight.id).find(r => r.fact === 'control' && hats.includes(r.to)) ?? null;
    const { state, values } = flight.facts.control, to = state === 'TRANSFER_AGREED' ? values.receiving?.position : null;
    const hat = request?.to ?? (hats.includes(to) ? to : null);
    return hat === null ? [] : [{ id: flight.id, flight, hat, request, isTaken: request === null, tag: tagOf(null, flight) }];
  });
}

/** The ship works it already: another Position of hers gives it. */
export const isUnderWay = (aircraft) => aircraft.facts.recovery.state !== 'NONE';

export async function take({ id, hat, request }, isKnown, say) {
  const ack = await sendAnswer(hat, request.id, 'grant');
  say(ack.ok && isKnown ? await sendOrder(id, 'CI', hat) : ack);
}
export const refuseOffer = async ({ hat, request }, say) => say(await sendAnswer(hat, request.id, 'unable'));

const WAIT_MS = 100, TRIES = 30;
/** The ship's record of a flight, made when it calls: it comes with the next frame. */
async function recordOf(flightId, ship) {
  for (let i = 0; i < TRIES; i += 1) {
    const its = shipAircraft().find(a => a.flightId === flightId && a.ship === ship);
    if (its) return its.id;
    await new Promise((resolve) => { setTimeout(resolve, WAIT_MS); });
  }
  return null;
}

export async function checkIn({ id, flight, isVisitor }, fuel, { ship, order }) {
  const hat = calledFor(flight);
  if (hat !== null && !(await order('CI', flight.id, hat))?.ok) return;
  const its = !isVisitor ? id : await recordOf(flight.id, ship);
  if (its === null) return;
  const sweet = (await wordsNow([its])).find(w => w.text === 'SWEET');
  order(`${sweet ? 'SWEET ' : ''}CKIN${fuel ? ` ${fuel}` : ''}`, its, sweet?.hat);
}

const numberOf = (item) => Number(item.id.slice(1));
export function undoOf({ id, flight }) {
  const hats = flightHats();
  const [last] = [id, flight?.id].filter(Boolean).map(subjectId => ({ subjectId, item: itemsOf(subjectId).at(-1) }))
    .filter(({ item }) => item?.source === 'controller' && hats.includes(item.hat)).sort((a, b) => numberOf(b.item) - numberOf(a.item));
  return last ? () => sendUndo(last.item.hat, last.subjectId) : null;
}
