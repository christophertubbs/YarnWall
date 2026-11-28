import {Liquid} from 'liquidjs';

export const liquidEngine = new Liquid();

/**
 * Builds a filter retaining each legend category outside the hidden set.
 * @param {string[]} types - Categories in legend order.
 * @param {Set<string>} hiddenTypes - Categories hidden by the user.
 * @returns {object[]} A filter list or an empty array to clear filtering.
 */
export function buildTypeFilters(types, hiddenTypes) {
  return hiddenTypes.size === 0 ? [] : [{type: types.filter(type => !hiddenTypes.has(type))}];
}

/**
 * Tests a filter against a prepared node, retaining all nodes on invalid expressions.
 * @param {object} node - Prepared node and its metadata.
 * @param {string|object} filter - Liquid expression or required field values.
 * @returns {boolean} Whether the node matches.
 */
function matchesFilter(node, filter) {
  if (typeof filter === 'string') {
    try {
      return !!liquidEngine.evalValueSync(filter, node);
    } catch (error) {
      console.warn('Invalid node filter expression:', error);
      return true;
    }
  }
  return filter && Object.entries(filter).every(([key, value]) =>
    Array.isArray(value) ? value.includes(node[key]) : node[key] === value);
}

/**
 * Finds the orientation-independent key for an undirected pair.
 * @param {string} source - First node identifier.
 * @param {string} target - Second node identifier.
 * @param {boolean} directed - Whether ordering defines a separate connection.
 * @returns {string} Unambiguous connection key.
 */
function connectionKey(source, target, directed) {
  if (!directed && source > target) return JSON.stringify([target, source, directed]);
  return JSON.stringify([source, target, directed]);
}

/**
 * Filters the application view and heals connectivity across hidden nodes.
 * Original edges retain identity and metadata. Derived edges carry the final
 * contributing style, merged metadata, and impact from their route.
 * @param {object} prepared - Mutable view with string link endpoints.
 * @param {(string|object)[]} filters - Alternative Liquid or field filters.
 */
export function applyNodeFilters(prepared, filters) {
  if (filters.length === 0) return;
  const kept = new Set(prepared.nodes.filter(node => node.synthetic
      || filters.some(filter => matchesFilter(node, filter))).map(node => node.id));
  const direct = prepared.links.filter(link => kept.has(link.source) && kept.has(link.target));
  const directConnections = new Map();
  for (const link of direct) {
    const key = connectionKey(link.source, link.target, link.directed);
    if (!directConnections.has(key)) directConnections.set(key, []);
    directConnections.get(key).push(link);
  }
  const outgoing = new Map();
  /**
   * Adds an oriented traversal while sharing its original link.
   * @param {string} source - The node from which to traverse.
   * @param {string} target - The next node.
   * @param {object} link - The original link.
   */
  function add(source, target, link) {
    if (!outgoing.has(source)) outgoing.set(source, []);
    outgoing.get(source).push({target, link});
  }
  for (const link of prepared.links) {
    add(link.source, link.target, link);
    if (!link.directed && link.source !== link.target) add(link.target, link.source, link);
  }
  const healed = new Map();
  for (const source of kept) {
    for (const first of outgoing.get(source) ?? []) {
      if (kept.has(first.target)) continue;
      const visited = new Map();
      const stack = [{...first, impacted: first.link.impacted, directed: first.link.directed}];
      while (stack.length > 0) {
        const visit = stack.pop();
        const {target, link, impacted, directed} = visit;
        if (kept.has(target)) {
          if (target === source) continue;
          const pair = connectionKey(source, target, directed);
          // An original edge already supplies this connection. Preserve parallel originals.
          const existing = directConnections.get(pair);
          if (existing) {
            if (impacted) existing.forEach(edge => { edge.impacted = true; });
            continue;
          }
          const metadata = Object.assign(Object.create(null), healed.get(pair)?.metadata);
          const trail = [];
          for (let part = visit; part; part = part.previous) trail.push(part.link);
          for (const segment of trail.reverse()) Object.assign(metadata, segment.metadata);
          healed.set(pair, {
            source, target, key: `healed:${pair}`, directed, metadata,
            style: link.style, settings: link.settings, type: link.type,
            impacted: impacted || !!healed.get(pair)?.impacted, derived: true
          });
          continue;
        }
        const state = (directed ? 1 : 0) | (impacted ? 2 : 0);
        const previous = visited.get(target) ?? 0;
        if (previous & (1 << state)) continue;
        visited.set(target, previous | (1 << state));
        for (const next of outgoing.get(target) ?? []) {
          stack.push({
            ...next, previous: visit, impacted: impacted || next.link.impacted, directed: directed || next.link.directed
          });
        }
      }
    }
  }
  prepared.links = [...direct, ...healed.values()];
  const visibleEndpoints = new Set(prepared.links.flatMap(link => [link.source, link.target]));
  prepared.nodes = prepared.nodes.filter(node => kept.has(node.id)
    && (!node.synthetic || visibleEndpoints.has(node.id)));
}
