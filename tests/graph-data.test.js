import assert from 'node:assert/strict';
import test from 'node:test';

import { copyGraphData, createHoverTraversal, syncGraphFlag, linkStrength, linkDistance } from '../src/engines/graph-data.js';

test('simulation copies isolate coordinates and endpoint mutation from prepared data', () => {
  const prepared = {
    nodes: [{id: 'a', type: 'app', name: 'Alpha', impacted: true}],
    links: [{source: 'a', target: 'b', type: 'runson', hovered: true}]
  };
  const original = structuredClone(prepared);
  const graph = copyGraphData(prepared);
  graph.nodes[0].x = 42;
  graph.links[0].source = graph.nodes[0];
  graph.links[0].impacted = true;
  assert.deepEqual(prepared, original);
  assert.equal(graph.nodes[0].impacted, true);
  assert.equal(graph.links[0].hovered, true);
});

test('both engines retain declared isolated nodes and assign parallel render positions', () => {
  const nodes = [{id: 'unused'}, {id: 'a', name: 'Alpha'}, {id: 'b', name: 'Beta'}];
  const graph = copyGraphData({
    nodes,
    links: [{source: 'a', target: 'b'}, {source: 'b', target: 'a'}, {source: 'a', target: 'a'}]
  });
  assert.deepEqual(graph.nodes, nodes);
  assert.notEqual(graph.nodes[0], nodes[0]);
  assert.deepEqual(graph.links.map(link => [link.parallel, link.parallelCount, link.orientation]),
    [[0, 2, 1], [1, 2, -1], [0, 1, 1]]);
  assert.deepEqual(copyGraphData({nodes: [{id: 'unused'}], links: []}), {nodes: [{id: 'unused'}], links: []});
});

test('interaction updates match nodes by ID and retain simulation positions and endpoint objects', () => {
  const source = {id: 'a', x: 10, y: 20, z: 30};
  const target = {id: 'b', x: 40, y: 50, z: 60};
  const graph = {nodes: [source, target], links: [{key: 5, source, target}]};
  const prepared = {
    nodes: [{id: 'b', impacted: true}, {id: 'a', hovered: true}],
    links: [{key: 5, source: 'a', target: 'b', impacted: true, hovered: true}]
  };
  syncGraphFlag(graph, prepared, 'impacted');
  syncGraphFlag(graph, prepared, 'hovered');
  assert.equal(source.impacted, false);
  assert.equal(source.hovered, true);
  assert.equal(target.impacted, true);
  assert.equal(target.hovered, false);
  assert.deepEqual([source.x, source.y, source.z], [10, 20, 30]);
  assert.equal(graph.links[0].source, source);
  assert.equal(graph.links[0].target, target);
  assert.equal(graph.links[0].impacted, true);
  assert.equal(graph.links[0].hovered, true);
  prepared.nodes[0].impacted = false;
  prepared.links[0].impacted = false;
  syncGraphFlag(graph, prepared, 'impacted');
  assert.equal(target.impacted, false);
  assert.equal(graph.links[0].impacted, false);
});

test('missing prepared entries clear stale interaction flags', () => {
  const graph = {nodes: [{id: 'missing', impacted: true}], links: [{impacted: true}]};
  syncGraphFlag(graph, {nodes: [], links: []}, 'impacted');
  assert.equal(graph.nodes[0].impacted, false);
  assert.equal(graph.links[0].impacted, false);
});

test('node hover traces directed branches and cycles in both directions after endpoint mutation', () => {
  const links = [
    {source: 'before', target: '', directed: true},
    {source: '', target: 'after', directed: true},
    {source: 'after', target: 'leaf', directed: true},
    {source: 'leaf', target: 'after', directed: true},
    {source: '', target: 'peer', directed: false}
  ];
  let updates = 0;
  const hover = createHoverTraversal(links, () => updates++);
  for (const link of links) {
    link.source = {id: link.source};
    link.target = {id: link.target};
  }
  hover.setNode('');
  assert.deepEqual(hover.highlightedNodes, new Set(['', 'after', 'leaf']));
  assert.deepEqual(hover.highlightedLinks, new Set(links.slice(1, 4)));
  hover.setDirection('upstream');
  assert.deepEqual(hover.highlightedNodes, new Set(['', 'before']));
  assert.deepEqual(hover.highlightedLinks, new Set([links[0]]));
  hover.setNode(null);
  assert.equal(hover.highlightedNodes.size, 0);
  assert.equal(hover.highlightedLinks.size, 0);
  assert.equal(updates, 3);
});

test('link force strengths use explicit settings with independent defaults and impact precedence', () => {
  assert.equal(linkStrength({relation: 'runson'}), 0.1);
  assert.equal(linkStrength({settings: {strength: 1}}), 1);
  assert.equal(linkStrength({settings: {strength: 0.01}}), 0.01);
  assert.equal(linkStrength({impacted: true, settings: {strength: 0.01}}), 1);
  assert.equal(linkDistance({settings: {distance: 5}}), 5);
  assert.equal(linkDistance({settings: {distance: 0}}), 0);
  assert.equal(linkDistance({relation: 'runson'}), 50);
});
