/*
Place dots on the map view (Collins family): one dot per physical
location, sized by the number of events there that match the active
filters, with the count drawn on dots of two or more events. Places that
share coordinates (or sit within a few metres) are merged into one dot.
*/

import {eventMatches, eventTypeKey} from './mapFilters.js'
import {getGregorianYears} from './util.js'

// Radius in px of a dot with one event (or none), and the largest radius.
export const BASE_RADIUS = 9
export const MAX_RADIUS = 26
// A dot reaches MAX_RADIUS at this many events and stays there.
export const MAX_RADIUS_COUNT = 100
// How much larger a highlighted (selected or hovered) dot is drawn.
export const HIGHLIGHT_EXTRA = 5
// Events per request when loading the people of a dot's events.
export const DETAILS_CHUNK = 80

// Radius for a number of events: grows with the square root of the count,
// so the area grows about linearly, from BASE_RADIUS at one event to
// MAX_RADIUS at MAX_RADIUS_COUNT events.
export function dotRadius(count) {
  const n = Number(count) || 0
  if (n <= 1) return BASE_RADIUS
  const k = (MAX_RADIUS - BASE_RADIUS) / (Math.sqrt(MAX_RADIUS_COUNT) - 1)
  const r = BASE_RADIUS + k * (Math.sqrt(n) - 1)
  return Math.min(MAX_RADIUS, Math.round(r * 10) / 10)
}

// The text drawn on a dot: its count from two events on, else nothing.
export function dotLabel(count) {
  return count >= 2 ? String(count) : ''
}

// The events per place handle that match the filters ({years, eventTypes}
// as in mapFilters.js).
export function eventsByPlaceMatching(
  eventsByPlace,
  {years = null, eventTypes = []} = {}
) {
  const types = new Set(eventTypes)
  const result = new Map()
  for (const [handle, events] of eventsByPlace ?? new Map()) {
    const matching = (events ?? []).filter(event =>
      eventMatches(event, {years, eventTypes: types})
    )
    if (matching.length) result.set(handle, matching)
  }
  return result
}

// Order for drawing: larger dots first, so they lie under smaller ones and
// the smaller ones stay clickable; highlighted dots last (on top). Stable for
// equal sizes. Items have `count` and `highlighted`.
export function sortForDrawing(items) {
  return (items ?? [])
    .map((item, i) => ({item, i}))
    .sort(
      (a, b) =>
        Number(Boolean(a.item.highlighted)) -
          Number(Boolean(b.item.highlighted)) ||
        (b.item.count ?? 0) - (a.item.count ?? 0) ||
        a.i - b.i
    )
    .map(({item}) => item)
}

// The font for the counts: one the style uses for its own labels (the
// glyphs of the style's font server only cover its fonts), bold if there is
// one. Null if the style has no glyphs, then no counts are drawn.
export function pickTextFont(style) {
  if (!style?.glyphs) return null
  const fonts = []
  for (const layer of style.layers ?? []) {
    const font = layer?.layout?.['text-font']
    if (
      layer.type === 'symbol' &&
      Array.isArray(font) &&
      font.length > 0 &&
      font.every(f => typeof f === 'string')
    ) {
      fonts.push(font)
    }
  }
  if (!fonts.length) return null
  return fonts.find(f => f.some(name => /bold/i.test(name))) ?? fonts[0]
}

export function eventYear(date) {
  return getGregorianYears(date)?.[0] ?? null
}

// The names of the people an event is about, from an event profile with
// participants: the primary people, else the couple of a family event, else
// the names in the summary ("Birth - Name").
export function participantNames(profile) {
  const people = profile?.participants?.people ?? []
  const primary = people
    .filter(p => !p.role || p.role === 'Primary' || p.role === 'Family')
    .map(p => p.person?.name_display)
    .filter(Boolean)
  if (primary.length) return primary
  const couples = []
  for (const f of profile?.participants?.families ?? []) {
    const fam = f.family ?? f
    for (const parent of [fam.father, fam.mother]) {
      if (parent?.name_display) couples.push(parent.name_display)
    }
  }
  if (couples.length) return couples
  const summary = profile?.summary ?? ''
  const i = summary.indexOf(' - ')
  return i >= 0 ? [summary.slice(i + 3)] : []
}

