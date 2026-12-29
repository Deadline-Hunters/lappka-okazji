// Stylesheet and DOM elements of the DealsMap pins (DOM component only: uses `document`).
import type { MapMarker } from "./types";

// Pins from the Figma mockup: a teardrop (a square with one sharp corner, rotated by 45°) whose tip points
// exactly at the deal. The marker box is 40x48 px - the tip ends at its bottom edge, which is the anchor.
// The scale on selection happens on .marker__body, because MapLibre positions .marker itself with a transform.
// Don't set "position" on .marker / .me - MapLibre makes markers absolute; overriding it stacks them in the
// page flow and every pin ends up shifted down by the ones before it.
// One layout for both hosts: the WebView root fills the screen on native, while RN Web gives
// the Step 2 host View `position: relative`, so the absolutely positioned map fills that view.
export const MAP_CSS = `
  html, body, #root { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }
  #root { position: relative; }
  .map { position: absolute; inset: 0; }
  .marker { width: 40px; height: 48px; cursor: pointer; }
  .marker--selected { z-index: 2; }
  .marker__body {
    position: absolute; inset: 0; transform-origin: 50% 100%; transition: transform .15s ease-out;
  }
  .marker--selected .marker__body { transform: scale(1.2); }
  .pin {
    position: absolute; top: 0; left: 0; box-sizing: border-box; width: 40px; height: 40px;
    border-radius: 50% 50% 50% 0; transform: rotate(-45deg);
    background: var(--c); border: 3px solid #fff; box-shadow: 0 2px 6px rgba(0,0,0,.3);
    display: flex; align-items: center; justify-content: center;
  }
  .marker--selected .pin { box-shadow: 0 0 0 4px rgba(210,115,58,.4), 0 3px 8px rgba(0,0,0,.35); }
  .marker--group .pin {
    box-shadow: 3px -3px 0 -1px #fff, 5px -5px 0 -1px var(--c), 0 2px 6px rgba(0,0,0,.3);
  }
  .marker--selected.marker--group .pin {
    box-shadow: 3px -3px 0 -1px #fff, 5px -5px 0 -1px var(--c), 0 0 0 4px rgba(210,115,58,.4), 0 3px 8px rgba(0,0,0,.35);
  }
  .pin__icon { transform: rotate(45deg); font-size: 18px; line-height: 1; }
  .dot {
    position: absolute; top: -2px; right: -2px; width: 12px; height: 12px; box-sizing: border-box;
    border-radius: 50%; background: #d2733a; border: 2px solid #fff;
  }
  .marker--group .dot { right: auto; left: -2px; }
  .count {
    position: absolute; top: -6px; right: -8px; min-width: 20px; height: 20px;
    padding: 0 5px; box-sizing: border-box; border-radius: 999px;
    background: #161b2e; color: #fff; border: 2px solid #fff;
    font: 700 11px/16px -apple-system, system-ui, sans-serif;
    text-align: center; white-space: nowrap;
    box-shadow: 0 1px 4px rgba(0,0,0,.3); z-index: 1;
  }
  .dot::after {
    content: ""; position: absolute; inset: -5px; border-radius: 50%;
    border: 2px solid #d2733a; animation: pulse 1.6s ease-out infinite;
  }
  .label {
    position: absolute; top: 52px; left: 50%; transform: translateX(-50%);
    padding: 2px 7px; border-radius: 999px; background: #1e1b24; color: #fff;
    font: 600 11px/1.3 -apple-system, system-ui, sans-serif; white-space: nowrap;
    box-shadow: 0 1px 3px rgba(0,0,0,.25);
  }
  .me { width: 18px; height: 18px; box-sizing: border-box; border-radius: 50%; background: #2f6fde; border: 3px solid #fff; box-shadow: 0 0 4px rgba(0,0,0,.35); }
  .me::before {
    content: ""; position: absolute; inset: -12px; border-radius: 50%;
    background: rgba(47,111,222,.25); animation: pulse 2s ease-out infinite;
  }
  .me__label {
    position: absolute; top: 24px; left: 50%; transform: translateX(-50%);
    padding: 2px 8px; border-radius: 999px; background: #fff; color: #1e1b24;
    font: 600 11px/1.3 -apple-system, system-ui, sans-serif; white-space: nowrap;
    box-shadow: 0 1px 4px rgba(0,0,0,.25);
  }
  /* Draggable pin for picking deal location */
  .picked-pin { width: 44px; height: 52px; cursor: grab; z-index: 10; }
  .picked-pin:active { cursor: grabbing; }
  .picked-pin__body {
    position: absolute; inset: 0; transform-origin: 50% 100%; transition: transform .15s ease-out;
  }
  .picked-pin:active .picked-pin__body { transform: scale(1.15); }
  .picked-pin__head {
    position: absolute; top: 0; left: 0; box-sizing: border-box; width: 44px; height: 44px;
    border-radius: 50% 50% 50% 0; transform: rotate(-45deg);
    background: #d2733a; border: 3px solid #fff; box-shadow: 0 4px 10px rgba(0,0,0,.35);
    display: flex; align-items: center; justify-content: center;
  }
  .picked-pin__icon { transform: rotate(45deg); font-size: 19px; line-height: 1; }
  /* InPost-style circular cluster markers at the center of gravity when zoomed out. */
  .cluster { cursor: pointer; z-index: 1; }
  .cluster.marker--selected { z-index: 2; }
  .cluster--sm { width: 36px; height: 36px; }
  .cluster--md { width: 42px; height: 42px; }
  .cluster--lg { width: 48px; height: 48px; }
  .cluster__body {
    width: 100%; height: 100%; box-sizing: border-box; border-radius: 50%;
    background: #161b2e; color: #e4f26b;
    display: flex; align-items: center; justify-content: center;
    font: 700 13px/1 -apple-system, system-ui, sans-serif;
    box-shadow: 0 0 0 6px rgba(22,27,46,.22), 0 2px 6px rgba(0,0,0,.3);
    transition: transform .15s ease-out;
  }
  .cluster--md .cluster__body {
    font-size: 14px;
    box-shadow: 0 0 0 7px rgba(22,27,46,.22), 0 2px 6px rgba(0,0,0,.3);
  }
  .cluster--lg .cluster__body {
    font-size: 14px;
    box-shadow: 0 0 0 8px rgba(22,27,46,.22), 0 2px 6px rgba(0,0,0,.3);
  }
  .cluster:active .cluster__body,
  .cluster.marker--selected .cluster__body { transform: scale(1.12); }
  @keyframes pulse { from { transform: scale(.6); opacity: .8; } to { transform: scale(1.6); opacity: 0; } }
`;

