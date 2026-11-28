import {isObject} from './styles.js';

/**
 * Adds an item to an ordered adjacency list.
 * @param {Map} index - Indexed lists.
 * @param {string} key - List key.
 * @param {object} item - Item to append.
 */
function append(index, key, item) {
  if (!index.has(key)) index.set(key, []);
  index.get(key).push(item);
}

/**
 * Indexes visualization records without rewriting declared identifiers.
 * @param {object[]} nodes - Declared and renderer-only incidence nodes.
 * @param {object[]} links - Relationship segments with stable internal keys.
 * @returns {object} Ordered records and traversal indexes.
 */
export function indexGraph(nodes, links) {
  const nodesById = new Map(nodes.map(node => [node.id, node]));
  const outgoing = new Map();
  const incident = new Map();
  const impliedIn = new Map();
  const impliedOut = new Map();
  const legend = new Map();
  for (const node of nodes) {
    if (!node.synthetic && !legend.has(node.type)) legend.set(node.type, node.style);
  }
  for (const link of links) {
    append(outgoing, link.source, {target: link.target, link});
    append(incident, link.source, link);
    if (link.source !== link.target) {
      append(incident, link.target, link);
      if (!link.directed) append(outgoing, link.target, {target: link.source, link});
    }
    if (link.settings.includeWithTarget) {
      append(impliedIn, link.target, link);
      append(impliedOut, link.source, link);
    }
  }
  return {nodes, links, nodesById, outgoing, incident, impliedIn, impliedOut, legend};
}

/**
 * Finds the rendered segments for a traversal through the identified relationship.
 * @param {{relationship: object, segments: object[]}} record - Indexed relationship.
 * @param {string} source - Start of the path step.
 * @param {string} target - End of the path step.
 * @returns {object[]|null} Traversed segments or null for an invalid step.
 */
function pathStep(record, source, target) {
  if (record.segments.length === 1 && !record.segments[0].relationship) {
    const [link] = record.segments;
    return (link.source === source && link.target === target)
      || (!link.directed && link.source === target && link.target === source) ? [link] : null;
  }
  const edge = record.relationship;
  if (edge.nodes) {
    const first = record.segments.find(link => link.source === source);
    const second = record.segments.find(link => link.source === target);
    return first && second ? [first, second] : null;
  }
  const first = record.segments.find(link => link.source === source);
  const second = record.segments.find(link => link.target === target && link.source === first?.target);
  return first && second ? [first, second] : null;
}

/**
 * Validates graph metadata paths and precomputes their ordered relationship steps.
 * @param {object[]|undefined} input - Serialized metadata.paths.
 * @param {Map} nodes - Declared node IDs.
 * @param {Map} relationships - Explicit relationship IDs and their segments.
 * @param {Map} outgoing - Indexed relationship traversals.
 * @param {object} styles - Graph-local style resolver.
 * @param {string} location - Path array's document location.
 * @param {boolean} ordinary - Whether node-only references can identify binary edges.
 * @returns {{list: object[], byNode: Map, covered: Set, groups: Map}} Path indexes.
 */
export function readPaths(input, nodes, relationships, outgoing, styles, location, ordinary) {
  const list = [];
  const ids = new Map();
  const byNode = new Map();
  const covered = new Set();
  const groups = new Map();
  if (input !== undefined && !Array.isArray(input)) throw new Error(`${location}: expected an array of named paths`);
  for (const [index, entry] of (input ?? []).entries()) {
    const key = `${location}[${index}]`;
    if (!isObject(entry) || typeof entry.id !== 'string') {
      throw new Error(`${key}.id: expected a path object with a string ID`);
    }
    if (ids.has(entry.id)) throw new Error(`${key}.id: duplicate path ID ${JSON.stringify(entry.id)}`);
    for (const field of ['label', 'name', 'comment', 'group']) {
      if (entry[field] !== undefined && typeof entry[field] !== 'string') {
        throw new Error(`${key}.${field}: expected a string`);
      }
    }
    if (entry.unlisted !== undefined && typeof entry.unlisted !== 'boolean') {
      throw new Error(`${key}.unlisted: expected a boolean`);
    }
    if (!Array.isArray(entry.nodes) || entry.nodes.length === 0) {
      throw new Error(`${key}.nodes: expected a nonempty array of node IDs`);
    }
    for (const [i, id] of entry.nodes.entries()) {
      if (!nodes.has(id)) throw new Error(`${key}.nodes[${i}]: unknown node ${JSON.stringify(id)}`);
    }
    if (entry.edges !== undefined && (!Array.isArray(entry.edges) || entry.edges.length !== entry.nodes.length - 1)) {
      throw new Error(`${key}.edges: expected one relationship ID per consecutive node pair`);
    }
    const steps = [];
    for (const [i, source] of entry.nodes.slice(0, -1).entries()) {
      const target = entry.nodes[i + 1];
      const stepLocation = `${key}.edges[${i}]`;
      const edgeId = entry.edges?.[i];
      let step;
      if (entry.edges !== undefined) {
        const record = relationships.get(edgeId);
        if (!record) throw new Error(`${stepLocation}: unknown relationship ${JSON.stringify(edgeId)}`);
        step = pathStep(record, source, target);
        if (!step) throw new Error(`${stepLocation}: relationship does not connect the consecutive nodes in this order`);
      } else {
        const candidates = ordinary ? (outgoing.get(source) ?? []).filter(next => next.target === target) : [];
        if (candidates.length !== 1) {
          throw new Error(`${stepLocation}: an explicit relationship ID is required for a missing or ambiguous step`);
        }
        step = [candidates[0].link];
      }
      steps.push(step);
      for (const link of step) covered.add(link.key);
    }
    const group = typeof entry.group === 'string' ? entry.group : entry.id;
    const {style} = styles.resolve('path', entry, key);
    const path = {...entry, group, style, steps, index};
    ids.set(path.id, path);
    for (const id of new Set(entry.nodes)) append(byNode, id, path);
    append(groups, group, path);
    list.push(path);
  }
  for (const [index, path] of list.entries()) {
    if (path.components === undefined) continue;
    const key = `${location}[${index}].components`;
    if (!Array.isArray(path.components)) throw new Error(`${key}: expected an array of component spans`);
    let end = 0;
    for (const [offset, component] of path.components.entries()) {
      const part = `${key}[${offset}]`;
      if (!isObject(component) || !Number.isSafeInteger(component.start) || !Number.isSafeInteger(component.length)
          || component.start < end || component.length < 1 || component.start + component.length > path.nodes.length) {
        throw new Error(`${part}: expected a sorted, non-overlapping node span within the path`);
      }
      end = component.start + component.length;
      const child = ids.get(component.path);
      const matchingNodes = child?.nodes.length === component.length
        && child.nodes.every((node, i) => node === path.nodes[component.start + i]);
      const matchingEdges = matchingNodes && child.steps.every((step, i) => {
        const parentStep = path.steps[component.start + i];
        return step.length === parentStep.length && step.every((link, j) => link.key === parentStep[j].key);
      });
      if (!matchingEdges) throw new Error(`${part}.path: expected a path matching this node and relationship span`);
    }
  }
  return {list, byNode, covered, groups};
}

