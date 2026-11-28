import {color} from 'd3';

export const applicationStyleDefaults = {
  node: {fill: '#7f7f7f', stroke: 'white', 'stroke-width': 1.5, r: 5},
  edge: {stroke: '#999', 'stroke-width': 1.5, fill: 'none', 'marker-end': true},
  path: {}
};

const paint = ['fill', 'stroke'];
const opacity = ['opacity', 'fill-opacity', 'stroke-opacity'];
const strokes = ['stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin'];
const attributesByKind = {
  node: new Set([...paint, ...opacity, ...strokes, 'r']),
  edge: new Set([...paint, ...opacity, ...strokes, 'marker-end']),
  path: new Set([...paint, ...opacity, ...strokes])
};
const numberPattern = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

/**
 * Checks whether a value is a nonnegative finite SVG number in user units.
 * @param {unknown} value - Serialized attribute value.
 * @returns {boolean} Whether the value is a usable number.
 */
function isNumber(value) {
  return (typeof value === 'number' || (typeof value === 'string' && numberPattern.test(value)))
    && Number.isFinite(Number(value)) && Number(value) >= 0;
}

/**
 * Checks supported SVG values before any value can reach the renderers.
 * @param {string} name - Attribute name.
 * @param {unknown} value - Serialized attribute value.
 * @returns {boolean} Whether the attribute can safely be applied.
 */
function isAttributeValue(name, value) {
  if (paint.includes(name)) {
    return typeof value === 'string' && (value === 'none' || color(value) !== null);
  }
  if (opacity.includes(name)) return isNumber(value) && Number(value) <= 1;
  if (name === 'marker-end') return typeof value === 'boolean' || value === 'none';
  if (name === 'stroke-linecap') return ['butt', 'round', 'square'].includes(value);
  if (name === 'stroke-linejoin') return ['miter', 'round', 'bevel'].includes(value);
  if (name === 'stroke-dasharray') {
    return value === 'none' || isNumber(value) ||
      (typeof value === 'string' && value.split(',').every(part => part.trim().split(/\s+/).every(isNumber)));
  }
  return isNumber(value);
}

/**
 * Checks for a JSON object, excluding null and arrays.
 * @param {unknown} value - Parsed JSON value.
 * @returns {value is object} Whether the value is a JSON object.
 */
export function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Retains supported attributes and reports unsafe or unsupported input.
 * @param {'node'|'edge'|'path'} kind - Element category.
 * @param {unknown} input - Serialized attribute dictionary.
 * @param {string} location - Attribute dictionary location.
 * @param {(location: string, message: string) => void} warn - Diagnostic sink.
 * @returns {object|null} Validated attributes or null for an invalid dictionary.
 */
function readAttributes(kind, input, location, warn) {
  if (!isObject(input)) {
    warn(location, 'expected an attributes object');
    return null;
  }
  const result = {};
  for (const [key, value] of Object.entries(input)) {
    if (!attributesByKind[kind].has(key) || !isAttributeValue(key, value)) {
      warn(`${location}[${JSON.stringify(key)}]`, 'unsupported attribute or value');
      continue;
    }
    result[key] = key === 'marker-end' && value === 'none' ? false : value;
  }
  return result;
}

/**
 * Compiles the graph-local registries and caches resolved definitions and combinations.
 * Invalid definitions and references are skipped with a location-specific diagnostic.
 * @param {object|undefined} registry - Serialized graph.metadata.styling.
 * @param {string} location - Registry location in the document.
 * @param {(location: string, message: string) => void} warn - Recoverable diagnostic sink.
 * @returns {{resolve: Function}} Resolver for effective element styles.
 */
