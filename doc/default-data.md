# Metadata-rich example data

[The default JGF dataset](../public/data/default_jgf_data.json) models the
fictional Atlas Commerce system. Its 115 nodes and 178 directed relationships
cover source ownership, function calls, class dependencies, inheritance,
interfaces, databases, events, deployment, tests, and operations. Click
**Use default data** on the opening screen or drop the file into the viewer.

Both graph engines support the sample. The legend uses explicit style references,
including `class`, `method`, and `function`. A text filter can use
`type == 'class'` or filter by domain metadata with `metadata.owner == 'commerce'`.
The sample's `planned_views` metadata records design examples for semantic
projections and saved views.

## Legacy migration

[The original fixture](../public/data/default_data.json) and its
[companion schema](../public/data/default_data.schema.json) remain available for
verification. `node scripts/migrate-default-data.mjs` regenerates the JGF file.

| Original field | JGF location and meaning |
| --- | --- |
| `_meta.id`, `_meta.title` | `graph.id`, `graph.label` |
| `_meta`, `$schema` | All dataset metadata under `graph.metadata`, with the original schema reference in `sourceSchema` |
| `nodes_array` ID, label, metadata | Key, `label`, and `metadata` in `graph.nodes` |
| Node render type | Explicit `node.metadata.style_refs` |
| `links_meta` ID and pair | `edge.id`, `edge.source`, and `edge.target` |
| Edge type and direction | `edge.relation` retains the legacy type, `edge.directed` retains direction, and the original semantic `metadata.relationship` remains available |
| Edge appearance and layout | Explicit `edge.metadata.style_refs` and, where applicable, numeric layout settings in `edge.metadata.yarnwall` |
| `links_implied` | `includeWithTarget` on the corresponding explicit relationship |
| `paths` | 153 concrete relationship walks in `graph.metadata.paths`, grouped into the original 150 paths, 20 of them listed |
| Path alternatives and component | Grouped concrete walks retain alternative branches. A component span retains the reusable payment subpath in the sidebar. |
| `style.node`, `style.link` | Named definitions with `attributes` in `graph.metadata.styling.node` and `.edge` |

The migrated relationships include every pair used by the original paths and
the implied configuration relationship. The [migration tests](../tests/default-data.test.js)
compare identifiers, endpoints, direction, metadata, style definitions, path
variants, and rendered anchor and impact behavior.

## Node metadata

Each JGF node is keyed by ID. This entry shows a few of the fields in the
sample's `method:OrderService.placeOrder` node.

```json
{
  "label": "OrderService.placeOrder()",
  "metadata": {
    "style_refs": ["method"],
    "kind": "method",
    "domain": "orders",
    "owner": "commerce",
    "service": "service:orders",
    "layer": "domain",
    "code": {
      "declaring_class": "class:OrderService",
      "module": "module:orders-domain"
    }
  }
}
```

Full records also include descriptions, tags,
classification, lifecycle, criticality, documentation, and provenance. Use
namespaced IDs rather than display labels for joins. For example,
`PaymentService.authorize()` and `SandboxPaymentGateway.authorize()` have
different IDs despite sharing a method name.

Common fields deliberately use the same names on nodes, edges, and paths:

- `dataset`: Stable dataset identifier.
- `kind`: Semantic record kind. The sample uses the same name for many style references.
- `description`: Human-readable context for inspection.
- `domain`, `owner`, `service`, `layer`, `environment`: Grouping dimensions.
  `service` is a node ID or `null`; `owner` and `domain` join the catalogs under graph metadata.
- `classification`, `criticality`, `lifecycle`, `tags`: Filtering and annotation
  fields with consistent vocabularies. Classification is modeled information
  sensitivity, not an access-control mechanism implemented by YarnWall.
- `provenance`: Explicit synthetic status, verification status, and confidence.
  `null` confidence means no source analysis or observation supports a score.

Code nodes add `source` and `code`. Source records contain the fictional
repository, relative path, revision, symbol, and internally coherent line ranges.
Methods point to their declaring class; symbols point to their module. Callables
include signatures, parameter descriptions/types, sensitivity hints, return
types, error contracts, purity, and side effects. Complexity measurements remain
`null` rather than fabricated.

Other node types carry their own details:

- Services/deployments: Routes, protocols, readiness checks, resource requests,
  rollout strategy, observability names, and illustrative operational targets.
- Data resources: Entities, field types/classification, retention, encryption,
  cache keys, and consistency context.
- Events/contracts: Versioned envelope fields, topic names, complete example
  envelopes, deduplication keys, and compatibility policy. Contract source paths
  describe fictional files; they are not additional schemas shipped here.
- Tests: Target node IDs, intended cases, and explicitly unexecuted status. These
  are sample graph entities, not evidence that those tests exist or passed.

## Edge metadata and direction

Each JGF edge has an ID, source, target, relation, direction, and metadata.
For example, the hosting edge preserves `relation: "runson"` from the earlier
type label and `metadata.relationship: "runs_on"` from the semantic data.
The named edge style sets appearance independently.

| Relationship | Direction |
| --- | --- |
| `calls` | Caller → callee |
| `contains` / `declares` | Owner → owned module / declared symbol |
| `depends_on` | Dependent → dependency |
| `extends` / `implements` | Subclass → base / implementation → interface |
| `runs_on` | Workload → hosting resource |
| `reads`, `writes`, `accesses` | Reader/writer → data resource |
| `publishes` | Producer → event |
| `delivers` | Event → broker, or broker → subscribed callable |
| `tests` / `validates_contract` | Test or contract → subject |
| `configures` | Configuration → configured consumer |

Calls include transport, awaiting, timeouts, side effects, retry policy, and
idempotency expectations. Conditional compensation calls have explicit
conditions so a future inspector does not mistake them for the successful
checkout path. Data-access edges distinguish reads/writes, transaction scope,
and sensitive fields. Messaging edges identify event type, schema version,
routing key, exchange, subscription, delivery guarantees, and deduplication.

The sample uses 130 unlisted supporting paths to expose structural, deployment,
and verification relationships near a selected node. Their `metadata.edge_id`
points to the relationship they describe. The configuration link uses
`includeWithTarget` to keep checkout configuration visible alongside order
placement.

## Future class/function views

For a callable view, select `function` and `method` nodes and `calls` edges.
For an explicit class view, select `class` and `interface` nodes and class-level
`depends_on`, `extends`, and `implements` relationships.

For a projected class view, each call edge supplies
`metadata.projection.source_class` and `target_class`, with corresponding module
and service references. A future implementation can group method calls by
declaring-class pairs, omit intra-class calls, aggregate counts, and retain the
original edge IDs and evidence. Free functions have no declaring class and must
be handled explicitly rather than assigned a fabricated class. Keep projected
calls distinct from explicit constructor/interface dependencies.

The current node filter heals links across removed nodes. That behavior retains
connectivity but is **not** a semantic class-dependency projection: it can splice
through declarations, infrastructure, or shared brokers. Future views should
select relationship categories and ownership mappings deliberately.

Similarly, a shared event broker does not imply that every event reaches every
consumer. Use routing keys, event contracts, subscription bindings, and focused
scenario paths to preserve messaging meaning when grouping services.

## Verification

Run `npm test` to verify both fixtures and the application mapping. For the
supported JGF fields, validation rules, and renderer behavior, see the
[input format guide](jgf-input.md).
