// JSON Schema for a scene. Served to AI tools (MCP inputSchema, `mapcast schema`) so they know every option.
// normalizeScene() in scene.js is the source of truth for defaults and validation; keep the two in step.
import { GRADES, LABEL_ANIMS, MOVES, SCHEMES, STYLES, WAR_GRADES } from './scene.js';
import { JET_VARIANTS, UNIT_VARIANTS, WAR_DOC, WAR_TYPES } from './page/war.js';

const colorProp = (description) => ({ type: 'string', description: `${description} Any CSS colour ("#c8102e", "rgb(...)") or a name: red, crimson, yellow, gold, orange, green, teal, blue, navy, purple, pink, white, black.` });


const lonlat = { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: '[longitude, latitude]' };
const time = (d) => ({ type: 'number', minimum: 0, description: d });
const unit01 = { type: 'number', minimum: 0, maximum: 1 };

const overlayTime = { in: time('Second the element appears.'), out: time('Second it disappears. Default: stays.') };

const warEvent = {
  type: 'object',
  required: ['type'],
  additionalProperties: false,
  description: 'One war/tactical animation anchored to the map. ' + Object.entries(WAR_DOC).map(([k, v]) => `${k}: ${v}`).join(' | '),
  properties: {
    type: { type: 'string', enum: WAR_TYPES },
    in: time('Second it starts. Default 0.'),
    dur: { type: 'number', exclusiveMinimum: 0, description: 'Seconds it runs (missile flight, jet or unit travel, arrow growth). Defaults: missile 2, jet 5, unit 5, arrow 2.' },
    out: time('Second it disappears (arrows, zones, radar, targets, banners).'),
    from: lonlat, to: lonlat, at: lonlat,
    path: { type: 'array', items: lonlat, minItems: 2, description: 'Route for jet, arrow, unit, frontline, blockade and route.' },
    poly: { type: 'array', items: lonlat, minItems: 3, description: 'zone or capture polygon.' },
    points: { type: 'array', minItems: 1, items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 3 }, description: 'heatmap: [[lon, lat, weight?], ...] locations.' },
    r: { type: 'number', description: 'Radius in degrees of latitude (radar, zone, capture, airdrop, heatmap).' },
    dir: { type: 'number', description: 'capture: sweep angle in degrees (0 = East, 90 = South, 180 = West, 270 = North).' },
    hatch: { type: 'boolean', description: 'capture: draw diagonal occupation hatching. Default true.' },
    icon: { type: 'string', enum: ['none', 'ship', 'plane', 'convoy', 'pulse'], description: 'route: moving lead icon along the corridor.' },
    dash: { type: 'boolean', description: 'route: animated dashed style. Default true.' },
    color: colorProp('Accent colour.'),
    label: { type: 'string', description: 'Small callout shown with the event.' },
    size: { type: 'number', minimum: 0.1, maximum: 6, description: 'Scale. Default 1.' },
    arc: { type: 'number', minimum: 0, maximum: 1, description: 'missile: height of the flight arc relative to its length. Default 0.28.' },
    trail: { type: 'number', minimum: 0, description: 'missile: seconds of exhaust trail. Default 0.55.' },
    trajectory: { type: 'boolean', description: 'missile: show predicted dotted trajectory arc. Default true.' },
    impact: { type: 'boolean', description: 'missile: false for no explosion at the target.' },
    intercept: { type: 'object', additionalProperties: false, required: ['from'], description: 'missile: an interceptor launched from `from` destroys it in the air at fraction `at` of its flight.', properties: { from: lonlat, at: unit01, dur: { type: 'number' }, color: colorProp('Interceptor colour.'), label: { type: 'string' } } },
    air: { type: 'boolean', description: 'explosion: small airburst without ground scorch.' },
    nuke: { type: 'boolean', description: 'explosion: triple Mach shockwaves and mushroom cap glow.' },
    scorch: { type: 'boolean', description: 'explosion: leave a dark burn mark. Default true.' },
    shake: { type: 'boolean', description: 'explosion: shake the frame. Default true.' },
    variant: { type: 'string', enum: [...JET_VARIANTS, ...UNIT_VARIANTS], description: 'jet: fighter, bomber, drone, heli. unit: ship, tank, sub, artillery.' },
    count: { type: 'integer', minimum: 1, maximum: 16, description: 'jet: aircraft in the formation; airdrop: paratroopers.' },
    contrail: { type: 'boolean', description: 'jet: draw vapour trails. Default true.' },
    strike: { anyOf: [{ type: 'object' }, { type: 'array', items: { type: 'object' } }], description: 'jet: fires a missile at { to: [lon,lat], at: 0..1 along the route }, with impact.' },
    width: { type: 'number', description: 'arrow: thickness in pixels at 1080p. Default 15.' },
    side: { type: 'string', enum: ['left', 'right'], description: 'frontline: which side the teeth face.' },
    blips: { type: 'array', items: lonlat, description: 'radar: contacts that light up as the sweep passes.' },
    speed: { type: 'number', description: 'radar sweep speed in radians per second.' },
    text: { type: 'string', description: 'banner text.' }, sub: { type: 'string', description: 'banner second box.' },
    style: { type: 'string', enum: ['breaking', 'ticker'], description: 'banner style.' },
    siren: { type: 'boolean', description: 'banner: pulse a red alarm glow while visible.' },
    tag: { type: 'string', description: 'ticker tag, default LIVE.' },
    y: { type: 'number', description: 'banner vertical position 0..1.' },
  },
};

