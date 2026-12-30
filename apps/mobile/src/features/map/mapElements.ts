// DOM elements of the DealsMap pins (DOM component only: uses `document`).
import type { MapMarker } from "./types";

export { MAP_CSS } from "./mapCss";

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
