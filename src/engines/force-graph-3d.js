import ForceGraph3D from '3d-force-graph';
import { BackSide, Group, Mesh, MeshBasicMaterial, SphereGeometry } from 'three';
import SpriteText from 'three-spritetext';

import {color} from 'd3';
import {copyGraphData, syncGraphFlag, linkStrength, linkDistance, linkStyle, graphTooltip} from './graph-data.js';

/**
 * @typedef {Object} NodeVisual
 * @property {Group} group - Rendered sphere, outline, and label.
 * @property {Mesh} sphere - Type-colored node body.
 * @property {Mesh} outline - Back-facing shell providing the stroke/impact cue.
 * @property {SpriteText} label - Camera-facing text label.
 */

/**
 * Combines overall and paint-specific opacity.
 * @param {object} style - Resolved appearance.
 * @param {'fill'|'stroke'} kind - Paint attribute.
 * @returns {number} Effective paint opacity.
 */
function opacity(style, kind) {
  return Number(style.opacity ?? 1) * Number(style[`${kind}-opacity`] ?? 1);
}

/**
 * Converts validated CSS paint to Three.js color and material opacity.
 * @param {MeshBasicMaterial} material - Material on the current node.
 * @param {string} value - Validated CSS color.
 * @param {object} style - Resolved appearance.
 * @param {'fill'|'stroke'} kind - Paint attribute.
 */
function setPaint(material, value, style, kind) {
  const paint = color(value);
  material.color.set(paint.formatHex());
  material.opacity = paint.opacity * opacity(style, kind);
  const transparent = material.opacity < 1;
  if (material.transparent !== transparent) {
    material.transparent = transparent;
    material.needsUpdate = true;
  }
}

/**
 * Mounts a WebGL force graph with the shared graph interaction and cleanup contract.
 * The library owns simulation copies and disposes scene objects through its destructor.
 * @param {import('../graph-controller.js').GraphRenderOptions} options - Shared engine inputs.
 * @returns {import('../graph-controller.js').GraphInstance} Updates and resource cleanup.
 */