const titleItem = { type: 'object', required: ['text'], additionalProperties: false, properties: { text: { type: 'string' }, x: unit01, y: unit01, size: { type: 'number' }, glow: colorProp('Glow colour.'), color: colorProp('Text colour.'), ...overlayTime } };
const counterItem = { type: 'object', required: ['value'], additionalProperties: false, properties: { value: { type: 'number' }, from: { type: 'number' }, prefix: { type: 'string' }, suffix: { type: 'string' }, before: { type: 'string' }, after: { type: 'string' }, decimals: { type: 'integer', minimum: 0, maximum: 6 }, dur: { type: 'number' }, x: unit01, y: unit01, size: { type: 'number' }, glow: colorProp('Glow colour.'), color: colorProp('Text colour.'), ...overlayTime } };
const pointItem = (extra) => ({ type: 'object', additionalProperties: false, properties: { x: unit01, y: unit01, color: colorProp('Colour.'), ...extra, ...overlayTime } });
const calloutItem = {
  type: 'object',
  required: ['at', 'title'],
  additionalProperties: false,
  properties: {
    at: lonlat,
    title: { type: 'string', description: 'Headline text inside the callout box.' },
    sub: { type: 'string', description: 'Optional secondary detail line.' },
    dx: { type: 'number', description: 'Horizontal leader offset in 1080p pixels from the target pin. Default 90.' },
    dy: { type: 'number', description: 'Vertical leader offset in 1080p pixels from the target pin. Default -65.' },
    color: colorProp('Pin, leader and accent colour. Default cyan.'),
    image: {
      anyOf: [
        { type: 'string', description: 'Local image file path shown as a thumbnail inside the callout card.' },
        { type: 'object', additionalProperties: false, required: ['src'], properties: { src: { type: 'string' }, size: { type: 'number', minimum: 20, maximum: 180 }, radius: { type: 'number', minimum: 0 } } },
      ],
    },
    ...overlayTime,
  },
};
const imageOverlayItem = {
  type: 'object',
  required: ['src'],
  additionalProperties: false,
  properties: {
    src: { type: 'string', description: 'Path to local PNG, JPG, WebP or SVG file.' },
    x: unit01,
    y: unit01,
    at: lonlat,
    dx: { type: 'number', description: 'When anchored with at: horizontal leader offset in 1080p px. Default 110.' },
    dy: { type: 'number', description: 'When anchored with at: vertical leader offset in 1080p px. Default -85.' },
    width: { type: 'number', minimum: 24, maximum: 1600, description: 'Displayed width in 1080p px. Default 230.' },
    height: { type: 'number', minimum: 24, maximum: 1080, description: 'Displayed height in 1080p px. Default preserves aspect ratio.' },
    radius: { type: 'number', minimum: 0, description: 'Corner radius in px (e.g. 999 for a circular crop). Default 10.' },
    fit: { type: 'string', enum: ['cover', 'contain'], description: 'Image fitting inside frame. Default cover.' },
    border: { anyOf: [{ type: 'boolean' }, colorProp('Card border colour.')] },
    color: colorProp('Pin, leader and accent colour. Default cyan.'),
    caption: { type: 'string', description: 'Optional headline strip below the image.' },
    credit: { type: 'string', description: 'Optional small source line ("Source: ...").' },
    opacity: unit01,
    ...overlayTime,
  },
};
const timelineSchema = {
  type: 'object',
  required: ['stops'],
  additionalProperties: false,
  properties: {
    stops: {
      type: 'array',
      minItems: 2,
      items: {
        type: 'object',
        required: ['t', 'label'],
        additionalProperties: false,
        properties: {
          t: time('Timestamp in seconds when this node activates.'),
          label: { type: 'string', description: 'Short date or phase label.' },
          sub: { type: 'string', description: 'Optional short subtitle under/above the label.' },
        },
      },
    },
    y: unit01,
    width: { type: 'number', minimum: 0.2, maximum: 0.96, description: 'Normalized bar width 0..1. Default 0.72.' },
    color: colorProp('Progress bar and milestone accent colour. Default gold/saffron.'),
    ...overlayTime,
  },
};
const keyframeItem = {
  type: 'object',
  required: ['t', 'lon', 'lat'],
  additionalProperties: false,
  properties: {
    t: time('Second this keyframe is reached.'),
    lon: { type: 'number', minimum: -180, maximum: 180, description: 'Target longitude.' },
    lat: { type: 'number', minimum: -85, maximum: 85, description: 'Target latitude.' },
    span: { type: 'number', exclusiveMinimum: 0, maximum: 360, description: 'Visible longitude span in degrees (smaller = closer zoom). Default 12.' },
    hold: { type: 'number', minimum: 0, description: 'Seconds to linger on this target before flying to the next keyframe.' },
  },
};