export function compileStyles(registry, location, warn) {
  if (registry !== undefined && (!isObject(registry) || registry.version !== '1.0.0')) {
    warn(location, 'expected a styling registry with version "1.0.0"');
    registry = undefined;
  }
  for (const name of Object.keys(registry ?? {})) {
    if (name !== 'version' && !Object.hasOwn(attributesByKind, name)) {
      warn(`${location}[${JSON.stringify(name)}]`, 'unknown style category');
    }
  }
  const categories = new Map();
  for (const kind of Object.keys(attributesByKind)) {
    const categoryLocation = `${location}.${kind}`;
    const definitions = new Map();
    const resolved = new Map();
    const input = registry?.[kind];
    if (input !== undefined && !isObject(input)) {
      warn(categoryLocation, 'expected a map of style definitions');
    }
    for (const [name, definition] of Object.entries(isObject(input) ? input : {})) {
      const key = `${categoryLocation}[${JSON.stringify(name)}]`;
      if (!isObject(definition)) {
        warn(key, 'expected a style definition');
        continue;
      }
      for (const field of Object.keys(definition)) {
        if (field !== 'attributes' && field !== 'extends') {
          warn(`${key}[${JSON.stringify(field)}]`, 'unknown style definition field');
        }
      }
      const {extends: parent} = definition;
      const attrs = readAttributes(kind, definition.attributes, `${key}.attributes`, warn);
      if (parent !== undefined && (typeof parent !== 'string' || parent === '*')) {
        warn(`${key}.extends`, 'expected a parent style name other than "*"');
      } else if (attrs) {
        definitions.set(name, {parent, attrs, key});
      }
    }
    for (const name of definitions.keys()) {
      const chain = [];
      const visited = new Set();
      let current = name;
      // Iterative traversal handles long inheritance chains and caches failed chains.
      while (current !== undefined && !resolved.has(current) && !visited.has(current)
          && definitions.has(current)) {
        visited.add(current);
        chain.push(current);
        current = definitions.get(current).parent;
      }
      let inherited = current === undefined ? {} : resolved.get(current);
      if (inherited === undefined) {
        const last = definitions.get(chain.at(-1) ?? name);
        warn(`${last.key}.extends`, visited.has(current)
          ? `cyclic inheritance through ${JSON.stringify(current)}`
          : `missing parent ${JSON.stringify(current)}`);
        inherited = null;
      }
      for (const member of chain.reverse()) {
        inherited = inherited && {...inherited, ...definitions.get(member).attrs};
        resolved.set(member, inherited);
      }
    }
    categories.set(kind, {resolved, combinations: new Map()});
  }

  /**
   * Resolves defaults, ordered refs and inline overrides for a node, edge or path.
   * @param {'node'|'edge'|'path'} kind - Matching registry.
   * @param {object|undefined} attributes - Object holding style_refs and style.
   * @param {string} key - Element metadata location.
   * @returns {{style: object, attributes: object, refs: string[]}} Resolved style and explicit attributes.
   */
  function resolve(kind, attributes, key) {
    const {resolved, combinations} = categories.get(kind);
    const references = attributes?.style_refs;
    const refs = [];
    if (references !== undefined && !Array.isArray(references)) {
      warn(`${key}.style_refs`, 'expected an array of style names');
    }
    for (const [index, name] of (Array.isArray(references) ? references : []).entries()) {
      if (typeof name === 'string' && resolved.get(name)) {
        refs.push(name);
      } else {
        warn(`${key}.style_refs[${index}]`, `unknown or invalid ${kind} style ${JSON.stringify(name)}`);
      }
    }
    const cacheKey = JSON.stringify(refs);
    if (!combinations.has(cacheKey)) {
      const merged = {...resolved.get('*')};
      for (const name of refs) Object.assign(merged, resolved.get(name));
      combinations.set(cacheKey, {
        attributes: merged,
        style: {...applicationStyleDefaults[kind], ...merged}
      });
    }
    const base = combinations.get(cacheKey);
    if (attributes?.style === undefined) return {...base, refs};
    const inline = readAttributes(kind, attributes.style, `${key}.style`, warn);
    if (!inline) return {...base, refs};
    return {style: {...base.style, ...inline}, attributes: {...base.attributes, ...inline}, refs};
  }

  return {resolve};
}

/**
 * Applies validated attributes to an SVG selection. Marker toggles are handled by the engine.
 * @param {import('d3').Selection} selection - Target SVG element.
 * @param {object} attributes - Resolved attribute dictionary.
 */
export function applyAttributes(selection, attributes) {
  for (const [attribute, value] of Object.entries(attributes)) {
    if (attribute !== 'marker-end') selection.attr(attribute, value);
  }
}
