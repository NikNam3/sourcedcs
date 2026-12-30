'use strict';
/* The admin's weather form: what its fields say as the SOT's request (weather.request, SI, heights above sea level) and back.
   The SOT checks everything again; the ranges here only answer sooner. */
(function (root) {
  var Codes = typeof module !== 'undefined' && module.exports ? require('./codes.js') : root.WeatherCodes;
  var KT_PER_MPS = 1.94384, FT_PER_M = 3.28084, M_PER_SM = 1609.344, HPA_PER_INHG = 33.8639;
  var CLEAR_M = 80000;      // what 10 SM or more is sent as
  var FOG_BELOW_SM = 0.625; // FMH-1: fog under this, mist above
  var FOG_MAX_SM = 6;

  var READY = [
    { name: 'Clear', dir: 40, kt: 5, gust: 0, preset: '', base: '', vis: 10, fogFrom: '', fogUntil: '', temp: 10, altimeter: 30.1 },
    { name: 'Scattered', dir: 50, kt: 8, gust: 0, preset: 'Preset3', base: 4500, vis: 10, fogFrom: '', fogUntil: '', temp: 11, altimeter: 30.02 },
    { name: 'Low overcast', dir: 200, kt: 7, gust: 0, preset: 'Preset18', base: 700, vis: 3, fogFrom: '', fogUntil: '', temp: 9, altimeter: 29.85 },
    { name: 'Rain', dir: 220, kt: 14, gust: 24, preset: 'RainyPreset1', base: 2500, vis: 3, fogFrom: '', fogUntil: '', temp: 11, altimeter: 29.78 },
    { name: 'Morning fog', dir: 40, kt: 3, gust: 0, preset: '', base: '', vis: 0.5, fogFrom: '02:00', fogUntil: '07:30', temp: 4, altimeter: 30.12 },
  ];

  // name: [lowest, highest, what the message calls it]
  var RANGES = { dir: [0, 360, 'WIND FROM'], kt: [0, 75, 'WIND SPEED'], gust: [0, 75, 'GUSTS'], vis: [0.1, 50, 'VIS'], temp: [-50, 55, 'TEMPERATURE'], altimeter: [27.8, 31.3, 'ALTIMETER'] };

  function baseRange(preset) {
    if (!preset) return null;
    return [Math.ceil((preset.baseMinM || 0) * FT_PER_M / 100) * 100, Math.floor((preset.baseMaxM === null ? 15000 : preset.baseMaxM) * FT_PER_M / 100) * 100];
  }
  function rangeText(range) { return Codes.thousands(range[0]) + '-' + Codes.thousands(range[1]) + ' ft'; }
  function numberOf(value) { return String(value).trim() === '' ? NaN : Number(value); }

  /** What is wrong with the form, or null. `preset` is the chosen one's record, or null. */
  function problem(form, preset) {
    for (var key in RANGES) {
      var n = numberOf(form[key]), range = RANGES[key];
      if (!(n >= range[0] && n <= range[1])) return range[2] + ' OUT OF RANGE: ' + range[0] + '-' + range[1];
    }
    var gust = numberOf(form.gust);
    if (gust !== 0 && gust < numberOf(form.kt)) return 'GUSTS BELOW WIND SPEED';
    var base = baseRange(preset), baseFt = numberOf(form.base);
    if (base && !(baseFt >= base[0] && baseFt <= base[1])) return 'BASE OUT OF RANGE: ' + rangeText(base);
    if (!form.fogFrom !== !form.fogUntil) return 'FG FROM AND UNTIL: BOTH OR NONE';
    if (form.fogFrom && form.fogFrom === form.fogUntil) return 'FG FROM AND UNTIL ARE THE SAME';
    if (form.fogFrom && numberOf(form.vis) > FOG_MAX_SM) return 'VIS IN FG: AT MOST ' + FOG_MAX_SM + ' SM';
    if (!form.time !== !form.date) return 'START AND DATE: BOTH OR NONE';
    return null;
  }

  /** The body of POST /api/weather/request. An empty start is sent as none: the sunset rule. */
  function toRequest(form) {
    var kt = Number(form.kt), gust = Number(form.gust), visibilityM = Number(form.vis) >= 10 ? CLEAR_M : Math.ceil(Number(form.vis) * M_PER_SM);
    var fog = form.fogFrom ? { fromZ: form.fogFrom, untilZ: form.fogUntil, visibilityM: visibilityM } : null;
    return {
      kind: 'SET',
      weather: {
        wind: { fromDegTrue: Number(form.dir), speedMps: kt / KT_PER_MPS, turbulenceMps: Math.max(0, gust - kt) / KT_PER_MPS },
        clouds: form.preset ? { preset: form.preset, baseM: Number(form.base) / FT_PER_M } : null,
        visibilityM: fog ? CLEAR_M : visibilityM,
        fog: fog,
        temperatureSeaLevelC: Number(form.temp),
        qnhHpa: Number(form.altimeter) * HPA_PER_INHG,
      },
      start: form.date && form.time ? { date: form.date, localTime: form.time } : null,
    };
  }

  /** When and how thick a planned fog is: its worst visibility and the first and last hour of it, or null. */
  function fogOf(weather) {
    var keys = weather.fog ? weather.fog.keys : [];
    var low = keys.filter(function (k) { return k.thicknessM > 0 && k.visibilityM < FOG_MAX_SM * M_PER_SM; });
    if (!low.length) return null;
    return { fromMs: low[0].atZuluMs, untilMs: low[low.length - 1].atZuluMs, sm: Math.min.apply(null, low.map(function (k) { return k.visibilityM; })) / M_PER_SM };
  }

  var time = function (ms) { var t = Codes.hhmm(ms); return t.slice(0, 2) + ':' + t.slice(2); };
  function startOf(day, nextStart) {
    var local = (day && day.anchor ? day.anchor.zuluMs : nextStart.zuluMs) + nextStart.utcOffsetHours * 3600000;
    return { date: new Date(local).toISOString().slice(0, 10), time: time(local) };
  }

  /** What the start means whenever the restart is. `time` is the entered game time, '' for automatic: the game clock then runs whole hours from real time. */
  function startText(time, nextStart) {
    if (time) return 'GAME ' + time.replace(':', '') + 'L AT START';
    var hours = Math.round((nextStart.zuluMs - nextStart.realMs) / 3600000) + nextStart.utcOffsetHours;
    return 'AUTO: GAME L = REAL Z ' + (hours < 0 ? '− ' : '+ ') + Math.abs(hours) + ' H';
  }

  /** A planned day as the form's fields, to start from. */
  function fromDay(day, nextStart) {
    var w = day.weather, fog = fogOf(w), kt = Math.round(w.wind.speedMps * KT_PER_MPS), peak = Math.round((w.wind.speedMps + w.wind.turbulenceMps) * KT_PER_MPS);
    var quarter = function (sm) { return Math.max(0.25, Math.round(sm * 4) / 4); };
    return Object.assign({
      dir: Math.round(w.wind.fromDegTrue), kt: kt, gust: peak > kt ? peak : 0,
      preset: w.clouds ? w.clouds.preset : '', base: w.clouds ? Math.round(w.clouds.baseM * FT_PER_M / 100) * 100 : '',
      vis: Math.min(10, quarter(fog ? fog.sm : w.visibilityM / M_PER_SM)), fogFrom: fog ? time(fog.fromMs) : '', fogUntil: fog ? time(fog.untilMs) : '',
      temp: Math.round(w.temperatureSeaLevelC), altimeter: Number((w.qnhHpa / HPA_PER_INHG).toFixed(2)),
    }, day.anchor ? startOf(day, nextStart) : { date: '', time: '' });
  }

  /** A planned day as the codes of the panel. Heights are above sea level. */
  function describe(day) {
    var w = day.weather, fog = fogOf(w), sky = w.sky, rain = sky.precipitation === 'RAIN', sm = w.visibilityM / M_PER_SM;
    var kt = Math.round(w.wind.speedMps * KT_PER_MPS), peak = Math.round((w.wind.speedMps + w.wind.turbulenceMps) * KT_PER_MPS);
    var fogCode = fog && (fog.sm < FOG_BELOW_SM ? 'FG' : 'BR');
    return {
      wind: Codes.wind({ calm: kt < 3, from: w.wind.fromDegTrue, kt: kt, gustKt: peak - kt >= 10 ? peak : null }),
      visibility: Codes.miles(fog ? Math.min(fog.sm, sm) : sm),
      sky: sky.state !== 'OK' ? 'UNKNOWN' : sky.layers.length ? sky.layers.map(function (l) { return l.cover + Codes.pad(Math.round(l.baseM * FT_PER_M / 100), 3); }).join(' ') : 'SKC',
      weather: [rain ? 'RA' : '', fogCode || ''].filter(Boolean).join(' ') || 'NIL',
      fog: fog ? fogCode + ' ' + Codes.hhmm(fog.fromMs) + 'Z-' + Codes.hhmm(fog.untilMs) + 'Z' : 'NIL',
      temperature: Math.round(w.temperatureSeaLevelC) + ' °C',
      altimeter: (w.qnhHpa / HPA_PER_INHG).toFixed(2),
    };
  }

  /** The day the next restart flies, whether a request is still being worked into it, and the days after. */
  function nextOf(answer) {
    var plan = answer.plan, request = answer.request, date = new Date(plan.nextStart.realMs).toISOString().slice(0, 10);
    var open = request !== null && request.kind !== 'AUTO' && request.id !== plan.usedRequestId;
    return {
      day: plan.next || plan.days.find(function (d) { return d.date === date; }) || null,
      pending: open ? !plan.next || plan.next.requestId !== request.id : plan.next !== null,
      after: plan.days.filter(function (d) { return d.date > date; }),
    };
  }

  /** Where the ready-made ones are not at hand (a preset DCS no longer has), they are not offered. */
  function ready(presets) { return READY.filter(function (r) { return !r.preset || presets.some(function (p) { return p.key === r.preset; }); }); }
  function presetName(p) { return p.covers.join('/') + (p.precipitation === 'RAIN' ? ' RA' : '') + ' (' + p.key + ')'; }

  var api = { problem: problem, toRequest: toRequest, fromDay: fromDay, startOf: startOf, startText: startText, describe: describe, nextOf: nextOf, ready: ready, baseRange: baseRange, rangeText: rangeText, presetName: presetName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WeatherForm = api;
})(typeof window !== 'undefined' ? window : globalThis);
