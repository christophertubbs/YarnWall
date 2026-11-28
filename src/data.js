import {compileStyles, isObject} from './styles.js';
import {indexGraph, readPaths} from './graph-view.js';

const graphFields = {
  id: 'string', label: 'string', type: 'string', directed: 'boolean', metadata: 'object',
  nodes: 'object', edges: 'array', hyperedges: 'array'
};
const nodeFields = {label: 'string', metadata: 'object'};
const relationshipFields = {id: 'string', label: 'string', relation: 'string', metadata: 'object'};

/**
 * Reports a fatal structural or reference error.
 * @param {string} location - Field or element location in the document.
 * @param {string} message - Reason the input cannot be loaded.
 * @throws {Error} Input validation failure.
 */
function invalid(location, message) {
  throw new Error(`${location}: ${message}`);
}

/**
 * Checks the closed object shapes and property types in the supplied JGF schema.
 * @param {object} data - The parsed record.
 * @param {Object<string, string>} fields - Allowed fields and expected types.
 * @param {string} location - Field or element location in the document.
 * @param {string[]} [required] - Fields that must be present.
 */
function validateFields(data, fields, location, required = []) {
  if (!isObject(data)) invalid(location, 'expected an object');
  for (const field of required) {
    if (!Object.hasOwn(data, field)) invalid(`${location}.${field}`, 'required field is missing');
  }
  for (const [field, value] of Object.entries(data)) {
    const type = Object.hasOwn(fields, field) && fields[field];
    const key = `${location}.${field}`;
    if (!type) invalid(key, 'unknown field');
    const valid = type === 'array' ? Array.isArray(value)
      : type === 'object' ? isObject(value) : typeof value === type;
    if (!valid) invalid(key, `expected ${type}`);
  }
}

/**
 * Returns the optional, explicit YarnWall link view settings.
 * @param {object|undefined} metadata - Optional JGF relationship metadata.
 * @param {string} location - Location of the view settings.
 * @param {(location: string, message: string) => void} warn - Diagnostic sink.
 * @returns {object} Validated nonstructural settings.
 */
function readLinkSettings(metadata, location, warn) {
  const settings = metadata?.yarnwall;
  if (settings === undefined) return {};
  if (!isObject(settings)) {
    warn(location, 'expected a link settings object');
    return {};
  }
  const {includeWithTarget, strength, distance} = settings;
  for (const [name, value] of Object.entries({strength, distance})) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
      warn(`${location}.${name}`, 'expected a nonnegative finite number');
    }
  }
  if (includeWithTarget !== undefined && typeof includeWithTarget !== 'boolean') {
    warn(`${location}.includeWithTarget`, 'expected a boolean');
  }
  return {
    strength: Number.isFinite(strength) && strength >= 0 ? strength : undefined,
    distance: Number.isFinite(distance) && distance >= 0 ? distance : undefined,
    includeWithTarget: includeWithTarget === true
  };
}

/**
 * Checks that a relationship endpoint identifies a declared node.
 * @param {Map<string, object>} nodes - Nodes indexed by their exact IDs.
 * @param {string} id - Endpoint identifier from the relationship.
 * @param {string} location - Endpoint location in the document.
 */
function validateEndpoint(nodes, id, location) {
  if (typeof id !== 'string') invalid(location, 'expected string node ID');
  if (!nodes.has(id)) invalid(location, `unknown node ${JSON.stringify(id)}`);
}

/**
 * Parses one graph and creates graph-local renderer records and indexes.
 * @param {object} graph - Serialized JGF graph.
 * @param {string} location - Graph location in the document.
 * @param {(location: string, message: string) => void} warn - Diagnostic sink.
 * @returns {object} Indexed view and retained source graph.
 */
