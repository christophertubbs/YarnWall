import assert from 'node:assert/strict';
import test from 'node:test';

import {parseDocument, readDocument} from '../src/data.js';
import {prepareGraph} from '../src/graph-view.js';
import {applyNodeFilters} from '../src/filters.js';
import {linkStyle} from '../src/engines/graph-data.js';

const biomes = {
  id: 'estuary', label: 'Estuary', directed: false,
  metadata: {survey: {dates: ['2026-04-12'], partial: null}},
  nodes: {
    'brackish>water': {label: 'Water', metadata: {depths: [1, 3], visible: false}},
    saltmarsh: {label: 'Water'},
    '': {label: ''},
    ['__proto__']: {},
    lagoon: {},
    dunes: {}
  },
  edges: [
    {id: 'salt', source: 'brackish>water', target: 'saltmarsh', relation: 'mixes'},
    {id: 'tide', source: 'brackish>water', target: 'saltmarsh', relation: 'flows', directed: true,
      label: 'Incoming tide', metadata: {time: {scale: 'hour'}}},
    {source: 'saltmarsh', target: 'saltmarsh', label: 'Pools'},
    {source: 'saltmarsh', target: '', directed: true},
    {source: '', target: 'brackish>water', directed: true},
    {source: 'lagoon', target: 'dunes'}
  ]
};

test('external graph retains isolated and disconnected nodes, multiedges, cycles, exact IDs and metadata', () => {
  const source = {graph: biomes};
  const {document, graphs: [graph], warnings} = parseDocument(JSON.stringify(source), 'Biomes');
  assert.deepEqual(document, source);
  assert.deepEqual(warnings, []);
  const view = prepareGraph(graph, null);
  assert.equal(view.nodes.length, 6);
  assert.equal(view.links.length, 6);
  assert.deepEqual(view.nodes.slice(0, 2).map(node => [node.id, node.name, node.style.fill]), [
    ['brackish>water', 'Water', '#7f7f7f'], ['saltmarsh', 'Water', '#7f7f7f']
  ]);
  assert.deepEqual(view.nodes[0].metadata, biomes.nodes['brackish>water'].metadata);
  assert.deepEqual(view.links.slice(0, 2).map(link => [link.id, link.directed]), [['salt', false], ['tide', true]]);
  assert.equal(view.links[1].label, 'Incoming tide');
  assert.deepEqual(view.links[1].metadata, biomes.edges[1].metadata);
  assert.equal(view.links[2].source, view.links[2].target);
  assert.equal(view.nodes[2].name, '');
  assert.deepEqual(prepareGraph(graph, '__proto__').nodes.map(node => node.id), ['__proto__']);
  assert.deepEqual(prepareGraph(graph, '').links.map(link => link.key), [3, 4]);
  const reverse = prepareGraph(graph, 'saltmarsh', new Set(['saltmarsh']));
  assert.deepEqual(new Set(reverse.links.filter(link => link.impacted).map(link => link.key)), new Set([0, 2, 3]));
});

test('JGF envelopes and oneOf graph variants follow the supplied schema for empty cases', () => {
  assert.equal(readDocument({}).graphs.length, 0);
  assert.equal(readDocument({graphs: []}).graphs.length, 0);
  for (const graph of [{edges: []}, {hyperedges: []}, {directed: true, hyperedges: []},
    {nodes: {}, edges: [], directed: false}, {directed: false, hyperedges: [{nodes: []}]},
    {directed: false, hyperedges: [{source: [], target: []}]}]) {
    assert.equal(readDocument({graph}).graphs[0].links.length, 0);
  }
  for (const graph of [{}, {nodes: {}}, {directed: true}, {directed: false}, {edges: [], hyperedges: []},
    {directed: false, hyperedges: []}]) {
    assert.throws(() => readDocument({graph}), /graph.*(?:oneOf|schema)/);
  }
});

test('graphs have separate identity, topology and style scopes even when IDs overlap', () => {
  const colored = fill => ({
    id: 'same', nodes: {a: {metadata: {style_refs: ['custom']}}}, edges: [],
    metadata: {styling: {version: '1.0.0', node: {custom: {attributes: {fill}}}}}
  });
  const {graphs} = readDocument({graphs: [colored('red'), colored('blue')]});
  assert.deepEqual(graphs.map(graph => graph.nodesById.get('a').style.fill), ['red', 'blue']);
  assert.equal(graphs[0].nodesById.get('a').id, graphs[1].nodesById.get('a').id);
  assert.equal(prepareGraph(graphs[0], null, new Set(['a'])).nodes[0].impacted, true);
  assert.equal(prepareGraph(graphs[1], null).nodes[0].impacted, false);
});