export function createClusterElement(marker: MapMarker) {
  const count = marker.count ?? 0;
  const sizeClass =
    count >= 20 ? "cluster--lg" : count >= 10 ? "cluster--md" : "cluster--sm";
  const root = document.createElement("div");
  root.className = `cluster ${sizeClass}`;

  const body = document.createElement("div");
  body.className = "cluster__body";
  body.textContent = String(count);
  root.appendChild(body);

  return root;
}

export function createMarkerElement(marker: MapMarker) {
  const isGroup = (marker.count ?? 1) > 1;
  const root = document.createElement("div");
  root.className = isGroup ? "marker marker--group" : "marker";

  const body = document.createElement("div");
  body.className = "marker__body";
  root.appendChild(body);

  const pin = document.createElement("div");
  pin.className = "pin";
  pin.style.setProperty("--c", marker.color);
  body.appendChild(pin);

  const icon = document.createElement("span");
  icon.className = "pin__icon";
  icon.textContent = marker.emoji;
  pin.appendChild(icon);

  if (isGroup) {
    const count = document.createElement("div");
    count.className = "count";
    count.textContent = `×${marker.count}`;
    body.appendChild(count);
  }

  // Fresh deal (added recently) - a small pulsing dot like in the mockup.
  if (marker.fresh) {
    const dot = document.createElement("div");
    dot.className = "dot";
    body.appendChild(dot);
  }

  if (marker.label) {
    const label = document.createElement("div");
    label.className = "label";
    label.textContent = marker.label;
    root.appendChild(label);
  }

  return root;
}

export function createUserElement() {
  const root = document.createElement("div");
  root.className = "me";

  const label = document.createElement("div");
  label.className = "me__label";
  label.textContent = "Ty tu jesteś";
  root.appendChild(label);

  return root;
}

export function createPickedLocationElement() {
  const root = document.createElement("div");
  root.className = "picked-pin";

  const body = document.createElement("div");
  body.className = "picked-pin__body";
  root.appendChild(body);

  const head = document.createElement("div");
  head.className = "picked-pin__head";
  body.appendChild(head);

  const icon = document.createElement("span");
  icon.className = "picked-pin__icon";
  icon.textContent = "📍";
  head.appendChild(icon);

  return root;
}
