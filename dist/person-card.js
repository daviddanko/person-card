/*
 * person-card — a Lovelace card for people: a photo tile with where they are
 * (the zone, or street and city when away) and their phone's battery. One
 * person, or several side by side. Finds the phone's sensors by itself.
 * No build step: plain custom elements, single file.
 */
(() => {
const CARD_VERSION = "1.0.0";

const DEFAULTS = {
  show_battery: true,
  show_address: true,
  show_house_number: false,
  show_charging: false,
  battery_colors: false,
  show_since: false,
  tap_action: "none",
  aspect_ratio: "3/4",
  // shadow: soft gradient behind the text. outline: a black outline around the
  // text and no gradient (the classic picture-elements look).
  text_style: "shadow",
  text_size: "medium",
};

// Main line size in px; the lines under it and the bolt scale with it.
const TEXT_SIZES = { "very-small": 12, small: 14.5, medium: 17, large: 20, "very-large": 24 };

// Keys that belong to one person. With one person they sit at the top of the
// config; with several, each entry of `people` has its own.
const PERSON_KEYS = ["entity", "name", "image", "image_position", "battery_entity", "charging_entity", "address_entity"];

const DAY_MS = 86400000;

/* ---------- helpers ---------- */

function escapeHtml(str) {
  return String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

const BAD = new Set(["", "unknown", "unavailable", "none"]);
const usable = (s) => s && !BAD.has(String(s.state).toLowerCase());

function initials(name) {
  return String(name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");
}

// The people in a config: its `people` list, else the top-level person.
function peopleOf(config) {
  if (Array.isArray(config?.people) && config.people.length) return config.people;
  const p = {};
  for (const k of PERSON_KEYS) if (config?.[k] !== undefined) p[k] = config[k];
  return [p];
}

/*
 * The phone behind a person: its device trackers (the active one first), and
 * the companion app's sensors on the same device. Falls back to entity ids
 * named after the tracker (device_tracker.pixel_8 → sensor.pixel_8_battery_level).
 */
function findPhone(hass, person) {
  const states = hass?.states || {};
  const reg = hass?.entities || {};
  const attrs = person?.attributes || {};
  const trackers = [attrs.source, ...(attrs.device_trackers || [])].filter((id, i, a) => id && a.indexOf(id) === i);
  const found = {};
  for (const tracker of trackers) {
    const device = reg[tracker]?.device_id;
    const base = tracker.split(".")[1] || "";
    const onDevice = device ? Object.keys(reg).filter((id) => reg[id]?.device_id === device && states[id]) : [];
    const pick = (suffixes, domain = "sensor", test = null) => {
      for (const sfx of suffixes) {
        const hit = onDevice.find((id) => id.startsWith(domain + ".") && id.endsWith("_" + sfx));
        if (hit) return hit;
        if (states[`${domain}.${base}_${sfx}`]) return `${domain}.${base}_${sfx}`;
      }
      return test ? onDevice.find((id) => id.startsWith(domain + ".") && test(states[id])) : undefined;
    };
    found.battery ??= pick(["battery_level"], "sensor", (s) => s?.attributes?.device_class === "battery" && s?.attributes?.unit_of_measurement === "%");
    found.charging ??= pick(["is_charging"], "binary_sensor") || pick(["battery_state"]);
    found.address ??= pick(["geocoded_location"]);
    if (found.battery && found.charging && found.address) break;
  }
  return found;
}

// Geocoded attribute names differ between iOS ("Sub Thoroughfare") and
// Android ("sub_thoroughfare"): compare them without spaces, _ and case.
function geoAttr(attrs, key) {
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.replace(/[\s_]/g, "").toLowerCase() === key && v != null && v !== "" && v !== "N/A") return String(v);
  }
  return "";
}

// { street, city } from a geocoded location sensor.
function addressOf(stateObj, withNumber) {
  if (!usable(stateObj)) return null;
  const a = stateObj.attributes;
  let street = geoAttr(a, "thoroughfare");
  const number = geoAttr(a, "subthoroughfare");
  const city = geoAttr(a, "locality") || geoAttr(a, "sublocality") || geoAttr(a, "subadministrativearea");
  if (street && withNumber && number) street = `${street} ${number}`;
  if (!street && !city) {
    // No attributes: the state is the full address, "Street 1, 12345 City, Country".
    const parts = String(stateObj.state).split(/\s*[,\n]\s*/).filter(Boolean);
    street = parts[0] || "";
    if (!withNumber) street = street.replace(/\s+\d+\S*$/, "").replace(/^\d+\S*\s+/, "");
    return { street, city: (parts[1] || "").replace(/^[\d\s-]+/, "") };
  }
  return { street: street || city, city: street ? city : "" };
}

function chargingOf(stateObj) {
  if (!usable(stateObj)) return false;
  const s = String(stateObj.state).toLowerCase().replace(/[\s_]/g, "");
  return s === "on" || s === "charging" || s === "full";
}

function sincePhrase(date, hass) {
  const lang = hass?.locale?.language || hass?.language || "en";
  const timeZone = hass?.locale?.time_zone === "local" ? undefined : hass?.config?.time_zone || undefined;
  const safe = (opts) => {
    try {
      return new Intl.DateTimeFormat(lang, { timeZone, ...opts });
    } catch (_) {
      return new Intl.DateTimeFormat("en", opts);
    }
  };
  const timeOpts = { hour: "2-digit", minute: "2-digit" };
  if (hass?.locale?.time_format === "12") timeOpts.hour12 = true;
  else timeOpts.hourCycle = "h23";
  const day = safe({ year: "numeric", month: "2-digit", day: "2-digit" });
  const now = new Date();
  if (day.format(date) === day.format(now)) return "since " + safe(timeOpts).format(date);
  if (day.format(date) === day.format(new Date(now - DAY_MS))) {
    try {
      return "since " + new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(-1, "day");
    } catch (_) {
      return "since yesterday";
    }
  }
  if (now - date < 6 * DAY_MS) return "since " + safe({ weekday: "long" }).format(date);
  return "since " + safe({ day: "numeric", month: "short" }).format(date);
}

/* ---------- the card ---------- */

class PersonCard extends HTMLElement {
  static getConfigElement() {
    return document.createElement("person-card-editor");
  }

  static getStubConfig(hass) {
    const entity = Object.keys(hass?.states || {}).find((id) => id.startsWith("person.")) || "";
    return { entity };
  }

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }

  connectedCallback() {
    // "since …" turns into "since yesterday" after midnight.
    this._timer = setInterval(() => {
      if (this._config?.show_since) this._render();
    }, 5 * 60e3);
  }

  disconnectedCallback() {
    clearInterval(this._timer);
  }

  setConfig(config) {
    if (!config || (!config.entity && !(Array.isArray(config.people) && config.people.length))) {
      throw new Error("Please choose a person.");
    }
    this._config = { ...DEFAULTS, ...config };
    this._people = peopleOf(config);
    this._lastKey = null;
    this._phones = null;
    if (this._hass) this.hass = this._hass;
    else this._render();
  }

  set hass(hass) {
    const prevEntities = this._hass?.entities;
    this._hass = hass;
    if (!this._config) return;
    if (!this._phones || prevEntities !== hass.entities) {
      this._phones = this._people.map((p) => findPhone(hass, hass.states?.[p.entity]));
    }
    // State objects are replaced when they change, so comparing them is enough.
    const refs = this._people.flatMap((p, i) => this._ids(p, i).map((id) => hass.states?.[id]));
    const key = [refs, hass.locale?.language, hass.locale?.time_format];
    if (this._lastKey && key[0].length === this._lastKey[0].length && key[0].every((r, i) => r === this._lastKey[0][i]) && key[1] === this._lastKey[1] && key[2] === this._lastKey[2]) return;
    this._lastKey = key;
    this._render();
  }

  // The entities shown for person i: person, battery, charging, address.
  _ids(p, i) {
    const f = this._phones?.[i] || {};
    return [p.entity, p.battery_entity || f.battery, p.charging_entity || f.charging, p.address_entity || f.address];
  }

  getCardSize() {
    return 5;
  }

  getGridOptions() {
    return this._people?.length > 1 ? { columns: 12, rows: "auto" } : { columns: 6, min_columns: 3, rows: "auto" };
  }

  _tile(p, i) {
    const c = this._config;
    const hass = this._hass;
    const [pid, bid, cid, aid] = this._ids(p, i);
    const person = hass?.states?.[pid];
    if (!pid || !person) {
      return `<ha-card class="tile empty"><div class="msg">${escapeHtml(pid ? `${pid} not found` : "Choose a person")}</div></ha-card>`;
    }
    const name = p.name || person.attributes.friendly_name || pid;
    // HA serves uploaded person pictures as small thumbnails
    // (/api/image/serve/<id>/512x512): ask for the original instead.
    const image = p.image || String(person.attributes.entity_picture || "").replace(/^(\/api\/image\/serve\/[^/]+\/)[^/?]+/, "$1original");

    // Where: the zone (HA translates home/not_home), else street and city.
    let place = hass.formatEntityState ? hass.formatEntityState(person) : person.state;
    const sub = [];
    if (person.state === "not_home" && c.show_address) {
      const addr = addressOf(hass.states[aid], c.show_house_number);
      if (addr?.street) {
        place = addr.street;
        if (addr.city) sub.push(addr.city);
      }
    }
    if (c.show_since && usable(person)) {
      sub.push(sincePhrase(new Date(person.last_changed), hass));
    }

    let battery = "";
    const bat = hass.states[bid];
    if (c.show_battery && usable(bat) && Number.isFinite(Number(bat.state))) {
      const level = Math.round(Number(bat.state));
      const charging = c.show_charging && chargingOf(hass.states[cid]);
      let tone = "";
      if (c.battery_colors) tone = level <= 15 ? "low" : level <= 30 ? "mid" : "";
      battery = `<div class="battery ${tone}">${charging ? `<ha-icon icon="mdi:lightning-bolt"></ha-icon>` : ""}${level}%</div>`;
    }

    const pos = p.image_position ? ` style="object-position:${escapeHtml(p.image_position)}"` : "";
    const bg = image
      ? `<img src="${escapeHtml(image)}" alt=""${pos} onerror="this.remove()">`
      : "";
    return `
      <ha-card class="tile${c.tap_action === "more-info" ? " tappable" : ""}" data-entity="${escapeHtml(pid)}" title="${escapeHtml(name)}">
        <div class="initials">${escapeHtml(initials(name))}</div>
        ${bg}
        <div class="info">
          <div class="where">
            <div class="place">${escapeHtml(place)}</div>
            ${sub.map((t) => `<div class="sub">${escapeHtml(t)}</div>`).join("")}
          </div>
          ${battery}
        </div>
      </ha-card>`;
  }

  _render() {
    if (!this._config) return;
    const c = this._config;
    const n = this._people.length;
    const cols = Math.max(1, Math.min(n, Number(c.columns) || n));
    const size = TEXT_SIZES[c.text_size] || Number(c.text_size) || TEXT_SIZES.medium;
    // auto: each tile takes its photo's own shape, like picture-elements.
    const auto = c.aspect_ratio === "auto";
    const ratio = String(c.aspect_ratio || DEFAULTS.aspect_ratio).replace(/[^\d./\s]/g, "") || DEFAULTS.aspect_ratio;
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; --pc-size: ${size}px; }
        .grid { align-items: start; display: grid; grid-template-columns: repeat(${cols}, minmax(0, 1fr)); gap: var(--person-card-gap, 12px); }
        .tile {
          position: relative; overflow: hidden; aspect-ratio: ${ratio};
          border-radius: var(--ha-card-border-radius, 12px);
          background: linear-gradient(160deg, #3a3d46, #1c1d21);
          color: #fff; isolation: isolate;
        }
        .tappable { cursor: pointer; }
        ${auto ? `.tile:has(img) { aspect-ratio: auto; } .tile img { position: relative; height: auto; display: block; }` : ""}
        img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; z-index: 1; }
        .initials {
          position: absolute; inset: 0 0 20% 0; display: flex; align-items: center; justify-content: center;
          font-size: 44px; font-weight: 600; letter-spacing: 1px; color: rgba(255,255,255,0.55);
        }
        .info {
          position: absolute; left: 0; right: 0; bottom: 0; z-index: 3;
          background: linear-gradient(to top,
            rgba(0,0,0,0.6) 0%, rgba(0,0,0,0.52) 20%, rgba(0,0,0,0.4) 40%, rgba(0,0,0,0.26) 58%,
            rgba(0,0,0,0.14) 74%, rgba(0,0,0,0.05) 88%, rgba(0,0,0,0) 100%);
          display: flex; align-items: flex-end; justify-content: space-between; gap: 8px;
          padding: calc(var(--pc-size) * 2.4) calc(var(--pc-size) * 0.8) calc(var(--pc-size) * 0.7); text-shadow: 0 1px 3px rgba(0,0,0,0.5);
        }
        .where { min-width: 0; }
        .place, .battery { font-size: var(--pc-size); font-weight: 700; line-height: 1.25; }
        .place { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .sub { font-size: calc(var(--pc-size) * 0.74); font-weight: 500; opacity: 0.85; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 1px; }
        .battery { display: flex; align-items: center; flex: none; font-variant-numeric: tabular-nums; }
        .battery ha-icon { --mdc-icon-size: calc(var(--pc-size) * 0.95); margin-right: 1px; }
        .outline .info {
          background: none;
          -webkit-text-stroke: calc(var(--pc-size) * 0.2) #000; paint-order: stroke fill;
          text-shadow: 0 0 1px rgba(0,0,0,0.6);
        }
        .outline .sub { opacity: 1; }
        .outline .battery ha-icon { filter: drop-shadow(0 0 1px #000) drop-shadow(0 0 1px #000) drop-shadow(0 0 0.5px #000); }
        .battery.mid { color: #FFB340; }
        .battery.low { color: #FF6961; }
        .empty { display: flex; align-items: center; justify-content: center; }
        .msg { font-size: 14px; opacity: 0.7; padding: 16px; text-align: center; }
      </style>
      <div class="grid${c.text_style === "outline" ? " outline" : ""}">${this._people.map((p, i) => this._tile(p, i)).join("")}</div>`;
    if (c.tap_action === "more-info") {
      for (const el of this.shadowRoot.querySelectorAll(".tappable")) {
        el.addEventListener("click", () => {
          this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId: el.dataset.entity }, bubbles: true, composed: true }));
        });
      }
    }
  }
}

/* ---------- visual editor ---------- */

const OPTIONS_SCHEMA = [
  {
    type: "grid",
    name: "",
    schema: [
      { name: "show_battery", selector: { boolean: {} } },
      { name: "show_address", selector: { boolean: {} } },
      { name: "show_house_number", selector: { boolean: {} } },
      { name: "show_charging", selector: { boolean: {} } },
      { name: "battery_colors", selector: { boolean: {} } },
      { name: "show_since", selector: { boolean: {} } },
    ],
  },
  {
    type: "grid",
    name: "",
    schema: [
      {
        name: "tap_action",
        selector: {
          select: {
            mode: "dropdown",
            options: [
              { value: "none", label: "Nothing" },
              { value: "more-info", label: "Open details" },
            ],
          },
        },
      },
      {
        name: "aspect_ratio",
        selector: {
          select: {
            mode: "dropdown",
            custom_value: true,
            options: [
              { value: "3/4", label: "Portrait (3:4)" },
              { value: "2/3", label: "Tall (2:3)" },
              { value: "1/1", label: "Square" },
              { value: "4/3", label: "Landscape (4:3)" },
              { value: "auto", label: "The photo's own shape" },
            ],
          },
        },
      },
      {
        name: "text_style",
        selector: {
          select: {
            mode: "dropdown",
            options: [
              { value: "shadow", label: "Soft shadow" },
              { value: "outline", label: "Black outline" },
            ],
          },
        },
      },
      {
        name: "text_size",
        selector: {
          select: {
            mode: "dropdown",
            options: [
              { value: "very-small", label: "Very small" },
              { value: "small", label: "Small" },
              { value: "medium", label: "Medium" },
              { value: "large", label: "Large" },
              { value: "very-large", label: "Very large" },
            ],
          },
        },
      },
      { name: "columns", selector: { number: { min: 1, max: 6, mode: "box" } } },
    ],
  },
];

const OPTIONS_LABELS = {
  show_battery: "Phone battery",
  show_address: "Street and city when away",
  show_house_number: "House number in the street",
  show_charging: "Charging bolt",
  battery_colors: "Colour a low battery",
  show_since: "Since when (\"since 14:32\")",
  tap_action: "Tap",
  aspect_ratio: "Tile shape",
  text_style: "Text style",
  text_size: "Text size",
  columns: "Columns (default: all in one row)",
};

const PERSON_SCHEMA = [
  { name: "entity", selector: { entity: { domain: "person" } } },
  {
    type: "grid",
    name: "",
    schema: [
      { name: "name", selector: { text: {} } },
      { name: "image_position", selector: { text: {} } },
    ],
  },
  { name: "image", selector: { text: {} } },
  {
    type: "expandable",
    name: "",
    title: "Phone sensors (found automatically)",
    schema: [
      { name: "battery_entity", selector: { entity: { domain: "sensor" } } },
      { name: "charging_entity", selector: { entity: { domain: ["binary_sensor", "sensor"] } } },
      { name: "address_entity", selector: { entity: { domain: "sensor" } } },
    ],
  },
];

const PERSON_LABELS = {
  entity: "Person",
  name: "Name (only for the initials without a photo)",
  image: "Photo: /local/people/me.jpg or a URL (default: the person's picture)",
  image_position: "Photo focus, e.g. center 30%",
  battery_entity: "Battery level sensor",
  charging_entity: "Charging sensor",
  address_entity: "Geocoded location sensor",
};

const clean = (obj) => {
  const out = { ...obj };
  for (const k of Object.keys(out)) {
    if (out[k] === "" || out[k] === undefined || out[k] === null) delete out[k];
  }
  return out;
};

class PersonCardEditor extends HTMLElement {
  setConfig(config) {
    this._config = { ...config };
    this._update();
  }

  set hass(hass) {
    this._hass = hass;
    this._update();
  }

  _emit(config) {
    this._config = config;
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
  }

  // One person stays at the top level (entity: …); two or more go in people.
  _setPeople(list) {
    const config = { ...this._config };
    delete config.people;
    for (const k of PERSON_KEYS) delete config[k];
    if (list.length === 1) Object.assign(config, clean(list[0]));
    else config.people = list.map(clean);
    // Keep type first in the YAML.
    this._emit({ type: config.type, ...config });
    this._update();
  }

  _update() {
    if (!this._config || !this._hass) return;
    if (!this._form) {
      const style = document.createElement("style");
      style.textContent = `
        .pc-section { margin: 24px 0 8px; font-size: 16px; font-weight: 500; }
        .pc-help { margin: 0 0 8px; font-size: 13px; color: var(--secondary-text-color); }
        .pc-item { border: 1px solid var(--divider-color); border-radius: 12px; padding: 4px 12px 12px; margin-bottom: 8px; }
        .pc-tools { display: flex; justify-content: flex-end; gap: 4px; }
        .pc-tools button, .pc-add {
          border: 0; background: none; color: var(--secondary-text-color); cursor: pointer;
          padding: 6px; border-radius: 50%; --mdc-icon-size: 20px; display: inline-flex;
        }
        .pc-tools button:hover { background: var(--secondary-background-color); }
        .pc-tools button:disabled { opacity: 0.3; cursor: default; }
        .pc-add { border-radius: 8px; color: var(--primary-color); gap: 6px; align-items: center; font: inherit; font-weight: 500; padding: 8px 10px; }
      `;
      this.appendChild(style);
      const head = document.createElement("div");
      head.className = "pc-section";
      head.textContent = "People";
      const help = document.createElement("p");
      help.className = "pc-help";
      help.textContent = "Add a second person to show them side by side.";
      this._box = document.createElement("div");
      const optHead = document.createElement("div");
      optHead.className = "pc-section";
      optHead.textContent = "Options";
      this._form = document.createElement("ha-form");
      this._form.schema = OPTIONS_SCHEMA;
      this._form.computeLabel = (s) => OPTIONS_LABELS[s.name] ?? s.name;
      this._form.addEventListener("value-changed", (ev) => {
        ev.stopPropagation();
        const config = clean(ev.detail.value);
        for (const k of Object.keys(DEFAULTS)) if (config[k] === DEFAULTS[k]) delete config[k];
        this._emit(config);
      });
      this.append(head, help, this._box, optHead, this._form);
      this._shape = null;
      this._forms = [];
    }
    this._form.hass = this._hass;
    this._form.data = { ...DEFAULTS, ...this._config };
    this._renderPeople(peopleOf(this._config));
  }

  // Rebuilt only when people are added, moved or removed, so typing keeps focus.
  _renderPeople(list) {
    const shape = String(list.length);
    if (this._shape === shape) {
      this._forms.forEach((form, i) => {
        form.hass = this._hass;
        form.data = list[i];
      });
      return;
    }
    this._shape = shape;
    this._box.innerHTML = "";
    this._forms = [];
    const current = () => peopleOf(this._config);
    list.forEach((item, i) => {
      const wrap = document.createElement("div");
      wrap.className = "pc-item";
      const tools = document.createElement("div");
      tools.className = "pc-tools";
      const tool = (icon, label, disabled, fn) => {
        const b = document.createElement("button");
        b.type = "button";
        b.title = label;
        b.setAttribute("aria-label", label);
        b.disabled = disabled;
        b.innerHTML = `<ha-icon icon="${icon}"></ha-icon>`;
        b.addEventListener("click", fn);
        tools.appendChild(b);
      };
      if (list.length > 1) {
        tool("mdi:arrow-up", "Move up", i === 0, () => {
          const l = [...current()];
          [l[i - 1], l[i]] = [l[i], l[i - 1]];
          this._shape = null;
          this._setPeople(l);
        });
        tool("mdi:arrow-down", "Move down", i === list.length - 1, () => {
          const l = [...current()];
          [l[i + 1], l[i]] = [l[i], l[i + 1]];
          this._shape = null;
          this._setPeople(l);
        });
        tool("mdi:delete-outline", "Remove", false, () => {
          this._setPeople(current().filter((_, j) => j !== i));
        });
      }
      const form = document.createElement("ha-form");
      form.schema = PERSON_SCHEMA;
      form.computeLabel = (s) => PERSON_LABELS[s.name] ?? s.name;
      form.hass = this._hass;
      form.data = item;
      form.addEventListener("value-changed", (ev) => {
        ev.stopPropagation();
        const l = [...current()];
        l[i] = clean(ev.detail.value);
        this._setPeople(l);
      });
      wrap.append(tools, form);
      this._box.appendChild(wrap);
      this._forms.push(form);
    });
    const add = document.createElement("button");
    add.type = "button";
    add.className = "pc-add";
    add.innerHTML = `<ha-icon icon="mdi:plus"></ha-icon>Add person`;
    add.addEventListener("click", () => {
      const used = new Set(current().map((p) => p.entity));
      const next = Object.keys(this._hass.states).find((id) => id.startsWith("person.") && !used.has(id)) || "";
      this._setPeople([...current(), { entity: next }]);
    });
    this._box.appendChild(add);
  }
}

if (!customElements.get("person-card")) customElements.define("person-card", PersonCard);
if (!customElements.get("person-card-editor")) customElements.define("person-card-editor", PersonCardEditor);

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "person-card")) {
  window.customCards.push({
    type: "person-card",
    name: "Person card",
    description: "Photo tiles for people: where they are (zone, or street and city) and their phone's battery.",
    preview: true,
  });
}

console.info(`%c PERSON-CARD %c v${CARD_VERSION} `, "color:#1c1d21;background:#FFFFFF;font-weight:700", "color:#FFFFFF;background:#1c1d21");
})();
