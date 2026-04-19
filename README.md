<p align="center">
  <img src="docs/hero.svg" alt="litra-beam-lx-homeassistant — your desk light should follow a Hue scene." width="100%">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-f5f5f2?style=flat-square&labelColor=0a0806" alt="MIT">
  <img src="https://img.shields.io/badge/platform-macOS-c8c0b0?style=flat-square&labelColor=0a0806" alt="macOS">
  <img src="https://img.shields.io/badge/node-%E2%89%A518-3aa84a?style=flat-square&labelColor=0a0806" alt="Node 18+">
  <img src="https://img.shields.io/badge/cost-%240%2Fmo-2ea3bf?style=flat-square&labelColor=0a0806" alt="$0/mo">
  <img src="https://img.shields.io/github/stars/dairyfarmer23/litra-beam-lx-homeassistant?style=flat-square&labelColor=0a0806&color=f0c93a" alt="stars">
</p>

> **Your desk light should follow a Hue scene.**
> An MIT bridge that exposes the Logitech Litra Beam LX — **front key light + 7-zone RGB back panel** — to Home Assistant, with voice routed through the existing Hue↔Alexa skill. No Nabu Casa. No G HUB. No AWS.

<table>
  <tr>
    <td align="center" width="25%"><strong><code>7</code></strong><br><sub>REAR RGB ZONES</sub></td>
    <td align="center" width="25%"><strong><code>300 ms</code></strong><br><sub>HID WRITE FLOOR</sub></td>
    <td align="center" width="25%"><strong><code>2700–6500 K</code></strong><br><sub>FRONT TEMPERATURE</sub></td>
    <td align="center" width="25%"><strong><code>$0 / mo</code></strong><br><sub>SUBSCRIPTION COST</sub></td>
  </tr>
</table>

---

## What this is

