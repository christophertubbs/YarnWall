
# YarnWall

YarnWall is a browser-based tool for documenting and visualizing data flows at a level suitable for agile project work. It shows systems and data as a node-and-link diagram, alongside the described paths. The model is intentionally lightweight so teams can maintain it without cataloguing every system relationship.

Conceptually, a system is documented as a set of nodes and paths (sequencces of links between nodes). The intent is that paths denote the direction of data flowing through a system, and the inverse direction of the path can (usually) be inferred to be a dependency relationship--but you may find other ways to represent your system structure (whatever the representation, a consistent approach to recording relationships should be applied to the whole recorded structure). The goal is to produce a "good enough" operational picture of data flow and dependencies for high- to medium-level troubleshooting and developer familiarization. Cyclical relationships are possible, so the multi-link path is intended to represent the important proximate relationships to any node, rather than all downstream or upstream links and nodes.

YarnWall is a standalone JavaScript application built with Vite and D3.js. It is at an early prototype stage (package version 0.0.1); no production or demo instance is currently available. The data-flow model in stored in editable JSON files for rendering directly in the browser, rather than requiring a separate modeling service or database.

## Usage

The diagram shows the nodes and relationships from a JSON Graph Format (JGF)
document. The panel lists any named paths and links their nodes to the diagram.
With no input URL, YarnWall opens to a file drop screen. Click **Use default data**
to open the included Atlas Commerce sample.

- Drag nodes to adjust the layout.
- Use the scroll wheel to zoom the diagram.
- Click a node in 2D or follow a node link in the path panel to focus on paths
  containing it and nearby relationships. The selected node has a bold label.
- Use the home link in the path panel to clear the selected node.
- Use the Back arrow in Graph controls to restore the previous node selection,
  legend selection, or applied text filter. Back stays within the current page
  and is disabled until a view-changing selection has been made.
- Ctrl/Cmd-click a node to mark it and affected links in red. Click it again
  with the same modifier to clear that mark. The layout may shift as affected
  links pull more strongly on their nodes.
- Click a legend entry to hide that style category. The view splices links
  across hidden nodes to retain connectivity. Click the dimmed entry to restore it.
- Enter a Liquid expression such as `type == 'method'` or
  `metadata.owner == 'commerce'` to filter nodes.
- Use **Graph** to switch graphs when the document or dropped files contain
  several graphs. Use **Graph details** or focus a node to inspect its metadata.
- Drag and drop one or more JSON data files onto the window to load them (see below).
- Use the panel icon on the right to retract or reopen paths and graph controls.
  Press Escape while focused in the panel to close it. The graph fills the screen
  beneath the overlay, and closing the panel preserves its settings.
- Use **Graph engine** to switch between **D3 (2D)** and **3d-force-graph (3D)**.
  In either engine, hover a node to trace every outgoing link through the current
  view. Set **Hover direction** to **Upstream (feeds into)** to trace incoming
  links. In 2D, the nodes along the trace also get a blue outline.
  Node dragging, navigation, Ctrl/Cmd-click impact, filters, and sidebar hover
  remain available in both engines.
- In **3D navigation**, choose **Orbit** or **Fly** under **Camera mode**.
  Orbit supports drag to rotate, right-drag to pan, and scroll to zoom. In Fly,
  use **W/A/S/D** to move, **R/F** to rise or descend, **Q/E** to roll, and the
  arrow keys to look around. Drag the background to steer.
- Click a node in 3D to center the camera on it. Use **Fit to screen** to frame
  the current graph. **Link particles** move from source to target on directed
  links. They start off if the browser prefers reduced motion.

### Loading graph data

Open YarnWall with `?input=./data/your-graph.json` to load a JGF file by URL,
or drop one or more JSON files onto the page. Dropping a file adds its graphs
and opens its first graph. Each graph keeps its own identifiers, named styles,
and impact state. If a file fails validation, its diagnostic appears under
**Graph input messages** and other valid files in the same drop still load.

The default dataset is [public/data/default_jgf_data.json](public/data/default_jgf_data.json).
Choose **Use default data** from an empty or failed view to load it. Serve the
built site to load files by URL, or open the built page and drop a local file
when the browser blocks file URL requests.

## Dependencies

For use:

- Any modern browser

For building self-contained YarnWall charts or for development:

- Node.js 20.19+ (20.x) or 22.12+ and npm
  - D3.js
  - LiquidJS

The application does not require a database or other server-side service.

## Installation

Clone the repository, install its dependencies, and start the Vite development server:

```sh
git clone https://github.com/mattw-nws/YarnWall.git
cd YarnWall
npm install
npm run dev
```

Open the local URL printed by Vite in Firefox or your preferred browser. Vite
resolves imports such as `d3` and processes CSS and image imports. Opening the
source `index.html` directly or serving the repository root with Python will
produce module-loading errors because those imports need Vite's processing.

To serve a production build on port 8000, run these commands from the
repository root:

```sh
npm run build
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open `http://127.0.0.1:8000/`. You can also serve the built site with
`npm run preview` and open the URL it prints.

## Input format

YarnWall accepts JGF v2.1 documents with a single `graph` or a `graphs`
array. Within each graph, nodes are keyed by ID and relationships reference
those exact IDs. Named paths, reusable styles, and application-specific
details are carried in JGF metadata. [Input format and styling](doc/jgf-input.md)

The example has 115 nodes, 178 relationships, and 20 listed paths. It covers
a fictional system's source code, services, events, storage, tests, and
deployment. [Example metadata and migration](doc/default-data.md)

## Verification

Run `npm test` for validation, styles, migration, filtering, and engine
lifecycle tests, and `npm run build` for the production build.

## Getting help

For questions, bug reports, or feature requests, use the [GitHub issue tracker](https://github.com/mattw-nws/YarnWall/issues).

## Getting involved

Contributions can improve the data model, path filtering, visualization, and automated test coverage. See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidance.

### Graph engines

The **Graph engine** dropdown selects **D3 (2D)** (the default) or
**3d-force-graph (3D)**. Selecting a different engine removes the previous graph and
releases its simulation resources before rendering the current data with the new
engine. Selecting the active engine again leaves the graph in place.

To add an engine, implement the `GraphEngine`/`GraphInstance` contract documented
in [src/graph-controller.js](src/graph-controller.js) and register it in
[src/graph-engines.js](src/graph-engines.js); its label becomes a dropdown option.
Engines own their graph DOM and simulation resources and must release them in
`destroy()`. They receive prepared data and a shared node-click callback, and
provide impact, hover, and modifier-key updates. The 3D adapter lives in
[src/engines/force-graph-3d.js](src/engines/force-graph-3d.js) and uses
[3d-force-graph](https://github.com/vasturiano/3d-force-graph), Three.js, and
camera-facing text labels. It requires browser WebGL support. Node fill, radius,
and stroke become spheres with outlines; link stroke, width, and `marker-end`
become cylinders and directional cones. SVG `stroke-dasharray` is currently
rendered as a solid link in 3D. Impact and hover refresh the existing scene
without resetting its camera. Switching away releases animation, controls,
scene resources, and the WebGL context.

Run `npm test` for lifecycle tests and `npm run build` for the production build.

----

## Open source licensing info

1. [TERMS](TERMS.md)
2. [LICENSE](LICENSE)

----

## Credits and references

- [D3.js](https://d3js.org/) is used to render and interact with the graph.
- [Vite](https://vite.dev/) provides the development server and production build.
