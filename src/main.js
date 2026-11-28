import './style.css';
import splashUrl from './assets/YarnWall.jpg';

import {select} from 'd3';

import {parseDocument} from './data.js';
import {loadDefaultSourceData, loadGraphDocument} from './default-data.js';
import {applyNodeFilters, buildTypeFilters, liquidEngine} from './filters.js';
import {createGraphController} from './graph-controller.js';
import {graphEngines} from './graph-engines.js';
import {prepareGraph} from './graph-view.js';
import {createLegend} from './legend.js';
import {writePathSidebar} from './path-sidebar.js';
import {initializePathsPanel} from './paths-panel.js';
import {createViewHistory} from './view-history.js';

const graphController = createGraphController(graphEngines);
const viewHistory = createViewHistory();
const splash = document.getElementById('splash');
const splashText = document.getElementById('splash-text');
const defaultButton = document.getElementById('btn-default-data');
const graphControl = document.getElementById('graph-select-control');
const graphSelect = document.getElementById('graph-select');
const engineSelect = document.getElementById('graph-engine');
const graphNavigation = document.getElementById('graph-navigation');
const cameraMode = document.getElementById('camera-mode');
const particleToggle = document.getElementById('link-particles');
const hoverDirectionSelect = document.getElementById('hover-direction');
const filterInput = document.getElementById('filter-expr');
const backButton = document.getElementById('btn-back');
const pathContainer = document.getElementById('paths_doc_content');
const diagnostics = document.getElementById('input-diagnostics');
const inspector = document.getElementById('graph-inspector');
const legend = select('#legend');
const documents = [];
const graphs = [];
const impactByGraph = new Map();
let graphIndex = 0;
let activeFilterExpression = '';
let hiddenTypes = new Set();
let filterTimer;
let dataRevision = 0;
let emptyMessage = 'Drop JSON graph files here';
const gasRequest = window.gasRequestParams || null;
const requestOptions = gasRequest ? {headers: gasRequest._gasHeaders} : undefined;

const pathsPanel = initializePathsPanel(document.getElementById('paths-overlay'));
particleToggle.checked = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
document.getElementById('splash-logo').src = splashUrl;

/**
 * Shows loading, an empty graph, or a recoverable renderer failure.
 * @param {string} message - Text to display in the splash area.
 * @param {boolean} [offerDefault=false] - Whether to show the sample action.
 */
function showSplash(message, offerDefault = false) {
  splash.hidden = false;
  splashText.textContent = message;
  defaultButton.hidden = !offerDefault;
}

/**
 * Reports load errors and recoverable style diagnostics without replacing an active graph.
 * @param {string[]} messages - Current import diagnostics.
 */
function showDiagnostics(messages) {
  diagnostics.hidden = messages.length === 0;
  diagnostics.querySelector('summary').textContent = `Graph input messages (${messages.length})`;
  diagnostics.querySelector('pre').textContent = messages.join('\n');
  for (const message of messages) console.warn(message);
}

/**
 * Reads a node ID from a link, retaining exact punctuation and empty IDs.
 * @returns {string|null} The focused node ID or null.
 */
function readAnchor() {
  const hash = window.location.hash.slice(1);
  if (hash === '') return null;
  try {
    if (hash.startsWith('node=')) {
      const id = JSON.parse(decodeURIComponent(hash.slice(5)));
      return typeof id === 'string' ? id : null;
    }
    const graph = graphs[graphIndex];
    return graph?.nodesById.has(hash) ? hash : decodeURIComponent(hash);
  } catch {
    return hash;
  }
}

/**
 * Returns a URL fragment for a navigation target or the complete graph.
 * @param {string|null} id - Focused node identifier or null.
 * @returns {string} URL fragment including its hash when a node is selected.
 */
