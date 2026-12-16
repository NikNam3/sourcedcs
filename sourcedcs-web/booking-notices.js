'use strict';
/* Discord notices for new and cancelled bookings, posted to the booking
   notify channel. Shared by the local and the airspace booking routes. Only
   bookings made on the website are announced, not a controller's in CRC. */
const log = require('./logger');
const bookingResources = require('./records/booking-resources');
const discordClient = require('./discord-client');
const { formatBlock } = require('./public/js/airspace-limits');

/* The channel an admin has set, '' for none. */
async function channelId() {
  const { value: resources } = await bookingResources.get();
  return resources ? resources.notifyChannelId : '';
}

const field = (name, value, inline = true) => ({ name, value, inline });
const windowField = (booking) => field('Window (Z)', booking.startTime + ' → ' + booking.endTime, false);
const bookedByField = (booking) => field('Booked By', booking.bookedBy.name || '—');

/* A controller position, or a legacy range. */
function localFields(booking, resource) {
  const isRange = booking.resourceType === 'range';
  return [
    field(isRange ? 'Range' : 'Controller Position', resource ? resource.name : booking.resourceId),
    field('Frequency', (resource && resource.frequency) || '—'),
    windowField(booking),
    ...(isRange ? [field('Deconfliction Altitude', booking.altitude + ' ft')] : []),
    bookedByField(booking),
  ];
}

/* The booked block; a limit the booking leaves open is the area's own. */
function blockText(booking, area) {
  if (!area && !booking.floor && !booking.ceiling) return 'Whole area';
  const own = area || {};
  return formatBlock(booking.floor || own.floor, booking.ceiling || own.ceiling);
}

/* `area` is the airspace's definition, null when it is not known. */
function airspaceFields(booking, area) {
  const { theater, airspaceId } = booking.airspaceRef;
  return [
    field('Theater', theater),
    field('Airspace', area ? area.name + ' (' + airspaceId + ')' : airspaceId),
    field('Frequency', area && area.workingFrequencyMhz ? String(area.workingFrequencyMhz) : '—'),
    windowField(booking),
    field('Block', blockText(booking, area)),
    field('Callsigns', booking.callsigns.join(', ') || '—'),
    bookedByField(booking),
  ];
}

/* Send a new booking as a Discord embed to the configured notify channel */
async function sendBookingToDiscord(booking, fields) {
  if (!discordClient.DISCORD_BOT_TOKEN) {
    log.warn('[bookings] DISCORD_BOT_TOKEN not set — cannot post booking to Discord');
    return;
  }
  const chId = await channelId();
  if (!chId) return;

  const embed = {
    title: '🗓️ New Booking',
    color: 0x2b6cb0,
    fields,
    timestamp: booking.createdAt,
    footer: { text: 'Booking ID: ' + booking.id },
  };
  await discordClient.discordPost('/channels/' + chId + '/messages', { embeds: [embed] });
  log.debug('[bookings] Booking ' + booking.id + ' posted to Discord channel ' + chId);
}

/* Post a short plain-text notice when a booking is cancelled */
async function sendBookingCancelledToDiscord(booking, resource) {
  if (!discordClient.DISCORD_BOT_TOKEN) return;
  const chId = await channelId();
  if (!chId) return;
  const label = booking.resourceType === 'airspace'
    ? booking.airspaceRef.theater + ' / ' + booking.airspaceRef.airspaceId
    : (resource ? resource.name : booking.resourceId);
  await discordClient.discordPost('/channels/' + chId + '/messages', {
    content: '🗑️ Booking cancelled — ' + label + ' (' + booking.startTime + ' → ' + booking.endTime + ') by ' + (booking.bookedBy.name || 'unknown'),
  });
  log.debug('[bookings] Booking ' + booking.id + ' cancellation posted to Discord channel ' + chId);
}

/* Fire and forget: a failed notice is logged, never answered. */
function notifyBooked(booking, resource) {
  announce(booking, localFields(booking, resource));
}
function notifyAirspaceBooked(booking, area) {
  announce(booking, airspaceFields(booking, area));
}
function announce(booking, fields) {
  sendBookingToDiscord(booking, fields).catch(err => log.error('[bookings] Discord notify failed:', err.message));
}
function notifyCancelled(booking, resource) {
  sendBookingCancelledToDiscord(booking, resource).catch(err => log.error('[bookings] Discord cancel notify failed:', err.message));
}

module.exports = { notifyBooked, notifyAirspaceBooked, notifyCancelled };