const highlight = {
  type: 'object',
  anyOf: [{ required: ['country'] }, { required: ['region'] }],
  additionalProperties: false,
  properties: {
    country: { type: 'string', description: 'Country name ("India", "United States") or ISO code ("IN", "IND"). With "region", narrows which country the region is in.' },
    region: { type: 'string', description: 'A state or province instead of a whole country: name ("California", "Maharashtra", "Bavaria") or ISO 3166-2 code ("US-CA", "IN-MH"). capital: true then marks the state capital.' },
    style: {
      type: 'string', enum: STYLES,
      description: 'solid: colour tint over the terrain. highlight: the country keeps colour while the rest of the world turns grey. outline: border only. flag: the national flag laid over the terrain.',
    },
    color: colorProp('Fill colour. Defaults to a distinct colour per country (yellow for the first "highlight").'),
    opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Fill strength. Default 0.92 (0.75 on paper).' },
    label: { anyOf: [{ type: 'string' }, { const: false }], description: 'Text on the country. Default: its name in capitals. false for none. "\\n" starts a smaller second line, e.g. "INDIA\\n1.4 BILLION".' },
    labelColor: colorProp('Label colour. Default white (ink on paper).'),
    labelFont: { type: 'string', description: '"sans" (Montserrat), "serif" (Cinzel), or an installed font family. Default sans, serif on paper.' },
    labelWeight: { type: 'number', description: 'Font weight, 100-900. Default 700.' },
    labelSize: { type: 'number', minimum: 0.2, maximum: 4, description: 'Multiplier on the automatic label size (also scales the city name). 0.7 shrinks a label that overflows a small country; 1.3 enlarges. Default 1.' },
    labelAnim: { type: 'string', enum: LABEL_ANIMS, description: 'rise (default), type (typewriter), spread (letters close in), slide, pop.' },
    capital: { anyOf: [{ type: 'boolean' }, { type: 'string' }], description: 'true marks the capital with a pulsing dot and its name; a string marks that city instead ("Mumbai").' },
    border: {
      anyOf: [{ const: false }, {
        type: 'object', additionalProperties: false,
        properties: {
          color: colorProp('Border colour. Default white (ink on paper).'),
          width: { type: 'number', description: 'Pixels at 1080p. Default 3.' },
          glow: { type: 'number', minimum: 0, maximum: 2, description: 'Glow strength. 0 = none. Default 0.35 for solid, 0.8 otherwise, 0 on paper.' },
          glowColor: colorProp('Glow colour if different from the border.'),
        },
      }],
      description: 'Border line, traced on as the animation starts. false for none.',
    },
    start: { type: 'number', minimum: 0, description: 'Second at which this country starts animating. Default: staggered automatically.' },
  },
};