function nodeHref(id) {
  if (id === null) return '';
  // Keep ordinary deep links readable. JSON quoting preserves lone surrogates and empty IDs.
  if (/^[a-zA-Z0-9_.:~/-]+$/.test(id)) return `#${id}`;
  return `#node=${encodeURIComponent(JSON.stringify(id))}`;
}

/**
 * Sets the anchor without a second hashchange during an application-owned navigation.
 * @param {string|null} id - Node to focus, or null for the complete graph.
 */
function replaceAnchor(id) {
  const url = new URL(window.location.href);
  url.hash = nodeHref(id);
  window.history.replaceState(window.history.state, '', url);
}

/**
 * Cancels any draft and restores the filter controls for a content view.
 * @param {string} [expression] - Previously applied Liquid expression.
 * @param {Iterable<string>} [types] - Legend categories to hide.
 */
function restoreFilters(expression = '', types = []) {
  clearTimeout(filterTimer);
  delete filterInput.dataset.yarnwall_filter_invalid;
  activeFilterExpression = expression;
  filterInput.value = expression;
  hiddenTypes = new Set(types);
}

/**
 * Updates the optional inspector with source records, serializing only when opened.
 * @param {object|undefined} graph - Indexed graph for the view.
 * @param {string|null} anchor - Current node focus.
 */
function writeInspector(graph, anchor) {
  const selected = graph?.nodesById.get(anchor);
  const data = selected
    ? {id: selected.id, label: selected.label, metadata: selected.metadata, relationship: selected.relationship}
    : graph && {id: graph.graph.id, label: graph.graph.label, type: graph.graph.type,
      directed: graph.graph.directed ?? true, metadata: graph.graph.metadata};
  inspector.hidden = !data;
  inspector.querySelector('summary').textContent = selected ? 'Selected node details' : 'Graph details';
  /**
   * Prints the current record on demand to avoid serializing metadata on each redraw.
   * @returns {void} Updates the inspector text in place.
   */
  function display() {
    inspector.querySelector('pre').textContent = inspector.open && data ? JSON.stringify(data, null, 2) : '';
  }
  inspector.ontoggle = display;
  display();
}

/**
 * Builds and mounts a view for the selected graph and its current navigation state.
 * @param {string|null} [anchor] - Current node focus, defaulting to the URL.
 */
function renderYarnWall(anchor = readAnchor()) {
  viewHistory.visit({anchor, graphIndex, filterExpression: activeFilterExpression, hiddenTypes: [...hiddenTypes]});
  backButton.disabled = !viewHistory.canGoBack();
  const graph = graphs[graphIndex];
  graphSelect.value = String(graphIndex);
  writeInspector(graph, anchor);
  if (!graph || graph.nodes.length === 0) {
    graphController.clear();
    graphNavigation.hidden = true;
    legend.selectAll('*').remove();
    pathContainer.replaceChildren();
    showSplash(graph ? 'This graph has no nodes.' : emptyMessage, true);
    return;
  }
  splash.hidden = true;
  if (!impactByGraph.has(graph)) impactByGraph.set(graph, new Set());
  const impacted = impactByGraph.get(graph);
  const allTypes = [...graph.legend.keys()];
  const filters = activeFilterExpression ? [activeFilterExpression] : buildTypeFilters(allTypes, hiddenTypes);

  /**
   * Returns the filtered application view before either renderer mutates its copies.
   * @returns {object} Prepared nodes, relationship segments, and paths.
   */
  function prepare() {
    const prepared = prepareGraph(graph, anchor, impacted);
    applyNodeFilters(prepared, filters);
    return prepared;
  }
  const prepared = prepare();

  /**
   * Handles navigation and impact from either renderer and from sidebar node links.
   * @param {MouseEvent} event - Native click event.
   * @param {import('./graph-controller.js').GraphNode} node - Clicked graph node.
   */
  function onNodeClick(event, node) {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      if (!impacted.delete(node.id)) impacted.add(node.id);
      const updated = prepare();
      Object.assign(prepared, updated);
      graphController.updateImpacted();
      graphController.updateHovered();
      writeSidebar();
      return;
    }
    if (event.currentTarget instanceof HTMLAnchorElement) return;
    window.location.hash = nodeHref(node.id);
  }

  /**
   * Updates the sidebar against the currently mounted engine.
   * @returns {void} Replaces the displayed paths.
   */
  function writeSidebar() {
    writePathSidebar(pathContainer, graph, prepared, {
      nodeHref, onNodeClick, updateHover: graphController.updateHovered
    });
  }

  try {
    graphController.render({
      container: document.body, preparedData: prepared, anchor, onNodeClick,
      cameraMode: cameraMode.value, showParticles: particleToggle.checked,
      onCameraMove: pathsPanel.revealGraphCenter
    });
    graphNavigation.hidden = engineSelect.value !== '3d-force-graph' || prepared.nodes.length === 0;
  } catch (error) {
    graphNavigation.hidden = true;
    console.error('Unable to start graph engine:', error);
    showSplash('Unable to start this graph engine. Choose another graph engine.');
  }
  createLegend(legend, graph.legend, {
    hiddenTypes,
    onToggle: type => {
      const next = new Set(hiddenTypes);
      if (!next.delete(type)) next.add(type);
      restoreFilters('', next);
      renderYarnWall();
    }
  });
  writeSidebar();
}

