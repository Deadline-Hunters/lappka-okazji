import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    const fromTs = context.parentURL?.endsWith(".ts");
    if (fromTs && specifier.startsWith(".")) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) {
        return { url: candidate.href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

function createFakeElement(tagName) {
  const props = {};
  return {
    tagName,
    className: "",
    textContent: "",
    style: {
      props,
      setProperty(name, value) {
        props[name] = value;
      },
    },
    children: [],
    appendChild(child) {
      this.children.push(child);
      return child;
    },
  };
}

function findByClass(node, className) {
  const classes = node.className.split(/\s+/).filter(Boolean);
  if (classes.includes(className)) {
    return node;
  }
  for (const child of node.children) {
    const match = findByClass(child, className);
    if (match) {
      return match;
    }
  }
  return null;
}

globalThis.document = { createElement: createFakeElement };

const { MAP_CSS, createClusterElement, createMarkerElement } =
  await import("./mapElements.ts");

function stripCssNoise(css) {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@keyframes\s+[^{]+\{(?:[^{}]|\{[^{}]*\})*\}/g, "");
}

function extractCssDeclarationsForSelector(css, selector) {
  const cleaned = stripCssNoise(css);
  const declarations = [];
  const rulePattern = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = rulePattern.exec(cleaned)) !== null) {
    const selectors = match[1].split(",").map((part) => part.trim());
    if (selectors.includes(selector)) {
      declarations.push(match[2]);
    }
  }
  return declarations;
}

test("createMarkerElement renders a single deal pin without count or fresh dot", () => {
  const el = createMarkerElement({
    id: "deal-1:own",
    latitude: 50.0617,
    longitude: 19.9373,
    emoji: "☕",
    color: "#8A6A3B",
  });

  assert.equal(el.className, "marker");
  assert.equal(findByClass(el, "pin")?.style.props["--c"], "#8A6A3B");
  assert.equal(findByClass(el, "pin__icon")?.textContent, "☕");
  assert.equal(findByClass(el, "count"), null);
  assert.equal(findByClass(el, "dot"), null);
  assert.equal(findByClass(el, "label"), null);
});

test("createMarkerElement renders group badge, fresh dot and label when provided", () => {
  const el = createMarkerElement({
    id: "deal-1:own",
    latitude: 50.0617,
    longitude: 19.9373,
    emoji: "🍔",
    color: "#E0A030",
    label: "-30%",
    fresh: true,
    count: 4,
  });

  assert.equal(el.className, "marker marker--group");
  assert.equal(findByClass(el, "count")?.textContent, "×4");
  assert.notEqual(findByClass(el, "dot"), null);
  assert.equal(findByClass(el, "label")?.textContent, "-30%");
});

test("createClusterElement picks sm, md and lg size classes based on count", () => {
  const sm = createClusterElement({
    id: "cluster:a",
    latitude: 50.06,
    longitude: 19.93,
    emoji: "",
    color: "#161B2E",
    count: 5,
    cluster: true,
  });
  const md = createClusterElement({
    id: "cluster:b",
    latitude: 50.06,
    longitude: 19.93,
    emoji: "",
    color: "#161B2E",
    count: 11,
    cluster: true,
  });
  const lg = createClusterElement({
    id: "cluster:c",
    latitude: 50.06,
    longitude: 19.93,
    emoji: "",
    color: "#161B2E",
    count: 32,
    cluster: true,
  });

  assert.equal(sm.className, "cluster cluster--sm");
  assert.equal(findByClass(sm, "cluster__body")?.textContent, "5");
  assert.equal(md.className, "cluster cluster--md");
  assert.equal(findByClass(md, "cluster__body")?.textContent, "11");
  assert.equal(lg.className, "cluster cluster--lg");
  assert.equal(findByClass(lg, "cluster__body")?.textContent, "32");
});

test("MAP_CSS never overrides position on MapLibre root marker selectors", () => {
  for (const selector of [".marker", ".cluster", ".me", ".picked-pin"]) {
    const bodies = extractCssDeclarationsForSelector(MAP_CSS, selector);
    assert.ok(bodies.length > 0, `expected CSS rule for ${selector}`);
    for (const body of bodies) {
      assert.equal(
        /\bposition\s*:/i.test(body),
        false,
        `${selector} must not set CSS position`,
      );
    }
  }
});