// Popup lines for the events of a regular dot. events are the place's
// matching events (with date, handle, gramps_id, type), profiles the event
// profiles by handle. Earliest first; events without a year last.
export function regularEntries(events, profilesByHandle, typeLabel = t => t) {
  return (events ?? [])
    .map(event => {
      const profile = profilesByHandle?.get(event.handle)
      return {
        names: participantNames(profile),
        type: eventTypeKey(event.type),
        typeLabel: profile?.type || typeLabel(eventTypeKey(event.type)),
        year: eventYear(event.date),
        placeName: event.placeName || '',
      }
    })
    .sort(
      (a, b) =>
        (a.year ?? Infinity) - (b.year ?? Infinity) ||
        a.typeLabel.localeCompare(b.typeLabel) ||
        (a.names[0] ?? '').localeCompare(b.names[0] ?? '')
    )
}

// URLs that load the profiles (with participants) of events by Gramps ID,
// in chunks so the URLs stay short.
export function eventProfileUrls(events, lang = 'en') {
  const ids = [...new Set((events ?? []).map(e => e.gramps_id).filter(Boolean))]
  const urls = []
  for (let i = 0; i < ids.length; i += DETAILS_CHUNK) {
    const rules = {
      function: 'or',
      rules: ids
        .slice(i, i + DETAILS_CHUNK)
        .map(id => ({name: 'HasIdOf', values: [id]})),
    }
    urls.push(
      `/api/events/?keys=handle,profile&profile=participants&locale=${encodeURIComponent(
        lang
      )}&rules=${encodeURIComponent(JSON.stringify(rules))}`
    )
  }
  return urls
}

// Groups for an ancestor pin's popup: one per generation, nearest first,
// each with its label, colour and lines. labelFor(generation) and
// colorFor(generation) come from mapAncestors.js; lineFor formats an entry.
// Generations from maxGeneration on share one group (and colour).
export function groupByGeneration(
  entries,
  {labelFor, colorFor, lineFor, maxGeneration = Infinity}
) {
  const groups = new Map()
  for (const entry of entries ?? []) {
    const g = Math.min(entry.generation ?? 0, maxGeneration)
    if (!groups.has(g)) {
      groups.set(g, {
        generation: g,
        label: labelFor(g),
        color: colorFor(g),
        items: [],
      })
    }
    groups.get(g).items.push(entry)
  }
  return [...groups.values()]
    .sort((a, b) => a.generation - b.generation)
    .map(({items, ...rest}) => ({...rest, ...popupSections(items, lineFor)}))
}

// Lines for a popup (or one generation of one), with place-name
// subheadings when the events are at more than one named place.
export function popupSections(entries, lineFor) {
  const items = entries ?? []
  const lines = items.map(lineFor)
  const names = []
  const seen = new Set()
  for (const entry of items) {
    const name = (entry?.placeName ?? '').trim()
    if (name && !seen.has(name)) {
      seen.add(name)
      names.push(name)
    }
  }
  if (names.length <= 1) return {lines}
  const byPlace = new Map()
  for (const entry of items) {
    const name = (entry?.placeName ?? '').trim()
    if (!byPlace.has(name)) byPlace.set(name, [])
    byPlace.get(name).push(lineFor(entry))
  }
  return {
    lines,
    sections: [...byPlace].map(([name, placeLines]) => ({
      name,
      lines: placeLines,
    })),
  }
}

// About 11 m at the equator; used as the rounding grid for "the same
// coordinates". A slightly larger metre threshold catches pairs that
// fall on either side of a grid line (e.g. 8 m apart).
export const COORD_DECIMALS = 4
export const COORD_MERGE_METERS = 20

export function coordKey(lat, long, decimals = COORD_DECIMALS) {
  const la = parseFloat(lat)
  const lo = parseFloat(long)
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null
  return `${la.toFixed(decimals)},${lo.toFixed(decimals)}`
}

// Great-circle distance in metres.
export function metersBetween(lat1, long1, lat2, long2) {
  const r = 6371000
  const p1 = (Number(lat1) * Math.PI) / 180
  const p2 = (Number(lat2) * Math.PI) / 180
  const dPhi = p2 - p1
  const dLambda = ((Number(long2) - Number(long1)) * Math.PI) / 180
  const a =
    Math.sin(dPhi / 2) ** 2 +
    Math.cos(p1) * Math.cos(p2) * Math.sin(dLambda / 2) ** 2
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(Math.max(0, a))))
}