/**
 * Adds validated documents in load order and keeps their graph boundaries.
 * @param {object[]} results - Validated documents or entries containing an error.
 * @param {object} [options] - Import presentation behavior.
 * @param {boolean} [options.selectAdded] - Select the first graph just added.
 * @param {boolean} [options.initial] - Record this load as the startup view.
 */
function addDocuments(results, {selectAdded = false, initial = false} = {}) {
  const nextIndex = graphs.length;
  const messages = [];
  for (const result of results) {
    if (result.error) {
      messages.push(result.error);
      continue;
    }
    documents.push(result.document);
    for (const graph of result.graphs) graphs.push(graph);
    for (const warning of result.warnings) messages.push(warning);
    dataRevision += 1;
  }
  showDiagnostics(messages);
  if (initial && graphs.length === 0 && messages.length) emptyMessage = messages[0];
  graphSelect.replaceChildren();
  for (const [index, {graph}] of graphs.entries()) {
    const option = document.createElement('option');
    option.value = String(index);
    const label = graph.label ?? graph.id;
    option.textContent = label ? `${index + 1}. ${label}` : `Graph ${index + 1}`;
    graphSelect.append(option);
  }
  graphControl.hidden = graphs.length < 2;
  if (selectAdded && graphs.length > nextIndex) {
    graphIndex = nextIndex;
    restoreFilters();
    replaceAnchor(null);
  }
  if (results.some(result => !result.error) || initial) renderYarnWall();
  else if (!graphs.length) showSplash(messages[0], true);
}

/**
 * Loads the sample on request, allowing dropped files to win a load race.
 * @returns {Promise<void>} Resolves after the load and any redraw.
 */
async function useDefaultData() {
  if (defaultButton.disabled) return;
  const revision = dataRevision;
  defaultButton.disabled = true;
  defaultButton.textContent = 'Loading default data…';
  showSplash('Loading default data…', true);
  try {
    const result = gasRequest?._gasDefaultInput
      ? await loadGraphDocument(gasRequest._gasDefaultInput, requestOptions)
      : await loadDefaultSourceData();
    if (dataRevision === revision) addDocuments([result], {selectAdded: true});
  } catch (error) {
    if (dataRevision === revision) {
      addDocuments([{error: `Could not load default data. ${error.message}`}]);
    }
  } finally {
    defaultButton.disabled = false;
    defaultButton.textContent = 'Use default data';
  }
}

/**
 * Loads an explicit input document or shows the empty startup view.
 * @returns {Promise<void>} Resolves when the initial view is ready.
 */
