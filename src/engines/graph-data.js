/**
 * Copies prepared records for a mutating force simulation, including isolated nodes.
 * @param {import('../graph-controller.js').GraphRenderOptions['preparedData']} preparedData - Application view.
 * @returns {object} Independent node and link records.
 */
export function copyGraphData(preparedData) {
  const nodes = preparedData.nodes.map(node => ({...node}));
  const links = preparedData.links.map(link => ({...link}));
  const groups = new Map();
  for (const link of links) {
    const ends = [link.source, link.target].sort();
    const key = JSON.stringify(ends);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(link);
  }
  for (const group of groups.values()) {
    for (const [index, link] of group.entries()) {
      link.parallel = index;
      link.parallelCount = group.length;
      link.orientation = link.source <= link.target ? 1 : -1;
    }
  }
  return {nodes, links};
}

/**
 * Copies an interaction flag without replacing simulation coordinates or endpoints.
 * @param {{nodes: object[], links: object[]}} graphData - Simulation graph.
 * @param {{nodes: object[], links: object[]}} preparedData - Current application graph.
 * @param {'impacted'|'hovered'} flag - State to synchronize.
 */
export function syncGraphFlag(graphData, preparedData, flag) {
  const byId = new Map(preparedData.nodes.map(node => [node.id, node]));
  for (const node of graphData.nodes) node[flag] = !!byId.get(node.id)?.[flag];
  const byKey = new Map(preparedData.links.map(link => [link.key, link]));
  for (const link of graphData.links) {
    const prepared = byKey.get(link.key);
    link[flag] = !!prepared?.[flag];
    if (flag === 'hovered') link.pathStyle = prepared?.pathStyle;
  }
}

/**
 * Chooses force strength using impact and explicit view settings.
 * @param {import('../graph-controller.js').GraphLink} link - Link to evaluate.
 * @returns {number} Link force strength.
 */
export function linkStrength(link) {
  return link.impacted ? 1 : link.settings?.strength ?? 0.1;
}

/**
 * Returns the link's preferred span in scene units.
 * @param {import('../graph-controller.js').GraphLink} link - Link to evaluate.
 * @returns {number} Preferred link distance.
 */
export function linkDistance(link) {
  return link.settings?.distance ?? 50;
}

/**
 * Adds temporary hover, path and impact appearance to a resolved edge style.
 * @param {import('../graph-controller.js').GraphLink} link - Link and its interaction flags.
 * @returns {object} Appearance for this frame.
 */
export function linkStyle(link) {
  if (!link.hovered && !link.impacted) return link.style;
  return {
    ...link.style,
    ...(link.hovered ? {'stroke-width': 3, ...link.pathStyle} : {}),
    ...(link.impacted ? {stroke: 'red'} : {})
  };
}

/**
 * Builds plain-text tooltip content from graph identity and display fields.
 * @param {object} element - Prepared node or relationship segment.
 * @returns {string} Tooltip text.
 */
export function graphTooltip(element) {
  if (element.derived) return 'Connection through hidden nodes';
  const title = element.label ?? element.name ?? element.relation;
  return [...new Set([title, element.id, element.relation, element.metadata?.description]
    .filter(text => typeof text === 'string' && text.length > 0))].join('\n');
}
