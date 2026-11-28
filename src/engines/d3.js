import * as d3 from 'd3';

import {applyAttributes} from '../styles.js';
import {copyGraphData, createHoverTraversal, syncGraphFlag, linkStrength, linkDistance, linkStyle, graphTooltip} from './graph-data.js';

/**
 * Mounts the D3 SVG force graph. Simulation mutation is confined to copied data.
 * @param {import('../graph-controller.js').GraphRenderOptions} options - Shared engine inputs.
 * @returns {import('../graph-controller.js').GraphInstance} Updates and resource cleanup.
 */
export function renderD3Graph({container, preparedData, anchor, onNodeClick}) {
  const width = window.innerWidth;
  const height = window.innerHeight;
  /**
   * Applies node impact and hover overrides to a fresh style object.
   * @param {import('../graph-controller.js').GraphNode} datum - Node to style.
   * @returns {Object} Effective node attributes.
   */
  function getNodeStyle(datum) {
    const style = {...datum.style};
    if (datum.impacted) {
      style.stroke = 'red';
      style['stroke-width'] = 3;
    } else if (hover.highlightedNodes.has(datum.id)) {
      style.stroke = '#1d4ed8';
      style['stroke-width'] = Math.max(3, Number(style['stroke-width']));
    }
    if (datum.hovered) style.r = 6;
    return style;
  }

  const {nodes, links} = copyGraphData(preparedData);
  const hover = createHoverTraversal(links, restyle);

  const simulation = d3.forceSimulation(nodes)
    .force('link', d3.forceLink(links)
      .id(d => d.id)
      .distance(linkDistance)
      .strength(linkStrength))
    .force('charge', d3.forceManyBody().strength(-400))
    .force('x', d3.forceX(width * 0.375).strength(0.05))
    .force('y', d3.forceY(height / 2).strength(0.05));

  /**
   * Pins a node and reheats the simulation when dragging starts.
   * @param {Object} event - D3 drag event.
   * @param {Object} datum - Mutable simulation node.
   * @returns {void}
   */
  function dragStarted(event, datum) {
    if (!event.active) simulation.alphaTarget(0.3).restart();
    datum.fx = datum.x;
    datum.fy = datum.y;
  }

  /**
   * Moves the pinned node with the pointer.
   * @param {Object} event - D3 drag event with graph-space coordinates.
   * @param {Object} datum - Mutable simulation node.
   * @returns {void}
   */
  function dragged(event, datum) {
    datum.fx = event.x;
    datum.fy = event.y;
  }

  /**
   * Releases a dragged node and lets the simulation cool.
   * @param {Object} event - D3 drag event.
   * @param {Object} datum - Mutable simulation node.
   * @returns {void}
   */
  function dragEnded(event, datum) {
    if (!event.active) simulation.alphaTarget(0);
    datum.fx = null;
    datum.fy = null;
  }

  for (const node of nodes) {
    node.x = Math.random() * (width - width * 0.375);
    node.y = Math.random() * height;
  }

  const svg = d3.select(container).append('svg')
    .attr('id', 'force-graph')
    .attr('viewBox', [0, 0, width, height])
    .attr('width', width)
    .attr('height', height)
    .attr('style', 'max-width: 100%; height: auto; font: 12px sans-serif;');
  const graph = svg.append('g');
  const defs = svg.append('defs');
  const markers = new Map();

  /**
   * Returns a safe, local SVG arrow shared by links with the same stroke.
   * @param {import('../graph-controller.js').GraphLink} datum - Link to evaluate.
   * @param {object} style - Link paint and marker settings for this render.
   * @returns {string|null} An SVG marker reference or null.
   */
  function markerEnd(datum, style) {
    if (!datum.directed || !style['marker-end'] || style.stroke === 'none'
        || Number(style['stroke-width']) === 0) return null;
    const key = JSON.stringify([style.stroke, style['stroke-opacity']]);
    if (!markers.has(key)) {
      const id = `yarnwall-arrow-${markers.size}`;
      defs.append('marker')
        .attr('id', id)
        .attr('viewBox', '0 -5 10 10')
        .attr('refX', 10)
        .attr('refY', 0)
        .attr('markerWidth', 6)
        .attr('markerHeight', 6)
        .attr('markerUnits', 'strokeWidth')
        .attr('orient', 'auto')
        .append('path')
        .attr('fill', style.stroke)
        .attr('fill-opacity', style['stroke-opacity'] ?? 1)
        .attr('d', 'M0,-5L10,0L0,5');
      markers.set(key, id);
    }
    return `url(#${markers.get(key)})`;
  }

  const link = graph.append('g')
    .attr('fill', 'none')
    .selectAll('path')
    .data(links)
    .join('path');
  link.append('title').text(graphTooltip);
  const node = graph.append('g')
    .attr('fill', 'currentColor')
    .attr('stroke-linecap', 'round')
    .attr('stroke-linejoin', 'round')
    .selectAll('g')
    .data(nodes)
    .join('g')
    .call(d3.drag().on('start', dragStarted).on('drag', dragged).on('end', dragEnded))
    .on('pointerenter.hover', (_, datum) => hover.setNode(datum.id))
    .on('pointerleave.hover', () => hover.setNode(null))
    .on('click', onNodeClick);

  node.append('circle');
  node.append('title').attr('data-node-id', d => d.id).text(graphTooltip);
  node.append('text')
    .attr('x', 8)
    .attr('y', '0.31em')
    .text(d => d.name)
    .attr('font-weight', d => d.id === anchor ? 'bold' : 'normal')
    .attr('font-size', d => d.id === anchor ? '16px' : '12px')
    .clone(true).lower()
    .attr('fill', 'none')
    .attr('stroke', 'white')
    .attr('stroke-width', 3);

  /**
   * Updates SVG positions from the simulation's node-object endpoints.
   * @returns {void}
   */
  function tick() {
    link.attr('d', d => {
      const {x, y, style} = d.source;
      if (d.source === d.target) {
        const nodeRadius = Number(style.r);
        const extent = nodeRadius + 16 + d.parallel * 9;
        return `M${x},${y - nodeRadius} c${extent},${-extent} ${extent},${extent} ${nodeRadius},${nodeRadius}`;
      }
      const radius = Math.hypot(d.target.x - x, d.target.y - y) * (1 + 0.5 * d.parallel);
      return `M${x},${y} A${radius},${radius} 0 0,1 ${d.target.x},${d.target.y}`;
    });
    node.attr('transform', d => `translate(${d.x},${d.y})`);
  }

  /**
   * Transforms the graph while leaving the SVG viewport fixed.
   * @param {Object} event - D3 zoom event.
   * @returns {void}
   */
  function zoomed(event) {
    graph.attr('transform', event.transform);
  }

  simulation.on('tick', tick);
  svg.call(d3.zoom().scaleExtent([0.1, 10]).on('zoom', zoomed));

  /**
   * Applies the current interaction styles to existing SVG elements.
   * @returns {void}
   */
  function restyle() {
    link.each(function(d) {
      const selection = d3.select(this);
      const style = linkStyle(d, hover.highlightedLinks.has(d));
      for (const name of d.renderedAttributes ?? []) {
        if (!Object.hasOwn(style, name)) selection.attr(name, null);
      }
      d.renderedAttributes = Object.keys(style);
      applyAttributes(selection, style);
      selection.attr('marker-end', markerEnd(d, style));
    });
    node.select('circle').each(function(d) {
      applyAttributes(d3.select(this), getNodeStyle(d));
    });
  }

  /**
   * Copies an interaction flag from prepared data without leaking D3 endpoints.
   * @param {'impacted'|'hovered'} flag - Interaction state to synchronize.
   * @returns {void}
   */
  function syncFlag(flag) {
    syncGraphFlag({nodes, links}, preparedData, flag);
    restyle();
  }

  /**
   * Restyles impact and refreshes link forces while retaining node positions.
   * @returns {void}
   */
  function updateImpacted() {
    syncFlag('impacted');
    simulation.force('link').strength(linkStrength);
    simulation.alpha(0.1).restart();
  }

  /**
   * Restyles hover without restarting the simulation.
   * @returns {void}
   */
  function updateHovered() {
    syncFlag('hovered');
  }

  /**
   * Signals that the next node click will toggle impact.
   * @param {boolean} held - Whether Ctrl/Cmd is held.
   * @returns {void}
   */
  function setWillImpact(held) {
    svg.classed('will-impact', held);
  }

  /**
   * Stops the simulation and removes handlers and DOM before replacement.
   * @returns {void}
   */
  function destroy() {
    simulation.stop();
    simulation.on('tick', null);
    svg.interrupt();
    svg.on('.zoom', null);
    node.on('.drag', null).on('.hover', null).on('click', null);
    svg.remove();
  }

  restyle();
  return {destroy, updateImpacted, updateHovered, setHoverDirection: hover.setDirection, setWillImpact};
}
