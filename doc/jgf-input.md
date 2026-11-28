# JSON Graph Format input

YarnWall uses JGF v2.1. Load one graph with `{"graph":{...}}`, or place
separate graphs in `{"graphs":[...]}`. Node keys and relationship IDs are
scoped to the graph. Dropping multiple files adds their graphs in file order.
Copying JSON preserves the original document when one file is loaded and uses
a `graphs` envelope when several files are loaded.

A graph can contain an `edges` array or a `hyperedges` array. An empty graph
can use `"edges": []`. The schema's `oneOf` requires exactly one matching
graph shape. A graph with neither relationship array matches multiple
branches, as does `{"directed":false,"hyperedges":[]}`. [JGF v2.1 schema](https://github.com/jsongraph/json-graph-specification/blob/master/json-graph-schema_v2.json)

Nodes live in a map keyed by ID. A node's label defaults to its key when
omitted. Each edge references a declared source and target. It can have an ID,
label, relation, direction, and arbitrary object-valued metadata. An edge
inherits the graph's direction when it omits its own. Direction defaults to
`true` when both are absent. Self-loops, parallel relationships, disconnected
components, and isolated nodes have their own representations in both engines.

A directed-form hyperedge uses arrays of source and target IDs. Its incidence
links follow those roles even when the graph's direction flag is false, a
combination the schema permits. An undirected-form hyperedge uses a `nodes`
array and requires graph-level `directed: false`. A graph uses one form
throughout its hyperedges array. Both engines show a hyperedge as a labeled junction with incidence links to
its members. The original endpoint arrays and metadata stay intact in the
copied JSON.

## Named styles

The graph's `metadata.styling` holds the `node`, `edge`, and `path`
registries. A definition's `attributes` object contains its appearance.
An optional `extends` names a parent in the same registry. The parent
must exist and may not be `"*"`.

```json
{
  "graph": {
    "label": "A tidal inlet",
    "directed": false,
    "metadata": {
      "styling": {
        "version": "1.0.0",
        "node": {
          "*": {"attributes": {"r": 6}},
          "water": {"attributes": {"fill": "#0e7490"}},
          "estuary": {"extends": "water", "attributes": {"r": 8}}
        },
        "path": {
          "tide": {"attributes": {"stroke": "#eab308", "stroke-width": 5}}
        }
      },
      "paths": [
        {"id": "high-tide", "nodes": ["bay", "marsh"], "edges": ["inlet"], "style_refs": ["tide"]}
      ]
    },
    "nodes": {
      "bay": {"label": "Bay", "metadata": {"style_refs": ["estuary"]}},
      "marsh": {"label": "Marsh"}
    },
    "edges": [{"id": "inlet", "source": "bay", "target": "marsh"}]
  }
}
```

Each element begins with the application's neutral defaults, then receives
its registry's `"*"` style. YarnWall resolves each name in `style_refs` in
order, applying its ancestor chain before the named definition. Finally,
the element's inline `style` overrides any earlier values. Merges are shallow.
Nodes and relationships place these fields in their metadata. Paths put
them directly on the path entry. The first resolved non-wildcard node style
names the legend category and is available as `type` in Liquid filters.
Unstyled nodes use the `default` category. Query graph-specific metadata with
expressions such as `metadata.habitat == 'estuary'`.

| Where | Supported attributes |
| --- | --- |
| Nodes | `fill`, `stroke`, `stroke-width`, `stroke-dasharray`, `stroke-linecap`, `stroke-linejoin`, `opacity`, `fill-opacity`, `stroke-opacity`, `r` |
| Edges | The same attributes except `r`, plus `marker-end` |
| Paths | The same appearance attributes as edges, excluding `marker-end` |

Paint accepts named colors, hexadecimal colors, supported RGB/HSL syntax, or
`none`. Widths and radii are nonnegative numbers in scene units. Opacities
range from 0 to 1. Arrow markers use `true`, `false`, or `"none"`. Direction
takes precedence over the marker toggle. URL references, arbitrary SVG
attributes, and null attribute values produce recoverable warnings. Invalid
definitions and references are skipped, while valid attributes and layers
remain in effect. Malformed graph shapes and invalid graph or path references
reject the document. **Graph input messages** includes the affected locations.

In 3D, radius, fill, outline, stroke opacity, width, and arrows map to Three.js
scene objects. SVG dash patterns, line caps and joins, and edge fill are
specific to 2D. Impact and path hover temporarily override appearance in both
engines. Hover clears when the pointer leaves the path.

## Named paths and navigation

`graph.metadata.paths` contains an optional array of entries. Each entry has
a string `id`, a nonempty ordered `nodes` array, and an optional `edges`
array with one relationship ID per step. If `edges` is omitted, each step
must identify a unique binary edge by its consecutive nodes. Specify edge
IDs for parallel relationships and hyperedge steps. For directed edges, a
path must follow the recorded direction. Undirected edges can be crossed in
either order. Labels and descriptions can be provided with `label` and
`comment`, and `unlisted: true` hides an entry from the sidebar. Optional
`group` strings present alternative concrete walks in one sidebar section.
Optional `components` give a reusable walk's matching span as `{path, start,
length}` with zero-based node positions.

A path's resolved appearance is applied to its edges while hovering over
that path in the sidebar. Shared edges keep their own appearance when no
path is hovered. Ctrl/Cmd-click marks a node and the downstream part of its
paths as impacted. Outside named paths, focus shows incident relationships,
and impact follows outgoing relationships or either direction of an
undirected edge. Legend and text filters can display derived links across
hidden nodes. Copying JSON preserves the declared graph.

The optional edge metadata object `yarnwall` holds generic view settings.
`includeWithTarget: true` keeps the edge present when its target appears in a
focused view. It also lets a marked source propagate impact to its target.
Nonnegative `strength` and `distance` set the force parameters for the edge.
These settings preserve the historical layout and implied visibility of the
sample. Edge `relation` and arbitrary metadata do not set layout, style, or
traversal behavior.

## Changes from the former input

Supply grouped data as a JGF `graphs` array or drop separate documents.
Recursive legacy `files` imports and cross-file merging are retired since
each JGF graph owns its references and styling. Missing endpoints produce a
diagnostic where the former viewer could synthesize placeholder nodes.
Filters retain isolated matches and display all relevant paths even when
an earlier path has no visible nodes. Impact stays attached to its graph
and node ID through filters and engine changes. [Default dataset migration](default-data.md)