/**
 * Chooses the focused view and computes impact from the unfiltered topology.
 * @param {object} graph - Indexed graph returned from the input boundary.
 * @param {string|null} anchor - Requested focused node. Null shows the full graph.
 * @param {Set<string>} impacted - Node IDs explicitly marked by the user.
 * @returns {object} Mutable view records, isolated from the source and its indexes.
 */
export function prepareGraph(graph, anchor, impacted = new Set()) {
  const focus = graph.nodesById.has(anchor) ? anchor : null;
  const anchors = focus === null ? [] : [focus];
  const visited = new Set(anchors);
  for (const node of anchors) {
    for (const link of graph.impliedOut.get(node) ?? []) {
      if (visited.has(link.target)) continue;
      visited.add(link.target);
      anchors.push(link.target);
    }
  }
  const paths = focus === null ? graph.paths.list
    : [...new Set(anchors.flatMap(id => graph.paths.byNode.get(id) ?? []))].sort((a, b) => a.index - b.index);
  const visibleLinks = new Map();
  const visibleNodes = new Set(anchors);
  const shownHubs = new Set();
  /**
   * Adds a rendered segment and both endpoints to the focused view.
   * @param {object} link - Relationship segment to reveal.
   */
  function showLink(link) {
    visibleLinks.set(link.key, link);
    visibleNodes.add(link.source);
    visibleNodes.add(link.target);
  }
  /**
   * Keeps every incidence of a visible hyperedge, even when a path crosses only part of it.
   * @param {object} link - Binary relationship or incidence segment to reveal.
   */
  function showRelationship(link) {
    if (!link.relationship) {
      showLink(link);
      return;
    }
    const hub = graph.nodesById.get(link.source).synthetic ? link.source : link.target;
    if (shownHubs.has(hub)) return;
    shownHubs.add(hub);
    for (const incidence of graph.incident.get(hub)) showLink(incidence);
  }

  if (focus !== null) {
    for (const path of paths) {
      for (const id of path.nodes) visibleNodes.add(id);
      for (const step of path.steps) step.forEach(showRelationship);
    }
    for (const id of anchors) {
      for (const link of graph.incident.get(id) ?? []) {
        if (graph.paths.covered.has(link.key)) continue;
        showRelationship(link);
      }
    }
    for (const id of visibleNodes) {
      for (const link of graph.impliedIn.get(id) ?? []) showRelationship(link);
    }
  }

  const links = focus === null ? graph.links : [...visibleLinks.values()];
  const nodes = focus === null ? graph.nodes : [...visibleNodes].map(id => graph.nodesById.get(id));
  const reached = new Set(impacted);
  const queue = [...reached];
  const impactedLinks = new Set();
  for (const id of queue) {
    for (const link of graph.impliedOut.get(id) ?? []) {
      impactedLinks.add(link.key);
      if (reached.has(link.target)) continue;
      reached.add(link.target);
      queue.push(link.target);
    }
  }
  for (const path of paths) {
    const start = path.nodes.findIndex(id => reached.has(id));
    if (start === -1) continue;
    for (const step of path.steps.slice(start)) {
      for (const link of step) impactedLinks.add(link.key);
    }
  }
  const reachedHubs = new Set();
  for (const id of reached) {
    for (const {target, link} of graph.outgoing.get(id) ?? []) {
      if (!graph.paths.covered.has(link.key)) impactedLinks.add(link.key);
      if (!graph.paths.covered.has(link.key) && graph.nodesById.get(target).synthetic && !reachedHubs.has(target)) {
        reachedHubs.add(target);
        for (const next of graph.outgoing.get(target) ?? []) {
          impactedLinks.add(next.link.key);
        }
      }
    }
  }
  return {
    nodes: nodes.map(node => ({...node, impacted: impacted.has(node.id)})),
    links: links.map(link => ({...link, impacted: impactedLinks.has(link.key)})),
    paths,
    reached
  };
}