test('directed and undirected hyperedges retain membership, orientation and identity', () => {
  const nodes = {a: {}, b: {}, c: {}, ['@hyperedge:0']: {}};
  const joined = {id: 'joined', label: 'Incoming tides', source: ['a', 'b'], target: ['c'], metadata: {data: [1]}};
  const directed = {nodes, hyperedges: [joined],
    metadata: {paths: [{id: 'water', nodes: ['a', 'c'], edges: ['joined']}]}};
  const joinedWithoutDirection = {id: 'mixed', nodes: ['a', 'c', 'b']};
  const undirected = {nodes, directed: false, hyperedges: [joinedWithoutDirection],
    metadata: {paths: [{id: 'mix', nodes: ['c', 'a'], edges: ['mixed']}]}};
  const directedFormWithFalseFlag = {...directed, directed: false};
  const {graphs, document} = readDocument({graphs: [directed, undirected, directedFormWithFalseFlag]});
  assert.equal(graphs[2].graph.directed, false);
  assert.ok(graphs[2].links.every(edge => edge.directed));
  assert.equal(document.graphs[0].hyperedges[0], joined);
  assert.equal(document.graphs[1].hyperedges[0], joinedWithoutDirection);
  const hub = graphs[0].nodes.find(node => node.synthetic);
  assert.notEqual(hub.id, '@hyperedge:0');
  assert.deepEqual(graphs[0].links.map(edge => [edge.source, edge.target, edge.directed]), [
    ['a', hub.id, true], ['b', hub.id, true], [hub.id, 'c', true]
  ]);
  assert.equal(graphs[0].paths.list[0].steps[0].length, 2);
  assert.ok(graphs[1].links.every(edge => !edge.directed));
  assert.equal(prepareGraph(graphs[0], 'a').links.length, 3);
  assert.equal(prepareGraph(graphs[0], 'b').links.length, 3);
  assert.deepEqual(prepareGraph(graphs[0], null, new Set(['c'])).links.map(edge => edge.impacted), [false, false, false]);
});

test('fatal graph and path diagnostics include the affected record and property', () => {
  for (const [document, expected] of [
    [{graph: {}, graphs: []}, /either graph or graphs/],
    [{graphs: [null]}, /graphs\[0\].*object/],
    [{graph: {nodes: [], edges: []}}, /nodes.*object/],
    [{graph: {nodes: {a: {id: 'a'}}, edges: []}}, /nodes\["a"\].id.*unknown/],
    [{graph: {edges: [{target: 'a'}]}}, /edges\[0\].source.*required/],
    [{graph: {edges: [{source: 'a', target: 'b'}]}}, /edges\[0\].source.*unknown node "a"/],
    [{graph: {...biomes, edges: [{...biomes.edges[0]}, {...biomes.edges[0]}]}}, /edges\[1\].id.*duplicate/],
    [{graph: {nodes: {a: {}}, hyperedges: [{source: ['a'], target: [1]}]}}, /target\[0\].*string/],
    [{graph: {directed: false, hyperedges: [{nodes: []}, {source: [], target: []}]}},
      /hyperedges\[1\].nodes.*required/],
    [{graph: {directed: true, hyperedges: [{nodes: []}]}}, /hyperedges\[0\].source.*required/],
    [{graph: {...biomes, metadata: {paths: {}}}}, /metadata.paths.*array/],
    [{graph: {...biomes, metadata: {paths: [{id: 'p', nodes: ['unknown']}]}}}, /paths\[0\].nodes\[0\].*unknown/],
    [{graph: {...biomes, metadata: {paths: [{id: 'p', nodes: ['brackish>water', 'saltmarsh']}]}}}, /edges\[0\].*ambiguous/],
    [{graph: {...biomes, metadata: {paths: [{id: 'p', nodes: ['saltmarsh', 'brackish>water'], edges: ['tide']}]}}}, /edges\[0\].*order/],
    [{graph: {...biomes, metadata: {paths: [{id: 'p', nodes: [''], edges: ['salt']}]}}}, /paths\[0\].edges.*consecutive/],
    [{graph: {...biomes, metadata: {paths: [{id: 'p', nodes: [''], components: [{}]}]}}}, /components\[0\].*span/]
  ]) {
    assert.throws(() => readDocument(document, 'Import'), expected);
  }
  assert.throws(() => parseDocument('?', 'My file'), /My file: malformed JSON/);
});

