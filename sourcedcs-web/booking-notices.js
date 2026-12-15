'use strict';
/* Discord notices for new and cancelled bookings, posted to the booking
   notify channel. Shared by the local and the airspace booking routes. */
const log = require('./logger');
const bookingResources = require('./records/booking-resources');
const discordClient = require('./discord-client');

/* The channel an admin has set, '' for none. */
async function channelId() {
  const { value: resources } = await bookingResources.get();
  return resources ? resources.notifyChannelId : '';
}

/* Send a new booking as a Discord embed to the configured notify channel */
async function sendBookingToDiscord(booking, resource) {
  if (!discordClient.DISCORD_BOT_TOKEN) {
    log.warn('[bookings] DISCORD_BOT_TOKEN not set — cannot post booking to Discord');
    return;
  }
  const chId = await channelId();
  if (!chId) return;

  const isAirspace = booking.resourceType === 'airspace';
  const fields = [];
  if (isAirspace) {
    fields.push({ name: 'Theater', value: booking.airspaceRef.theater, inline: true });
    fields.push({ name: 'Airspace', value: resource && resource.name ? resource.name + ' (' + booking.airspaceRef.airspaceId + ')' : booking.airspaceRef.airspaceId, inline: true });
  } else {
    fields.push({ name: booking.resourceType === 'range' ? 'Range' : 'Controller Position', value: resource ? resource.name : booking.resourceId, inline: true });
  }
  fields.push(
    { name: 'Frequency', value: resource && resource.frequency ? resource.frequency : '—', inline: true },
    { name: 'Window (Z)', value: booking.startTime + ' → ' + booking.endTime, inline: false },
  );
  if (booking.resourceType === 'range' || isAirspace) {
    fields.push({ name: 'Deconfliction Altitude', value: booking.altitude + ' ft', inline: true });
  }
  fields.push({ name: 'Booked By', value: booking.bookedBy.name || '—', inline: true });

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
  sendBookingToDiscord(booking, resource).catch(err => log.error('[bookings] Discord notify failed:', err.message));
}
function notifyCancelled(booking, resource) {
  sendBookingCancelledToDiscord(booking, resource).catch(err => log.error('[bookings] Discord cancel notify failed:', err.message));
}

module.exports = { notifyBooked, notifyCancelled };
