import {select} from 'd3';

import {applyAttributes} from './styles.js';

/**
 * Adds a plain-text element to the sidebar.
 * @param {HTMLElement} parent - Target container.
 * @param {string} tag - Element name.
 * @param {string} text - User-facing text.
 * @returns {HTMLElement} The appended element.
 */
function appendText(parent, tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  parent.appendChild(element);
  return element;
}

/**
 * Builds the set of visible original or healed edges for each listed path.
 * @param {object} path - Resolved path and its steps.
 * @param {Set<string>} nodes - Visible node IDs.
 * @param {Map} linksByKey - Visible edges by stable renderer key.
 * @param {Map} bySource - Oriented visible connections.
 * @returns {Map} Connections paired with their path overlay attributes.
 */
function pathLinks(path, nodes, linksByKey, bySource) {
  const links = new Map();
  let previous;
  for (const [i, id] of path.nodes.entries()) {
    if (!nodes.has(id)) continue;
    if (previous !== undefined) {
      if (previous === i - 1) {
        for (const step of path.steps[previous]) {
          const link = linksByKey.get(step.key);
          if (link) links.set(link, path.style);
        }
      } else {
        const source = path.nodes[previous];
        for (const {target, link} of bySource.get(source) ?? []) {
          if (target === id) links.set(link, path.style);
        }
      }
    }
    previous = i;
  }
  return links;
}

/**
 * Rebuilds the existing paths panel from explicit relationship walks.
 * @param {HTMLElement} container - Paths content.
 * @param {object} graph - Indexed graph including all presentation variants.
 * @param {object} prepared - Current view after filtering.
 * @param {object} controls - Node URL, click, and engine hover callbacks.
 */
export function writePathSidebar(container, graph, prepared, {nodeHref, onNodeClick, updateHover}) {
  const scrollTop = container.scrollTop;
  container.replaceChildren();
  if (!graph) return;
  const visibleNodes = new Set(prepared.nodes.map(node => node.id));
  const linksByKey = new Map(prepared.links.map(link => [link.key, link]));
  const bySource = new Map();

  /**
   * Indexes an oriented visible connection for highlighting a healed path.
   * @param {string} source - Start of the connection.
   * @param {string} target - End of the connection.
   * @param {object} link - Prepared edge.
   */
  function add(source, target, link) {
    if (!bySource.has(source)) bySource.set(source, []);
    bySource.get(source).push({target, link});
  }

  for (const link of prepared.links) {
    add(link.source, link.target, link);
    if (!link.directed && link.source !== link.target) add(link.target, link.source, link);
  }
  const visibleGroups = new Map();
  for (const path of prepared.paths) {
    if (path.unlisted || !path.nodes.some(id => visibleNodes.has(id))) continue;
    if (!visibleGroups.has(path.group)) visibleGroups.set(path.group, []);
    visibleGroups.get(path.group).push(path);
  }

  /**
   * Draws a node glyph using the same resolved attributes as the graph.
   * @param {HTMLElement} parent - The path step row.
   * @param {string} id - Node identifier.
   * @param {boolean} impacted - Whether downstream impact reaches this step.
   */
  function addNode(parent, id, impacted) {
    const node = graph.nodesById.get(id);
    const anchor = document.createElement('a');
    anchor.href = nodeHref(id);
    if (impacted) anchor.classList.add('impacted');
    const icon = select(anchor).append('svg').attr('viewBox', '0 0 16 16')
      .attr('width', 16).attr('height', 16).attr('aria-hidden', 'true');
    applyAttributes(icon.append('circle').attr('cx', 8).attr('cy', 8), node.iconStyle);
    anchor.append(document.createTextNode(` ${node.name}`));
    anchor.addEventListener('click', event => onNodeClick(event, node));
    parent.append(anchor);
  }

  /**
   * Draws one walk or a set of alternatives that vary only at one position.
   * @param {HTMLElement} parent - Sidebar section or component container.
   * @param {object[]} paths - Walks with compatible node positions.
   * @param {object[]} active - Walks visible in the current graph view.
   * @param {number} start - Inclusive starting position.
   * @param {number} end - Exclusive ending position.
   * @param {boolean} includeComponents - Whether to draw component wrappers.
   */
  function drawWalk(parent, paths, active, start, end, includeComponents) {
    const activePaths = new Set(active);
    const firstImpacted = new Map(paths.map(path => [path, path.nodes.findIndex(id => prepared.reached.has(id))]));
    for (let index = start; index < end; index += 1) {
      const row = document.createElement('div');
      row.className = 'link';
      parent.append(row);
      const component = includeComponents && paths.length === 1
        ? paths[0].components?.find(part => part.start === index) : undefined;
      if (component) {
        const nested = document.createElement('div');
        nested.className = 'subpath';
        row.append(nested);
        drawWalk(nested, paths, active, index, index + component.length, false);
        index += component.length - 1;
        continue;
      }
      const alternatives = new Map();
      for (const path of paths) {
        const id = path.nodes[index];
        const connection = path.steps[index - 1] ?? [];
        const first = firstImpacted.get(path);
        const impacted = activePaths.has(path) && first >= 0 && first < index
          && connection.some(edge => linksByKey.get(edge.key)?.impacted);
        alternatives.set(id, alternatives.get(id) || impacted);
      }
      for (const [id, impacted] of alternatives) {
        const branch = document.createElement('div');
        branch.className = impacted ? 'subpath impacted' : 'subpath';
        addNode(branch, id, impacted);
        row.append(branch);
      }
    }
  }

  for (const [group, active] of visibleGroups) {
    const paths = graph.paths.groups.get(group).filter(path => !path.unlisted);
    const [first] = paths;
    const section = document.createElement('div');
    appendText(section, 'h4', first.label ?? first.name ?? group);
    if (typeof first.comment === 'string') appendText(section, 'p', first.comment).className = 'comment';
    const body = document.createElement('div');
    body.className = 'path';
    const sameLength = paths.every(path => path.nodes.length === first.nodes.length);
    const differences = sameLength
      ? first.nodes.filter((id, index) => paths.some(path => path.nodes[index] !== id)).length : Infinity;
    const walks = differences <= 1 ? [paths] : paths.map(path => [path]);
    for (const walk of walks) drawWalk(body, walk, active, 0, walk[0].nodes.length, true);

    const hovered = new Map();
    for (const path of active) {
      for (const [link, style] of pathLinks(path, visibleNodes, linksByKey, bySource)) {
        hovered.set(link, {...hovered.get(link), ...style});
      }
    }
    body.addEventListener('mouseenter', () => {
      for (const [link, style] of hovered) {
        link.hovered = true;
        link.pathStyle = style;
      }
      updateHover();
    });
    body.addEventListener('mouseleave', () => {
      for (const link of hovered.keys()) {
        link.hovered = false;
        delete link.pathStyle;
      }
      updateHover();
    });
    section.append(body);
    container.append(section);
  }
  container.scrollTop = scrollTop;
}
