# Troubleshooting

Real problems I hit while building this, and what fixed them.

## Litra not detected by the CLI at all

Symptom: `litra devices` prints nothing, or "No devices found".

Checks, in order:

1. **Is the Litra's USB cable actually plugged into the computer?** The cable
   that ships with the Beam LX terminates in USB-A. If that end is plugged
   into a USB **wall charger**, the light gets power but no data — macOS
   does not see it at all. Move the cable to a USB port on the host running
   Home Assistant.

2. **Is the USB port actually providing data?** Monitor USB hubs sometimes
   have downstream ports that are charge-only, or the monitor's upstream
   cable to the Mac isn't connected. Easiest diagnostic: plug directly into
   the host and skip the monitor.

3. **Does `ioreg` see it?** On macOS:
   ```
   ioreg -p IOUSB -l | grep -i "Litra"
   ```
   If that returns nothing, it's a cable/port/power issue, not software.

4. **Is Logitech G HUB running?** Quit it. G HUB occasionally claims the
   HID handle and confuses other tools. G HUB is not required by this
   project.

## "Device not found" from inside the bridge

Usually means the Litra was unplugged or power-cycled after the bridge
started. The bridge itself doesn't need restarting — it retries the CLI
on every request. Replug the USB, wait ~1 second for macOS to re-enumerate,
and the next request will succeed.

## Back panel won't turn off with `back-off`

Known firmware quirk on the Beam LX: the HID `back-off` command reports
success but does not always power-cycle the rear panel. The bridge works
around this by painting all 7 zones to `#000000` before calling `back-off`,
which visually blanks the panel regardless.

If you extend the bridge, preserve the paint-black fallback.

## Rear panel only half-lights when painting rainbow

HID contention. The Beam LX drops writes when commands fire less than
~200 ms apart. The bridge uses a 300 ms delay between zone writes. If you
lower that value, expect to see partial rainbows — the later zones get
silently dropped.

Symptom on the real hardware: "Alexa turn off Lounge" leaves half the
rear panel lit. The first 3–4 zone writes landed; zones 5–7 didn't. Fix
is always "add more delay".

## Status column lies about the back panel

`litra devices` prints a "Back Status" column that says `Off 🌑` even when
the panel is visibly lit. Don't trust it. Trust your eyes. The status
query returns a cached value that doesn't reflect writes from the same
session.

## Everything just stops working overnight

Likely causes, in order of probability:

1. **The Mac slept.** USB is suspended, bridge can't talk to the light,
   Home Assistant's REST calls fail. Fix: System Settings → Lock Screen →
   enable "Prevent automatic sleeping when the display is off" (or equivalent
   for your macOS version).

2. **OrbStack isn't set to start at login.** After a reboot, Home Assistant
   is down until you manually open OrbStack. Fix: OrbStack → Settings →
   General → "Start at login".

3. **The LaunchAgent died and wasn't restarted.** The plist in this repo
   sets `KeepAlive = true` so launchd respawns it. If you edited the plist
   and removed that, it won't.

4. **The USB-A cable got moved to a charger** (again). Yes, this is worth
   checking twice.

## Home Assistant can't reach the bridge

Symptom: HA logs show:
```
ERROR rest_command: Cannot connect to host host.docker.internal:8765
```

Checks:

- **OrbStack is running.** `docker ps` should list the homeassistant container.
- **The bridge is up.** From the host: `curl http://127.0.0.1:8765/healthz` →
  `ok`. From inside the HA container:
  `docker exec homeassistant curl http://host.docker.internal:8765/healthz`.
- **If HA is on a Raspberry Pi** rather than the same Mac, `host.docker.internal`
  does not resolve — replace that in `configuration.yaml` with the LAN IP of
  the Mac (and set a DHCP reservation so it doesn't drift).

## Alexa command works but Litra doesn't follow

Trace the chain in this order — each step has a different fix:

1. **Did the Hue bulbs respond?** If no, Alexa → Hue is broken. Not this
   project's problem; check the Hue app's Alexa integration.
2. **Did `light.lounge` change state in Home Assistant?** Watch
   `docker logs homeassistant --follow` while you issue the voice command.
   If no state change, Hue → HA polling isn't working; reload the Hue
   integration in HA.
3. **Did the automation fire?** The logs will show it did or didn't.
4. **Did the `rest_command` succeed?** If you see a connection error here,
   it's the bridge path. See the section above.
5. **Did the bridge log the request?** Tail `~/litra-bridge/stdout.log`.
   If you see the request but no physical change, it's a CLI/device issue —
   run the underlying `litra` command by hand to reproduce.

## Webcam integration (Oversight) doesn't fire

- Check `/opt/homebrew/bin/litra-oversight` exists (`npm install -g litra`).
- In Oversight → Preferences → Execute, "Pass arguments" must be enabled.
  Without that, Oversight runs the script but doesn't tell it whether the
  camera went on or off.
- Oversight requires Full Disk Access and/or the system extension. After
  granting, fully quit and relaunch Oversight.
