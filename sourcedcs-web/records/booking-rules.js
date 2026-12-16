'use strict';
/* Removing something bookable removes its bookings. */
const bookingResources = require('./booking-resources');
const controllerBookings = require('./controller-bookings');
const { refused } = require('./answers');

/* The resource goes last: after a refusal on the way it is still listed, and
   the removal can be repeated. */
async function removeWithBookings(type, id, removeResource) {
  const resources = await bookingResources.get();
  if (resources.state !== 'OK') return refused(0, resources.reason);
  if (bookingResources.resourceIn(resources.value, type, id)) {
    const sent = await controllerBookings.removeFor(type, id);
    if (!sent.ok) return sent;
  }
  return removeResource(id);
}

const removeController = (id) => removeWithBookings('controller', id, bookingResources.removeController);
const removeRange = (id) => removeWithBookings('range', id, bookingResources.removeRange);

module.exports = { removeController, removeRange };
