"""The review map: one HTML file, Leaflet, the land drawn from the Natural Earth borders (no tile server: they refuse
or want a key for a page opened from a file), a layer per FIR, a popup per area."""

import html
import json

import shapely

import geo
from cut import NOBODY

COLOURS = ["#e6194b", "#3cb44b", "#4363d8", "#f58231", "#911eb4", "#42d4f4", "#f032e6", "#9a6324", "#469990",
           "#808000", "#000075", "#bfef45"]
COLOURS[8] = "#e0b000"  # Amman next to Damascus: not a second teal


def _limit(limit) -> str:
    if limit is None:
        return "—"
    return f"FL{limit['value']:03d}" if limit["unit"] == "FL" else f"{limit['value']} ft {limit['unit']}"


def _rings(geometry_in_plane) -> list:
    return [[[lat, lon] for lon, lat in list(geo.to_lonlat(p).exterior.coords)] for p in geo.parts(geometry_in_plane)]


def _points(geometry: dict) -> list:
    if geometry["source"] == "POLYGON":
        return geometry["points"]
    centre = geometry["centre"]
    ring = geo.to_lonlat(geo.circle(centre["lat"], centre["lon"], geometry["radiusNm"])).exterior.coords
    return [[round(lat, 5), round(lon, 5)] for lon, lat in ring]


def write_map(path: str, result: dict, simplified: dict, countries: dict) -> None:
    firs = []
    for i, fir in enumerate(dict.fromkeys(a["fir"] for a in result["areas"])):
        areas = [a for a in result["areas"] if a["fir"] == fir]
        rows = "".join(
            f"<tr><td>{html.escape(a['record']['airspaceId'])}</td>"
            f"<td>{html.escape(a['record']['airspaceClass'] or a['record']['vfrService'] or '?')}</td>"
            f"<td>{_limit(a['record']['floor']) if a['record']['floor'] else 'GND'}–"
            f"{_limit(a['record']['ceiling']) if a['record']['ceiling'] else 'UNL'}</td>"
            f"<td>{len(a['record']['geometry'].get('points', ()))}</td><td>{a['km2']:,}</td>"
            f"<td>{html.escape(', '.join(a['record']['excludes']))}</td>"
            f"<td class=f>{html.escape('; '.join(a['faults']))}</td></tr>"
            for a in areas)
        first = areas[0]["record"]
        popup = (f"<b>{html.escape(fir)}</b> · Position <b>{html.escape(first['ownerPositionIds'][0])}</b> · Facility "
                 f"{html.escape(areas[0]['facility'])} · largest shift {result['largestShiftM'].get(fir, 0):,} m"
                 f"<table><tr><th>code</th><th>class</th><th>limits</th><th>pts</th><th>km²</th><th>excludes</th>"
                 f"<th></th></tr>{rows}</table><p>{html.escape(first['sourceText'])}</p>")
        rings = {}
        for a in areas:  # one outline per part; the bands share it
            pts = _points(a["record"]["geometry"])
            rings[json.dumps(pts[:3])] = pts
        firs.append({"name": fir, "colour": COLOURS[i % len(COLOURS)], "rings": list(rings.values()), "popup": popup})
    land = [{"name": name, "rings": _rings(g.simplify(500))} for name, g in sorted(countries.items())]
    data = {
        "land": land,
        "firs": firs,
        "nobody": _rings(simplified.get(NOBODY, shapely.Polygon())),
        "map": _rings(geo.syria_map()),
        "notes": result["notes"],
        "attribution": result["attribution"],
    }
    with open(path, "x") as f:
        f.write(_PAGE.replace("__DATA__", json.dumps(data)))


_PAGE = """<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>FIR outlines, Syria theater (review)</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>
 html,body{margin:0;height:100%;font:13px system-ui,sans-serif} #m{position:absolute;inset:0 340px 0 0;background:#cfe3ef}
 #side{position:absolute;top:0;right:0;width:340px;bottom:0;overflow:auto;padding:8px;box-sizing:border-box;background:#fafafa}
 table{border-collapse:collapse;font-size:12px} td,th{border:1px solid #ccc;padding:1px 4px} .f{color:#b00}
 .leaflet-popup-content{width:auto!important;max-width:560px}
</style></head><body><div id="m"></div><div id="side"><b>Notes from the build</b><ul id="notes"></ul></div>
<script>
const D=__DATA__;
const map=L.map('m');
map.attributionControl.addAttribution(D.attribution);
for(const c of D.land) for(const r of c.rings) L.polygon(r,{color:'#555',weight:1,fillColor:'#e8e4da',fillOpacity:1,interactive:false}).bindTooltip(c.name).addTo(map);
const layers={};
const edge=L.polygon(D.map,{color:'#000',weight:2,fill:false,dashArray:'6 4'}).addTo(map);
layers['the DCS map']=edge;
for(const f of D.firs){
  const g=L.layerGroup(f.rings.map(r=>L.polygon(r,{color:f.colour,weight:1.5,fillOpacity:.25}).bindPopup(f.popup)));
  g.addTo(map); layers[`<span style="color:${f.colour}">■</span> ${f.name}`]=g;
  const c=L.polygon(f.rings[0]).getBounds().getCenter();
  L.tooltip({permanent:true,direction:'center',className:''}).setLatLng(c).setContent(f.name).addTo(g);
}
const g=L.layerGroup(D.nobody.map(r=>L.polygon(r,{color:'#666',weight:1,fillColor:'#999',fillOpacity:.35,dashArray:'2 3'}).bindPopup('Class G: nobody\\'s')));
g.addTo(map); layers['Class G (nobody)']=g;
L.control.layers(null,layers,{collapsed:false}).addTo(map);
map.fitBounds(L.featureGroup(D.firs.flatMap(f=>f.rings.map(r=>L.polygon(r)))).getBounds());
for(const n of D.notes){const li=document.createElement('li');li.textContent=n;document.getElementById('notes').append(li);}
</script></body></html>
"""