export function renderForceGraph3D({container, preparedData, anchor, onNodeClick}) {
  const host = document.createElement('div');
  host.id = 'force-graph';
  host.className = 'force-graph-3d';
  host.setAttribute('aria-label', '3D force graph');
  container.appendChild(host);
  const graphData = copyGraphData(preparedData);
  // Capture endpoint IDs before the simulation replaces them with node objects.
  const incoming = new Map();
  const outgoing = new Map();
  for (const link of graphData.links) {
    if (!link.directed) continue;
    if (!incoming.has(link.target)) incoming.set(link.target, []);
    if (!outgoing.has(link.source)) outgoing.set(link.source, []);
    incoming.get(link.target).push({next: link.source, link});
    outgoing.get(link.source).push({next: link.target, link});
  }
  const highlightedLinks = new Set();
  let hoverDirection = 'downstream';
  let hoveredNode = null;
  /** @type {Map<string, NodeVisual>} */
  const visuals = new Map();
  let graph;
  let resizeObserver;
  let destroyed = false;
  let cameraFitted = false;
  let layoutTicks = 0;

  /**
   * Updates an existing node's size, colors, outline, and anchor label.
   * @param {import('../graph-controller.js').GraphNode} node - Current simulation node.
   * @param {NodeVisual} visual - Scene objects to update in place.
   * @returns {void}
   */
  function styleNode(node, visual) {
    const style = node.style;
    const radius = Math.max(0, Number(node.hovered ? 6 : style.r) || 0);
    const strokeWidth = Math.max(0, Number(node.impacted ? 3 : style['stroke-width']) || 0);
    visual.sphere.scale.setScalar(radius);
    visual.sphere.visible = style.fill !== 'none' && radius > 0;
    if (visual.sphere.visible) setPaint(visual.sphere.material, style.fill, style, 'fill');
    visual.outline.scale.setScalar(radius + strokeWidth / 2);
    const stroke = node.impacted ? 'red' : style.stroke;
    visual.outline.visible = stroke !== 'none' && strokeWidth > 0;
    if (visual.outline.visible) setPaint(visual.outline.material, stroke, style, 'stroke');
    visual.label.position.set(radius + strokeWidth + 3, 0, 0);
  }

  /**
   * Creates a labeled sphere with an outline, preserving plain-text graph labels.
   * @param {import('../graph-controller.js').GraphNode} node - Simulation node to draw.
   * @returns {Group} Custom node object used for rendering and pointer picking.
   */
  function createNodeObject(node) {
    const existing = visuals.get(node.id);
    if (existing) return existing.group;
    const group = new Group();
    const geometry = new SphereGeometry(1, 16, 12);
    const sphere = new Mesh(geometry, new MeshBasicMaterial());
    const outline = new Mesh(geometry, new MeshBasicMaterial({side: BackSide}));
    const label = new SpriteText(node.name, node.id === anchor ? 7 : 5, '#333333');
    label.fontFace = 'sans-serif';
    label.fontWeight = node.id === anchor ? 'bold' : 'normal';
    label.center.set(0, 0.5);
    // Labels must not intercept clicks intended for nearby node spheres.
    label.raycast = ignoreLabelRaycast;
    group.add(sphere, outline, label);
    const visual = {group, sphere, outline, label};
    styleNode(node, visual);
    visuals.set(node.id, visual);
    return group;
  }

  /**
   * Excludes decorative text from Three.js pointer picking.
   * @returns {void}
   */
  function ignoreLabelRaycast() {}

  /**
   * Produces a tooltip element so graph labels cannot be interpreted as HTML.
   * @param {import('../graph-controller.js').GraphNode} node - Hovered node.
   * @returns {HTMLElement} Plain-text tooltip.
   */
  function nodeLabel(node) {
    const label = document.createElement('span');
    label.textContent = graphTooltip(node);
    return label;
  }

  /**
   * Combines sidebar styles with the 3D traversal highlight, preserving red impact cues.
   * @param {import('../graph-controller.js').GraphLink} link - Link to style.
   * @returns {object} Current link appearance.
   */
  function getLinkStyle(link) {
    const style = linkStyle(link);
    const width = Number(style['stroke-width']);
    if (!highlightedLinks.has(link) || style.stroke === 'none' || width === 0) return style;
    return {...style, stroke: link.impacted ? style.stroke : '#1d4ed8', 'stroke-width': Math.max(3, width)};
  }

  /**
   * Maps the shared stroke style and impact state to a Three.js link color.
   * @param {import('../graph-controller.js').GraphLink} link - Link to style.
   * @returns {string} Link and arrow color.
   */
  function linkColor(link) {
    const style = getLinkStyle(link);
    const paint = color(style.stroke);
    if (!paint) return 'rgba(0, 0, 0, 0)';
    paint.opacity *= opacity(style, 'stroke');
    return paint.formatRgb();
  }

  /**
   * Maps shared line thickness and hover emphasis to a 3D cylinder width.
   * @param {import('../graph-controller.js').GraphLink} link - Link to style.
   * @returns {number} Nonnegative link width in scene units.
   */
  function linkWidth(link) {
    return Number(getLinkStyle(link)['stroke-width']);
  }

  /**
   * Hides links whose shared SVG stroke requests no visible line.
   * @param {import('../graph-controller.js').GraphLink} link - Link to evaluate.
   * @returns {boolean} Whether to draw the link.
   */
  function linkVisible(link) {
    const style = getLinkStyle(link);
    return style.stroke !== 'none' && Number(style['stroke-width']) > 0;
  }

  /**
   * Converts the shared marker-end toggle to a directional cone length.
   * @param {import('../graph-controller.js').GraphLink} link - Link to evaluate.
   * @returns {number} Arrow length, or zero to omit it.
   */
  function arrowLength(link) {
    return link.directed && linkStyle(link)['marker-end'] && linkVisible(link) ? 10 : 0;
  }

  /**
   * Accounts for Three ForceGraph's arrow opacity multiplier.
   * @param {import('../graph-controller.js').GraphLink} link - Directed link.
   * @returns {string} Arrow color including effective alpha.
   */
  function arrowColor(link) {
    const paint = color(linkColor(link));
    paint.opacity /= 3;
    return paint.formatRgb();
  }

  /**
   * Separates parallel edges and supplies nonzero radii for self-loops.
   * @param {object} link - Simulation link with parallel routing information.
   * @returns {number} Curvature for the 3D engine.
   */
  function linkCurvature(link) {
    if (link.source === link.target) return 0.6 + 0.2 * link.parallel;
    if (link.parallelCount < 2) return 0;
    return (0.2 + 0.15 * link.parallel) * link.orientation;
  }

  /**
   * Translates the library's node-first callback to the application event-first contract.
   * @param {import('../graph-controller.js').GraphNode} node - Clicked simulation node.
   * @param {MouseEvent} event - Native click event.
   * @returns {void}
   */
  function handleNodeClick(node, event) {
    onNodeClick(event, node);
  }

  /**
   * Highlights every reachable directed link in the selected direction.
   * @param {import('../graph-controller.js').GraphNode|null} node - Hovered node, or null on exit.
   */
  function handleNodeHover(node) {
    hoveredNode = node;
    if (!node && highlightedLinks.size === 0) return;
    highlightedLinks.clear();
    if (node) {
      const linksByNode = hoverDirection === 'upstream' ? incoming : outgoing;
      const visited = new Set([node.id]);
      // Set iteration includes newly discovered nodes and visits each ID once.
      for (const id of visited) {
        for (const {next, link} of linksByNode.get(id) ?? []) {
          highlightedLinks.add(link);
          visited.add(next);
        }
      }
    }
    refreshLinkStyles();
  }

  /**
   * Changes the traversal without remounting the graph or changing the camera.
   * @param {'downstream'|'upstream'} direction - Direction to trace from the hovered node.
   */
  function setHoverDirection(direction) {
    if (direction === hoverDirection) return;
    hoverDirection = direction;
    handleNodeHover(hoveredNode);
  }

  /**
   * Keeps the canvas matched to its graph area as the browser is resized.
   * @returns {void}
   */
  function resize() {
    if (destroyed) return;
    graph.width(Math.max(1, host.clientWidth)).height(Math.max(1, host.clientHeight));
  }

  /**
   * Frames the initial layout once, leaving subsequent camera movement to the user.
   * @returns {void}
   */
  function fitInitialLayout() {
    if (cameraFitted || graphData.nodes.length === 0) return;
    // Tick callbacks run before scene positions are updated; allow one rendered frame first.
    layoutTicks += 1;
    if (layoutTicks < 2) return;
    graph.scene().updateMatrixWorld(true);
    cameraFitted = true;
    graph.zoomToFit(0, 70);
  }

  /**
   * Applies interaction flags without replacing scene nodes or resetting the camera.
   * @param {'impacted'|'hovered'} flag - State to copy from prepared data.
   * @returns {void}
   */
  function restyle(flag) {
    syncGraphFlag(graphData, preparedData, flag);
    for (const node of graphData.nodes) {
      const visual = visuals.get(node.id);
      if (visual) styleNode(node, visual);
    }
    refreshLinkStyles();
  }

  /** Updates link and arrow appearance without changing the layout. */
  function refreshLinkStyles() {
    graph.linkColor(linkColor).linkWidth(linkWidth).linkVisibility(linkVisible)
      .linkDirectionalArrowLength(arrowLength).linkDirectionalArrowColor(arrowColor);
  }

  /**
   * Refreshes impact and force strength while retaining camera and node positions.
   * @returns {void}
   */
  function updateImpacted() {
    restyle('impacted');
    graph.d3Force('link').strength(linkStrength);
    graph.d3ReheatSimulation();
  }

  /**
   * Refreshes sidebar hover emphasis without reheating the simulation.
   * @returns {void}
   */
  function updateHovered() {
    restyle('hovered');
  }

  /**
   * Updates the modifier cue on the graph and its interactive canvas.
   * @param {boolean} held - Whether Ctrl/Cmd is held.
   * @returns {void}
   */
  function setWillImpact(held) {
    host.classList.toggle('will-impact', held);
  }

  /**
   * Cancels animation, disconnects sizing, releases scene/GPU resources, and removes DOM.
   * @returns {void}
   */
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    resizeObserver?.disconnect();
    if (graph) {
      const renderer = graph.renderer();
      graph._destructor();
      renderer.forceContextLoss();
    }
    visuals.clear();
    host.remove();
  }

  try {
    graph = new ForceGraph3D(host, {controlType: 'orbit'});
    graph.width(Math.max(1, host.clientWidth))
      .height(Math.max(1, host.clientHeight))
      .backgroundColor('#ffffff')
      .showNavInfo(true)
      .nodeThreeObject(createNodeObject)
      .nodeLabel(nodeLabel)
      .linkLabel(nodeLabel)
      .linkColor(linkColor)
      .linkCurvature(linkCurvature)
      .linkCurveRotation(d => d.parallel * Math.PI / 4)
      .linkWidth(linkWidth)
      .linkVisibility(linkVisible)
      .linkOpacity(1)
      .linkDirectionalArrowLength(arrowLength)
      .linkDirectionalArrowColor(arrowColor)
      .linkDirectionalArrowRelPos(1)
      .onNodeClick(handleNodeClick)
      .onNodeHover(handleNodeHover)
      .warmupTicks(60)
      .onEngineTick(fitInitialLayout)
      .graphData(graphData);
    graph.d3Force('link').distance(linkDistance).strength(linkStrength);
    graph.d3Force('charge').strength(-400);
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
  } catch (error) {
    destroy();
    throw error;
  }

  return {destroy, updateImpacted, updateHovered, setHoverDirection, setWillImpact};
}
