# 📐 [Leveler App](https://leveler.purified.app/)

https://leveler.purified.app/

This is a digital bubble level app designed to help you check the level of surfaces with your device.

## ✨ Features

*   **Accurate Readings:** Real-time tilt per axis in degrees and in mm/m, smoothed and derived from the gravity vector so it also works with the device standing on an edge.
*   **Easy to Use:** A sensitive bubble scale around level, plus a clear "Level / Not level" indicator (within ±0.5°).
*   **Two-Step Calibration:** Removes your sensor's bias even if the surface you calibrate on is not level. The calibration is saved on the device.
*   **Installable App:** Add it to your home screen for a seamless, full-screen leveling experience. The screen stays on while measuring.

## 🚀 How to Use

1.  **Grant Sensor Access:** If your browser asks for motion access (iOS Safari, some Chrome versions), tap "Enable motion sensor" and allow it.
2.  **Check Level:** Place your device on the surface you want to check. The bubbles and the readings show the tilt.
3.  **Calibrate:** Put the device on a roughly flat surface and tap "Calibrate". When asked, turn the device 180° on the same spot and tap "Continue". Use "Reset calibration" to go back to the raw sensor values.

### Install as an App (Recommended for Best Experience)

For an app-like experience with fullscreen and automatic portrait orientation, you can "install" this web app directly to your device's home screen.

*   **On Android (Chrome):** Look for an "Add to Home Screen" or "Install app" prompt.
*   **On iOS (Safari):** Tap the Share button, then select "Add to Home Screen."

Once installed, launch it from your home screen icon for the best leveling experience!

---
**Note:** The accuracy of the leveler depends on your device's built-in sensors.

## 🛠️ Development

Requires Node 22.22+ or 24.15+ (see `.nvmrc`).

```bash
npm ci
npm start          # dev server on http://localhost:4200
npm test           # unit tests (Vitest)
npm run typecheck
npm run build
```

The leveling logic lives in `src/app/leveler/` as framework-free, unit-tested
modules (tilt maths, filtering and calibration, canvas renderer, sensor
service). `src/app/components/leveler/` wires them into the UI.
Motion sensors are only available over HTTPS (or `localhost`).