// Items (each with lat, long) grouped as one physical location: same
// rounded coordinates, or within COORD_MERGE_METERS. Singletons included.
// Order of groups follows the first item of each group in the input.
export function groupByCoordinates(items, meters = COORD_MERGE_METERS) {
  const list = (items ?? []).filter(
    it =>
      Number.isFinite(parseFloat(it?.lat)) &&
      Number.isFinite(parseFloat(it?.long))
  )
  const n = list.length
  const parent = list.map((_, i) => i)
  const find = i => {
    let x = i
    while (parent[x] !== x) x = parent[x]
    let y = i
    while (parent[y] !== y) {
      const next = parent[y]
      parent[y] = x
      y = next
    }
    return x
  }
  const unite = (a, b) => {
    const pa = find(a)
    const pb = find(b)
    if (pa !== pb) parent[pb] = pa
  }
  // A cell a little larger than the threshold, so neighbours are nearby.
  const cell = 0.0003
  const grid = new Map()
  const cellOf = (lat, lon) =>
    `${Math.floor(lat / cell)},${Math.floor(lon / cell)}`
  for (let i = 0; i < n; i += 1) {
    const key = cellOf(parseFloat(list[i].lat), parseFloat(list[i].long))
    const bucket = grid.get(key)
    if (bucket) bucket.push(i)
    else grid.set(key, [i])
  }
  for (let i = 0; i < n; i += 1) {
    const la = parseFloat(list[i].lat)
    const lo = parseFloat(list[i].long)
    const ci = Math.floor(la / cell)
    const cj = Math.floor(lo / cell)
    for (let di = -1; di <= 1; di += 1) {
      for (let dj = -1; dj <= 1; dj += 1) {
        for (const j of grid.get(`${ci + di},${cj + dj}`) ?? []) {
          if (j <= i) continue
          if (metersBetween(la, lo, list[j].lat, list[j].long) <= meters) {
            unite(i, j)
          }
        }
      }
    }
  }
  const groups = new Map()
  const order = []
  for (let i = 0; i < n; i += 1) {
    const root = find(i)
    if (!groups.has(root)) {
      groups.set(root, [])
      order.push(root)
    }
    groups.get(root).push(list[i])
  }
  return order.map(root => groups.get(root))
}

// How many unique names to show in a merged dot's title; the rest are
// still on the events as place-name subheadings.
export const MAX_TITLE_NAMES = 3

export function mergedPlaceName(names) {
  const unique = []
  const seen = new Set()
  for (const raw of names ?? []) {
    const name = String(raw ?? '').trim()
    if (!name || seen.has(name)) continue
    seen.add(name)
    unique.push(name)
  }
  if (!unique.length) return ''
  if (unique.length <= MAX_TITLE_NAMES) return unique.join(' · ')
  return `${unique.slice(0, MAX_TITLE_NAMES).join(' · ')} · +${
    unique.length - MAX_TITLE_NAMES
  }`
}

// One merged map place from a coordinate group: the handle of the
// member with the most weight (events), a combined title, and a
// count-weighted midpoint.
export function mergePlaceGroup(
  group,
  {
    weightOf = it => it.count ?? it.entries?.length ?? 1,
    nameOf = it => it.name,
  } = {}
) {
  if (!group?.length) return null
  const ranked = [...group].sort(
    (a, b) =>
      (Number(weightOf(b)) || 0) - (Number(weightOf(a)) || 0) ||
      String(nameOf(a) ?? '').localeCompare(String(nameOf(b) ?? '')) ||
      String(a.handle ?? '').localeCompare(String(b.handle ?? ''))
  )
  const names = []
  const seen = new Set()
  for (const it of ranked) {
    const name = String(nameOf(it) ?? '').trim()
    if (name && !seen.has(name)) {
      seen.add(name)
      names.push(name)
    }
  }
  let wLat = 0
  let wLong = 0
  let w = 0
  for (const it of group) {
    const weight = Number(weightOf(it)) || 0
    const c = weight > 0 ? weight : 1
    wLat += parseFloat(it.lat) * c
    wLong += parseFloat(it.long) * c
    w += c
  }
  return {
    handle: ranked[0].handle,
    handles: group.map(it => it.handle),
    name: mergedPlaceName(names),
    names,
    lat: w ? wLat / w : parseFloat(ranked[0].lat),
    long: w ? wLong / w : parseFloat(ranked[0].long),
  }
}
