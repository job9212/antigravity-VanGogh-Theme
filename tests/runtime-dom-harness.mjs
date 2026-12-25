import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import * as routes from '../src/runtime/logic/routes.mjs';
import * as panels from '../src/runtime/logic/panels.mjs';
import * as layout from '../src/runtime/logic/layout.mjs';
import * as colors from '../src/runtime/logic/colors.mjs';
import * as compatibility from '../src/runtime/logic/compatibility.mjs';

class MockStyle {
  constructor(owner = null) { this.owner = owner; this.values = new Map(); this.priorities = new Map(); }
  syncAttribute() {
    if (!this.owner) return;
    if (this.values.size === 0) this.owner.removeAttribute('style');
    else this.owner.setAttribute('style', this.cssText);
  }
  setProperty(name, value, priority = '') {
    this.values.set(name, String(value));
    if (priority) this.priorities.set(name, priority);
    else this.priorities.delete(name);
    this.syncAttribute();
  }
  getPropertyValue(name) { return this.values.get(name) || ''; }
  getPropertyPriority(name) { return this.priorities.get(name) || ''; }
  removeProperty(name) { const old = this.getPropertyValue(name); this.values.delete(name); this.priorities.delete(name); this.syncAttribute(); return old; }
  get length() { return this.values.size; }
  get cssText() { return [...this.values].map(([key, value]) => `${key}: ${value};`).join(' '); }
  set cssText(value) { this.values.clear(); this.priorities.clear(); this.syncAttribute(); if (value) throw new Error('Mock cssText parsing is intentionally unsupported'); }
  get fontFamily() { return this.getPropertyValue('font-family'); }
  set fontFamily(value) { this.setProperty('font-family', value); }
}

function matchSimple(element, selector) {
  const trimmed = selector.trim();
  if (!trimmed) return false;
  if (trimmed === '*') return true;
  if (trimmed.startsWith('#')) return element.id === trimmed.slice(1);
  if (trimmed.startsWith('.')) return element.classList.contains(trimmed.slice(1));
  const attribute = /^\[([^\]=*]+)(?:([*]?=)["']?([^\]"']*)["']?)?\]$/.exec(trimmed);
  if (attribute) {
    const [, name, operator, value] = attribute;
    if (!element.hasAttribute(name)) return false;
    if (!operator) return true;
    const actual = element.getAttribute(name);
    return operator === '*=' ? actual.includes(value) : actual === value;
  }
  return element.tagName.toLowerCase() === trimmed.toLowerCase();
}

export class MockElement {
  constructor(tagName, ownerDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.children = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.style = new MockStyle(this);
    this.textContent = '';
    this.disabled = undefined;
    this.value = '';
    this.checked = false;
    this.listeners = new Map();
    this.classList = {
      contains: (name) => (this.getAttribute('class') || '').split(/\s+/u).includes(name),
    };
  }
  get isConnected() {
    let root = this;
    while (root.parentNode) root = root.parentNode;
    return root === this.ownerDocument.documentElement;
  }
  get id() { return this.getAttribute('id') || ''; }
  set id(value) { this.setAttribute('id', value); }
  get className() { return this.getAttribute('class') || ''; }
  set className(value) { this.setAttribute('class', value); }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index >= 0) this.children.splice(index, 1);
    child.parentNode = null;
    return child;
  }
  remove() { this.parentNode?.removeChild(this); }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  addEventListener(type, callback) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(callback);
  }
  removeEventListener(type, callback) { this.listeners.get(type)?.delete(callback); }
  dispatchEvent(event) {
    for (const callback of this.listeners.get(event.type) || []) callback.call(this, event);
  }
  click() { this.dispatchEvent({ type: 'click', target: this }); }
  matches(selector) { return selector.split(',').some((part) => matchSimple(this, part)); }
  querySelectorAll(selector) {
    const result = [];
    const visit = (node) => {
      for (const child of node.children) {
        if (child.matches(selector)) result.push(child);
        visit(child);
      }
    };
    visit(this);
    return result;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  getBoundingClientRect() { return this.rect || { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 }; }
}

class MockObserver {
  constructor(callback, registry) {
    this.callback = callback;
    this.registry = registry;
    this.active = false;
    this.registry.add(this);
  }
  observe(target, options = {}) { this.target = target; this.options = options; this.active = true; }
  disconnect() { this.active = false; this.registry.delete(this); }
  trigger(entries = []) { if (this.active) this.callback(entries, this); }
}