export const sceneSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'mapcast scene',
  description: 'An animated map: one or more highlighted countries, a basemap, a camera move and effects. Needs "highlights" or "data".',
  type: 'object',
  additionalProperties: false,
  properties: {
    highlights: { type: 'array', minItems: 1, items: highlight, description: 'Countries, states or provinces to highlight, animated one after another (with camera "fly", in the order visited).' },
    data: {
      type: 'object',
      description: 'Data map: colour countries by a number and show a legend. Can be combined with highlights.',
      required: ['values'],
      additionalProperties: false,
      properties: {
        values: { type: 'object', additionalProperties: { type: 'number' }, description: '{ "Country": number }, e.g. { "India": 3.9, "China": 18.7 }.' },
        title: { type: 'string', description: 'Legend title, e.g. "GDP 2024 (trillion US$)".' },
        scheme: { anyOf: [{ type: 'string', enum: Object.keys(SCHEMES) }, { type: 'array', items: { type: 'string' }, minItems: 2 }], description: 'Colour ramp name or a list of colours from low to high. Default "reds".' },
        prefix: { type: 'string', description: 'Shown before legend numbers, e.g. "$".' },
        unit: { type: 'string', description: 'Shown after legend numbers, e.g. "%", "T", "M".' },
        min: { type: 'number' },
        max: { type: 'number' },
        labels: { anyOf: [{ type: 'boolean' }, { type: 'string', enum: ['name', 'value', 'both'] }], description: 'Label each country: "name" (or true), "value" (the number with prefix/unit, e.g. "11.4%"), or "both" (name over number). Default none: labels crowd on dense maps.' },
      },
    },
    aspect: { type: 'string', enum: ['16:9', '9:16', '1:1', '4:5'], description: '16:9 for YouTube (default), 9:16 for Shorts/Reels/TikTok, 1:1 or 4:5 for feeds.' },
    width: { type: 'integer', minimum: 64, maximum: 4096 },
    height: { type: 'integer', minimum: 64, maximum: 4096 },
    duration: { type: 'number', exclusiveMinimum: 0, maximum: 600, description: 'Seconds. Default 5; 7 for the globe camera; 1 + 3 per country for fly.' },
    fps: { type: 'integer', minimum: 1, maximum: 60, description: 'Default 30.' },
    basemap: { type: 'string', enum: ['satellite', 'bluemarble', 'sentinel', 'paper'], description: 'satellite (default, NASA Blue Marble + Sentinel-2 close up), paper (old parchment map), bluemarble, sentinel.' },
    pov: { type: 'string', description: 'Locked to "ind" (official undivided Survey of India depiction) at the geometry layer for compliance.' },
    camera: {
      anyOf: [{ type: 'string', enum: MOVES }, {
        type: 'object', additionalProperties: false,
        properties: {
          move: { type: 'string', enum: MOVES },
          fill: { type: 'number', minimum: 0.1, maximum: 1, description: 'How much of the frame the countries fill. Default 0.72.' },
          from: { type: 'number', minimum: 0.01, maximum: 1, description: 'zoom-in only: starting zoom relative to the final shot. Default 0.2.' },
          keyframes: { type: 'array', minItems: 2, items: keyframeItem, description: 'keyframes move only: chronological camera flight stops across different angles and zooms.' },
        },
      }],
      description: 'push-in (default, slow drift closer), zoom-in (from a wide view down to the country), globe (spinning 3D Earth that dives down onto the country), fly (visit each highlight in order, flying between them), keyframes (fly across timed [lon, lat, span] camera stops), static.',
    },
    style: { type: 'string', enum: STYLES, description: 'Default style for every highlight.' },
    titles: { type: 'array', items: titleItem, description: 'Big glowing titles, each shown between "in" and "out" seconds. x and y are 0..1 of the frame.' },
    counters: { type: 'array', items: counterItem, description: 'Number counters that count up with an optional prefix, suffix and caption.' },
    captions: { type: 'array', items: { type: 'array', prefixItems: [{ type: 'number' }, { type: 'number' }, { type: 'string' }], minItems: 3, maxItems: 3 }, description: 'Subtitles: [start, end, "text"], shown three words at a time.' },
    source: { type: 'string', description: 'Credit line along the bottom of the frame.' },
    audio: { type: 'string', description: 'Path to an audio file muxed into .mp4 output (trimmed to the video length).' },
    grades: { type: 'array', items: { type: 'object', additionalProperties: false, properties: { mode: { type: 'string', enum: ['dark', 'cold', 'warm'] }, strength: unit01, ...overlayTime } }, description: 'Timed colour washes over the whole frame.' },
    icons: { type: 'array', items: pointItem({ emoji: { type: 'string' }, size: { type: 'number' }, rot: { type: 'number' }, spin: { type: 'number' }, bob: { type: 'number' } }), description: 'Emoji placed on the frame.' },
    rings: { type: 'array', items: pointItem({ r: { type: 'number' }, width: { type: 'number' }, dur: { type: 'number' } }), description: 'Hand-drawn ellipse circling something on the frame.' },
    pulses: { type: 'array', items: pointItem({ r: { type: 'number' }, speed: { type: 'number' } }), description: 'Radar-style pulse on the frame.' },
    war: { type: 'array', items: warEvent, description: 'War and tactical animation: missiles, explosions, fighter jets, bombers, drones, helicopters, ships, tanks, attack arrows, front lines, radar, target locks, no-fly zones, animated capture zones, supply/shipping routes, conflict heatmaps, airdrops, naval blockades and banners. Anchored to [lon, lat].' },
    callouts: { type: 'array', items: calloutItem, description: 'Tactical map callout cards with pulsing [lon, lat] pins and angled leader lines so labels never collide with units.' },
    images: { type: 'array', items: imageOverlayItem, description: 'Floating or [lon, lat]-anchored documentary image/source cards framed cleanly over the map.' },
    timeline: timelineSchema,
    disclaimer: {
      anyOf: [
        { type: 'boolean', description: 'true renders the default documentary opening disclaimer card.' },
        {
          type: 'object',
          additionalProperties: false,
          properties: {
            title: { type: 'string', description: 'Card heading.' },
            text: { type: 'string', description: 'Body copy (supports \\n paragraphs).' },
            footer: { type: 'string', description: 'Bottom contact/resolution line.' },
            dur: { type: 'number', exclusiveMinimum: 0, maximum: 20, description: 'Seconds shown from start. Default 3.8.' },
            color: colorProp('Accent bar and highlight colour. Default saffron.'),
          },
        },
      ],
      description: 'Opening full-frame frosted documentary disclaimer slate shown at t = 0..dur.',
    },
    labelAnim: { type: 'string', enum: LABEL_ANIMS, description: 'Default label animation for every highlight.' },
    effects: {
      type: 'object', additionalProperties: false,
      properties: {
        grade: { type: 'string', enum: GRADES, description: 'Colour grade of the basemap: natural (default), muted, mono.' },
        vignette: { type: 'number', minimum: 0, maximum: 1, description: 'Darkened corners. Default 0.45.' },
        blur: { type: 'number', minimum: 0, maximum: 1, description: 'Soft-focus edges like a camera lens. Default 0. Try 0.6-0.8.' },
        grain: { type: 'number', minimum: 0, maximum: 1, description: 'Subtle film grain texture 0..1. Default 0.' },
        grid: {
          anyOf: [{ type: 'boolean' }, {
            type: 'object', additionalProperties: false,
            properties: { step: { type: 'number', description: 'Degrees between lines. Default: automatic.' }, color: colorProp('Line colour.'), opacity: { type: 'number', minimum: 0, maximum: 1 } },
          }],
          description: 'Latitude/longitude grid drawn over the sea only.',
        },
        borders: { type: 'boolean', description: 'Thin borders of neighbouring countries. Default on for paper, off otherwise.' },
        hud: { anyOf: [{ type: 'boolean' }, { type: 'object', additionalProperties: false, properties: { title: { type: 'string' }, subtitle: { type: 'string' }, color: colorProp('HUD colour.'), right: { type: 'string' }, scanlines: { type: 'boolean' } } }], description: 'Tactical HUD: corner brackets, REC light, timecode, coordinates, scan lines.' },
        warGrade: { type: 'string', enum: WAR_GRADES, description: 'none (default), nv (night vision), dusk, cold.' },
        warGradeStrength: { type: 'number', minimum: 0, maximum: 1 },
      },
    },
  },
  anyOf: [{ required: ['highlights'] }, { required: ['data'] }],
};
