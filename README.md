# Person Card

A Home Assistant card for people: a photo tile showing where they are and how much battery their phone has left. At home or in a zone it shows the zone ("Home", "Anna's work"). When they're away it shows the street and city from the companion app. Add one person, or several to show them side by side. The phone's sensors are found automatically: no helpers, templates or other custom cards needed.

<img src="https://raw.githubusercontent.com/daviddanko/person-card/main/images/screenshot.png" alt="Person Card" width="800">

## Installation

**HACS:** HACS → ⋮ → **Custom repositories** → add this repo's URL as type **Dashboard**. Then download **Person Card** and reload the browser.

**Manual:** copy `dist/person-card.js` to `<config>/www/` and add `/local/person-card.js` as a **JavaScript module** under Settings → Dashboards → ⋮ → **Resources**.

## Configuration

Add it from the dashboard editor (search "Person card"), or in YAML.

One person:

```yaml
type: custom:person-card
entity: person.david
image: /local/people/david.jpg
```

Several, side by side:

```yaml
type: custom:person-card
people:
  - entity: person.david
    image: /local/people/david.jpg
  - entity: person.anna
    image: /local/people/anna.jpg
    image_position: center 30%
```

### Per person

| Option            | Default                   | Description                                                      |
|-------------------|---------------------------|------------------------------------------------------------------|
| `entity`          | **required**              | The `person` entity                                              |
| `image`           | the person's picture      | The photo: `/local/...` (a file in `<config>/www/`) or a URL. The person's own picture is usually a small avatar that looks blurry at this size, so set a proper photo here |
| `image_position`  | `center`                  | Which part of the photo to keep in view, e.g. `center 30%` or `top` |
| `name`            | the person's name         | Used for the initials shown when there's no photo                |
| `battery_entity`  | found automatically       | The phone's battery level sensor                                  |
| `charging_entity` | found automatically       | The phone's charging sensor (`binary_sensor.*_is_charging` or `sensor.*_battery_state`) |
| `address_entity`  | found automatically       | The phone's geocoded location sensor                              |

### Card options

Battery and street/city are on; everything else is opt-in.

| Option              | Default  | Description                                                        |
|---------------------|----------|--------------------------------------------------------------------|
| `show_battery`      | `true`   | Phone battery % in the corner                                      |
| `show_address`      | `true`   | When away (in no zone): street and city instead of "Away"          |
| `show_house_number` | `false`  | Add the house number to the street                                 |
| `show_charging`     | `false`  | A bolt next to the battery while charging                          |
| `battery_colors`    | `false`  | Orange at 30% or less, red at 15% or less                          |
| `show_since`        | `false`  | "since 14:32", "since yesterday", … under the place                |
| `tap_action`        | `none`   | `more-info` opens the person's details                             |
| `text_style`        | `shadow` | `shadow`: a soft dark gradient behind the text. `outline`: a black outline around the text and no gradient |
| `text_size`         | `medium` | `very-small`, `small`, `medium`, `large` or `very-large` (or a number in px for the main line) |
| `aspect_ratio`      | `3/4`    | Tile shape, e.g. `1/1` or `2/3`. The photo is cropped to fill it, so a photo of a different shape gets enlarged. `auto` keeps each photo's own shape (like a picture-elements card) |
| `columns`           | all      | Tiles per row with several people                                  |

### Street and city

The card uses the companion app's **Geocoded Location** sensor. Turn it on in the app (Settings → Companion App → Manage Sensors) if it's off. It reads street and city from the sensor's attributes (both iOS and Android) and falls back to the sensor's text. The sensor is only used while the person is away. In a zone, the zone's name is shown.

To preview the card without Home Assistant, open `preview.html` in a browser.