- A Node HTTP bridge around the open-source [`litra-rs`](https://github.com/timrogers/litra-rs) Rust CLI, plus a set of Home Assistant automations.
- The Litra Beam LX follows an existing Philips Hue room. Because the Hue↔Alexa skill already exists, voice control works with no new Alexa skill to build.
- Both Litra panels move together: front white on/off + brightness + circadian color temperature; rear 7-zone rainbow paints on power-up and blanks on power-down.
- Optional webcam integration via Objective-See's Oversight: the front panel turns on during any FaceTime / Zoom / Photo Booth call.
- MIT licensed. macOS host documented in detail; Linux and Windows ports are a natural follow-on and welcome contributions.

## What this is NOT

- **Not a new Alexa skill.** Requires no Amazon Developer account, no AWS Lambda, no skill submission.
- **Not a Logitech G HUB replacement.** Bypasses G HUB entirely; G HUB can be uninstalled.
- **Not a Bluetooth tool.** The Litra must be on USB. The Bluetooth / Logi Tune path has no API and is a dead end for automation.
- **Not a SignalRGB / OpenRGB plugin.** Those don't support Litra devices.

## Architecture

Seven hops between your voice and the light. Every hop is something you already own.

```
User  →  Echo  →  Amazon cloud  →  Hue cloud  →  Hue bridge  →  Home Assistant  →  litra-bridge  →  Litra Beam LX
voice     mic      Smart Home        skill       Zigbee LAN     automation on        Node HTTP        USB HID,
                      API                          hub          state change         on :8765         front + rear
```

Detailed flow, including the "piggyback" move that saves you the cost of a new Alexa skill:

```
┌──────┐     ┌──────┐     ┌──────────────┐     ┌───────────┐     ┌────────────┐
│ User │  →  │ Echo │  →  │ Amazon cloud │  →  │ Hue cloud │  →  │ Hue bridge │
└──────┘     └──────┘     └──────────────┘     └───────────┘     └─────┬──────┘
  voice      capture       Smart Home API      Hue↔Alexa skill    Zigbee hub on LAN
                                                                        │
                                         state change on light.lounge   │
                                         polled/pushed by HA            │
                                                                        ▼
┌──────────────┐      ┌──────────────┐      ┌───────────────────────────────┐
│ Litra Beam LX│  ←   │ litra-bridge │  ←   │         Home Assistant        │
└──────────────┘      └──────────────┘      └───────────────────────────────┘
 USB HID,              Node HTTP on           automation listens to Hue room,
 front + rear          host:8765, shells      calls rest_command.litra_on/off
                       out to `litra` (Rust)
```

## What you get

- **"Alexa, turn on &lt;Hue room&gt;"** → Hue bulbs on, Litra front white on, Litra rear panel paints a 7-zone rainbow.
- **"Alexa, turn off &lt;Hue room&gt;"** → everything off, rear panel blanked.
- **Hue brightness slider** → both Litra sides follow. Debounced 0.6 s so you don't flood the HID channel while dragging.
- **Circadian white temperature** → front panel warmth auto-tracks time of day (2700 K at night, 6500 K at midday). Reapplies every 15 min.
- **Webcam-triggered key light** (optional) → front white turns on whenever FaceTime / Zoom / Photo Booth / any app activates the camera, via Objective-See's Oversight.

## What you need

- A Logitech Litra Beam LX, connected over USB to the host running Home Assistant (or to any host on the same LAN with the bridge running on it).
- A macOS, Linux, or Windows machine that stays on (this repo covers macOS in detail; see **Porting** below for other OSes).
- [`litra-rs`](https://github.com/timrogers/litra-rs) — the Rust CLI that speaks HID to the Beam LX including the rear panel. Installed via `brew install litra`.
- Node.js 18+ (for the bridge).
- Home Assistant. Easiest on macOS: OrbStack + the official HA Docker image.
- A Philips Hue bridge plus at least one Hue room already paired with Alexa.

## Repo layout

### `bridge/server.js` — HTTP wrapper around `litra-rs`

Small Node HTTP server with per-request token auth. Endpoints:

| Method | Path                          | Effect                                          |
| ------ | ----------------------------- | ----------------------------------------------- |
| GET    | `/healthz`                    | No auth, returns `ok`. Use for container probes.|
| GET    | `/status`                     | Dumps `litra devices` table.                    |
| POST   | `/on`                         | Front on + rainbow paint + back on.             |
| POST   | `/off`                        | All zones → black + back off + front off.       |
| POST   | `/toggle`                     | Front toggle only (doesn't touch rear).         |
| POST   | `/brightness?v=1..100`        | Front brightness, percent.                      |
| POST   | `/temperature?v=2700..6500`   | Front color temperature, kelvin.                |
| POST   | `/back-on`                    | Back panel on.                                  |
| POST   | `/back-off`                   | Back panel off (often ineffective — see docs).  |
| POST   | `/back-toggle`                | Back panel toggle.                              |
| POST   | `/back-brightness?v=1..100`   | Back brightness, percent.                       |
| POST   | `/back-color?color=red`       | Set back color (named or `#RRGGBB`).            |
| POST   | `/rainbow`                    | Repaint the 7-zone rainbow default.             |

Two non-obvious things it does:

1. **Paints all 7 zones to `#000000` on `/off`**, because the Beam LX firmware's `back-off` HID command is unreliable.
2. **Inserts a 300 ms delay between zone writes.** Without this, later zones get dropped — you see a "half rainbow" on toggle. Discovered the hard way.

### `homeassistant/*.snippet.yaml`

Drop-in fragments for `configuration.yaml`, `automations.yaml`, and `scripts.yaml`. Together they implement:

- `rest_command.litra_*` entries pointing at the bridge.
- Two automations that mirror a chosen Hue room's on/off state to the Litra.
- A brightness-sync automation with `mode: restart` + 0.6 s debounce.
- A circadian temperature automation keyed off `now().hour`.

### `bridge/com.example.litra-bridge.plist`

macOS LaunchAgent template. Handles auto-start at login and auto-restart on crash. Runs as your user because USB access is happiest in the login session.

## Setup (macOS)

### 1. Install CLIs

```bash
brew install libusb node litra
npm install -g litra           # optional — provides litra-oversight shim for webcam
```

Verify:

```bash
litra devices
```

You should see a `Litra Beam LX` row. If not, see [`docs/troubleshooting.md`](docs/troubleshooting.md).

### 2. Install the bridge

```bash
mkdir -p ~/litra-bridge
cp bridge/server.js ~/litra-bridge/
openssl rand -hex 16 > ~/litra-bridge/.token
chmod 600 ~/litra-bridge/.token
```

Copy the LaunchAgent plist:

```bash
sed "s/YOUR_USERNAME/$USER/g" bridge/com.example.litra-bridge.plist \
  > ~/Library/LaunchAgents/com.$USER.litra-bridge.plist
launchctl load -w ~/Library/LaunchAgents/com.$USER.litra-bridge.plist
```

Verify:

```bash
curl http://127.0.0.1:8765/healthz           # -> ok
TOKEN=$(cat ~/litra-bridge/.token)
curl -X POST -H "X-Auth: $TOKEN" http://127.0.0.1:8765/on
```

### 3. Install Home Assistant

Start OrbStack (or Docker Desktop), then:

```bash
mkdir -p ~/homeassistant
docker run -d \
  --name homeassistant \
  --restart unless-stopped \
  -v ~/homeassistant:/config \
  -v /etc/localtime:/etc/localtime:ro \
  -p 8123:8123 \
  ghcr.io/home-assistant/home-assistant:stable
```

Open <http://localhost:8123>, create an admin account, finish onboarding.

### 4. Wire HA to the bridge

Copy snippets into your HA config files (append — don't overwrite):

```bash
cat homeassistant/configuration.snippet.yaml >> ~/homeassistant/configuration.yaml
cat homeassistant/automations.snippet.yaml   >> ~/homeassistant/automations.yaml
cat homeassistant/scripts.snippet.yaml       >> ~/homeassistant/scripts.yaml
cp  homeassistant/secrets.example.yaml       ~/homeassistant/secrets.yaml
# then edit secrets.yaml and paste in the token from ~/litra-bridge/.token
```

In `automations.snippet.yaml`, change `light.lounge` to the entity id of the Hue room you want the Litra to follow.

Restart HA:

```bash
docker restart homeassistant
```

### 5. Add the Hue integration

In HA: **Settings → Devices & Services → Add Integration → Philips Hue**. If mDNS discovery fails (common on Docker / Mac), enter the bridge IP manually. Find it with:

```bash
curl -s https://discovery.meethue.com/
```

Press the button on top of the Hue bridge when prompted.

### 6. Test

- From HA: Developer tools → Actions → `script.desk_light_on` / `desk_light_off`.
- From the Hue app: toggle the chosen room. Litra should follow.
- From Alexa: "Alexa, turn on &lt;room&gt;". Litra should follow Hue.

## Webcam integration (optional)

Install [Oversight](https://objective-see.org/products/oversight.html) from Objective-See (free). In its preferences → **Execute**:

- Path: `/opt/homebrew/bin/litra-oversight`
- Pass arguments: **on**

Now the front key light turns on when any app activates the webcam and off when the camera is released. Only the front; the rear panel is untouched.

## Porting to other hosts

### Raspberry Pi (Litra plugged into Pi)

- Install `libusb-1.0`, Node.js, and `litra-rs` (via `cargo install` or a prebuilt Rust binary).
- Add a udev rule so non-root users can access the HID device:
  ```
  SUBSYSTEM=="usb", ATTRS{idVendor}=="046d", MODE="0666"
  ```
- Run the bridge as a systemd unit instead of a LaunchAgent.
- In HA's `configuration.yaml`, point `rest_command.*` at `http://<pi-lan-ip>:8765/...` instead of `host.docker.internal`.

### HA and Litra on separate machines

The bridge listens on `0.0.0.0` by default. Give the host a DHCP reservation, open port 8765 on its firewall to the LAN only, and point HA at its LAN IP. The token header is the only auth — treat the LAN accordingly.

## Known limitations

- **Mac (or whichever host runs the bridge) must stay awake.** If the host sleeps, USB suspends and the Litra goes unreachable.
- **Firmware `back-off` is unreliable.** Worked around by painting zones black. This is a hardware / firmware fact, not fixable in software.
- **HID timing is fragile.** 300 ms between zone writes is the minimum that reliably paints the full 7-zone rainbow. Lower it at your own risk.
- **`litra devices` misreports back status.** Trust the physical light.
- **No scene-aware coloring yet.** The rainbow is a static default. If you want "Concentrate" → solid cool white back, "Relax" → amber back, etc., add scene-triggered automations that call `/back-color` or extend the bridge with more presets.

See [`docs/troubleshooting.md`](docs/troubleshooting.md) for concrete symptoms and fixes.

## License

MIT. See [`LICENSE`](LICENSE).

## Credits

- [`timrogers/litra-rs`](https://github.com/timrogers/litra-rs) — the Rust CLI that does the real USB HID work, including rear panel control.
- [`timrogers/litra`](https://github.com/timrogers/litra) — the Node CLI and the `litra-oversight` shim used for webcam integration.
- [Objective-See Oversight](https://objective-see.org/products/oversight.html) — camera activation hook.

---

<p align="center">
  <img src="https://img.shields.io/badge/-e04a3a?style=flat-square" height="12" alt="">
  <img src="https://img.shields.io/badge/-f08a2a?style=flat-square" height="12" alt="">
  <img src="https://img.shields.io/badge/-f0c93a?style=flat-square" height="12" alt="">
  <img src="https://img.shields.io/badge/-3aa84a?style=flat-square" height="12" alt="">
  <img src="https://img.shields.io/badge/-2ea3bf?style=flat-square" height="12" alt="">
  <img src="https://img.shields.io/badge/-2a5ccf?style=flat-square" height="12" alt="">
  <img src="https://img.shields.io/badge/-7a3ab0?style=flat-square" height="12" alt="">
  <br>
  <sub>© 2026 Lana Madison · MIT</sub>
</p>