test('style precedence is defaults, registry wildcard, ordered inherited names, then inline and UI', () => {
  const metadata = {
    paths: [{id: 'p', nodes: ['a', 'b'], edges: ['edge'], style_refs: ['hover'], style: {stroke: 'orange'}}],
    styling: {
      version: '1.0.0',
      node: {
        '*': {attributes: {fill: 'blue', r: 6}},
        base: {attributes: {stroke: 'green', r: 9}},
        size: {extends: 'base', attributes: {r: 12}},
        outline: {extends: 'base', attributes: {'stroke-dasharray': '2 4'}},
        ['__proto__']: {attributes: {opacity: 0}}
      },
      edge: {'*': {attributes: {'marker-end': false}}, lane: {attributes: {stroke: 'teal', 'stroke-width': 0}}},
      path: {'*': {attributes: {opacity: 0.5}}, hover: {attributes: {'stroke-width': 5}}}
    }
  };
  const styled = {graph: {
    metadata,
    nodes: {
      a: {metadata: {style_refs: ['size', 'outline', '__proto__'], style: {r: 0}}},
      b: {metadata: {kind: 'size', style_refs: ['size', 'outline', 'size']}},
      c: {metadata: {kind: 'base'}},
      d: {metadata: {kind: 'other'}}
    },
    edges: [{id: 'edge', source: 'a', target: 'b', relation: 'lane', metadata: {style_refs: ['lane']}}]
  }};
  const {document, graphs: [graph], warnings} = readDocument(styled);
  assert.deepEqual(warnings, []);
  assert.equal(graph.nodesById.get('a').style.r, 0);
  assert.equal(graph.nodesById.get('a').style.stroke, 'green');
  assert.equal(graph.nodesById.get('a').style.opacity, 0);
  assert.equal(graph.nodesById.get('a').style.fill, 'blue');
  assert.equal(graph.nodesById.get('b').style.r, 12);
  assert.equal(graph.nodesById.get('c').style.r, 6);
  assert.equal(graph.nodesById.get('c').style, graph.nodesById.get('d').style);
  assert.equal(graph.links[0].style['marker-end'], false);
  assert.equal(graph.links[0].style['stroke-width'], 0);
  assert.deepEqual(graph.paths.list[0].style, {opacity: 0.5, 'stroke-width': 5, stroke: 'orange'});
  assert.equal(linkStyle({...graph.links[0], hovered: true, impacted: true, pathStyle: graph.paths.list[0].style}).stroke, 'red');
  assert.equal(document.graph.edges[0].id, 'edge');
  assert.deepEqual([graph.links[0].source, graph.links[0].target], ['a', 'b']);
});

test('invalid styling is diagnosed while a usable style falls back through valid layers', () => {
  const metadata = {
    styling: {version: '1.0.0', node: {
      '*': {attributes: {fill: 'green', onload: 'ignored', stroke: 'url(https://example.invalid/image)'}},
      parent: {extends: 'missing', attributes: {}},
      child: {extends: 'parent', attributes: {}},
      a: {extends: 'b', attributes: {r: 10}},
      b: {extends: 'a', attributes: {}},
      illegal: {extends: '*', attributes: {}},
      malformed: {attributes: []}
    }, path: []}
  };
  const {warnings, graphs: [graph]} = readDocument({graph: {
    metadata, nodes: {x: {metadata: {style_refs: ['child', 'a', false], style: {r: null}}},
      y: {metadata: {style_refs: 'bad', style: []}}}, edges: []
  }});
  for (const expected of [/onload/, /unsupported.*value/, /missing parent/, /cyclic inheritance/,
    /other than "\*"/, /malformed/, /styling.path/, /unknown or invalid/, /style_refs.*array/,
    /"x".*style\["r"\]/, /"y".*style.*attributes object/]) {
    assert.ok(warnings.some(message => expected.test(message)), expected.toString());
  }
  assert.equal(graph.nodesById.get('x').style.fill, 'green');
  assert.equal(graph.nodesById.get('x').style.r, 5);
  assert.equal(graph.nodesById.get('x').style.stroke, 'white');
  const version = readDocument({graph: {metadata: {styling: {version: '2'}}, edges: []}});
  assert.match(version.warnings[0], /1\.0\.0/);
});

test('filter healing follows edge direction and retains parallel identities across opaque IDs', () => {
  const {graphs: [graph]} = readDocument({graph: {
    directed: false,
    nodes: {a: {}, 'a>b': {}, 'b>c': {}, c: {}, hidden: {metadata: {omit: true}}},
    edges: [
      {id: 'direct', source: 'a', target: 'b>c', directed: true},
      {id: 'parallel', source: 'a', target: 'b>c', directed: true},
      {id: 'different', source: 'a>b', target: 'c', directed: true},
      {id: 'in', source: 'hidden', target: 'a', metadata: {condition: 'start', distance: 12}},
      {id: 'out', source: 'hidden', target: 'c', directed: true, metadata: {condition: 'end', ['__proto__']: 0}},
      {id: 'loop', source: 'hidden', target: 'hidden'}
    ]
  }});
  const prepared = prepareGraph(graph, null, new Set(['a']));
  applyNodeFilters(prepared, ["metadata.omit != true"]);
  assert.deepEqual(prepared.links.filter(link => !link.derived).map(link => link.id), ['direct', 'parallel', 'different']);
  assert.deepEqual(prepared.links.filter(link => link.derived).map(link => [link.source, link.target, link.directed, link.impacted]),
    [['a', 'c', true, true]]);
  const derived = prepared.links.find(link => link.derived);
  assert.deepEqual({...derived.metadata}, {condition: 'end', distance: 12, ['__proto__']: 0});
  assert.deepEqual(graph.links.find(link => link.id === 'in').metadata, {condition: 'start', distance: 12});
  assert.equal(graph.links.length, 6);
});