export class MockWindow {
  constructor(document) {
    this.document = document;
    this.top = this;
    this.innerWidth = 1440;
    this.innerHeight = 900;
    this.location = { pathname: '/', search: '', hash: '' };
    this.platform = 'Win32';
    this.listeners = new Map();
    this.timers = new Map();
    this.frames = new Map();
    this.nextTimer = 1;
    this.mutationObservers = new Set();
    this.resizeObservers = new Set();
    this.localStorage = {
      values: new Map(),
      getItem: (key) => this.localStorage.values.has(key) ? this.localStorage.values.get(key) : null,
      setItem: (key, value) => this.localStorage.values.set(key, String(value)),
      removeItem: (key) => this.localStorage.values.delete(key),
    };
    this.history = {
      pushState: (...args) => { if (args[2]) this.location.pathname = String(args[2]).split(/[?#]/u)[0]; },
      replaceState: (...args) => { if (args[2]) this.location.pathname = String(args[2]).split(/[?#]/u)[0]; },
    };
    this.MutationObserver = class extends MockObserver {
      constructor(callback) { super(callback, document.defaultView.mutationObservers); }
    };
    this.ResizeObserver = class extends MockObserver {
      constructor(callback) { super(callback, document.defaultView.resizeObservers); }
    };
  }
  setTimeout(callback) { const id = this.nextTimer++; this.timers.set(id, callback); return id; }
  clearTimeout(id) { this.timers.delete(id); }
  requestAnimationFrame(callback) { const id = this.nextTimer++; this.frames.set(id, callback); return id; }
  cancelAnimationFrame(id) { this.frames.delete(id); }
  matchMedia(query) {
    return { matches: false, media: query, addEventListener() {}, removeEventListener() {} };
  }
  getComputedStyle(element) {
    return {
      display: element.computedStyle?.display || element.style.getPropertyValue('display') || 'block',
      visibility: element.computedStyle?.visibility || element.style.getPropertyValue('visibility') || 'visible',
    };
  }
  addEventListener(type, callback) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(callback);
  }
  removeEventListener(type, callback) { this.listeners.get(type)?.delete(callback); }
  dispatchEvent(event) { for (const callback of this.listeners.get(event.type) || []) callback(event); }
}

export function createMockDom() {
  const document = {
    listeners: new Map(),
    visibilityState: 'visible',
    createElement(tag) { return new MockElement(tag, document); },
    addEventListener(type, callback) {
      if (!document.listeners.has(type)) document.listeners.set(type, new Set());
      document.listeners.get(type).add(callback);
    },
    removeEventListener(type, callback) { document.listeners.get(type)?.delete(callback); },
    dispatchEvent(event) { for (const callback of document.listeners.get(event.type) || []) callback(event); },
  };
  document.documentElement = new MockElement('html', document);
  document.head = new MockElement('head', document);
  document.body = new MockElement('body', document);
  document.documentElement.appendChild(document.head);
  document.documentElement.appendChild(document.body);
  document.querySelector = (selector) => document.documentElement.matches(selector) ? document.documentElement : document.documentElement.querySelector(selector);
  document.querySelectorAll = (selector) => [
    ...(document.documentElement.matches(selector) ? [document.documentElement] : []),
    ...document.documentElement.querySelectorAll(selector),
  ];
  const window = new MockWindow(document);
  document.defaultView = window;
  const anchor = document.createElement('main');
  anchor.setAttribute('data-main-content-body', '');
  document.body.appendChild(anchor);
  return { document, window, anchor };
}

export function snapshotDom(document) {
  const visit = (element) => ({
    tag: element.tagName,
    attributes: [...element.attributes.entries()].sort(),
    style: [...element.style.values.entries()].sort(),
    priorities: [...element.style.priorities.entries()].sort(),
    text: element.textContent,
    children: element.children.map(visit),
  });
  return visit(document.documentElement);
}

export function makeThemes() {
  const make = (id, color) => ({
    theme: { id, name: id, appearance: 'light', titleBar: { skyHex: '#E8E1D3', denseHex: '#315C50', symbolColor: '#26332F', denseSymbolColor: '#FFFFFF' } },
    palette: { seeds: { background: '#F5F1E8', foreground: '#26332F', primary: color }, runtimeTokens: { composerBorder: '#A3B5BA', composerFocusBorder: '#3D6470', sendBtnBg: '#3D6470' } },
    artwork: {
      canvas: Object.fromEntries(['home', 'topLeft', 'topRight', 'topRightWide', 'bottomLeft', 'bottomRight', 'bottomRightWide'].map((slot) => [slot, { src: `data:image/svg+xml;base64,${Buffer.from(`${id}-${slot}`).toString('base64')}`, width: 100, height: 100 }])),
      denseFadePx: 68,
      transitionMs: 220,
    },
  });
  return { 'theme-one': make('theme-one', '#315C50'), 'theme-two': make('theme-two', '#3D6470') };
}

export function loadRuntimeModule(themes = makeThemes()) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const modules = Object.create(null);
  const context = { themes, modules, logic: { ...routes, ...panels, ...layout, ...colors, ...compatibility } };
  for (const name of ['backdrop', 'typography', 'surfaces', 'settings-ui', 'index']) {
    const source = fs.readFileSync(path.join(root, 'src', 'runtime', `${name}.js`), 'utf8');
    modules[name] = vm.runInThisContext(`(${source}\n)`, { filename: `src/runtime/${name}.js` })(context);
  }
  return modules.index;
}

export function loadRuntime(themes = makeThemes()) {
  return loadRuntimeModule(themes).createRuntime;
}

export function defaultConfig(overrides = {}) {
  return {
    enabled: true,
    activeTheme: 'theme-one',
    features: {
      fullCanvas: true,
      editorialTypography: true,
      singleLayerComposer: true,
      titleBarSync: false,
      reducedMotion: 'auto',
    },
    ...overrides,
  };
}
