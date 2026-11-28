import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

/**
 * Converts the historical example into the supported JGF document.
 * @param {object} original - The unchanged public reference fixture.
 * @returns {object} JGF graph and explicit named path sequences.
 */
export function migrateDefaultData(original) {
  const pair = (source, target) => JSON.stringify([source, target]);
  const implied = new Set(original.links_implied.map(([source, target]) => pair(source, target)));
  const nodes = Object.fromEntries(original.nodes_array.map(([id, type, label, metadata]) => [
    id, {label, metadata: {...metadata, style_refs: [type]}}
  ]));
  const edges = original.links_meta.map(({id, link: [source, target], type, metadata}) => {
    const settings = {};
    if (implied.has(pair(source, target))) settings.includeWithTarget = true;
    if (type === 'runson') Object.assign(settings, {strength: 1, distance: 5});
    if (type === 'indirect') settings.strength = 0.01;
    const refs = Object.hasOwn(original.style.link, type) ? [type] : [];
    return {id, source, target, relation: type, directed: metadata.directed,
      metadata: {...metadata, style_refs: refs, ...(Object.keys(settings).length ? {yarnwall: settings} : {})}};
  });
  const byPair = new Map(edges.map(edge => [pair(edge.source, edge.target), edge.id]));
  if (byPair.size !== edges.length || edges.some(edge => !edge.id)
      || [...implied].some(key => !byPair.has(key))) {
    throw new Error('The reference fixture has ambiguous or missing relationship identities');
  }

  /**
   * Expands the fixture's alternatives and nested components into concrete walks.
   * Component spans preserve the historical grouping for the sidebar.
   */
  function expand(pathId, active = new Set()) {
    if (active.has(pathId) || !Object.hasOwn(original.paths, pathId)) {
      throw new Error(`Invalid component path ${pathId}`);
    }
    let variants = [{nodes: [], components: []}];
    for (const part of original.paths[pathId].path) {
      const segments = (Array.isArray(part) ? part : [part]).flatMap(item =>
        typeof item === 'string' ? [{nodes: [item]}]
          : expand(item.path_id, new Set(active).add(pathId)).map(variant => ({
            ...variant, path: item.path_id
          })));
      variants = variants.flatMap(variant => segments.map(segment => ({
        nodes: [...variant.nodes, ...segment.nodes],
        components: segment.path === undefined ? variant.components : [
          ...variant.components, {path: segment.path, start: variant.nodes.length, length: segment.nodes.length}
        ]
      })));
    }
    return variants;
  }

  const paths = Object.entries(original.paths).flatMap(([id, path]) => expand(id).map((variant, index) => {
    const edgeIds = variant.nodes.slice(1).map((target, i) => {
      const edgeId = byPair.get(pair(variant.nodes[i], target));
      if (edgeId === undefined) throw new Error(`Missing edge in path ${id} at position ${i}`);
      return edgeId;
    });
    return {
      id: index === 0 ? id : `${id}#${index + 1}`,
      ...(index ? {group: id} : {}),
      label: path.name,
      comment: path.comment,
      unlisted: path.unlisted,
      metadata: path.metadata,
      nodes: variant.nodes,
      edges: edgeIds,
      ...(variant.components.length ? {components: variant.components} : {})
    };
  }));
  const styling = {version: '1.0.0'};
  for (const [kind, registry] of Object.entries(original.style)) {
    styling[kind === 'link' ? 'edge' : kind] = Object.fromEntries(
      Object.entries(registry).map(([name, attributes]) => [name, {attributes}])
    );
  }
  return {graph: {
    id: original._meta.id,
    label: original._meta.title,
    directed: true,
    metadata: {...original._meta, sourceSchema: original.$schema, styling, paths},
    nodes,
    edges
  }};
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const original = JSON.parse(readFileSync(new URL('../public/data/default_data.json', import.meta.url), 'utf8'));
  const migrated = JSON.stringify(migrateDefaultData(original), null, 2);
  writeFileSync(new URL('../public/data/default_jgf_data.json', import.meta.url), `${migrated}\n`);
}