function readGraph(graph, location, warn) {
  validateFields(graph, graphFields, location);
  const ordinary = graph.edges !== undefined;
  if (ordinary === (graph.hyperedges !== undefined)) {
    invalid(location, 'expected exactly one of edges or hyperedges under the schema’s oneOf');
  }
  const directed = graph.directed ?? true;
  if (!ordinary && !directed && graph.hyperedges.length === 0) {
    invalid(`${location}.hyperedges`, 'an empty undirected hyperedge array matches two schema branches');
  }
  // The schema's directed-form branch allows either graph flag. With false, the
  // presence of a nodes array distinguishes the undirected-form branch.
  const directedHyperedges = directed || !Object.hasOwn(graph.hyperedges?.[0] ?? {}, 'nodes');
  const styles = compileStyles(graph.metadata?.styling, `${location}.metadata.styling`, warn);
  const nodes = new Map();
  for (const [id, data] of Object.entries(graph.nodes ?? {})) {
    const key = `${location}.nodes[${JSON.stringify(id)}]`;
    validateFields(data, nodeFields, key);
    const {style, attributes, refs} = styles.resolve('node', data.metadata, `${key}.metadata`);
    nodes.set(id, {
      ...data, id, name: data.label ?? id, type: refs.find(name => name !== '*') ?? 'default',
      style, iconStyle: {...style, r: attributes.r ?? 4}
    });
  }
  const relationships = new Map();
  const links = [];
  const hubs = [];
  const items = ordinary ? graph.edges : graph.hyperedges;
  for (const [index, relationship] of items.entries()) {
    const key = `${location}.${ordinary ? 'edges' : 'hyperedges'}[${index}]`;
    if (ordinary) {
      validateFields(relationship, {...relationshipFields, source: 'string', target: 'string', directed: 'boolean'},
        key, ['source', 'target']);
      validateEndpoint(nodes, relationship.source, `${key}.source`);
      validateEndpoint(nodes, relationship.target, `${key}.target`);
    } else {
      const endpoints = directedHyperedges ? {source: 'array', target: 'array'} : {nodes: 'array'};
      validateFields(relationship, {...relationshipFields, ...endpoints}, key, Object.keys(endpoints));
      for (const name of Object.keys(endpoints)) {
        relationship[name].forEach((id, i) => validateEndpoint(nodes, id, `${key}.${name}[${i}]`));
      }
    }
    const {id, label, relation, metadata} = relationship;
    if (id !== undefined && relationships.has(id)) invalid(`${key}.id`, `duplicate relationship ID ${JSON.stringify(id)}`);
    const {style, refs} = styles.resolve('edge', metadata, `${key}.metadata`);
    const settings = readLinkSettings(metadata, `${key}.metadata.yarnwall`, warn);
    const record = {
      id, label, relation, metadata, settings, style,
      type: refs.find(name => name !== '*') ?? 'default',
      directed: ordinary ? relationship.directed ?? directed : directedHyperedges
    };
    const segments = [];
    if (ordinary) {
      segments.push({...record, source: relationship.source, target: relationship.target});
    } else {
      // An incidence vertex preserves group membership without inventing pairwise edges.
      let hub = `@hyperedge:${index}`;
      while (nodes.has(hub)) hub = `@${hub}`;
      hubs.push({id: hub, name: label ?? id ?? relation ?? `Hyperedge ${index + 1}`,
        metadata, relationship, synthetic: true, style: {...styles.resolve('node').style, r: 3}});
      if (directedHyperedges) {
        for (const source of relationship.source) segments.push({...record, source, target: hub});
        for (const target of relationship.target) segments.push({...record, source: hub, target});
      } else {
        for (const node of relationship.nodes) segments.push({...record, source: node, target: hub});
      }
    }
    const indexedSegments = segments.map((segment, offset) => ({
      ...segment, key: links.length + offset, relationship: ordinary ? undefined : relationship
    }));
    if (id !== undefined) relationships.set(id, {relationship, segments: indexedSegments});
    for (const segment of indexedSegments) links.push(segment);
  }
  const indexed = indexGraph([...nodes.values(), ...hubs], links);
  const paths = readPaths(graph.metadata?.paths, nodes, relationships, indexed.outgoing, styles,
    `${location}.metadata.paths`, ordinary);
  return {...indexed, graph, paths};
}

/**
 * Validates a JGF v2.1 document and indexes each graph independently.
 * @param {object} document - Parsed JSON input.
 * @param {string} [origin='Input'] - File name or other diagnostic context.
 * @returns {{document: object, graphs: object[], warnings: string[]}} Source and renderable graphs.
 */
export function readDocument(document, origin = 'Input') {
  validateFields(document, {graph: 'object', graphs: 'array'}, origin);
  if (Object.hasOwn(document, 'graph') && Object.hasOwn(document, 'graphs')) {
    invalid(origin, 'provide either graph or graphs');
  }
  const warnings = [];
  /**
   * Records a recoverable visual diagnostic while retaining source data.
   * @param {string} location - Field or element location in the document.
   * @param {string} message - Reason the visual setting was ignored.
   */
  function warn(location, message) {
    warnings.push(`${location}: ${message}`);
  }
  const graphs = Object.hasOwn(document, 'graph')
    ? [readGraph(document.graph, `${origin}.graph`, warn)]
    : (document.graphs ?? []).map((graph, i) => readGraph(graph, `${origin}.graphs[${i}]`, warn));
  return {document, graphs, warnings};
}

/**
 * Parses JSON text and then validates its JGF document.
 * @param {string} text - Original JSON text.
 * @param {string} origin - Diagnostic context.
 * @returns {ReturnType<typeof readDocument>} Validated source and views.
 */
export function parseDocument(text, origin) {
  let input;
  try {
    input = JSON.parse(text);
  } catch (error) {
    throw new Error(`${origin}: malformed JSON (${error.message})`);
  }
  return readDocument(input, origin);
}