async function initializeData() {
  const parameters = new URLSearchParams(gasRequest || window.location.search);
  if (!parameters.has('input')) {
    showSplash(emptyMessage, true);
    return;
  }
  showSplash('Loading graph…');
  const revision = dataRevision;
  try {
    const result = await loadGraphDocument(parameters.get('input'), requestOptions);
    if (dataRevision === revision) addDocuments([result], {initial: true});
  } catch (error) {
    if (dataRevision === revision) addDocuments([{error: error.message}], {initial: true});
  }
}

for (const engine of graphEngines) {
  const option = document.createElement('option');
  option.value = engine.id;
  option.textContent = engine.label;
  engineSelect.append(option);
}

engineSelect.addEventListener('change', () => {
  if (graphController.selectEngine(engineSelect.value)) renderYarnWall();
});
cameraMode.addEventListener('change', () => renderYarnWall());
document.getElementById('btn-fit-graph').addEventListener('click', graphController.fitToScreen);
particleToggle.addEventListener('change', () => graphController.setParticles(particleToggle.checked));

// Fly controls listen on window. Keep navigation keys inside the sidebar when using its controls.
const flyKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyF', 'KeyQ', 'KeyE',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
document.getElementById('paths_doc').addEventListener('keydown', event => {
  if (!graphNavigation.hidden && cameraMode.value === 'fly' && flyKeys.has(event.code)) event.stopPropagation();
});
hoverDirectionSelect.addEventListener('change', () => {
  graphController.setHoverDirection(hoverDirectionSelect.value);
});
graphSelect.addEventListener('change', () => {
  graphIndex = Number(graphSelect.value);
  restoreFilters();
  replaceAnchor(null);
  renderYarnWall(null);
});
backButton.addEventListener('click', () => {
  const previous = viewHistory.back();
  if (!previous) return;
  graphIndex = previous.graphIndex;
  restoreFilters(previous.filterExpression, previous.hiddenTypes);
  replaceAnchor(previous.anchor);
  renderYarnWall(previous.anchor);
});
defaultButton.addEventListener('click', () => useDefaultData());
document.getElementById('btn-home').addEventListener('click', () => { window.location.hash = ''; });
document.getElementById('btn-json-copy').addEventListener('click', async () => {
  const data = documents.length === 1 ? documents[0] : {graphs: graphs.map(entry => entry.graph)};
  try {
    await navigator.clipboard.writeText(JSON.stringify(data));
  } catch (error) {
    showDiagnostics([`Could not copy graph JSON. ${error.message}`]);
  }
});
filterInput.addEventListener('input', () => {
  clearTimeout(filterTimer);
  filterTimer = setTimeout(() => {
    const expression = filterInput.value;
    try {
      if (expression.trim()) liquidEngine.evalValueSync(expression, {});
    } catch (error) {
      console.warn('Invalid filter expression:', error);
      filterInput.dataset.yarnwall_filter_invalid = 'true';
      return;
    }
    restoreFilters(expression.trim() ? expression : '');
    renderYarnWall();
  }, 300);
});
window.addEventListener('hashchange', () => renderYarnWall());
window.addEventListener('keydown', event => graphController.setWillImpact(event.ctrlKey || event.metaKey));
window.addEventListener('keyup', event => graphController.setWillImpact(event.ctrlKey || event.metaKey));
window.addEventListener('blur', () => graphController.setWillImpact(false));
window.addEventListener('dragover', event => {
  if (event.dataTransfer?.types?.includes('Files')) event.preventDefault();
});
window.addEventListener('drop', async event => {
  event.preventDefault();
  const files = [...(event.dataTransfer?.files ?? [])];
  if (!files.length) return;
  const results = await Promise.all(files.map(async file => {
    try {
      return parseDocument(await file.text(), file.name);
    } catch (error) {
      return {error: error.message};
    }
  }));
  addDocuments(results, {selectAdded: true});
});

await initializeData();
