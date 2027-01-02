# Architecture

LithicAnalyst is a static web application (TypeScript + three.js) that builds into one
self-contained HTML file. All processing happens in the browser; nothing is uploaded.

```
ui/       header, toolbar, sidebar, dialogs, help (about, shortcuts), languages (depends on everything below)
tools/    interaction tools: select, draw arrow, draw curve, relation, sequence … (one module each); surface snapping
render/   three.js viewer, raking light, mesh shading, arrow and curve layers
core/     data model, fields, commands + undo history, project format   (no DOM, no three.js)
compute/  pure geometry on typed arrays: curvature, surface paths, vertex welding, hashing
io/       PLY / STL / OBJ import, IGES vectors, CSV and project export, autosave, file saving and file handles
──────────────────────────── project file (docs/project-format.md) ────────────────────────
analysis  outside this repository (R, Python, …) reads the CSV or the project file
```

## Rules that keep it extensible

1. **`core/` and `compute/` never import the DOM or three.js.** They are tested in Node
   (`npm test`) and can be reused by a command-line tool or another front end.
2. **Every change to project data is a Command** (`core/commands.ts`), executed through
   `store.history`. Undo/redo, autosave and change notifications follow automatically.
   UI code calls the functions in `core/actions.ts`, never the store's `_` methods.
3. **Stored coordinates are always original file coordinates.** The viewer re-centres the
   mesh for float precision (`LoadedMesh.offset`) and lifts arrows off the surface for
   display; neither touches the data.
4. **Fields live in one list** (`core/fields.ts`). The inspector, list summaries, colour modes
   and CSV columns are generated from it; adding a field there carries it through the app.
   `numberKeys` / `shiftNumberKeys` give a field the number keys (or Shift + number keys) of the
   selected item: 1 to 9, then 0 for a tenth choice (`optionKey`, `keyIndex`; the help shows "1 – 9 · 0"). A field that follows another is set through `withAttribute` (the termination
   is `na` and locked, `fieldLocked`, while the completeness says it is missing, and its default `feather` again after that), which
   `setScarAttribute` applies in one undo step. An option marked `legacy` is read and shown but
   no longer offered (`offeredOptions`); a field with `allowCustom` also takes the user's own
   text, stored as the value (`customValue`, `isCustomValue`), and the number key after its
   options opens the box for it (`Sidebar.openCustomType`; suggestions from `App.customValues`:
   this specimen and the folder's project files already in `ProjectIndex`). A default is what a new object starts with, not what
   a file lacks: `parseScar` reads a scar without a termination as one with an empty one. `fillTerminations` fills those in
   (`terminationToFill`), in one `UpdateScarsCommand`.
5. **Tools implement one interface** (`tools/tool.ts`) and are registered with the
   `ToolController`. The controller listens on the viewport in the capture phase, so a tool
   can claim a press before the camera controls see it.
6. **Interface text lives in `ui/strings.ts`** (the labels of fields and options in
   `core/fields.ts`) with English and Chinese for every key; a further language has a property of
   its own where it is translated, and English stands in where it is not (`t`, `tl`). Keep the
   interface lean: labels and controls, no explanatory paragraphs. The texts go to a spreadsheet
   and back with `npm run i18n` (see "Interface text" below).

## Mesh geometry

`compute/meshGeometry.ts` holds whole-mesh geometry on typed arrays, each function with
known-answer tests (boxes, icospheres, open and non-manifold meshes in
`tests/meshGeometry.test.ts`):

* `surfaceArea`, `signedVolume` (divergence theorem; meaningful only for closed meshes);
* `buildEdges` (undirected edges with triangle counts) and `meshTopology`: boundary edges,
  boundary loops, non-manifold edges, connected pieces, `closed`;
* `vertexPca` (every vertex counted once) and `areaWeightedPca` (the surface itself, exact
  second moments of each triangle);
* `fitPlane`: total least-squares plane of a point set (direction of least variance);
* `intersectPlane`: the section of the mesh by a plane, as polylines;
* `partitionFaces`: connected regions of triangles separated by a set of mesh edges.

`compute/linalg.ts` has the symmetric 3×3 eigen solver they share. On a 2-million-triangle
scan the slowest of these (`buildEdges`) takes a few hundred milliseconds, so callers run them
off the interaction path (after loading, in idle time or a worker), never per pointer move.

## Curves and snapping

* `compute/surfacePath.ts` (pure): feature strength per vertex from signed mean curvature
  (ridge = convex, valley = concave), a lazily expanded Dijkstra search over mesh edges whose
  weights drop on features (`PathSearch`, live-wire style: the frontier is kept, so following
  the cursor is cheap), snapping a picked vertex onto a nearby crest, and `relaxPath`, which
  pulls a traced chain taut along the surface while holding feature points. Curve points snap with
  `snapToFeature`, which climbs along a feature to its most pronounced place; things that are points (the
  technological axis's start, fixed landmarks) with `snapToFeaturePoint`, which keeps abreast of the press: it takes
  the feature from `snapToFeature`, then the nearest vertex of its band, then goes uphill across it only.
* `tools/surfaceSnap.ts` ties these to one loaded mesh: adjacency and curvature come from the
  `CurvatureService` at the shading scale (what you see is what snaps), closest points from the BVH.
* `compute/curveFollow.ts` (pure): a line drawn along a curve there already is goes on that curve, point for point, so that both take the same mesh edges; two
  neighbouring scars, each outlined along the ridge they share, would otherwise leave slivers of surface between their lines. `CurveRails` finds the curves' points
  by place; `followCurves` takes a traced chain of mesh vertices and says which stretches go on a curve and which their own way; `followedPoints` makes the points. A
  stretch goes on a curve when it is no further from it than `CURVE_FOLLOW_EDGES` (2) mean edge lengths or `CURVE_FOLLOW_SIZE_PCT` (3) % of the specimen's size S
  (`specimenSize`), whichever is more: a hand strays as far on a fine mesh, where two edges are next to nothing, as on a coarse one. The other lengths are given for
  two edges and grow with that distance (`CurveRails.unit`). It has to stay that near for three times as long (`CURVE_FOLLOW_MIN_EDGES`, 6), along the line and along
  the curve: a line that only crosses keeps its way. One that goes from a point of the curve to another and never leaves its side goes on it however short. It comes
  to the curve and leaves it over half as much again as the distance (`EASE_EDGES`, 3), sooner where they meet, and the nearest place on the curve may not jump by
  more than three times it (`JUMP_EDGES`, 6) from one point to the next (the curve's other side is another run). A mesh that is not closed has no S: two edges alone
  hold. So they do on a generic specimen (`railsFor`): engraved lines side by side may lie closer than 3 % of S, and would be drawn into one. `SurfaceSnap.line`
  does this for the segments clicked, the one that follows the cursor (so the preview shows it) and the two traced again while a point is dragged, which do not
  follow their own curve. `App.curveRails` keeps the rails until a curve or the specimen's type changes; there are none on a flake, whose retouch curves run close
  beside its edge, and with snapping off nothing is followed. The outline of a core's face is no rail (`railsFor`): it may be drawn roughly and would lead the scars
  outlined after it astray, while it goes on their outlines itself. On 460,000 triangles that adds a millisecond or two to a segment, 5 at most.
* `tools/drawCurveTool.ts` places points and shows the live stretch. A click is never dropped unsaid:
  one made while another is placed (the snap getting ready) is queued and placed after it; one that misses
  the model but lies by a curve (along the outline, say) takes that curve's point; one that misses both
  says so (`toast.curveMissed`) when it was aimed at the model. `tools/selectTool.ts`
  drags curve points and retraces the two neighbouring stretches. The technological axis's ends are taken
  hold of without selecting it first (`ArrowLayer.axisHandleAt`; the press selects it); while its start is
  dragged, `ToolContext.axisStartAt` has the app show by the cursor how far it lies from the platform region
  (`distanceToFaces` on the faces the flake's measures last took, `platformReach`), in the warning colour past
  the reach, with a platform region only. It drags landmarks as well: a platform end along the outline (`ToolContext.onPlatformOutline`),
  the others to what `landmarkTarget` in `tools/landmarkTool.ts` finds; not `pop`, which goes with the technological axis.
* **Taking hold of a point** (`tools/grab.ts`) is the same for all that can be dragged, with the select and the landmark tool: the ends of an
  arrow, of the technological axis and of a working edge, landmarks, a curve's points. A press that moves no further than `CLICK_PX` (4) is a
  click: it selects, and no coordinate changes. Beyond that the point goes along as far from the cursor as it was when it was pressed (`Grab`),
  not to the cursor. A point the model covers (`Viewer.covers`: it lies in front of it by more than 0.3 % of its diagonal) cannot be taken hold
  of, and a press there turns the view; that is looked at with the press itself. The covered end of the selected arrow is drawn at 35 %. A
  landmark's ball shows through a thin part of the model: there a click selects it, and a drag turns the view.
* `render/curveLayer.ts` draws curves as screen-space lines (`Line2`) with a dark halo; the
  stretch a loop was completed with (`autoEdges` in `core/curveGeometry.ts`) is a second, dashed
  set of segments (`LineSegments2`) for the core line.
* **Complete loop**: `compute/completeLoop.ts` (pure, in steps) fits a plane to an open curve,
  takes the outline of the model over the gap seen along its normal (the vertex furthest from the
  centre in each stretch of about 2°: `outlineSteps` of `compute/edgeRing.ts`, which an edge drawn
  open is filled in with too, see "An edge as a ring"), snaps those onto ridges (`snapToFeature`) and traces them
  (`PathSearch`, ridge costs) from the curve's end back to its start; then it keeps about one of
  those stops per 12° and traces again between them, keeping more where that runs more than two mean
  edge lengths from the dense line (splitting at the stop furthest from it). It returns vertex
  chains or why it could not. `App.completeLoop` runs it in slices (`runSliced`), pulls each chain taut
  (`SurfaceSnap.refine`) and applies it in one `completeCurveLoop` (an `UpdateCurveCommand`);
  nothing changes when it fails or the curve changed meanwhile. `setCurveShape` turns moved
  automatic anchors into the user's (`editedCompletion`).

## Adding a new annotation layer (e.g. landmarks)

Curves were added this way; use them as the worked example.

1. `core/types.ts`: add the item type (e.g. `Landmark { id, label, point, normal, attributes }`)
   and a list under `ProjectState`.
2. `core/commands.ts` + `core/actions.ts`: add/delete/update commands, mirroring the scar
   ones.
3. `core/schema.ts`: serialise under `annotations.landmarks`; old files simply lack the key.
   Bump `formatVersion` only if old readers would misread the file.
4. `render/`: a layer class that draws the items from state (see `ArrowLayer.sync`).
5. `tools/`: a tool that creates and edits them; register it in `ui/app.ts`.
6. `ui/sidebar.ts`: a section listing the items; `io/csv.ts`: an exporter.
7. Tests for the commands, the format round trip and the exporter.

## Work modes

The top bar switches between work modes (`AppMode` in `ui/appApi.ts`: annotate, measure,
retouch, present, compare; retouch only on a flake). A mode owns its tools and sidebar sections:
`App.updateToolbar` shows the toolbar of the current mode, and `SECTIONS` in `ui/sidebar.ts`
lists which modes show each section. Outside the annotate mode the select tool changes no annotation
(`ToolContext.editable()`; in the present mode it moves and tilts the selected section, see "Sections"),
and keys that change annotations are ignored. Switching modes keeps the selection and the undo history.

* **Layers per mode** (`App.syncAnnotations`, `App.applyLayerVisibility`): the measure mode draws
  the annotation layers faded (`dimmed` on the arrow, curve, landmark and region layers; labels
  by CSS); the present mode shows the layers the figure's overlay switches show, without
  labels; the compare mode draws each observer's annotations instead of the open project's.
* **Sidebar** (`buildSidebar`): choosing a tool opens its section and folds the others but the
  folder's (`TOOL_SECTIONS`; these changes are not remembered, only the user's own); selecting an
  object opens its section and scrolls its inspector to the top (lists scroll only themselves;
  the narrow layout, where the whole work area scrolls, is left alone). Sections that cannot be
  used are hidden (`Section.visible`); without a model each section the mode would show is a grey
  title that does not open (`.panel-ghost`, by `Section.ofType` with `AppApi.moduleType()` where the
  type decides, else by `visible` on the empty project), and the folder's list while a folder is
  open. The data exports
  of a mode are one dialog (`App.openExport`, files from `App.exportables`; several files go
  into a stored ZIP, `io/zip.ts`).
* **Top bar**: the specimen button (ID and unit; its panel holds ID, unit, annotator, notes and
  the model file); the mode switch in the middle; the File menu, Save, undo and redo, the
  language menu (`LANGS` in `ui/i18n.ts`: English and Chinese, then the others by their own names; the button shows the
  current language's short name, the menu each language named in itself), the theme switch and Help (see About and credit). Where its words do not
  fit (a language with longer ones, a long specimen name), `fitTopbar` takes the narrow window's steps
  in turn, measured afresh whenever a part of the bar changes size: `.is-tight` (the modes' icons
  only), then `.is-tighter` (the header buttons' icons only). A change of language also redraws the
  view's labels (`App.rebuildChrome` → `syncAnnotations`). Menus and small
  panels (`ui/popover.ts`, one `Popovers` shared through `AppApi.popovers`) close on a press
  outside or Esc. The display settings are a panel over the view
  (`Sidebar.displayEl`, mounted by `App.buildDisplayControl`): rows of a label and its control, with
  the switches of the configuration and Harris panels (annotate mode) and of a flake's profile panel (annotate and measure modes: `App.profileShown`, with `display.profile` left as it is, so the panel is back as it was after the present mode), and the light ball
  (`ui/lightBall.ts`, a 2D canvas drawn only when the light changes; it shares `lightFromDisc` in
  `render/lighting.ts` with the L key in `tools/toolController.ts`). The sidebar's left edge resizes
  it (`sidebarWidth` preference). The view's toolbar leaves the display button the room it takes in the language shown (`--display-w`), so that it stays in one
  row where it can: in a window 1280 px wide, with the curve tool, in English, Chinese, German, Vietnamese, Japanese and Korean.
* **Labels**: after each render `render/labelLayout.ts` moves labels that would cover each
  other apart by priority (selected first, hidden-behind-the-surface last) and hides those
  without a free place. `.viewport-labels` is its own stacking context, below every panel over
  the view. `App.updateCursor` puts the active tool in `data-tool` on the viewport: under the tools that place
  things on the model, the style sheet takes `pointer-events` from the labels, so a click reaches the model.

## Hidden for the session

The rows of the lists of arrows, curves, regions, landmarks and working edges have an eye (`rowEye` in
`ui/sidebar.ts`, the plane list's `plane-eye` style); a press on it hides or shows that object and does not select its row. What is
hidden is view state: `App.hiddenBy`, ids by the open model's checksum, never in the file, never a Command (nothing to undo, no
unsaved dot). `releaseMesh` clears it — another model, File ▸ Close —, but not during a batch run, which opens the folder's models in
turn and comes back to this one. Planes keep their own `visible`, which is data.

* **Drawing.** `App.syncAnnotations` hands the arrow and curve layers `shownState()` (the state without what is hidden), the landmark
  layer the shown landmarks; `syncWorkingEdges` leaves out a hidden edge and the edges of a hidden curve; `paintRegions`
  colours no hidden region (the first shown region of a piece gets it). What a layer does not draw it cannot pick: the select tool,
  labels and handles go by the layers. The region tool and the relation tool skip a hidden region's piece (no new region is made on it).
  `syncEdgeColors` does not colour a hidden curve, `hintOf` draws nothing for one.
* **What stays.** The data, the partition (a hidden curve still cuts the surface), the areas, every measure and every export.
* **Figures** (`App.figureOverlays`) leave out what is hidden; the regions' colours come from the paint, which already does.
* **The lists**: a hidden row is faded (`.is-hidden`) but can be selected, its details shown, without showing it again. Beside a list's
  title, "n hidden" (`hiddenPill`, `#<list>-hidden`) while any of it is hidden: a press shows them all (in a card's summary it does not
  fold the card). The sidebar refreshes with the kind `hidden`.
* `window.lithicanalyst.drawn()` reads what the layers drew (`drawnIds`, `LandmarkLayer.drawn`, the painted regions, the curve
  coloured by its edge angles); `hidden()` and `setHidden()` are the state.
* The compare mode draws the other observers with their own layers, which this does not touch.

**All of them at once** (Shift+H, `#btn-hide`; annotate and measure modes) is another thing, of the view alone: `App.bare`, never in
`hiddenBy`, and `isHidden` knows nothing of it, since the figures ask it. It is not kept, and a new session starts with everything shown.

* **Drawing.** `App.setBare` turns off `Viewer.overlay` (everything drawn from the annotations, labels included) and the regions' root;
  no layer is told, and each is kept up to date meanwhile, so shown again the view is what it was to the pixel. A new layer of
  something drawn from annotations goes into `Viewer.overlay`; one that belongs to the scan's own look, like the lines of the height
  shading, into `Viewer.over`, which is what a figure leaves out. The colours of a symmetry deviation (`setOverrideColors`), painted on
  the scan itself, are held back by `bare`.
* **Picking.** While they are hidden (`Viewer.annotationsShown`) the select tool takes hold of nothing, names nothing on hovering and
  leaves the selection as it is; a press turns the view.
* **Shown again first** (`App.showAnnotations`) by whatever draws, chooses or changes an annotation: a drawing tool, or a press on the
  model with it (`ToolController.down`), choosing an item (`Selection.onChoose`), Delete, Backspace and the number keys with something
  selected (with nothing selected they do nothing, and show nothing), undo and redo, "Fill" and "Set to feather", looking through pieces
  or problems, another mode, another model or project. A new command of this kind has to call it.

## Start page

`ui/startPage.ts` builds `#start-page`, once: a child of `.app` over everything (fixed, below the dialogs, the toasts and the tooltips); a change of language or theme only repaints its words and its icon (`StartPage.paint`), so the entrance, the focus and the drop outline stay. It is shown until a card is pressed or a model or a folder opens (`App.startShown`; `App.entered` is view state, never in the file). Its language button (`#start-lang`) is the top bar's: the current language's short name, opening the same menu (`#start-lang-menu`, items `start-lang-<code>`) through the app's `Popovers`, so a press outside or Esc closes it as they close the top bar's; it sits in `.start-ctls`, above the rest of the page, and `.start-ctls .popover` takes back the shell's ink and shadow (`--shell-ink`, `--shell-shadow`) from the page's own palette. While it is shown the top bar is hidden, `main` is inert and the app's keys are off (Esc still closes an open menu), so a card's Enter and Space are its own; the view stays under it at its size, so nothing has to be set up again when a model opens, and the WebGL canvas is never 0×0. The cards write the `specimenType` preference, which `App.newSpecimenType` reads for a new model and which the specimen panel also writes; the state's own type changes only with a model, and a project applied later (`applyProject`) brings its own. While it is shown the drop outline (`dropEl`) and the busy overlay (`openMeshFile`) go on it, since what is under it cannot be seen. `App.buildEmptyView` fills `#viewport-empty`, the ways to open something in the middle of the view, shown in the workspace with no model and no folder. The mode switch is hidden with no model (`updateMeshDependentUi`); `.top-actions` holds the grid's last column, so it stays put. `App.closeModel` clears `entered`, with or without a model.

* **Motion.** The page's styles are those of its design (colours, sizes, easings and delays), with its own palette on `.start-page`; `src/styles.css` is where they now live. The entrance's animations apply under `.is-entering`, which `StartPage.leave` takes off for good, so the base state is the end state and there is nothing to undo; the rings' turning and the cards' hover states are apart from it. The rules that stop all motion under `prefers-reduced-motion` cover it.
* **The focus.** A card pressed or reached by keyboard looks the same (`:is(:hover, … :focus-visible)`). A browser counts the focus a script gives on opening as visible, which would light the last card with nothing done, so `.quiet-focus` holds that back until the first Tab.
* **The brand.** `src/assets/brand/` holds the drawings, inlined with `?raw` (`ui/brand.ts`). Each copy goes through `brandSvg`, which makes the placeholder `LAID` of its ids and `url(#…)` a prefix of its own (`brandEl`, `brandInner` for an icon placed in a card's disc). The wordmark and the ghost words are outlines from `scripts/gen-wordmark.py`, which is run by hand and whose output is committed: `.start-wm` and `.start-ghost` give them the box of the line of text they replace (in em, from what the script prints), so the layout is that of the text. `vite.config.ts` puts the small logo into the page's head as a data URI, in a fixed ink, which is why the icon needs no script. `logo-readme.svg` and `logo-readme-dark.svg` are the README's logo on GitHub (the logo, its mesh and point cloud in the start bar's four colours, above the wordmark; light and dark ink): not imported by the app, and kept out of `tests/brand.test.ts`'s checks of inlined drawings.

## Annotation status

`core/annotationStatus.ts` is pure: `annotationStatus(state, found, gm, blank)` gives the items of the specimen's type, done or not, and the count without the optional ones. All go by the project but the faces, whose regions come as soon as there are an axis and an edge: those take `found`, the regions as found on the mesh (`area` null: no piece, so the two are not apart, `notApart`). The open model hands in `App.regions`; the folder's list (`App.workspaceInfo().completion`) the states and `derived.regions` in `ProjectIndex`, read in the background when the folder opens, with no model; a file that stored none goes by the regions being there. A core with a scar region also has the optional item `scar_regions`, done when no piece of its surface is without a region: `blank`, how many are, slivers aside (`App.fillInfo`; null while they are not known, and in the folder's list, which has no model: no item then); a click goes to the first piece left to the user (see "Surface regions"). The points for geometric morphometrics, once asked for, are the optional item `gm`, done when whole and with nothing to look at (`gmStanding`: points the check flagged, closed curves that may run either way, which `gmToCheck` puts into words for the pill and the folder's list). The edge counts when its ends reach a closed platform outline (`platformEndsOf`, kept per state of the list: `notMeeting` otherwise, and the pill selects that edge). `App.updateStatus` runs after each store change and redraws the pills (`#annotation-status`, `.viewport-ui`) only when the key changes; a change of the count also refreshes the folder's list. `App.goToStatus` is the click. `App.nextCurveType` is view state: `ToolContext.takeNextCurveType` hands it to `DrawCurveTool.finish`, which calls `addCurveOfType`: one `CompoundCommand` with what `setCurveType` would do (`typeChanges`: the outline it replaces, the regions that follow). Changing tool drops it. `App.fitStatus` follows the view's width by a `ResizeObserver` (`STATUS_COLLAPSE_PX`); a click on the count opens or closes the pills unless the pointer already holds them open.

## Generic specimens

The type is one code in `SPECIMEN_TYPES`, and what it means is said where each thing is decided:

* `core/fields.ts`: `offeredOptions` leaves a field that takes free text with nothing else, so `keyedOptions` gives `['custom']`, and `customValue` keeps what was typed; `isUpperRegion(type, specimen)` and `isBoundaryCurve` say there is no upper layer, `layerCurves` that the lower layer is cut by all the curves (on a core by all but the outlines of its faces). `isCustomValue` knows nothing of the type: a preset code from another type keeps its label and is shown, not offered (`customField`), as older codes are.
* `hasEdgeAngles` (`core/fields.ts`) is true of all three types, `hasWorkingEdges` of a flake alone. `measuresEdgeAngle` says which curves are measured: as the user said (`curve.edgeAngle`), else a `core_edge` on a core or a flake and an `edge` on a flake; none of a generic specimen's, whose types are free text. `takesWorkingEdges` is narrower: a flake's `edge` curves, while measured. Working edges (the W tool, E1…), the retouch layers and the retouch indices go by it, so ticking another curve gives that curve its angles and nothing else. On a core, a generic specimen and a flake's other curves the tables' `working_edge` is empty (`edgeLabels`). What a type does not have stays in the state and the file (`workingEdges`), and comes back with the type. They are called edge angles, 边缘角度 in Chinese, on every type; EPA is a flake's angle at the platform alone. `batchSpecimen` leaves out what a file stored under another type, so the tables say the same as the open model. The symmetry references are every type's.
* `core/actions.ts`: `isScarRegion` keeps "scar" a word, with no scar made; `setSpecimenType` moves frames only across `flake`, so `core` and `generic` share one, and `updateSpecimen` clears a core's corrections by face whichever of the two turned it.
* `App.isCore`, `isGeneric` and the sections' `visible` choose tools, panels and exports (`App.exportables`, `batchOutputs`, whose kinds may name who they are for). `compute/planes.ts` says what planes can be fitted to on each type (`planeChoices`). `arrowColorModeOf` falls back to one colour without changing the user's display setting, which comes back with the type. `inLowerLayer` (`compute/projectRegions.ts`) keeps out the regions with `auto: true` that another type left: `regionsInUse` counts those of a flake on a flake, and on a core only the ones that follow a face's outline (`followsOutline`).

Nothing else needs to know the type: flake-only code already stops at `isFlake`. No field definition file: that was the removed "recording scheme".

## Shell: theme, icons, tooltips, numbers

* **Theme** (`ui/theme.ts`): `<html data-theme="light|dark">` picks one of the two sets of colour
  variables in `styles.css`; the choice is kept in `localStorage` (`lithicanalyst:theme`; the site's development
  version has its own, see "Hosting"), else the system's `prefers-color-scheme` is followed. An inline script in `index.html` (kept in
  `artifact.html` by `scripts/make-artifact.mjs`) sets it before the first frame. The WebGL canvas
  is cleared transparent: the view's background is the container's CSS gradient
  (`--viewport-bg-top` → `--viewport-bg-bottom`), so it follows the theme without touching the
  renderer. Figures render into their own transparent targets and are unaffected. Both theme
  buttons call `toggleThemeFrom(button)`: in a view transition, `setTheme` in its update (the app's
  listener draws a frame at once, `Viewer.renderNow`), then a soft-edged circle: `styles.css` gives
  `::view-transition-new(root)` a radial mask (`radial-gradient(closest-side, #000 60%, transparent 100%)`,
  no repeat, with the `-webkit-` names too) and the script animates its `mask-size` from 2 × `START_PX`
  to 2 × Rm, its `mask-position` keeping it centred on the button (`fill: 'both'`). Rm = R / `SOLID` + 2,
  R the distance from the button's middle to the farthest corner, so at the end the solid middle covers
  the window (`themeMask`). `THEME_SWITCH`: `MS` 300, `SOLID` 0.6, `START_PX` 6, the one easing.
  `::view-transition` lets the pointer through, a second press skips the first. Without view
  transitions, or with reduced motion, `setTheme` at once. No element has a `view-transition-name`.
* **Icons**: `icon()` draws the 24-unit path icons of the top bar and sidebar; `icon20(markup)`
  draws the 20-unit icons of the view toolbar, the mode switch and the shell from SVG markup
  (`ICONS20` in `ui/dom.ts`; elements may carry their own fill or stroke width).
* **Tooltips** (`ui/tooltip.ts`): one shared `tips` instance. `tips.attach(el, content)` shows a
  name and a key cap below an element after 300 ms of hover (at once on keyboard focus);
  `tips.showAt(x, y, …)` shows one next to the cursor. Toolbar, mode and top-bar buttons use
  them instead of `title`, as do `iconButton` and `plusButton` (`ui/controls.ts`): a button whose
  icon says what it does shows no words; its name is in the tooltip and in `aria-label`. A tip is at
  most 320 px wide: a short text stays on its line, a long one (a status pill's why, an empty value's
  reason) wraps inside it. `warn` gives a tip the warning colour (`.tip-warn`); `tips.again(el)` shows an
  element's tip anew after the pause while the pointer stays on it (a press hides it), which the undo and
  redo buttons use: they are `aria-disabled`, not `disabled`, with nothing to undo or redo, so their tip
  ("Nothing to undo") shows in every browser. A greyed choice says what it needs in its tip from the
  same code that greys it (`App.shadingWhyNot`; `fieldLock` in `core/fields.ts` for the termination a
  completeness without one locks to NA).
* **Keys and focus** (`ui/boxes.ts`, wired in `App.wireKeyboard`): a key in a text box goes to
  `Boxes.key` before any shortcut (Ctrl/Cmd+S excepted), and a composing key (IME) to nothing. A one-line
  box (text or number) is selected whole when it takes the focus, by a click too (a mouse-up that would
  collapse the selection selects it again); Enter (after the box's own handler) leaves it; Esc gives back
  what it had when it took the focus, the data included, by `CommandHistory.revertTo` the state it was
  then (the steps typed are undone and dropped from the redo stack, so no step is added), and leaves.
  A notes box keeps Enter for a new line; Ctrl/Cmd+Enter or Esc leaves it. Boxes that stop the key
  themselves (a custom type's) keep their own ways. A sidebar rebuild (`buildSidebar.refresh`) goes through
  `keepFocus`, which gives the focus back to the box of the same id with its selection; `keepPresses`
  sees a press whose control a rebuild took away before the button came up and clicks (or focuses) the
  control of the same signature now under the pointer, so the first click after a change always counts.
  Only a change of the selection scrolls the sidebar to it (`focusSelection`). The mode switches on
  Shift+M; M alone does nothing.
* **Hover** (select tool): `SelectTool` picks at most once a frame with the same pick as a click
  (arrows, curves, landmarks, measurements; BVH rays only) and tells each layer
  (`setHoverItem`) and the app (`ToolContext.hovered`, which shows "label · kind" after a pause).
* **Numbers** (`core/format.ts`, no DOM): one number of decimals per kind of quantity
  (`DIGITS`), counts with thousands separators, "—" for missing values, and the unit of each
  kind (`quantityUnit`). The decimals are those in millimetres; in a larger unit a length has as many more
  as it takes to be as fine (three in metres, one in centimetres or inches), an area twice and a volume three
  times as many (`fmtQuantity`, `fmtSampling`; `fmtScale` for a scale bar). Lists and tables put the unit in a
  column of its own (`.num-list` rows share their columns through CSS subgrid; `numRow` / `coordRow` in
  `ui/controls.ts` build `.num-grid` / `.coord-grid` rows). Exports keep their own formats (`numbersIn` in
  `io/csv.ts`; see `docs/project-format.md`).
* **Motion**: see "Look and motion" below; `prefers-reduced-motion` turns every animation and
  transition off (also the camera transitions and the view's tweens below).

## Look and motion

The rules: flat fills, no gradients (but the 3D view's vertical one); corners of 4 px for cards and
buttons and 6 px for large panels and dialogs, capsules fully round; solid amber only for the current
mode and each panel's one main action, a selection pale amber with an amber outline. Interface
animations take 120–200 ms, overlays and panels at most 300 ms, all with `cubic-bezier(.2,.7,.2,1)`;
motion never blocks input or delays an action, and stops while the view is dragged; nothing loops in
the workspace but loading, and the 3D view asks for frames only while a tween runs; with
`prefers-reduced-motion: reduce` everything is shown as it ends. How they are kept:

* **Colours and corners** (`styles.css`): flat fills; `--radius` (4px: cards, buttons) and `--radius-lg`
  (6px: large panels, dialogs), capsules 999px. The sidebar is cards (`--card`) on a ground of its own
  (`--sidebar-bg`); lists in a card have no frame, their rows a soft line between them. Every panel over
  the view is one card (`--surface-pop`, a `--line` border, `--shadow`). Solid amber is the mode's
  block and a panel's one main action; what is selected is `--accent-soft` with an `--accent-line`;
  check boxes and slider thumbs are ink. `--ease` is the one easing.
* **Axis colours** (`--axis-x`, `--axis-y`, `--axis-z`): red, green and blue for X, Y and Z in the view's corner, one
  set per theme so that both read on the view's ground.
* **Fitted planes** (`render/planeLayer.ts`, see "Fitted planes"): a rounded rectangle fitted to the plane's section, a thin
  outline, a translucent fill; the selected plane shows a sparse grid and a slim normal. A group's planes, one for each region of
  a type, are no larger than their regions and stay in the background, the outline and the faint fill alone; the one of the
  region pointed at or selected is drawn as a selected plane.
* **A section's handles** (`render/sectionHandles.ts`, see "Sections"): a double arrow of 56 px and two rings of 48 px radius, one
  size on the screen, in the selected section's yellow on a dark rim, so that they read on the model and on either theme's ground; the one
  pointed at in the handles' hover colour (`HOT_HANDLE`) on a yellow rim. They fade as they turn end or edge on (8° to 14°), with the view and
  without an animation of their own.
* **Measures in the sidebar** (`ui/sidebar.ts`, `styles.css`): a group's title (`.measure-group-title`) is in the
  interface's own type (12 px, 500, `--ink-2`), a fine line above every group but the first; a small table's heads are
  monospaced (11 px, `--ink-3`, no letter spacing) and its corner says what the table measures and its unit
  (`measureTable(id, corner, …)`, "mm", "VI (mm)"); a group all empty for one reason is one line (its title, "—", why:
  `emptyGroup`, `oneReason`). The main indices without a unit stand in large cells side by side (`.score-cells`:
  symmetry, retouch indices). A list's row is one box on the list's columns (`numRow` → `.num-row`, subgrid), so a value is
  marked as one rounded piece from its name to its unit, 6 px past its text either side without moving it: pointed at, a
  neutral ground (`--hint-hover`, the ink at 6%); fixed, pale amber in a 1 px amber ring (`box-shadow: inset`, the
  selection's look), the number at 500, the text's colour unchanged; 4 px corners, 140 ms (`background-color`,
  `box-shadow`, `color`). A table's cell shown or fixed lights its row's name and its column's head to `--ink`
  (`App.paintHintRows`, `.is-lit`). A value changed by the user flashes in the same shape (`value-flash`, 280 ms).
* **How a measure was taken, on the view** (`render/hintLayer.ts`, `compute/measureHint.ts` `hintLook`): only the current
  part is the accent and carries its value; the others (`other` lines, the box's edges, their dots) at
  `HINT_LOOK.OTHER_OPACITY` (35%) of it and without values. It fades in and out in 150 ms with the one easing. A value that is
  how far two lines lie apart (waviness, roughness) has both: the finer one in the accent, 2.5 px, with the value; the one it is
  measured from (`second`) in blue (`--hint-second`, #1f5fbf in both themes, since the model it lies on is the same in both),
  5 px and under it, so that it shows on either side where the two run together. What of an edge counts for nothing (its
  blunt stretches, and what was filled in where it was not drawn) is `faint`, at the same 35%, its ends cut square so that no two
  of them add up. So is the filled part of the line a symmetry reference parts the model along, which its values and the shading by
  its sides or its deviation show whole.
* **Unsaved changes** (`core/commands.ts`): each state the history can return to has a number
  (`stateId`; a merge makes a new one), `markSaved(id)` records the one saved and `dirty` compares; so
  undoing back to what was saved is clean again. `clear` (a model or project opened) is clean. The app
  marks the state captured before a save once the save has gone through (Save, the folder's copy) and
  shows a dot on Save (`data-dirty`). `lastStep` says whether the last change was a command, an undo or
  redo, or a fresh start: only the first makes things flash (`App.userChanged`).
* **Merging** (`core/commands.ts`): a command with `merge` (a note or a label typed, the BSA's level stepped) takes in the next one of
  its kind while they keep coming: `CommandHistory.execute` offers it only within `MERGE_WINDOW_MS` (1.5 s) of the last one it took in,
  so typing is one undo step however long it takes on a slow computer, until it pauses. After an undo, a redo or a fresh start
  nothing merges into the command on top.
* **CSS motion**: cards open by `::details-content` with `interpolate-size` (`folding` keeps their
  content cut while they move); the mode's block (`.mode-thumb`, placed by `buildModeSwitch`, at once
  when it first shows or changes size); popovers, float panels and the display panel come in by
  `@starting-style` and leave by a `display` transition with `allow-discrete`; panels and dialogs
  grow from what opened them (`ui/motion.ts`: `growFrom`, `growWhenShown` sets the transform-origin
  from the focused button); the sidebar's cards come in on a change of mode (`Sidebar.enter`); a
  dialog answers at once and only fades. A status pill made done by the user ticks itself
  (`statusDone`); a measure's value changed by the user flashes (`valueFlash`, only while its list is
  in sight; the row as one rounded piece, 280 ms). Toasts stand over the coordinate reading of the view (`Feedback.anchor`); the busy
  overlay turns the logo (`fx-*` parts on a 1.5 s round of their own) only after `BUSY_LOGO_AFTER_MS`.
* **The view's tweens** (`render/viewer.ts`, `render/easing.ts`): `Viewer.tween(ms, step)` draws a
  frame every frame only while one runs, then rendering is on demand again; a press on the view and a
  figure (`makeFigure`) finish them (`finishTweens`), reduced motion gives the end at once. Only what
  the user does by hand starts one: a landmark placed (`LandmarkLayer.pop`, `EASE_POP`) and a
  measure's drawing coming into view and leaving it (`HintLayer.show` with `fadeIn`, `HintLayer.clear(true)`, 150 ms), a fitted plane selected or let go (`PlaneVisual.setLook`,
  150 ms; at once while a button is held on the view), and the vectors being aligned moving to the placement a
  pair or a fit gave them (`IgesAlign.moveTo`, `IGES_IMPORT.MOVE_MS`). A drawn arrow is there whole
  at once. Loading, undo, redo, generated and imported annotations draw at once.

## Camera transitions

`Viewer.fitView` / `viewFrom` / `viewAll` take `animate`: the camera then moves in 280 ms
(cubic ease-in-out), the rotation centre and distance interpolated linearly and the orientation
by quaternion slerp, one step per animation frame in the render loop (rendering stays on
demand). A press on the view, the wheel, setting the rotation centre or a new move stops it.
The app animates H, viewing the specimen frame, viewing along a plane, frame changes from the
orientation panel (not the fine-turn slider, which follows the hand) and focusing an item; it
does not animate loading a model, stepping through a folder or rendering figures. Only the
camera moves: no coordinates change.

After a reset of the graphics card (`webglcontextrestored`) three.js makes what it had on it again, and the view and the configuration's sketch are
drawn once: nothing else would ask for a frame.

## Measurements

* `compute/measure.ts` measures a mesh once after loading (`surfaceMeasuresSteps`: area, volume,
  closedness, area-weighted principal axes); length, width and thickness are a flake's morphological
  dimensions (`compute/flake.ts` `morphDimensionsSteps`, once per mesh, shared with a flake's
  measures) put together by `autoMeasurementsSteps`, with how they were taken for their drawings
  (`dimensionsHint`). They do not depend on `specimen.frame`: only the box of the volumetric
  configuration does (`frameMeasuresSteps`, made again when the frame changes). `serializeProject`
  stores them under `derived.measurements`.
* Long computations are generators (`compute/steps.ts`): `runSync` runs them at once (tests),
  `runSliced` in slices of ~12 ms between frames, so a large scan never freezes the interface.
* Why the area or the volume is empty (`wholeReasons`): a vertex with an invalid coordinate, or else a mesh that is not closed. With the former nothing that
  is measured from them is a number either, so it is the reason said for the specimen's size, the retouch indices and the symmetry too (`reasonText` in `ui/reasons.ts`; on the
  screen only, files keep their codes).
* Manual measurements are annotations (`ProjectState.measurements`, commands like the others).
  `tools/measureTool.ts` takes the points (three registered tools: distance, geodesic, angle);
  a geodesic is a `PathSearch` over mesh edges, pulled taut with `relaxPath` and kept on the
  surface (`SurfaceSnap.hug`). `render/measureLayer.ts` draws them (only in the measure mode).

### How a measure was taken

A row of a measure in the measure mode shows on the model how it was taken. What is drawn is only what the measuring functions returned, so what is drawn is what was computed: they return the numbers and their construction together (`MorphDimensions.construction`, `TechDimensions.construction`, `FlakeResult.construction` in original coordinates, `FrameMeasures.box`, `SymmetryComputed.parts` and `.plane`, the stations of `EdgeAngleResult`). None of this is stored: `symmetryValues` hands on the values alone, and `computeDerived` picks what it stores from a `FlakeResult`.

* `compute/measureHint.ts` (pure) turns those into a `MeasureHint`: lines, dots, arcs and pieces of surface, each `current` (the measure of the row), `second` (the line it is measured from) or `other` (the rest of the drawing). An arc carries its vertex and its two directions, so the tests can read the angle back. An empty value gives null. `MEASURE_HINT_PARAMETERS` holds the delay and the shares that size arcs and such.
* `render/hintLayer.ts` draws one in the overlay (so figures leave it out): `Line2` lines of a constant width on the screen, point sprites, CSS labels that let the pointer through, all without a depth test and over everything else. Pieces of surface share the mesh's vertex buffer; the platform shows through the model, a whole model or a symmetry reference's side A is tinted where it is seen (seen through, it would only add up to a blur). A symmetry reference's plane is drawn by the fitted planes' own `PlaneVisual` (`render/planeLayer.ts`: disc, normal toward side A, and where it cuts the model), so the two look alike whatever the planes' look becomes; over the deviation the mesh shows its colours for a while (`MeshView.setOverrideColors`).
* `App`: `hoverHint` (after `HOVER_MS`), `focusHint` (the keyboard's, `:focus-visible`), `pinHint`; the first of hover, focus and pinned is drawn (`syncHint`, from `hintOf`, which goes by the key `group:item` the row has in `data-hint`). `refreshHint` runs when what it draws from changes; `clearHints` on another mode, specimen or type. `hintMuted` keeps a row just let go from coming straight back under the pointer. A curve's row of edge angles has no pin: a click selects the curve, as ever.
* `ui/sidebar.ts`: `hintRow` marks the cells of a row, `watchHints` listens on the list (rows are made anew on every refresh, so `rebuildHints` keeps the focus and `App.paintHintRows` the marks). The automatic measures are in groups (`measureGroup`; a flake's: technological axis, morphology, whole, proximal end; a core's and a generic specimen's: dimensions, whole); platform width and depth, the EPA, the bulb angle and VI are small tables (`measureTable`), each cell a measure of its own with its key and its focus. The export order is the order on screen.

## Specimen frame

`core/frame.ts` builds and changes the frame matrix (from a view direction and an up vector,
turning about one of its own axes, taking the vertical from a direction). The present mode sets it through
`App.setFrameFromView / setFrameFromPlane / setFrameVertical / setFrameFromModel / setFrameFromNormals /
turnFrame / flipFrame`; each button press is one undo step, a fine-turn drag is one. `App.viewFrame` puts the
camera on the frame (looking along −Z, +Y up); nothing transforms the model or stored coordinates.

* **Sources.** `view`, `plane:P1` (with `; vertical:S1` from an arrow), `technological_axis` (a flake's),
  `model`, `normals` and `vertices`. `model` (`modelFileFrame`) is the file's own x, y, z as X, Y, Z (an orientation made in
  other software), the origin at the centre of the bounding box. `normals` is `compute/normalFrame.ts`
  (`normalTensorFrameSteps`, pure, in slices; the app keeps the result per model): the normal tensor
  T = Σ aᵢ nᵢ nᵢᵀ over the triangles (aᵢ the area, nᵢ the unit normal); the eigenvector of the largest eigenvalue
  is Z (across the broad faces), of the smallest Y (along the length), X = Y × Z (Grosman et al. 2022, Artifact3-D's
  Normal Positioning). The origin is the centre of the bounding box, as for `model`. The signs of the axes:
  * **Y, the heavy end down, the narrower end up** (a handaxe's point), as Artifact3-D sets it (`Ult3Pose_for_GUI.m`): all
    vertices are projected onto Y, and Y is turned round when the centroid of the volume lies above the middle of their
    range. The centroid is that of the solid (uniform density, the signed tetrahedra of the exported volume); a mesh that
    is not closed encloses no volume, so the surface's area-weighted centroid is used instead, and the result says so
    (`centroid: 'surface'`, kept in `specimen.frame.normals`).
  * **Z, the more convex face toward the viewer**: a flake's dorsal face or the convex face of a unifacial piece in front, the flat face
    behind. Artifact3-D leaves this direction open; the rule is LithicAnalyst's own. The triangles are parted by the sign of their normal along Z
    (one seen edge-on, with a component under `EDGE_ON` along Z, such as a box's sides, belongs to neither face). Each face is smoothed to its mean height in square cells in XY, their side
    `CONVEXITY_CELL` of S, the heights weighted by the projected area; the areas A₁, A₂ of the two coarse surfaces over the cells that both have (and whose right and upper
    neighbours both have too) give the **convexity difference** (A₁ − A₂) ÷ (A₁ + A₂). Both faces cover the same cells, so the larger area is the more curved one. Before stage 34m the
    faces' own areas were compared: a rough face, by cortex or a scan's noise, has more of it without being more convex, and came out in front. A triangle longer
    than a cell is halved until its parts are no longer than half of one, before it is put into the cells: otherwise a coarse mesh would leave most of them empty.
  * **Ties.** When the centroid's distance from the middle is under `CENTROID_TIE` of the length, or the convexity difference
    under `CONVEXITY_TIE`, the shape does not decide: the axis's first component larger than `COMPONENT` is
    made positive (a fixed rule: the same file gives the same frame, a turned copy of it need not).

  The constants are `NORMAL_FRAME`, written with the frame and into the manifest. The mesh's closedness comes from the
  measure pass, so `App.frameByNormals` waits for it. A frame turned afterwards keeps its `normals`.

  `vertices` ("Whole-model plane") is the frame of the plane fitted to all the vertices (`vertexPlaneFrameSteps`, same file): that of a fitted
  plane (`planeFrame`: the origin at the vertices' mean, X along their first principal axis), Z toward the more convex face by the rule above,
  its tie included. Only a folder's default frame sets it (`App.frameByVertices`).
* **What it rests on, and whether it is right.** `frameEvidenceSteps` gives the convexity difference and how far the centroid lies below the middle along any
  frame. `FrameEvidences` (`ui/frameEvidence.ts`) keeps it for the open model: a frame turned over or upside down has the same with other signs (`evidenceAlong`), any other is worked out
  150 ms after the frame has stood still, in slices; it is not stored. `frameCheck` (`ui/frameCheck.ts`) is the part of a card that shows it: the front (more or less convex face) and the top
  (narrow or wide end) as two switches, whose pressed side is read off the frame as it is now, the evidence, amber below `CONVEXITY_SMALL` or `CENTROID_SMALL`, and "Confirm". For a frame
  that no computation made there is no evidence, and two buttons turn it instead. The orientation card (present mode) and the grid's part of the GM card use it.
  `specimen.frame.checked` is what "Confirm" sets (`checkFrame`, one undo step); a frame set by hand has it from the start (`checkedWhenSet`), turning leaves it. Enter confirms where these controls are shown,
  unless something is being drawn or the focus is on a control; the mode switch and the buttons of these cards let go of the focus after a click (`letGoAfterClick`), or Enter would press them again.
  A frame to be checked is measured and exported like any other, is marked in the folder's list, counted in the export dialog and listed in the manifest (`framesToCheck`).
* **Sizes along the frame** (`compute/profile.ts`). `frameSize` is the box of the vertices along it: beside the morphological sizes of a core and a generic specimen, and in `frames.csv`. `profileSteps` is
  the model's lowest and highest X and Z at every 1 % of its length (`profile.csv`): one pass over the triangles, each giving to every height it reaches across the places where its sides cross it, in place of 99
  cuts (corners at a height count as above it, as in `sectionByPlane`; under 0.1 s for two million triangles). A flake's goes by its technological frame. It is worked out for an export alone, in a folder's summary
  by the worker (`along` of `io/meshJobs.ts`) for every model with a frame.
* **A folder's default frame** (`App.defaultFrame`, `LithicAnalyst/default-frame.json`; `DEFAULT_FRAMES`: none, `normals`, `vertices` or `model`; none
  at first): shared in the folder like the settings of the measurements. At the end of `openFolderModel`, `giveDefaultFrame` sets
  it (`applyDefaultFrame`, one undo step) on a core or a generic specimen that has no frame and never was given one
  (`wantsDefaultFrame`), and notes `specimen.defaultFrameApplied`. The note is in the step's *before* state too, so that
  neither undoing it nor clearing the frame lets it come back. Left alone: a specimen with a frame, whatever the setting
  becomes; a flake (its technological frame comes with its axis); a configuration corrected by face without a frame, since
  a new frame would clear those corrections. The camera stays where it is. A model never opened has no frame in the exports.
* **Turning.** `rotateFrameAbout(m, axis, deg)` turns the frame about its own X, Y or Z by the right-hand
  rule, the origin kept: +Z turns the page counter-clockwise, +X brings the top toward the viewer (tilt forward),
  +Y sends the right side back (swivel right); `flipFrame` is 180° about Y (up stays up, the other face comes
  forward). Buttons turn by 90°, the sliders up to ±45° from where they started (one undo step) and go back to 0.
  `turnedSource` adds `; turned` once when the source no longer says how the matrix was made: any turn of a
  computed source (`COMPUTED_FRAME_SOURCES`: `technological_axis`, `model`, `normals`, `vertices`), and any turn about X or
  Y of a view or a plane (a turn on the page about Z is part of setting those up).
* **The axes in the view's corner** (`render/axisGizmo.ts`, `AxisGizmo`): an SVG in `.vp-stack`, over the lower left,
  drawn after each frame of the main view (`Viewer.onAfterRender`; nothing when the pose has not changed). About 60 px
  across as drawn (axes 34 px long seen side on, in a square of 98 px), the letters 14 px and the line below 12 px. With a
  specimen frame it shows X, Y, Z and says "Specimen"; without one the model file's x, y, z and "Model file". Axes
  pointing away are dimmed, the nearest is drawn last. Colours are `--axis-x/y/z` (red, green, blue, lighter in
  the dark theme) with a halo in the view's ground. It is DOM over the canvas, so figures never have it. The
  display setting `axes` (on by default) is a preference, not part of the project.

## Figures

`render/figure.ts` renders the standard views off screen with an orthographic camera per view
(the main scene without what is drawn over the scan, `Viewer.over`, the key light set to the upper left of the
page), into transparent render targets at the exact pixel scale. Annotations are projected into
each view as 2D polylines; a point counts as hidden when a ray from it toward the camera hits the
mesh. Arrows are drawn only in views their surface faces: whole where both
ends are seen, though the surface may rise through them in between, else as far as they are seen. The outline comes from the coverage of
the rendered image (`compute/contour.ts`, marching squares + simplification), traced at 127.5, between two whole
numbers. At a pixel's own value the pieces of line beside that pixel all start at its centre and one takes the place
of another: the outline breaks there and is joined up across the model. With four samples a pixel, one covered by half is
127 on some graphics cards and 128 on others, so at 128 that happened on the latter only. PNG files get a
pHYs chunk with the dpi (`io/png.ts`); SVG files are sized in millimetres.

* **Preview** (`App.schedulePreview`, `makePreview`): the figure card in the present mode shows the figure as
  exporting it now would give it, rendered by the same `renderFigure` at `pixelScale` = min(1,
  `FIGURE_PREVIEW.WIDTH` / width, `MAX_HEIGHT` / height) (480 × 640 px at most), as a PNG Blob URL. It is made
  again `FIGURE_PREVIEW.DELAY_MS` (300 ms) after the last change (annotations, frame, figure settings, the view
  when there is no frame, the card opened, the mode entered); not while a button is held anywhere (`pointerHeld`:
  a drag on the view, a slider; it is made once let go), nor while the camera moves (without a frame) or a tween
  runs; never with the card closed or out of the present mode. `extentsAlong` caches the vertices' extent per
  frame, so a preview on a large scan is one render of the views.
* **Exporting one** (`App.exportFigure`) first waits, as a folder's figures do, until all it shows is computed (`App.settled`: the regions, the fitted planes and their lines on the model).
  Once that has taken `BUSY_LOGO_AFTER_MS` (300 ms) the button pressed has the turning mark of `.busy-inline` (`figureSettled`, `figureWaiting`), and both are off until it is done. The same format
  pressed twice before that is one figure (`figureWaits`). Another model opened meanwhile, there is none.
* **Preview of a large model.** Two things keep it from holding up the page:
  * *The graphics card first.* Reading the figure back waits for everything the card was given before it, and after a
    change of the frame that is the view's own frames of the whole model. `Viewer.drawn()` (a fence, asked every few
    milliseconds) lets them finish without blocking, and only then the preview is drawn.
  * *A lighter model* (`compute/simplify.ts`, `PREVIEW_SIMPLIFY`): a model of more than `ABOVE` (500,000) faces is drawn in
    the preview with at most `FACES` (300,000), made by vertex clustering (Rossignac & Borrel 1993): the vertices are
    gathered in cubic cells, each cell stands for its vertex nearest the cell's centre, triangles within one cell or two
    go, and of those on the same three cells one stays; the cells grow until few enough are left. It is made once per
    model, in slices (about 0.2 s for 2 million faces), the first time a preview is wanted. Its vertices are the model's own,
    so `MeshView.setLight` and `RegionLayer.useLight` share the model's buffers and only the index differs (`source` says
    which triangle each came from, for the region colours). **Exported figures are always drawn from the whole model**, and
    nothing is measured on the lighter one; picking and hidden points use the whole model in the preview too.

  Time of one redraw in Chromium on a laptop (RTX 3060), a generated core of 1,998,000 faces, the specimen turned 90° twenty
  times, 2 and 6 views (median, longest):

  | | 2 views | 6 views |
  |---|---|---|
  | before | 52–58 ms, 144–185 ms | 68–86 ms, up to 237 ms |
  | waiting for the card | 25 ms, 51 ms | 34 ms, 65 ms |
  | and the lighter model | 19 ms, 45 ms | 26 ms, 49 ms |

  The first preview takes about 85 ms (before: 146–174 ms); with a region and a curve drawn on the model a redraw takes about
  50 ms (at most 70).
* **Background** (`FigureSettings.background`, `white` by default, or `transparent`): only the
  exported files have it, never the screen. It goes in when the figure is put together — the PNG
  canvas is filled first, the SVG starts with `<rect width="100%" height="100%" fill="#ffffff"/>` —,
  so the views are still rendered on a clear ground and the outlines still come from their coverage.
  The same setting is the ground of a section drawing exported alone, of the folder's figures, of the
  Harris matrix SVG (`App.harrisPrint`) and of the retouch mode's previews (the print palette's
  `background`: `#ffffff` or `null`).
* **Section positions** (overlay `sections`): every section in the figure is marked where it cuts the
  model (`App.cuts`, the same lines as its drawing) on the views whose line of sight lies within
  `SECTION_TRACE_MAX_DEG` (30°) of its plane, or else on the one nearest to that
  (`sectionTraceViews`, a pure function). Only the seen runs are drawn, as plane sections are,
  dashed black (`SECTION_DASH_MM`, `class="section"` in the SVG); whether a line is seen is looked at a pixel apart, not at
  each of its thousands of points, or the preview would stop the view for up to 0.6 s on 2 million triangles. Its label stands beyond either end
  of the cut as seen in the view — the extremes along the plane's direction across the line of sight,
  which is the drawn line in the view it was drawn in —, `SECTION_LABEL_GAP_MM` out. With such
  labels the margin and the gaps between views grow to hold them (`planFigure`). Each section
  drawing has its label above it on the left (`FigureLayoutSection.labelY`), with or without the
  marks; an empty label is left out with its room.
* **Legend** (overlay `legend`, off by default): each object handed to the figure may carry a `LegendEntry` (its category `key`, words,
  colours, rank), made by `App.figureOverlays` in the interface language: arrows by completeness, certainty or sequence (one colour and
  direction give none), curves by type, planes by label, landmarks fixed or semi; and `FigureOverlays.regions`, the regions painted, by
  type (retouch by layer; a type drawn in several colours, as scars are, keeps them all and is drawn as stripes). `drawFigure` notes which
  objects some view shows (`seen`) and `legendItems` (pure) takes those whose overlay is on, each category once, by kind and rank; the
  regions count as painted when there are views. `placeLegend` (pure) puts the items on the bottom row (`FigureLayout.bottom`, the scale
  bar's), right of the bar's text, each where it fits or on a new row from the left; the figure grows by the rows (by the row itself without a
  bar) and, for an item wider than the row, in width. The views do not move. Samples: a 3 mm block, a 6 mm line or arrow, a dot (a colour
  too light for white paper, `lightColor`, as a curve of no type, gets a thin dark edge); text
  2.6 mm in the scale bar's font (`LEGEND_MM`; widths by `textWidth`, CJK characters a whole font size). SVG: `<g id="legend">`, a
  `<g class="legend-item" data-kind data-key>` each with its `<text>`; PNG the same layout (`drawLegend`). `figureLayout` (the size
  shown before exporting) takes the items of all the objects, so it may count one more than what the views show.

## Surface regions

* `compute/regions.ts`: `polylineEdges` turns a curve into mesh edges; `regionsSteps`
  partitions the triangles across them (in slices) and sums the areas and their first moments; `resolveRegions` finds
  each seed's piece, flags two seeds in one piece, totals the areas by type and gives each region its centroid.
* The app repartitions when curves change and re-resolves when regions or scars change. Seeds
  are located with the BVH (`bvhFaceAt`, the closest triangle). `render/regionLayer.ts` paints the pieces with
  one mesh each, sharing the scan's vertex buffer and its bounding sphere (three.js would work out
  one for each piece, over all the scan's vertices); it sits in the scene (not the annotation
  overlay), so figures can include the colours. A piece's geometry stays while the scan and the partition are the same, so that another colour, selection or region costs no pass over the
  triangles; the lower layer's triangles by piece are made ready with it, in slices (`trianglesOfPiecesSteps`, `App.pieceTriangles`). The pieces are drawn in the order of their numbers.
* `App.curveChains` finds the mesh edges along all the curves in one sliced job (each curve by itself is too short ever to give way) and joins open curves to others they stop just short of (`joinOpenEndsSteps`), or the two sides would run together through the gap. An end of a boundary curve goes to another boundary curve when one is within reach, whatever lies nearer, or the upper layer would stay open; with none in reach it goes to what is, for the lower layer. Each chain keeps its links, and the lower layer takes them all, so it still holds all that the upper does.
  Three open ends or more (`MEETING_ENDS`) that stop short of the point they should meet in, as where three scars come together, all go to one vertex
  (`meetingEnds`, within the same reach; no two of them more than twice as far apart): the end with the least sum of distances to the others, or the nearest
  vertex of a curve passing there. Joined two by two, they left a hole in the middle, and the pieces round it were one. A path between two vertices is always found
  from the one with the higher number, so that it is the same from either end.
* **Open ends**: `joinOpenEndsSteps` returns `JoinedCurves`, the chains and, per open curve, its two ends (`CurveEnd`: joined, the distance to the nearest curve it is judged against and which; null for a closed curve). An end is judged against the boundary curves when the curve goes to them (a boundary curve, a flake's retouch curve) and there are any, else against every curve; it is joined when it lies on that curve or was linked to it within `JOIN_REACH_EDGES` mean edges. `App.updatePartition` keeps them by curve id (`curveEndsOf`, view state, never in the file) for `App.curveEnds`, which the curve's details read: a back ridge that parts off no back says per end how far the nearest boundary curve is, the reach and whether it joined (`backWhy`), in the declared unit or coordinate units. In the annotate mode `CurveLayer.setEnds` draws each open curve's ends (`EndRings`: points the anchors' size in the curve's colour, filled joined, hollow not; hidden curves and ends behind the model are left out).
* **Two layers**: the region says which it is in (`isFace`): by its type (`isUpperRegion`), or, a core's face with the user's own text, by `face: true`, since a lower region may have
  the same text. Where only the text is known (planes by type, the GM lists, `leftRegion`) `regionsOfType` takes the faces first. `App.updatePartition` cuts twice (`layerCurves`):
  the lower layer along the mesh edges of all the curves but the outlines of a core's faces, the upper along those of the boundary curves (`isBoundaryCurve`, by the specimen's type).
  Since one set of edges holds the other, each lower piece lies in one upper piece (`overPiecesSteps`), so a lower region has one parent. Each layer, with all that goes by it, stays the
  same object while it is cut as it was (`App.rawLower`, `App.upperCut`, by the edges as a key): what comes after (borders, planes, a flake's and the GM's results) goes by that identity,
  so drawing a face's outline touches nothing in the lower layer. `App.seedComponent` and
  `App.upperComponent` hold the piece of each region in its own layer, −1 in the other; `resolveRegions` takes the upper layer as `UpperLayer`. A second, fainter
  `RegionLayer` paints the upper layer under the lower one (both under `regionRoot`, which figures show or hide). A click with the region
  tool on a part not divided further selects the part itself.
* **A core's faces round their outlines** (`compute/projectRegions.ts`; the rules are in `docs/project-format.md`, "The faces of a core"). There are two upper layers. `UpperCut` is the one the core's
  edges alone cut: filling and the clicks of the region tool go by it (`fillLayersOf`), so that an outline changes neither. `UpperFaces` is the one everything else goes by: areas, parents, paint, planes,
  GM patches, PLY, `core_faces.csv`, the matrix. It is made in two steps. `faceCutsSteps` (in slices, kept by `App.faceCuts` while the curves stay) cuts the surface once along all the curves
  and the outlines (`FaceCuts.fine`), and tells each outline's two sides by those pieces (`partsAlong`, `sidesOf`). `upperFacesOf` (at once, as the regions are resolved) says which upper piece each of
  them is in (`upperPieces`: the outlines smallest first; the rest parted by the core's edges; then each scar whole to where most of it is, `mostOf`) and joins them into the new `Partition`. It goes through the
  pieces only, and hands on the last partition while none has changed. A face with a seed that an outline has gone round is then given the largest piece left on its side (`leftToSeeds`: the side by
  the piece of `cut` its seed lies in), so everything after goes by `component`, not by the seed. Scars are the pieces with a scar's region and those `scarsByArrow` (`compute/fillRegions.ts`) finds filling would make one, so a face
  is the same before and after filling. Areas are sums in the order of the mesh's triangles, which the page's tree changes: two of them are equal within `SAME_AREA`, and a tie goes by the project's
  order or the model's coordinates, never by a piece's number, or the page and a summary could differ.
  `scarPiecesOf` gives the upper piece of each scar, `startRegionsOf` its face, `faceContentsOf` what a face is made of (`derived.coreFaces`). `App.resolveRegionsNow` keeps them (`scarFaces`, `coreFaces`) until they are found again.
  On about two million triangles all of it is there 1.2 s after an outline is closed with 18 scars, 1.6 s with 60, with no stretch longer than 82 ms.
  An outline's region is `auto` with its `curveId`, made and removed by `autoRegionChanges` like a flake's; `Curve.retouchSide` has its side, or `off`, as for a retouch curve (`otherRetouchSide`, `bandGivenUp`).
* **"+ Face"** (`#region-face-add`): `freeFacesOf` lists the upper pieces no region has, slivers aside (`isStrip`, by `upperBordersOf`), once the layer is in two parts or more. Pointing at one paints it with
  the upper layer (`App.previewFace`), at which its place for a seed is looked for (`pieceSeedsSteps`, in slices, for all of them at once); a click makes it a `flaking_surface` (`App.addFace`).
* Regions with `auto: true` are made and removed in the commands that complete or break their inputs (`autoRegionChanges`); their pieces are
  derived (`upperComponents`, `flakeFacePieces`, `outlineSeed`), so undo cannot set off a new command.
* A flake's retouch curve reaching the edge (`compute/retouchBand.ts`: `autoRetouchCurves`) has such a region too, with `curveId`. `App.updatePartition` finds each curve's side
  (`bandsOf`: the surface cut along the boundary curves and this one, the smaller side or `retouchSide`), and the pieces of the lower layer in it. `applyBands` runs when the regions are resolved,
  since it asks which pieces a region typed by hand holds (`taken`): `assignBands` gives each piece to the smallest band it lies in and `mergePieces` makes each band one piece of `App.partition`,
  so the paint, the areas, the retouch stations and the exports all see one piece, and a scar's outline across a band does not undercount the retouch. `rawLower` keeps the partition as cut.
  The compare mode does the same for each observer (`observerFaces`). The curve's `retouchSide` is the file's record of a band given up (`off`, by `bandGivenUp`) or flipped (`larger`, `otherRetouchSide`);
  `withRetouchCurvesKept` marks the curves of an older file `off` as it opens, so it gains none.
* A flake's back ridges (`back_ridge`, 33) are boundary curves: the upper layer is cut along them too. Each has an auto region of type
  `back` with its `curveId` (`backRidges`: those not `off`). `App.updatePartition` finds the upper pieces beside each ridge
  (`ridgePieces` → `piecesBesideSteps`: the triangles with a side on its chain, by `EdgeTable.ofSide`), kept in `App.upperCut.ridges`;
  `upperComponentsOf` gives the platform, ventral and dorsal faces their pieces first (the dorsal still the largest of the rest), then
  each back the piece beside its ridge that is none of them (`backPiece`). A ridge with no such piece has no back, and
  `App.backCut` says so to the curve's details. The batch (`projectLayersSteps`) and the compare mode (`observerFaces`) do the same.
  Code that took any auto region with a `curveId` for a retouch band asks for `type === 'retouch'`. The back is of the dorsal side
  where a side counts (`faceCodeOf` for the retouch indices and plan); a template's `dorsal` patch takes the backs with it
  (`regionSourceOf`); the grid needs no regions, so its points do not change with a back.
* `addRegion` / `setRegionType` create a scar without a direction in the same undo step when a
  scar region has no arrow, and remove it again when it is no longer used (`CompoundCommand`).
  Which arrow a new scar region takes (`App.scarsStartingIn`, `scarCandidates` in `compute/regions.ts`): those
  whose arrow starts in its piece (`startPiece`, see "Where an arrow starts"). One candidate not
  yet linked: that one; none or more: a scar without a direction (the user says which). The region's scar list
  has its piece's candidates first, a line, then the rest (`App.regionScarCandidates`); the arrow list tags a
  scar without a direction. `setRegionScar` drops the scar the region made only when no other region, relation
  or sequence has it. A click on a core's whole face (the lower piece is the upper piece, the edge has cut the
  surface, no region there) makes a flaking surface with no scar. The region type list sets the upper types
  apart with a thin line before and after (`.opt-sep`).
* **Filling** (`compute/fillRegions.ts`, pure): every piece of the lower layer without a region gets a verdict at once, and the regions card shows how many of each
  there are. `fillPlan` goes by the first rule that holds. A strip, twice its area over its border's length no more than `FILL_STRIP_EDGES` (2) mean edge lengths or
  `FILL_STRIP_SIZE_PCT` (4) % of S, whichever is more, and no arrow starting in it (one in which one does is a narrow scar): left alone, only counted. More than one
  arrow starts in it (`startPiece`, see "Where an arrow starts"): the user says (`many_arrows`). Within a closed curve of the type cortex or joint, the innermost of
  them (`surfaceOutlines`, `piecesWithin`: what the curve parts off, less the largest part), and no arrow starts in it, or one it is much too large for, more than
  `FILL_MAX_AREA_RATIO` (4) times the square of the arrow's length: that type. One arrow starts in it, of a scar with no region yet, and it is not too large for it:
  that scar. Else the user says, with the reason (`no_arrow`, `arrow_linked`: its scar has a region elsewhere, `too_large`). `piecesLeftOut` are not
  asked about: those with a region, a part of the specimen not divided further that has one, a flake's ventral face and platform. On a flake with neither a scar's
  arrow nor such a closed curve nothing is, and the card has no row: no annotation there tells the pieces apart. Where the pieces meet
  (`pieceBordersSteps`) is found once per partition, in slices; the verdicts are cheap and follow every change (`App.updateFill`, `planFill`). "Fill" makes all the
  regions in one undo step (`fillRegions` → `AddRegionsCommand`), each with its seed in the middle of the piece's triangle furthest from its border over the surface,
  so that it stays there when a curve is moved a little (`pieceSeedsSteps`, for all pieces at once, in slices, started as the button is hovered). While the button is
  hovered or focused the pieces are painted, those that would be filled fainter than regions, those left to the user grey. "Undecided" and the buttons beside it go
  through the latter (`App.showPending`: the view turns to it, `pieceView`), and the type chosen there makes that region and goes on to the next (`setPendingType`;
  of several arrows, once the scar is chosen).
* **Where an arrow starts**: `startPiece` (`compute/regions.ts`) says which piece of a layer an arrow counts to, for all that ask: the arrow a scar region takes and
  filling in the lower layer, and in the upper one `scarPiecesOf` (`compute/projectRegions.ts`), of a flake's scars and of a core's that have no region and would get none by filling, for
  `derived.startRegions` and `scar_vectors.csv`. A point is in the piece of the triangle nearest it, in none when its nearest vertex lies on a curve that divides the layer (`App.lowerBarrier`,
  `App.upper.boundary`). The piece of the arrow's start comes first; from a start in none, as on a core's edge, the arrow is followed toward its end, at most
  `START_WALK_SHARE` of it and `START_WALK_EDGES` mean edges, to the first piece. The arrow is that piece's when it runs there for at least `ARROW_START_SHARE` (0.1)
  of its length and `ARROW_START_SIZE_PCT` (3) % of S, without S `ARROW_START_EDGES` (2) mean edges. If not, or where there is no such piece, it is of the piece it
  runs in the longest: a curve drawn by hand misses the core's edge by a little, and an arrow drawn from the edge starts in the gap between two outlines or on the
  other face. The longest alone would not do: a later scar across the middle of an older one may have more of the older one's arrow than what is left of it at the
  start. How long it runs in a piece goes by `ARROW_SAMPLES` (80) places along it, no more of which are looked up than settle it. `App.startPieceIn` keeps what it
  found while the layer stays as it is, and the triangle and vertex nearest each place whatever the layers are (`App.places`); when the layers are cut anew every arrow is looked up in both,
  one a slice, before the pieces are judged (`startsSteps`).
* **Notes**: regions, fixed landmarks and working edges have a `note` (`setRegionNote`, `setLandmarkNote`, `setWorkingEdgeNote`;
  typing merges into one step by a merge key, as scars' and curves' notes do: `UpdateRegionCommand`, `SetLandmarksCommand`,
  `SetWorkingEdgesCommand`). A generic specimen's arrows show the note field alone. `landmarks.csv` takes the fixed landmarks' notes by
  their order (`shownLandmarks`); `gm_landmarks.csv` is written without them (`pointsCsv`), so the grid's files stay as they were.
* **A region as a mesh** (`io/regionPly.ts`, no DOM): `facesOfPieceSteps` takes the triangles of the region's piece (`App.regionPiece`:
  the lower partition, else the upper), `regionPlySteps` writes binary little-endian PLY of those triangles and the vertices they use
  (renumbered in typed arrays), in the file's coordinates (local + offset), with header comments (`regionPlyComments`); both in slices
  (`runSliced`). The region's "PLY" button downloads it (`App.exportRegionPly`, `saveFile`), disabled while the region has no piece.
* The curve tool snaps points onto existing curves (T-junctions) so curves can close regions.

## Relations and sequences

* `ProjectState.relations` (one per pair of scars, `a_cuts_b` or `indeterminate`) and
  `ProjectState.sequences` (earliest first) change through `SetRelationsCommand` /
  `SetSequencesCommand`, which keep the whole list before and after (the lists are short).
  `deleteScar` takes the scar out of both in the same undo step.
* `compute/relations.ts` is pure and works on ids: `checkRelations` (cycles by Tarjan's strongly
  connected components, contradictions with the order of the sequences and within ordered
  ones, scars in no sequence), `directRelations` (transitive reduction) and `harrisLayout`
  (rows by the longest chain of earlier scars, columns grouped by what the frames are: the sequences, or, with
  `faces`, a core's faces in the order of `faceRank`, each scar once, those of one sequence side by side in a row, and a `legend` of the sequences;
  scars without a "cuts" relation at the right of their own frame behind a line, `divider`, in columns of at most as many as there are rows, four at least,
  and those of no frame in a last column of their own, `unrelated`). Without faces nothing else in it differs. The app recomputes them on
  every change (cheap) and stores the checks under `derived.relations`. A core's matrix is drawn again when its faces are known
  (`App.resolveRegionsNow`), and until then the one there stays.
* **Order from the relations** (`compute/relations.ts`): `stratigraphy` is the transitive closure
  of the "cuts" relations (`later`, `before` — later one way and not also the other —, `chain` for
  the relations behind an order, `sequenceBefore`); `stableOrder` sorts so that constraints hold
  and everything else keeps its order (each step takes the first item nothing left must precede;
  constraints inside a strongly connected component are dropped, so cycles keep their order);
  `orderSequences` applies it to the members of ordered sequences and to the sequences. Every
  action that changes relations or memberships (`core/actions.ts`: set, reverse or delete a
  relation; add a scar to a sequence or take it out; add or delete a sequence; order a sequence)
  reorders in the same undo step (`CompoundCommand` of the relations and the sequences). Manual
  moves do not reorder; the sidebar disables those the relations rule out and gives the chain as
  the reason, and draws the link between two members solid (held by the relations) or dashed.
* `tools/relationTool.ts`: two clicks on scars (an arrow, else the scar region under the click);
  the first cuts the second (`App.recordRelation`, at once). `App.showRelationChip` then shows the
  relation in a small bar next to the second click, placed by `App.placeNear` on the side that
  leaves both scars and the first click in view; its keys (1 / 2 / 3, Delete, Esc) are handled in
  the app's key handler while it is shown, and it goes at the next press in the view, a change of
  tool, Esc or another selection — it never holds the tool up.
* `tools/sequenceTool.ts`: a click on a scar puts it into the app's current sequence or takes it
  out (`App.toggleInSequence`; the first click without any sequence starts one). The bar of
  sequences (`#sequence-bar`, `App.updateSequenceBar`) sits under the toolbar; digits and N go to
  it while the tool is active. Meanwhile `syncAnnotations` draws the arrows in the `sequence`
  colour mode and fades the scars in no sequence (`ArrowLayer.faded`, `RegionPaint.faded`)
  without touching the display settings. The Harris panel also shows while the relation or
  sequence tool is in use on scars (`App.harrisAuto`; closing it then lasts until the tool changes).
* **Borders not judged yet** (`compute/adjacency.ts`): `scarBordersSteps` walks the triangle sides
  once (in slices) and collects the mesh edges whose two triangles lie in the regions of two
  different scars; pairs sharing less than twice the mean edge length are left out. The app
  reruns it after the regions are found again (it reuses the partition) and filters out the pairs
  with any relation on every change; `chainEdges` joins a pair's edges into polylines, which
  `render/borderLayer.ts` draws dashed (white core, dark outline) while the relation tool is in
  use. "Next pair" turns the camera to the shared edge nearest the middle of a border.
* `render/harris.ts` draws the matrix as SVG, the legend and the frames' names in it (a click on a face's name selects it: `.hm-face`), scars without a relation with a dashed outline (shown in a floating viewport panel,
  `ui/floatingPanel.ts`: moved by its title bar, resized from its corner and folded, its place kept
  in the `harrisPanel` pref and fitted into the view). One drawing, two palettes: the panel uses
  `HARRIS_SCREEN` (the shell's variables, so it follows the theme, with the selected scar in pale
  amber and an amber line), the exported file `HARRIS_PRINT` (fixed colours, clear ground); `render/sequenceColor.ts` gives each sequence a hue and, in an ordered one,
  light (earliest) to dark (latest), used by the `sequence` colour mode for arrows and scar
  regions. Arrows and regions of a selected relation, or of the opened problems, are drawn
  highlighted (`ArrowLayer.setHighlight`, `App.emphasis`).

## Volumetric configuration

* **The box** comes from a pass of its own (length, width and thickness no longer do:
  `frameMeasuresSteps` in `compute/measure.ts`: the vertices' min and max along the specimen
  frame's X, Y, Z, or the principal axes with Y the first, Z the third and X = Y × Z), in the app
  (`App.updateAuto`, again when the frame changes) and in the batch worker (`MeshMeasures.boxes`).
  It reaches the derived results through `MeshResults.box`; the principal orientation is never
  written to `specimen.frame`.
* **Two models** (`configuration.model`): the box (below) and the bicone. `compute/bicone.ts` is
  pure: the bicone stands on a symmetry reference with a closed curve as its source
  (`configuration.biconeRef`, `biconeRefOf`); `computeBicone` takes the base from that curve (`biconeBase`: PCA plane oriented by the
  reference's `upHint` and `swap`, shoelace area and centroid) and the heights from the reference's volumes (`biconeVolumes`: side A
  upper, side B lower, as swapped), puts each scar on a cone by its end, and gives the cones' roles (corrections by physical side), the
  flaking cones and the facial character; `biconePolar` maps points over the base (angle, and the
  share of the way to the projected curve) for drawing. `coreConfiguration` picks the model; the
  derived results, the batch (with the project's stored symmetry results; no box needed) and the app all use
  it. The picked face is a `ConfigPick` (a face of the box or a cone); a pick of the other model is
  let go. The reference the bicone stands on is tagged "Bicone" in the symmetry list and its details
  (`#symmetry-bicone`). `App.configStatus` says why the bicone shows nothing (the references still being computed, an
  open mesh, a curve that parts nothing). Choosing the bicone from the panel needs no visit to the symmetry card:
  `soleEdgeCurve` names the curve when it goes without saying, else the panel asks (`edgeCurves`);
  `App.useEdgeCurve` applies `useBiconeCurve` (the curve's reference, found or made, and the model in one `CompoundCommand`), with
  `defaultUpHint` (the side with more scars as side A; when even, toward the viewer), which the symmetry card
  uses too for a reference on a curve. Its swap is `swapBicone`, the reference's own swap.
* `compute/configuration.ts` is pure: `placeScar` (face by the averaged normal without its
  component along the arrow, platform = the adjacent face facing back along the arrow),
  `computeConfiguration` (which faces are flaking surfaces first, with the corrections, so that
  only their scars make platforms; then the roles, joins of adjacent flaking faces by a shared
  platform, flaking surfaces by union–find with `alsoPlatform`, the six traits) and
  `storedBox` (the box a project file kept, for the batch). The thresholds are named constants and
  are written with the result. The app recomputes it (cheap) on every change of scars, corrections
  or box (`App.updateConfiguration`).
* **Corrections** are `ProjectState.configuration`, changed by `SetConfigurationCommand` through
  `setConfigRole`, `setConfigJoin`, `setConfigSurfaceType`, `setConfigAxis` (both written to every
  face of the surface), `resetConfigFace` and `setConfigPolarity`. They name faces of the current
  orientation, so `updateSpecimen` clears all but the polarity in the same `SetSpecimenCommand`
  when the frame changes (merged steps of fine turning keep the first "before"), and returns whether
  it did (the app then says so once).
* **The panel** is a floating viewport panel (`ui/floatingPanel.ts`, the Harris matrix's too;
  place and fold in the `configPanel` pref, never in the project file) holding the sidebar module's
  configuration content (`Sidebar.configEl`, refreshed with the sidebar; the principal-axes pill
  `Sidebar.configPill` sits in its title bar). The display setting `configuration` switches it and
  the view cube on (`App.configShown`: annotate mode, a model, a scar with an arrow);
  `App.updateConfigPanel` shows or hides both, and lets go of the picked face when hidden or folded.
  Short of room, the content gives way before the panel scrolls: the panel, its body and the content
  are nested flex columns in which the sketch's wrapper shrinks first (to about 100 px; the canvas
  fills it absolutely and `ConfigSketch.resize` follows, framing the bicone again), then the traits,
  which scroll on their own; the card never shrinks. Moved by hand, it
  is placed from its remembered position again whenever its content changes (`fitConfigPanel`), so it
  goes up as far as needed and comes back; the remembered position does not change.
* **The sketch** (`render/configSketch.ts`) is a small canvas of its own in the panel, drawn only
  when its content changes or it is turned: a transparent `RoundedBoxGeometry` (inside, then near
  side, neither writing depth), the edge midlines as fat lines and, on faces that are both, a band
  in the platform colour (`edgeBand`; `render/configShape.ts`, shared with the cube), and one arrow
  per scar with an arrow floating over its face with a soft shadow (`sketchArrows`: the ends scaled
  from the box into the sketch's box, kept on the face's flat part). The arrows are instanced
  meshes, one per part, face and whether the scars count; the selected scar's arrow is coloured per
  instance. A click within a few pixels of an arrow (in screen space) selects its scar, elsewhere on
  a face picks the face. Colours are the theme's `--cfg-*` tokens, read again when the theme changes.
  For the bicone (`render/biconeShape.ts`, shared with the cube) it draws two transparent lathes of
  a profile with rounded rim and apexes, the rim as two half circles turned to face the viewer at
  each draw (moved in place, no new buffers), and each scar's arrow bent along its cone: the line
  between its ends over the base, sampled, raised onto the cone and off it along the cone's normal,
  as one merged mesh (tube, tail, head) coloured by its vertices, with a shadow ribbon on the cone.
  It is framed by its outline as projected now, again on every turn (`frameOutline`, `fitOutline` in
  `render/biconeShape.ts`): the camera moves sideways and back, never turns, so the outline stays
  centred; as large as in the default view (about 85 % of the canvas wide), smaller only as far as it
  must be to stay inside. Another model starts from its default view. The sketch is drawn only when its content changes or it is turned, never
  because the main view turned (`ConfigSketch.renders`, checked in the end-to-end tests); when it was
  hidden meanwhile the sidebar asks for a draw on showing it (a size that changes and changes back
  within a frame reaches no `ResizeObserver`).
* **The view cube** (`render/viewCube.ts`) has no WebGL context of its own: after each frame of the
  main view (`Viewer.onAfterRender`) the main renderer clears a scissored corner viewport and draws
  the cube there, posed as the box's axes are seen by the camera. A board under the transparent
  canvas makes the panel; a transparent `.viewport-ui` element over it takes the clicks (picked in
  the cube's own viewport). Clicking a face of the cube or the sketch picks it
  (`App.selectConfigFace`) and turns the view to it with the six views' directions
  (`viewAxes` in `render/figure.ts`); meanwhile `syncAnnotations` fades the arrows on other faces.
  With the bicone the cube is a small opaque bicone posed by the base (`biconeAxes`), its outline
  (the rim's ellipse and the apexes) centred in each pose; the picked cone is outlined by a slightly
  larger copy closed by a cap and seen from inside, and a click on a cone turns the view along the
  base's normal from that side, the base's `reference` up.

## Flakes

`specimen.type` (`core`, `flake`, `generic`) decides what a specimen shows: `App.isFlake` and the sections' `visible` choose
tools, panels and exports; nothing loads or goes when it changes. `setSpecimenType` is one `CompoundCommand` that also exchanges
`specimen.frame` with `flake.otherFrame`, so a flake and the others each keep their orientation and the core's corrections by face stay right
(`updateSpecimen` leaves them alone on a flake).

* **Technological axis** (`ProjectState.flake.axis`): the tool is a `DrawArrowTool` with options (the start goes to a mesh vertex by `pointVertex`, as it does when the select tool drags it);
  the select tool drags its ends through `ToolContext.moveAxisEnd`. `ArrowLayer.axis` draws and handles it like a scar's arrow, in a colour of
  its own. `App.applyAxis` finds the frame on the mesh (`compute/technologicalFrame.ts`, in slices), then `setTechnologicalAxis` makes one step of the
  axis with its matrix, the `pop` landmark and `specimen.frame`. The matrix is stored with the axis, so undo, the CSV angle (`techAngleDeg`) and
  left and right of the platform ends (`platformSides`) need no mesh.
* **Platform ends**: landmarks with a `code`, so the exports, the measurements and GM read them as ever. `platformEndsOf(curves)` (`compute/measuredLine.ts`, pure, no unit or mesh) says where the edge meets the outline. `syncPlatformEnds` keeps those with `auto: true` there, by id; the commands that change what they follow (`typeChanges`, `deleteCurve`, `reshapeCurve`, `setSpecimenType` to a flake) add it to their step through `endChanges`, as they do the regions that follow (`autoRegionChanges`), and `applyProject` calls `withPlatformEnds` for files from before. `moveLandmark` takes the mark off; `deleteLandmark` on an end moved by hand puts it back and places it again. There is no tool: the select tool moves them (`ToolContext.onPlatformOutline`), as the landmark tool does.
* **Sections**: `compute/meshSection.ts` cuts as `intersectPlane` does, and keeps the triangle of each stretch (`SectionLine.faces`), which says what
  is on the platform. It takes the triangles from `PlaneCandidates`: `render/bvhPlane.ts` hands them over from the BVH, tests and the batch do without.
* **Platform region**: `App.updatePlatformAuto` partitions along the outline alone (`smallerPieceSteps`: of the pieces the line touches); `upperComponents`
  takes the piece of the upper layer holding that point, unless a typed region is there. Scars drawn on the platform therefore do not cut it.
* **Measurements**: `compute/flake.ts` is pure. `morphDimensionsSteps` (`compute/convexHull.ts`; a point within 1e−4 of the set's size of the hull
  counts as inside, which also thins a smooth convex scan, and the result is settled on all the vertices) runs once per mesh; `flakeMeasuresSteps` takes
  the frame, the ends and the platform's triangles, and `platformProfile` does the section's part (what needs the section, and what not: see "The proximal end"). `FlakeResult.reasons` says why each empty measure is empty (`FLAKE_EMPTY_REASONS`, the first that holds): the sidebar shows it over the "—"; it goes neither into the file nor into the tables. `compute/regionPath.ts` is the path within a region.
  `App.updateFlake` reruns it, in slices and debounced, on changes of the axis, regions, landmarks, type or unit; the result goes to the sidebar, the
  panel and `derived.flake`. The summary export reads `derived.flake` from the project files, as it does the regions.
* **Profile panel** (`ui/profilePanel.ts`, a `floatingPanel`): SVG drawings of `FlakeResult.section` and of the cross-section, one scale for both;
  `App.moveProfile` cuts at most once a frame (`crossSectionAt`), `ringLayer` (a solid `BorderLayer`) shows it on the model. Its place and the
  position of the slider are view state, never in the file. The names of the distances shown stand beside their points, and a side is made wider than its margin where one would not be whole.

## The proximal end

PSIA, BSA, VI and the mesh's edge at P are flake measures like the rest (EPA and the bulb angle are apart, at the user's distances, see "Settings of the measurements"): `flakeMeasuresSteps` computes them with the others,
each with its construction, `FLAKE_EMPTY_REASONS` (now also `no_ventral`, `no_bulb`, `bulb_one_side`, `band_too_small`, `pop_off_platform`,
`bulb_open`) says why one is empty, and `derived.flake.measures` keeps the latest. The bulb's own work is in `compute/bulb.ts` (pure, in
steps); its named constants go into `FLAKE_PARAMETERS`.

What each needs (32b), so that one failing does not take the others with it:

| measure | needs |
|---|---|
| PSIA | P and two platform ends |
| platform area | the platform region |
| platform width (chord, path) | the platform region and two ends |
| platform depth, EPA, bulb angle, IPA | the section: P within the reach (`platformReach`: `PLATFORM_REACH_MM`, or `PLATFORM_REACH_EDGES` mean edges without a unit) of the platform region (`distanceToFacesSteps`), else `pop_off_platform` (`FlakeResult.popOff`: the distance and the reach, for the empty values' tips, neither stored nor exported); and the section's platform stretch starting within the reach of P (at S₀), else `section_misses_platform`. IPA also the ventral region |
| BSA, VI | the ventral region near P, a unit, and a bulb (found, above the noise, closed at the sides) |
| mesh edge at P | P and a unit |

The depth runs from S₀ (`FlakeConstruction.depth.S`), the vertex of the bulb angle too; P is a vertex only in PSIA.

* **PSIA**: the angle at P between the lines to the two platform ends, in 3D (`construction.psia`). It needs P and both ends, not a unit.
* **EPA and the bulb angle**: `platformProfile` gives the long section's two sides from the ends of its platform stretch (`FlakeResult.walks`: the dorsal one from E, the
  ventral one from S₀; not stored). `flakeAngles` (pure, at once) takes the angles on them at any distances: three points to the point at d along the side, two lines by
  the chord `TWO_LINES_LENGTH_MM` long centred there; EPA against the platform line back toward P, the bulb angle against its direction, as IPA. So a new
  distance needs no section, and `App.flakeAngles` keeps the last. The profile panel draws them on the long section.
* **Reference plane** (`proximalPlaneSteps`, from 32b): the ventral face's plane near P, not the whole face's (on a twisted or curved flake
  that one is tilted against the proximal end, which then stands above it as a false bulb). The ventral triangles whose centroid lies
  within R = min(`BSA_REF_RADIUS_MM`, half the technological length) of P, but the retouch and damage ones (`FlakeInput.leftOutFaces`), fitted
  by `referencePlaneSteps` (least squares over the surface, each triangle by its area and its own second moments), normal away from the
  dorsal face (−Z of the technological frame), `y` the technological +Y laid on it, `x` = normal × `y`; then robustly: each centroid's height over
  the plane, their median and σ̂ = 1.4826 × MAD, both weighted by area (`compute/robust.ts`, `weightedMedian`: a three-way quickselect, so
  no sort blocks, and a mesh finer on the bulb, as decimated scans are, does not weigh more there); the bulb (more than
  `BSA_REF_TRIM_UP` σ̂ above) and the outliers (3 σ̂ either way) out, fitted again, at most `BSA_REF_ITERATIONS` times, until what is kept
  stays the same (`BSA_REF_TRIM` σ̂). σ̂ is the surface's noise (`FlakeResult.bsaReference`, stored). The ventral face is the upper-layer region of that type,
  as the regions cut it (`App.ventralFaces`).
* **The main bulb** (`bulbSteps`): the heights of the ventral vertices over the plane; the vertices at or above the level L
  (`sampling.bsa_level_mm`) joined along the triangles' edges (union–find) into parts; the main bulb is the part that comes nearest P,
  within `BSA_NEAR_POP_MM` (of two as near, the larger). Its outline is the iso-line at L on the triangles round it (marching triangles, the
  segments joined into lines), not the region's border.
* **Is it a bulb** (32b): not when its top stands less than `BSA_MIN_PROMINENCE` σ̂ over the plane (`no_bulb`), whatever the ends; not
  closed at the sides when one of its vertices lies on the ventral face's border (an edge of one ventral triangle only, counted over the
  triangles touching the bulb) farther than `BSA_OPEN_REACH_MM` from P (`bulb_open`; ends set by hand still give the angle, and the strips).
  Only a bulb that is one gives IPA its band's start and its left-out triangles (`BulbResult.region` is null otherwise).
* **Ends and BSA**: as seen from P laid on the plane, the outline's points farthest round from +Y each way (azimuths `atan2(x, y)`, left
  first). Both must lie on their own side of the axis, else `bulb_one_side`. BSA is the angle at P between the lines to the two ends, on the
  plane. `state.flake.bsa.ends` (set on the bulb page) stands instead, whatever the outline does; `bsa_ends_moved` says so in flakes.csv.
* **VI**: for each of `VI_WIDTHS_MM`, the strip `w` wide along `y` from P to the bulb's top (its highest vertex); the ventral triangles over
  the strip are rasterised onto samples `VI_SAMPLE_MM` apart (the outermost surface where several lie over a sample), and VI is the range of
  the heights. Each strip returns its corners and its highest and lowest samples, for the hint and the bulb page.
* **IPA** (`compute/ipa.ts`, `ipaSteps`; from 32a): computed after the bulb, since its band starts where the bulb ends, and after the
  profile, since it takes the platform line from it. The band: the ventral triangles whose centroid's technological Y lies from the main bulb's
  farthest vertex (`BulbResult.region`, of a bulb that is one; else `IPA_BAND_FALLBACK_START` of the technological length) to `IPA_BAND_END` of
  it. Without a stated unit there is no IPA (`no_unit`, 34d): the bulb is sought in mm, and the reference plane is not fitted at all
  without one (it serves only the BSA, the VI and the band's start), so shading by height offers no ventral reference then. Left out: the triangles touching the bulb, and those of the lower layer's retouch and damage regions (`FlakeInput.leftOutFaces`:
  `App.updateFlake` gathers their pieces with `facesOfPiecesSteps`, as it does the upper layer's; the compare mode takes them from an
  observer's face labels). The rest are fitted by `referencePlaneSteps`; the residuals of their centroids give a median and a MAD (by
  quickselect, so no sort blocks), those beyond `IPA_TRIM_SIGMA` robust deviations go, and the rest are fitted again; under
  `IPA_MIN_BAND_SHARE` of the ventral area, `band_too_small`. The plane meets the section's plane along normal × X; IPA is its angle with
  the platform line. `ipaSteps` returns the triangles fitted and left out, the line over the band and the plane's patch across it
  (`FlakeConstruction.ipa`, for the hint: `faces` prims in the current tint and the fainter `excluded` one, a `patch`, the lines, the arc
  at P); `FlakeGeometry.ipaFrom`, `ipaTo` and `ipaLine` (where the section's ventral side reaches the band's ends, `reachingY`) are the
  profile panel's marks and line. `FlakeResult.ipaBand` goes into `derived.flake.ipaBand`.
* **Mesh at P** (`meshEdgeNearSteps`): the mean length of the mesh's edges with both ends within `POP_MESH_RADIUS_MM` of P, from the edge table
  built once a model. It says how far the bulb's numbers can be trusted; the list shows it receding.
* **Settings**: the level is one of the settings of the measurements, a folder's: `setBsaLevel` (clamped to `BSA_LEVEL_RANGE_MM`, `BSA_LEVEL_STEP_MM`) is a
  `SetSamplingCommand`, changes less than `MERGE_WINDOW_MS` apart make one undo step, and `FlakeResult.bsaLevel` says which level the measures were taken at. The ends are
  the flake's own: `setBsaEnds` is a `SetFlakeCommand`, and a flake has no `bsa` while none was moved.
* **Measure list**: the flake's groups are technological axis, morphology, whole, proximal end; the proximal end lists platform width and depth,
  platform area, the EPA (a column a distance, those of the edge angles), the bulb angle with its settings before it (a column a distance), both by the method of `#epa-method` under the group's title, IPA, PSIA, BSA with its level before it, VI (a table: 0.5, 1.0,
  1.5 mm) and the mesh's edge at P. Each cell's hint draws only the returned geometry: PSIA's lines and arc; the bulb angle's points, chord and
  arc; BSA's plane (a `patch` prim: a disc of radius R round P, as far as it was fitted), outline, ends, lines and arc; VI's strip, its top
  and its highest and lowest samples; IPA's band (above); the platform depth from S₀; the mesh's edges round P.

### Shading by height

`display.shading = 'height'` colours each vertex by its height over a reference plane (`heightsSteps`, then `heightColors`, the diverging map:
blue below, orange above, a pale grey on the plane) within ± the range. The references are the BSA's proximal ventral plane ("Proximal
ventral", flakes; to see the whole ventral face's heights, fit a plane to its region and choose that) and every valid
fitted plane (`App.heightReferences`); the choice and the range are display settings in the preferences, never in the file. The range is in
mm when the unit is stated (`HEIGHT_RANGE_MM`), else `HEIGHT_RANGE_DIAGONAL` of the model's diagonal. Lines of equal height
(`isoSegmentsSteps`) at k·`HEIGHT_CONTOUR_SHARE`·range for k = −2…2, and on the ventral plane the BSA level too, thicker, go to
`render/contourLayer.ts` (`LineSegments2`, in `Viewer.over` but not in the overlay of the annotations: the lines belong to the shading, and stay when the annotations are hidden). `App.updateHeightShading` reruns in slices when the plane, range,
level or model changes.

### The bulb page

The profile panel has two pages (`profile-page`: sections, bulb; view state). `ui/bulbPage.ts` draws the bulb seen along the reference
plane's normal, +Y up: the lines of equal height over a window round the bulb and P (`windowContoursSteps`, `bulbWindow`; at most
`WINDOW_CONTOUR_MAX` levels, else the interval doubles), the level's outline thicker, P, the two ends, the lines to them and the arc, the top,
the VI strips, a faint circle of radius R round P where the plane was fitted (the window stays the bulb's, so the circle may run off it),
and a scale bar. The level box, with the folder's mark, sets the level on change; an end dragged lets go onto the outline (Shift: onto the ventral
surface under the pointer, `surfaceOverSteps`, in slices) and `App.dropBulbEnd` keeps the other end where it is; "Reset" clears `bsa.ends`. Why the BSA
is empty shows as a warning pill, over the drawing when there is one (an open bulb's ends can still be set). The page has no image export.

## Settings of the measurements

What a measurement is taken with and no annotation shows is a folder's, never one specimen's: the distances of the angles, the fitted length of the retouch indices (w) and the level of the bulb's outline. They are
`ProjectState.sampling` (`core/types.ts`): `edge` and `bulb` (up to `SAMPLING_MAX_VALUES` values and a sweep: start, end, step), `retouch_fit_pct` and `bsa_level_mm`. Every change is one `SetSamplingCommand` (`addSamplingValue`,
`removeSamplingValue`, `setSamplingSweep`, `setRetouchFitPct`, `setBsaLevel`). In a folder `App.keepFolderSampling` copies them to `LithicAnalyst/sampling.json` (a read-only folder: for the session, and in the ZIP of projects), and `applyProject` and a new
project take the folder's without being marked as edited; a single model's stay in its project file. The folder at the end of each one's row says that a folder shares it (`sharedMark`).

What goes by the specimen's size is a percentage of **S**, the cube root of its volume (`specimenSize`; `AutoMeasurements.sizeS`): an angle is taken at **d = k × S** along the section from its corner, the original surface lines are fitted to w = k × S. One shape at two
sizes has the same angles and the same ERP at one k, which a length in mm does not give. A mesh that is not closed has no volume and no S, so none of these (`not_closed`, `mesh_open`). What else the sections use stays in mm (the stations' spacing, the smoothing,
the two lines' chord, the surface average's slab), so without a stated unit nothing is measured either. `compute/sampling.ts` (pure) has the rules: `parsePct` (over 0, at most 100, two decimals), `distanceAt`, `sweepValues` (none over `SWEEP_MAX_VALUES`), `allPcts` (the values and
the sweep's, each once, smallest first), `tooCoarseFor` (`COARSE_DISTANCE_EDGES` mean edges).

* **The distances of the angles**: no angle is measured until a value is added. `edge` serves the edge angles and a flake's EPA, which is the angle of the edge between the platform and the dorsal face; `bulb` the bulb angle (`FLAKE_ANGLE_SAMPLING`). The block of settings is `ui/samplingBlock.ts`: the
  edge's in the card of the edge angles, the bulb angle's in that of the proximal angles, where the EPA without a distance is a button to the edge's box (`App.openEdgeSampling`), and a column of the EPA's table picks the same value as the chip there. S is shown once a card: in the settings' own title row, or in the
  group's title (`SizeText`). Which value is shown (`samplingShown`) and what is typed (`samplingTyped`) are view state, never in the file.
* **What is computed** (`App.updateEdgeAngles`, `EdgeAngleEntry`): the sections once a curve (`edgeSectionsSteps`: both ways from the edge, as far as the largest distance needs and some
  room), then the angles at the distances not computed yet (`edgeAnglesOnSteps`), each set kept as a part. So a value added is one pass over sections there already; they are cut again only when they end
  before it. A value deleted computes nothing: `pickPcts` picks the values there are from the parts, and an undo finds the rest of them still there. The distances and the reach are read together, before the sections are cut: a value added meanwhile may lie past their ends, and is left to the computation it asks for. EPA and the bulb angle come from the long section's two sides at once (`flakeAngles`).
* **Typing** (`App.typeSampling`) computes no angle: it draws the distance. The fitted length is typed the same way (see "The retouch mode").
* **The coverage on the model** (`App.syncCoverage`, `render/coverageLayer.ts`): at most once a frame, in the measure mode while the card with the settings is open (for the EPA, either of the two cards) and "Sampling coverage" is on in the Display menu.
  `edgeCoverage` gives, per distance, the points at d on both ways of every station, joined into a line on each side (broken where a section ends before d), and for the value shown and the one
  typed the rows of points between them and the edge, laid as a strip. Of the edge angles only one curve's are drawn, `App.edgeCurveShown`: the curve selected, or the only one measured; with several measured and none selected, nothing. They follow the sections, so they lie on the surface; the layer pulls them a little toward the eye. The one shown is
  solid with its strip, the other values dashed, the one typed dashed with a pale strip, a sweep's thin. EPA's and the bulb angle's are the length of the long section itself, with a dot at each distance.
* **One station's section** (`ui/edgeSectionPage.ts`, the profile panel's edge page): the section at `App.edgeStationAt`, with the points of every distance and the construction of the one shown; a slider, the chart and the station's section on the model go together.
* **The sweep** is worked out only for an export and is never kept: its rows go into `edge_angles.csv` and `flake_angles.csv` with those of the values. `App.sweptEdgeAngles` takes the open model's from the sections (cutting them farther when they must), with its progress; a folder's come from the batch worker (below).
  `expectedAngleRows` says how many rows the two files will have, for the dialog.
* **A folder's summary** goes by the folder's settings as they are now. `withSampling` gives them to every specimen, `resultsToMeasure` (`io/batch.ts`) says which of its stored results were taken with others, or do not say with which: the angles by their percentages, a flake's measures by `bsaLevel`, the retouch
  indices by `fitPct`; every sweep is one of them. One whose results are marked `unfinished` ("Results that are not out yet") has all of them measured, the regions, planes and symmetry too (`ResultsAsked.regions`), and a flake with retouch regions but no station stored its retouch: files written
  before there was the mark may hold indices of 0. `App.resultsOfFolder` has them measured from the model, one specimen after the other, in the batch worker (`MeshMeasurer.results`; counted in the progress, stopped by its button), by `projectResultsSteps` (`compute/projectResults.ts`, pure): the functions the app itself uses,
  on the regions of `projectLayersSteps`, with a `TriangleBvh` in place of the view's tree. One that fails is listed in `failures.csv` and keeps its other tables; what goes by the settings is then empty (`withResults`), never as other settings gave it, and so is all the rest of one marked `unfinished`. The points for geometric morphometrics are made in their own pass (`App.gmOfFolder`), also for one so marked; where that fails they are empty and listed.
  The view's tree sorts the triangles its own way and the worker leaves them as the file has them, so nothing measured may go by their order: the samples of the mirror deviation follow the vertices' numbers, and which of a section's two ways is the first goes by a direction (`ways` in `compute/retouchAngle.ts`).

Timed on the generated model of about 2 million triangles, 214 mm of edge, 213 stations (`npm run bench`; the longest stretch between two yields in brackets): the sections 35 ms (2) for 10 % of S and
84 ms (3) for 30 %; a distance added, 28 ms (4) at 10 % and 82 ms (2) at 30 %; a distance typed, 2 ms; a sweep of 15 distances, 246 ms (2). In the app on a model as large: from Enter to the new angles 60 to 150 ms, the 40 ms
they wait for further changes included, with no pause over 15 ms; what typing draws is made in 4 to 9 ms and shown with the next frame; deleting takes 6 ms.
Another fitted length (10e) refits those 213 stations, all retouched, in 0.2 s (1). In the app, on T8 with 2.1 million triangles and 62 retouched stations, the new indices are on the screen about 160 ms after Enter (260 ms the first time), the 60 ms they wait
for further changes included, with no pause over 30 ms.

## Edge angles

**Which curves.** The card of the edge angles (`edgeAngleSection`) is always there in the measure mode, whatever the type: it lists every curve with a box that says whether it is measured (`setCurveEdgeAngle`, a Command; the box does not select the row), and nothing in the annotate mode asks. The rows are kept while the curves are the same ones, since the results come in curve by curve. Without a curve its title says so, without a stated unit too. The chart and the rest (`#edge-results`) are there once a curve is measured and a distance given, and are `App.edgeCurveShown`'s.

`compute/edgeAngle.ts` is pure: `referenceCurve`, then per station a section (`sectionByPlane` with a `SectionReach`: the BVH, `render/bvhPlane.ts`, also prunes by the
sphere), A on it and the two ways along the line, for three points and two lines; and from the same A the surface average (below). `App.updateEdgeAngles` runs it in slices, per curve and only for what changed ("Settings of the measurements"), and keeps the results
in `App.edgeResults`; they go to `derived.edgeAngles`, which the summary export reads as it does the regions. In the measure mode the selected curve is drawn by `render/edgeAngleLayer.ts` (`Line2`
with vertex colours, one hue, along the curve's own points by `valuesAlongCurve`: straight lines between stations would cut through the mesh; the curve layer then draws only its label, `drawnElsewhere`, since two lines at one depth fight) with a scale of two numbers (`#edge-legend`), and `ui/edgeAngleChart.ts` draws the angle along it in the section
of the edge angles.

**The surface average** (`surfaceAverageAt`; Valletta et al. 2020, Artifact3-D's angle between surfaces). Artifact3-D takes the triangles round
a line through two points the user picks; here the line is the curve's tangent t (the section's normal) at each station, through A, so a curved
edge is followed. Taken are the triangles whose centres lie within half a slab of A along t and within d of the line. The slab is `surfaceSlabMm`:
`SURFACE_SLAB_MM`, the stations' spacing, or `SLAB_MIN_EDGES` mean edge lengths of the mesh where that is more, since on a coarse scan a slab of 1 mm can fall between
the centres and leave a station empty. m is their
area-weighted normal sum; the sign of n · (t × m) says each one's side (none for one along m to within rounding, `ON_SIDE`); N₁ and N₂ are the
sides' area-weighted normal sums, and the angle is 180° less the angle between them. Empty when a side has no triangle: a flat surface, or a mesh so
coarse that no centre falls within d. The candidates come from the same BVH with `SectionReach.slab`, so each station looks at the triangles near it
alone, inside the same `Steps`.

**Station by station, and no mean**: a curve often has stretches with very different angles, and a mean over them is none of them, so a mean is left to
R, over the stations the user wants (the example in `docs/project-format.md`). The surface average is taken once per station too, not once
over a whole stretch as Artifact3-D does it: the sums of normals of a curved or closed edge would partly cancel out. Nothing but the angles is kept.

**One method and one distance at a time.** `#edge-method` over the chart is `App.edgeMethod`: the chart's line, the colours of the edge and the station's
section are by it. `#epa-method` under the title of the proximal angles is `App.epaMethod` (three points or two lines: neither has a surface
average) and picks the row of the EPA and of the bulb angle alike. Each is a preference of its own (`edgeMethod`, `epaMethod`; three points at first), never in
the project file. The distance shown is `App.samplingPick('edge')`, a chip of the settings. Exports have every method and distance whichever is shown.

**The chart** (`ui/edgeAngleChart.ts`) takes its lines as `ChartSeries`, built by the sidebar: the distance shown in one hue, retouch layers in one ordered hue with dashes. Where the method and the distance shown have no angle at any station of the
stretch shown (all of the curve, or a working edge's stations by `edgeLabels`, as `edge_angles.csv` says them), one line stands in its place with the reason (`ChartInput.empty`, `noAngle` in the sidebar): the mesh is not closed, the section ends too soon, no triangles
on one side, or a mesh too coarse for the surface average (with the mean edge length when the slab was made thicker for it, `coarseMeshMm`, and the distance is one the mesh is too coarse for, `tooCoarseFor`; the tooltip of a single gap says it too).

**A station's drawing.** With the surface average shown, `EdgeAngleChart.onHover` and `onPress` say the value nearest the pointer; the hint
`edgesfa:<curve>|<station>|<percentage>` tints the two groups of triangles. They are worked out for that station alone
(`surfaceAverageStation`, `App.surfaceFacesAt`), by the function that measured it; no lists of triangles are kept.

**The line measured** (`compute/measuredLine.ts`, pure): `measuredLine(curve, state)` is what a curve is measured along: a flake's edge without what runs along the closed platform outline, any other curve as it is. It needs the state alone, no mesh, so the app, the tables and the summary export all get the same line, and it is kept per `points` array (curves change by being replaced). Everything that measures goes through it: the stations (`updateEdgeAngles`, `updateRetouchAngles`, `sectionAtStation`), the working edges (`edgeAxis`, `edgeLabels`, the actions and the layer), the colours along the curve. What cuts the regions or draws the curve itself reads the curve. `App.lineOf` is the shorthand. GM goes on cutting the edge at the platform ends itself (`edgeLine`).

**The regions beside the stations** (`region_left`, `region_right` of `edge_angles.csv`) are for the exports alone, and stored as `derived.stationRegions` as the arrows' `startRegions` are. A station's section keeps the triangle each of its stretches lies in (`SectionWay.faces`), so `facesBeside` reads the triangle at a distance along either way and which way is on the left; `stationRegionsOf` (`compute/projectRegions.ts`) says whose region each lies in, the lower layer's first. The distance is `stationSideDistance`, not zero: a border follows the mesh's edges and may run on the other side of the edge drawn. With a stated unit the sections are there as soon as a curve is ticked, also before a distance is given, and always go at least that far.

## An edge as a ring

An edge is a closed curve, or the open curves of one type together (`core/edgeRings.ts`, which needs the state alone: `mayBeEdge`, which keeps the outline of a core's face out unless its edge angles are ticked, for these, the symmetry references and `soleEdgeCurve` alike; `edgeRings`, `measuredRings` for the ones with waviness and roughness, `ringOf` a curve, `ringLabel`; an edge goes by its first curve's id). `compute/edgeRing.ts` (pure, `Steps`) puts it on the mesh, `edgeOnMeshSteps`: `ringSteps` lays the open curves round the vertices' mean and fills the gaps with the model's outline (`outlineSteps`, shared with Complete loop), twice, the second time in the plane of the ring found first; `edgePlaces` lays the 1000 places; `sharpPlacesSteps` and `bluntShiftSteps` go once each over the mesh's vertices, in slices, and find those near a place by a grid over the places (whether a vertex lies on the rim is asked only of one near a blunt place). The result, `EdgeOnMesh`, is what both the waviness and the symmetry go by, so the two always have the same ring. The steps, the constants (`EDGE_RING_PARAMETERS`) and their source are in `docs/project-format.md`.

## Edge sinuosity

`compute/sinuosity.ts` is pure: `edgeWaves` turns the places of a ring into the three lines P₄, P₈ and P₁₀₀ and how far they lie apart. It takes about 4 ms, the coefficients summed as they are defined (no FFT), so it is done again wherever it is needed: for the values, the drawing and the columns of `curves.csv`. `edgeSinuositySteps` puts the ring and the waves together; what it returns, with the sharp places as stretches and the blunt ones' moves, is what is stored and all that the tables and the hints need besides the curves (`storedEdge`: no mesh).

`App.updateSinuosity` measures the edges with a ticked curve whose points are others than those it has (curves change by being replaced), on nothing else: neither the unit, the distances nor the regions count. The card (`edgeSinuositySection`) is there while a curve is ticked, one row an edge ("C1 + C2"); edges without values say why, in one line when all have the same reason. `sinuosityHint` draws the two lines of a value from `edgeWaves` all round, cut where what counts (drawn and sharp) ends. The batch worker has no three.js to give it the vertices' normals: `vertexNormalsSteps` (`compute/meshGeometry.ts`) makes the same ones.

## Retouch layers

`compute/retouchAngle.ts` is pure, and shares the stations with the edge angles (`stationPlan`). It takes the partition's piece of each triangle and the pieces in a layer: `SectionLine.faces` says which triangle each stretch of a section lies in, so a layer's ends come from the regions themselves, with no choice of curves to make. `App.updateRetouchAngles` runs after the regions are resolved, in slices, along the curves that take working edges, only for what changed (`partitionVersion` and the pieces are in the key), and only when there is a retouch region: the section there is the whole plane, not the sphere of the edge angles. On a closed section each way goes all round it, back to the edge, so both are as long.

## Retouch indices

`compute/retouchIndex.ts` is pure and takes no mesh edges or regions as such: `faceOf` says which part of the flake each triangle lies in, `pieceOfFace` and `pieces` which are in a retouch layer, so tests hand them over triangle by triangle. `compute/retouchAngle.ts` keeps what it cut: `retouchSectionsSteps` returns, beside the angles, each retouched station's two ways along the section (`StationSection`: polyline, triangle of each stretch, arc lengths) and the layers along them. These stay in memory, in `App.retouchResults`, and never reach the file, so a change of the fitted length refits without cutting the mesh again. `App.updateRetouchIndices` runs after the retouch layers (`updateRetouchAngles` schedules it; while the regions or the layers are still due it does nothing, for with no station yet the indices would come out 0, and `retouchResult` has none to show) and on changes of the flake's data or the specimen, in slices and keyed by all it reads; the frame of the plan and its outline (`segmentFrameSteps`, `segmentOutlineSteps`, each a pass over the mesh) and the triangles' parts (`faceOfTrianglesSteps`) are kept while their own inputs stay. `RetouchIndexResult` holds what is stored (`indices`), and what is only for the screen: `reasons`, and `details`, per station, with the reason and the fit. The flake's own settings are `flake.retouch`, changed by `setRetouchAxis` and `setRetouchFlip`; in the state the key is absent while they are the default (`retouchSettingsOf`), a file always has it. The fitted length is a folder's (`sampling.retouch_fit_pct`, "Settings of the measurements"): what goes by it is empty without the specimen's size (`mesh_open`), and the rest, from GIUR to the curvature, does not go by it. Where the two lines meet farther from the edge than `RECESSION_MAX_SIZES` times that size, the faces are nearly parallel and the station says nothing of the original edge (`edge_too_far`, `originalSurface`); it is filled in from its neighbours like any other gap (`fillGaps`; with no area known on the curve it stays empty), and `gapsReason` gives the specimen and a working edge that reason when at least half of their gaps have it. Stretches of stations with their short gaps bridged come from `compute/runs.ts`. The summary export reads `derived.retouchIndices`, as it does the retouch layers, while they were taken with the folder's length.

## The retouch mode

`App.retouching` is the mode on a flake with a model. With no retouch region the indices' card is one line (the indices are 0, and exported so) and the section and plan panels open only when turned on by hand (`App.retouchPanelShown`, `retouchPanelAsked`). Annotating stays in the annotate mode; here one tool, `tools/stationTool.ts`, always on with no button or key, moves the current station (`App.retouchStation`: a curve and a station number, view state, never in the file), which goes by itself to the largest missing area until the user moves it (`stationAuto`). `App.syncStation` runs at most once a frame (`queueStation`) and tells everything that shows the station: the section's line and the mark on the model, the section panel, the plan's mark (moved, not drawn again), the chart's line (`sidebar.refresh('station')`). A station with no layer keeps no section, so its section is cut when asked for (`sectionAtStation`, one cached).

* **One drawing** (`render/retouchDrawing.ts`, no DOM): `sectionModel` lays a station's section out on the page's plane; `sectionDrawing` and `planDrawing` turn that and the plan into a list of primitives in a palette. The panels (`ui/retouchPanels.ts`) write them as SVG in `SCREEN_PALETTE` (the shell's variables, so the theme follows); an export takes the same primitives in `PRINT_PALETTE` to scale (`svgFile`, in mm), and `drawingPng` rasterises that SVG, or calls `drawPrims` on a canvas where the browser will not hand back one an SVG was drawn on.
* **The plan** (`compute/retouchPlan.ts`, pure): `planShape` from the outline's cells; `planRegionsSteps` projects the borders of the retouch regions, not their triangles, so the drawing stays small on any scan. `segmentLinesSteps` gives the same lines on the model as level lines of a field over the vertices (`isoLines`), kept while the frame stays. `penetrationAt` runs on across the rows, so the line between the zones is one level line and closes by itself: on the model over the vertices, on the plan over a grid of the outline's cells (`levelRings`). `drawnOutline` closes notches of three cells or less for drawing only: a cell holds the furthest vertex that falls into it, so with rim vertices further apart than the cells the raw outline is a saw. The indices use the raw cells.
* **The fitted length** (`#retouch-fit-value`, in % of the specimen's size, with its millimetres beside it): typing computes no index. `App.typeFitPct` (view state, `fitTyped`) has the section panel draw the stretches that length would take, dashed, beside those in force: `stationFits` returns them from the same fit the indices use (`originalFits`), `sectionModel` lays them out (`typed`), and an exported drawing never has them. Enter or leaving the box is one `setRetouchFitPct`, which refits every station; Esc drops what was typed.
* **The chart**: `ui/edgeAngleChart.ts` takes an id prefix, a cursor and a press; the measure mode's shows one distance, this mode's the layers, each with its own method and series (`edgeMethod`, `retouchMethod`). `syncEdgeColors` colours the selected curve in the measure mode and the station's curve here.

## Working edges

`ProjectState.workingEdges` holds stretches of a flake's `edge` curves (`takesWorkingEdges`), as two points each; `compute/workingEdge.ts` (pure) places them on the curve's reference line whenever they are used (`edgeAxis`, `placedEdges`), so a curve that changes takes them along with no change to the data. Every change is one `SetWorkingEdgesCommand` (the list and its counter), through `addWorkingEdge`, `updateWorkingEdge`, `otherWorkingEdgeStretch`, `deleteWorkingEdge` and `generateWorkingEdges`, which check them first (`refusalOf`, by label when it overlaps); `deleteCurve` and a replaced platform outline take theirs in the same step.

Nothing is cut or fitted again for them: `workingEdgeDetails` shares out what the stations already have (`stationWeights`, `ownerAt`). It needs the edge angles' stations and a finished `RetouchIndexResult`, and is cheap, so `App.workingEdgeDetails` keeps it until a store change or a new result clears it. `derived.workingEdges` holds its rows; the screen also takes the reasons, the chord on the plan and the station to go to, which are not stored. The per-station columns of the tables are worked out when they are written (`edgeLabels`, from the state alone), so a summary reads the same from stored results as the open model does.

`tools/workingEdgeTool.ts` takes two clicks on such a curve (`App.edgePlaceAt`: `CurveLayer.pickAmong`; near an end of another edge, that very point, so the two share it). The select tool drags ends through `ToolContext.edgeEnds`; `clampedEnd` keeps the end from passing its neighbour's (it stops on that point) or coming too close to its own other end. `render/workingEdgeLayer.ts` draws a band in the annotate mode and ticks in the measure and retouch modes, with the labels, and holds the handles. In the charts `EdgeAngleChart` takes `edges` (the strip over the axis) and `view` (one stretch, which may run on past the curve's start: `along`, `onAxis`); the choice is `edgeChoice` in the sidebar, view state of each chart. The row picked in the table of the indices (`App.planEdgeId`) puts that edge and its own chord on the plan (`PlanOptions.edge`).

## Geometric morphometrics

`compute/gm.ts` is pure: `gmSteps` takes the annotations (`state.gm`, the frame, the landmarks, the curves) and the mesh, in slices. `GmMesh.candidates` hands over the triangles a line may cross (`bvhRayCandidates`; without it, all of them). `gmMissingInputs` tells what is lacking without a mesh. The app holds the result in `App.gm`, keyed by what it was made from (`gmKey`), and draws the points with `render/gmLayer.ts` when asked. The curves' ends are single points (`anchorAt`). A landmark that a curve begins, ends or goes by has to stand on it: one further off than 10 % of the curve's length (`GM_LIST_PARAMETERS.NEAR_SHARE`, the limit where the lists are made from a specimen) counts as lacking (`offCurve`, code `landmark_far`), a flake's own three at its edge and its platform outline as well (`flakeCurves`; not the point of percussion at an open edge, which stops at the platform). Three ways: a flake's own grids (its three landmarks, edge and platform outline, then the grids on its faces), a template, or for a core and a generic specimen a grid in the specimen frame. The two lists `gm.landmarks` and `gm.curves` are every type's: on a flake what they name comes after its own landmarks and after its own curves (34m.3); points along a curve are asked for nowhere else.

`state.gm` is a Command; in a folder `App.keepFolderGm` copies it to `LithicAnalyst/gm-config.json`, and each project opened takes the folder's. Points depend on the mesh, so a summary cannot make them from the annotations alone: `App.gmOfFolder` takes those stored with this configuration, has the batch worker make the others' (by a template, or by the grid in the frame), and opens the models of flakes by their own grids in turn (as the figures of a folder do); `gmOutputs` writes them and lists what is left out.

**The card** (`ui/gmCard.ts`) has two layers. The first says what is asked for, a line to tick for each part with how many points it has, or, by the grid in the frame, the shared frame check (`frameCheck`, prefix `gm-frame`), rows and columns; then the total, what lacks, what is to be looked at, and "Show points", the one switch for all three types (`display.gmPoints`, a preference). "Detailed settings" holds the rest. An unticked item of a list (`on: false`) keeps its place and is in nothing: not in the points, not in what lacks, not in the exports (`ticked`).

**By the grid in the specimen frame** (`compute/frameGrid.ts`, `gmOfFrameSteps`): `frameGridSteps` cuts the model across Y at each row and across X at the columns of the uppermost and the lowest row, with `sectionByPlane`. The triangles each cut may cross are found for all the cuts in one pass over the mesh (`trianglesAcross`), which needs no tree, so the worker can do it as the page does; 50 × 50 on two million triangles take 0.9 s, in slices. A column's line that meets the cut an odd number of times goes through a hole: `facesFront` says by the triangle's winding which face is there. The definition is in `project-format.md`.

**One specimen as the template** (`compute/gmLists.ts`, `App.useAsGmTemplate`): `gmListsSteps` makes the lists from a specimen's own annotations (its faces among the regions, their outlines not among the curves), `gmLeftOut` says what it has more than one of, `curveLacks` what keeps a curve unticked. `App.layGmTemplate(true)` lays the points by those lists and sets lists and template as one Command; when nothing can be laid the lists are set without a template, and a toast says why.

**Which way round a closed curve runs**: `curveSidesOf` (`compute/projectRegions.ts`) takes the mesh edges the curve cuts the surface along (`chains`, those the regions are parted by) and gives the length along which each region lies on its left and on its right, as seen from outside (the sign of the volume tells the winding). By a landmark opposite the start instead, 28 of 60 generated handaxes went the other way than the rest.

**By a template** (`gmOfListsSteps` for a core or a generic specimen, the end of `gmSteps` for a flake; both call `templatePointsSteps`):

* `compute/gmTemplate.ts` (pure): `layPatchSteps` lays a region's points; `gmInUse`, `usesTemplate`, `gmConfigSummary` (the configuration without the points, as results and manifests hold it), `gmManifest`, `gmCacheKey`, and the anchors' and regions' hashes.
* `compute/tps.ts` (pure): `similarityFit`, `tpsFitSteps`, `anchorWarpSteps`. The system is solved directly: `M = −ΠKΠ + cUUᵀ` on the space across the affine part (`Π` the projection across it, `U` its basis), by a Cholesky in blocks of columns with four dot products at a time, which takes half the time of the plain one and keeps 2000 anchors under a second (`scripts/bench.ts`, 11a, 11b). Conjugate gradients were tried: on anchors spread over a surface they took 80 to 200 iterations, slower than this.
* `compute/triangleBvh.ts` (pure, no three.js): an AABB tree over some of a mesh's triangles, for the nearest point. `faceNearest` says which triangle a point lies on: the nearest or, of several as near (within 10⁻¹² of the mesh's diagonal: on an edge, at a corner), the one whose vertex numbers, in order of size, come first. The page asks the view's tree (`bvhFaceAt`, `render/bvhPlane.ts`), a summary this one (`TriangleBvh.faceAt`); each has the triangles in an order of its own, so neither may go by the one it finds first. `GmRegionSource.find(type)` gives a region's triangles and its tree on demand; `App.gmRegions` keeps the trees while the pieces stay the same.
* `compute/projectRegions.ts` (pure): where a project's regions lie on a mesh, from its curves and seeds alone: `projectLayersSteps` is what `App` does with the view's tree and tools, with `TriangleBvh` in their place; `upperComponentsOf`, `bandGroupsOf` are shared by the two, as are `regionPieces`, `retouchLayerPieces` and `facePieces` (the pieces of a type, of the retouch layers, of a flake's faces), so that what decides which piece a region is stands in one place. `gmOfProjectSteps` makes a specimen's points from a project and a mesh.
* The summary: `gmOfFolder` keeps what is stored while `gmCacheKey` is the same (`derived.gm.key`, the grid in the frame too), the rest goes to the batch worker (`MeshJobs.gm`, job `gm`, `MeshMeasurer.gm`). Flakes by their own grids still open their models in turn: their rays need the view's tree.
* `App.layGmTemplate` checks the anchors (`gmAnchorRows`, no mesh needed) and the regions, lays each patch in slices, and sets `state.gm.template` as one Command. `App.gmTemplateInfo` compares the template's hashes with its annotations, from the open project or the folder's index. The template's anchors are in the configuration, so passing on does not read its project or its model; `App.templateThere` looks only whether its model is listed.
* `App.gmSeen`: how points came out in this session, for the folder's list, since an unedited project is not saved. Cleared when the configuration changes.

The path of a flake's grids through `gmSteps` is as it was: `tests/gmTemplate.test.ts` holds the checksums of its exports as they were before the template, the two columns `row` and `col` apart.

**The files**: `gmFiles` (`io/landmarks.ts`) gives one specimen's, `gmOutputs` (`io/batch.ts`) a summary's, both by kind (`GmKinds`: the tables, the other formats), all in `gm/` (`GM_FOLDER`). The export dialog has one item for each kind (`App.gmExportables`, `#export-folder-gm`); an item's `text` may give several files with their folder, and a single file downloaded by itself loses it. `gmExpected` tells from the annotations alone how many points and specimens a summary will hold, for the dialog. `gmManifest` says in the manifest how they were made.

## Landmarks

* `ProjectState.landmarks` (export order) changes through `SetLandmarksCommand`, which keeps the list and its
  counter before and after.
* **The name of a new one** (`addLandmark`, `continuedName` in `core/actions.ts`): the names carried over from the last specimen come first, while they are
  in use. Else it goes on from the one placed last, by `createdAt`, when that has a name of its own ending in a number: the next number not taken, in as many
  digits (`edge_02` after `edge_01`); names of the carried-over list that were skipped are not given. Else LM1, LM2, … by the counter, which only these raise. All of it is told from
  the landmarks themselves, so it is right after undo and redo and when a project is opened again. A name `LM<n>` with a number below the counter is taken for one never renamed.
* `compute/landmarks.ts`: `landmarkTable` (the landmarks in export order), and what the points along curves need
  (`arcLengths`, `nearestArc`, `pointAtArc`). `io/landmarks.ts` writes TPS, Slicer
  `.fcsv` and the CSV from it, so all exports share one numbering.
* `tools/landmarkTool.ts` places (snapping like curve points) and drags landmarks;
  `render/landmarkLayer.ts` draws them with their names, as spheres fitted on every camera change: `render/landmarkSize.ts` (no three.js) gives the diameter, a share of the model's diagonal held within limits in CSS pixels (`dotDiameterPx`), at `Viewer.worldPerPixel` of their own depth, and the ball rests one radius toward the camera along the line of sight, so the surface it marks hides none of it and its place on the screen stays. Real geometry, so other parts of the surface still hide them. `render/gmLayer.ts` does the same in its vertex shader, as point sprites of `renderer.getPixelRatio()` device pixels per CSS pixel. Hiding and picking go by
  screen pixels (`hiddenBeyond`, `LANDMARK_PICK_PX`). Figures draw them in 2D at `FIGURE_LANDMARK_MM` on the paper, the outline included. Names carried
  over from the last specimen are kept in local preferences keyed by mesh checksum
  (`App.previousNames`); the queue itself is session state, not project data.

## Importing scar vectors (IGES)

Scar vectors drawn in another program come as line segments of an IGES file. Only they move to fit the model; the model and the
stored coordinates never do, and each import is recorded in the project (`ProjectState.imports`, `ImportRecord`).

* `io/iges.ts` (no DOM): `readIges` reads fixed-format IGES (80 columns, the section in column 73): the global section by its own
  delimiters, with Hollerith strings (`globalFields`, `splitFields`), the directory two lines an entity, each entity's parameter
  lines joined (Fortran's `D` exponents read). Lines (110, form 0), polylines (106, paths: first and last point) and rational
  B-splines (126: a clamped one's end control points, else de Boor at its parameter limits) give segments, under the 124 matrices
  they refer to; rays, unbounded lines, hidden entities (status `01…`), segments of no length and other entities are counted in
  `skipped`. Segments with both ends within `IGES_IMPORT.SAME_SHARE` of their diagonal are one (`duplicates`), the other way round a
  `conflict`. `igesUnitMm` reads the header's unit.
* `compute/igesAlign.ts` (pure; its parameters in `IGES_IMPORT`): `judgeUnits` tries the vectors as they are and as the header
  says (`headerFactor`, a model unit not stated counting as mm), and keeps the one of a sensible size (`SIZE_RATIO`) nearest the
  surface, or the one nearest the model's size; `isAligned` (median within `tol`, 90 % within `P90_TOLS · tol`). A `Placement` is
  scale (the unit's, never fitted) · rotation + translation; `fitPairs` makes it from the pairs (one: a move; two: the least turn
  lining up their direction, the move by least squares; three or more: `kabsch`, Horn's quaternion, by `symmetricEigen`);
  `icpSteps` is the automatic fit, trimmed rigid point-to-plane ICP; `placeArrows` puts the ends on the surface and marks those far
  off. A `SurfaceQuery` (nearest point, outward normal, box) comes from the open mesh's BVH (`bvhSurface` in
  `render/bvhPlane.ts`) or, in the batch worker, from a `TriangleBvh` (`meshSurfaceSteps`).
* `ui/igesAlign.ts` (`IgesAlign`) is the "Align vectors" mode: its floating panel (`#align-panel`: unit, reverse, pairs,
  residual, fit, undo fit, previous transform, confirm, cancel), the ends as drawn (they move to each new placement in
  `MOVE_MS`), and the pairs, by end (`2 × segment + 0 | 1`). `tools/alignTool.ts` takes an end within `GRAB_PX` and drops it where
  the pointer is on the model; anywhere else the view turns. `render/igesLayer.ts` draws the vectors over everything (lines with
  a halo, heads, the ends as dots) in colours no data uses (`IGES_COLORS`).
* `App`: File ▸ Import scar vectors (IGES) (`importIgesFile`, a file of the same checksum asked about first) → `startAlign` (into
  the annotate mode and the `align` tool; another tool, mode or model leaves it, as Esc does; while it lasts the keys are its own
  but Space and L) → `confirmAlign`, which calls `importScars` (`core/actions.ts`): one `ImportScarsCommand` with the scars and
  the record, and the record's `parameters` (all of `IGES_IMPORT`, as they were). `scarsToCheck` gives the arrows marked to check and not edited since (`modifiedAt === createdAt`), shown as
  `.check-dot` in the list; `scarSources` the `source` column of `scar_vectors.csv`.
* **A folder** (`App.importFolderIges`): `Workspace.iges` lists the folder's IGES files and `igesFor` finds a model's (same folder,
  same name, any case). Each model is hashed and judged in the batch worker (`MeshJobs.iges`, job `iges`), passed by when its
  project has that file's checksum imported already. After the summary, those on their model are imported into a `ProjectStore`
  of their project (or a fresh one, `App.freshProject`) and written as the folder's copy is (read-only: kept for the session), with
  the results the file stored (`storedMeshResults`; without any, the file is marked `unfinished`); the open model takes them in its own store. The others go into
  `App.pendingAlign` (session state: "To align" in the list, counted by Shift+PageDown); opening one goes into the mode with its
  file (`alignFromFolder`), and confirming takes the mark away.

## Workspace and batch runs

* `io/workspace.ts`: a folder of models and project files, read with its subfolders (paths
  relative to the folder, `/`) — writable through the File System Access API
  (`showDirectoryPicker`, Chrome / Edge, not inside frames; `write` makes the folders on the
  way), otherwise read-only from a directory upload (`<input webkitdirectory>`). `classify` says
  what counts: models anywhere but in folders starting with "." and in `LithicAnalyst/`; project
  files in `LithicAnalyst/projects/` and, from earlier versions, any `.json` next to the models.
  `specimenIds` names the models (file name; path where names are shared), `timeStamp` /
  `freshFolder` name export folders that never overwrite one.
* **Subfolders.** One that cannot be read is left out and named in a toast (`Workspace.unread`); the rest opens, and
  the folder can be written to. Project files that a subfolder has of its own, from when it was opened by itself
  (`site1/LithicAnalyst/projects/…`), are listed apart (`Workspace.nested`): opening the folder asks once whether to
  copy those that it keeps none itself for (`App.offerNested`). The files copied stay as they are.
* The folder's card starts with "New models" (`#workspace-new-type`): the type a model without a
  project starts as, the `specimenType` preference that the start page's cards and the specimen panel
  also write (`App.setNewSpecimenType`); the list's type filter (`#workspace-type`) stays apart below it.
* The app's files go into `LithicAnalyst/`: the open model's project is written to
  `projects/<model path>.lithicanalyst.json` (800 ms after an edit, and at once on Save: see "A folder's
  project files") and looked for there when the model opens (see "Opening and closing a model"). In a
  read-only folder what would be written is kept in memory (`Workspace.session`) and downloaded as one ZIP
  of `LithicAnalyst/projects/…`; until then, leaving the page or the folder asks first (`beforeunload`,
  `App.lossOnLeaving`).
* `io/projectIndex.ts`: the folder's project files by checksum, each file read once, the first
  time a summary export or a comparison needs them; files the app writes are put in as written, and
  those of a model being opened as they are then.
* **A batch run asks nothing and writes no project file.** A model whose project file cannot be read, or was made
  on another model, counts as failed (`App.unusable`): it is in `failures.csv` with the reason, and in the toast's
  number. The models are opened `quiet` (`App.openFolderModel`), without the browser's autosaves; the folder's default frame is lent
  to them for the figure alone (`giveDefaultFrame`, `borrowing`). What was on the screen is put aside and back
  as it was, without reading it again (`App.rememberScreen`). The import of a folder's IGES files does write, through
  the same entry as every other write.
* **Summary export** (`App.exportFolder`, the export dialog's "whole folder"): for each model,
  one at a time and in a try/catch of its own (failures are listed, the rest goes on), the
  checksum finds its projects in the index (`ProjectIndex.forModel`: each project file goes with one model, also when two
  files of the folder have the same bytes). The model on screen, known by `App.modelPath` and not by its checksum, gives its
  current annotations, unless it was only opened and the folder has other observers' projects alone. When all of them were written by this version, which between two
  releases is this very commit ("About and credit"), and stored their measurements (and the vertices' axes for planes: `derived.vertices`), those are
  used (`savedResultsUsable`); else the model is parsed and measured once (length, width and
  thickness do not depend on a frame), with the configuration's box along each project's frame.
  Both go through `batchSpecimens`, so they give the same tables: one `BatchSpecimen` per project file
  of the model (34d; the model's own first, `primary`, the others by annotator), and `batchOutputs` puts
  `annotator` after `specimen_id` in every table (`withAnnotator`). The first of each model alone gives
  the points of geometric morphometrics (`gmOutputs`, `App.gmOfFolder`, `landmarks.tps`) and the ICC's
  observers (their manual measurements). `io/projectIndex.ts` reads the stored results through
  `upgradeDerived` (`core/schema.ts`), which makes the codes of before 34d new. Hashing, parsing, joining
  vertices and measuring run in the batch worker (`io/batchWorker.ts`, imported with
  `?worker&inline` into the single file; `io/meshJobs.ts` is the shared work, `io/meshMeasurer.ts`
  the client); where no worker can be made or it does not answer, the same jobs run on the page in
  slices. The open model uses what is on screen. What goes by the settings of the measurements and was stored with others than the
  folder's now is measured again after that, with every sweep (`App.resultsOfFolder`, see "Settings of the measurements"). So is what goes by the
  regions (`ResultsAsked.regions`) where a file has a region plane without its `rms`, or arrows and regions of the upper layer but not which of these the arrows
  start in (`derived.startRegions`), or a core's face but not what it is made of (`derived.coreFaces`), or a face with a seed in conflict while an outline has a face (`seedConflict`), or a region without its centroid: one written before they were stored, or after an IGES import into a folder's files, whose models are not opened.
  The waviness and roughness of an edge that has none stored, or has them by other rules than the present ones (the stored `parameters` differ), are measured by themselves (`ResultsAsked.sinuosity`), which needs no regions; a symmetry reference on open curves without values goes with the regions.
  The tables are written in slices too (`batchOutputsSteps`, a turn after each specimen's part of a table).
* **Figures for the whole folder** (`App.batchFigures`, "whole folder" in the figure section)
  open each model in the viewer, wait until what the figure shows is computed (`App.settled`: regions,
  the planes fitted to them, where planes and sections cut the model) and render the figure with the
  current settings. They need the page in front: a wake lock keeps the
  screen on where allowed, and the run pauses while the page is hidden (`App.whileHidden`); the
  remaining time leaves the pauses out. A file is named after its specimen, and where specimens of the same
  subfolder share an ID, after the model's file too (`modelNames` in `io/batch.ts`).
* Every export with a folder open goes into a new `LithicAnalyst/exports/<time>/` or
  `figures/<time>/` (`App.exportSink`) with a `manifest.json` (and `failures.csv` when something
  failed); a read-only folder gets one ZIP of that layout instead.
* The folder panel lists the models (filter, a dot for "has a project" from the listing alone,
  only the rows in view made) and steps through them (PageUp / PageDown, Shift+PageDown: next not
  started).

## Compare mode

* Observers are the open project plus project files of the same mesh (SHA-256), read with
  `parseProjectFile`; they live in the app only (`App.observers`), never in a project file.
* Each observer's arrows, curves and landmarks are drawn by its own `ArrowLayer`, `CurveLayer`
  and `LandmarkLayer` (`fixedColor`; labels only for the open project); the open project's
  normal layers step aside meanwhile. Landmarks go by the names the other modes show, a flake's platform ends by the side
  on each observer's own technological frame (`App.labelledLandmarks`).
* The sidebar groups the long table by object and observer pair. The paired scar regions' rows are named
  "Scar regions"; a κ with no value (one category throughout) shows "—" and says why, one near 0
  (`KAPPA_NEAR_ZERO`) gives the agreement rate in its tip. A click on a row of arrows,
  curves or landmarks calls `App.focusAgreement`, which finds the pair (or point)
  with the largest value of that metric and draws it selected in both observers' layers.
* Only what the observers annotated is compared (34d): arrows, scar attributes, relations, curves,
  regions, landmarks, the technological axis and manual measurements. What is computed
  from them (fitted planes, the automatic measurements, a flake's measures, region areas) is not, in
  the comparison or in `icc.csv`: the summary export has each project file's rows (`annotator`
  column) for comparing those in R.
* `App.updateAgreement` gathers what needs the mesh — the region type of every triangle in both layers
  (`App.observerFaces`: `projectLayersSteps` on the observer's own project, kept until its curves, its regions, a core's arrows or the type change) — and hands it to
  `compute/agreement.ts`: `assign` (Hungarian method with a distance limit), `cohenKappa`,
  `fleissKappa`, `icc21`, `curveDistance` (resampled to `AGREEMENT_CURVE_SAMPLES`, and to
  `AGREEMENT_CURVE_MATCH_SAMPLES` for the pairing), `compareObservers` (the long table) and
  `summarize`. It reruns, debounced, after any change while the mode is shown. `landmarksByName`
  gives a specimen's fixed landmarks by the names they are exported with (a flake's platform ends by
  side, `platformSides` on its own technological frame), for the pairing and for `focusAgreement`.
  The technological axis rows (`pop_distance`, `angle_deg`) need no pairing. An export of the mode
  writes `options.agreement` (`App.agreementParameters`: the distance limit and the resampling) into
  the manifest.

## Symmetry

`state.symmetry` holds the references (`SymmetryRef`: a source, `upHint`, `swap`); every change is a `SetSymmetryCommand`
over the list and its counter (labels and notes merge while typed). The results are derived, in the symmetry worker:

* `compute/split.ts` parts a mesh: `splitByPlaneSteps` sums signed tetrahedra from a point on the plane over the triangles (clipped at
  the plane) on its upper side, and their clipped areas; `splitByLoopSteps` partitions along a closed chain of mesh edges and sums each
  side from the chain's centre. Of more than two pieces, those of at most `LOOP_FRAGMENT_SHARE` of the surface, a few triangles the chain goes
  round, join the side they lie on (`sidesOfPiecesSteps`); with a larger one the curve crosses itself, and there is no split. In both, the cap closing each part has zero volume relative to that reference point, so no cap is built.
* `compute/symmetry.ts` (pure, `Steps`): `symmetrySource` turns a source into a plane (a fitted plane's result; the plane of an edge,
  `ringPlane` of its places, turned by `upHint`; a frame's axis through the point of percussion or the surface centroid), or says why there
  is none (`too_short`, `overlap`). `partingLineSteps` is the line an edge parts the mesh along: a chain of mesh edges through the vertices
  nearest to the curves' points and to the ring's places over the gaps, and which of them lie in a gap. Once a model,
  `meshMomentsSteps` (area, volume, box, surface centroid) and `symmetryMeshSteps`: the edge table, a `TriangleBvh` over all the
  triangles, and two sets of samples — `SYM_DEVIATION_SAMPLES` points on the surface (systematic along the running sum of the
  triangles' areas, in the order of their vertices' numbers, `trianglesInOrderSteps`; the place within a triangle from the R2 low-discrepancy sequence) and, on a closed mesh, the points of a regular grid
  (step (V / `SYM_OVERLAP_SAMPLES`)^(1/3), half a step in from the box's corner) that lie inside it. Each reference has three parts, each
  its own `Steps`: ① `symmetrySidesSteps` parts the sides (along the curve, or by the plane) for the volumes, areas and the volume and
  area symmetries; ② `deviationStatsSteps` mirrors the surface samples and takes their nearest points on the surface (no mirrored mesh;
  the quantile by selection, `robust.weightedQuantile`); ③ `shapeSymmetrySteps` mirrors the interior samples and counts those still
  inside. `vertexDeviationSteps` gives the deviation at every vertex, only for the shading. `symmetryValues` turns the parts there are
  into values (swapping A and B, the plane to original coordinates; the three symmetries do not change with a swap).
* A curve round a hollow, such as a scar's outline, has a side that lies outside the specimen once it is closed over the hollow, and its volume is negative (`hollowSide`): both volumes and
  their symmetry are then empty (`negative_volume`), and the bicone on it says the same; the areas, the deviation and the shape symmetry stay. The sides have a reason for each of the three
  (`volumeReason`, `areaReason`, `shapeReason`).
* Inside or not (`insideMesh`): `TriangleBvh.crossings` counts the triangles a ray crosses (slab test down the tree, Möller–Trumbore at
  the leaves, a fixed stack, no allocation); along each of the three `SYM_RAY_DIRECTIONS` (none along an axis, so a grid's rows and
  axis-aligned faces do not meet a ray edge-on) odd is inside, and the majority of the three decides (the third ray only when the first
  two disagree). A point outside the tree's box is outside at once.
* The worker (`io/symmetryWorker.ts`, imported with `?worker&inline` like the batch worker) wraps `io/symmetryJobs.ts`'s
  `SymmetryEngine`. Messages: `mesh` (copies of the positions and index, transferred; it answers `mesh` with the surface centroid after
  the moments, then `ready` once prepared), `task` (`SymmetryJob`s: a key naming the inputs, the plane in positions' coordinates, a
  edge's chain of vertices — still followed on the page, as its ring is found there — whether the mesh is closed, and the parts asked for in order: `sides`,
  `deviation`, `shape`, `vertices`), `drop` (the model went). It answers each part as a `result` as soon as it is done (the sides' face
  sides and the vertex deviations transferred), `progress` (stage and share, at once when a stage begins and then at most every
  `PROGRESS_MS`), `idle`, `error`. Sides that a plane does not cut, or of an open mesh, drop the shape asked for with them (`null`).
* Cancelling: the worker runs the steps in slices of about 30 ms with a turn of its event loop between (`runInSlices`, a
  `MessageChannel` message to itself), so a new task is heard; it replaces the list in hand, and the part being computed goes on only
  when the new task asks for it too (it is checked at each yield and otherwise dropped). Where no worker can be made, it does not answer
  a `ping` within 4 s or fails, `workerBackend` moves the same engine to the page (`pageBackend`, by `runSliced`), sending the model and
  the last task again.
* `ui/symmetryRunner.ts` (no DOM; tested in Node on the page backend) keys each reference by its inputs (the source's plane in original
  coordinates, the points of the edge's curves, closed or not, the model) and asks for what each key lacks, as one task, only when that differs from
  what is in hand: a swap, a label or a note computes nothing. It keeps the results by key, at most `SYMMETRY_CACHE_SIZE` (16), the oldest
  not shown let go first, so going back to a source used before is at once; vertex deviations on at most four of them. A specimen frame's
  mid-plane waits for the centroid; an edge of open curves for its ring (`App.edgeOnMesh`, kept by the curves' points and shared with the
  waviness); an edge's sides wait for its chain. `shown()` gives the card its values so far, those of the
  reference's inputs before (faded until the new ones come) and the progress (the stages weighted roughly); `values()` gives those
  computed in full (the project file, the exports) or, `partial`, whatever is there (the bicone needs only ① and does not wait for the
  rest; the app draws its sketch again only when its volumes change).
* The shading by deviation and a pointed-at shape or deviation row ask for that reference's vertex deviations
  (`SymmetryRunner.wantVertices`); until they come the legend shows the progress, then they colour the mesh on the sequential ramp the
  edge angles use (`compute/colormap.ts` `SEQUENTIAL_RAMP`, `sequentialColors`).
* The tree's build yields between the passes of a large selection; the queries yield every 512.

A reference on open curves keeps the id of one of them; when that one is deleted, or is no longer of the edge, the change that did it moves the
reference to another of the edge's curves (`referencesKept` in `core/actions.ts`, one undo step).

Turning a curve into mesh edges (`polylineEdgesSteps`, for a reference on a curve and the regions) runs in slices too.

`gm_land_pairs.csv` (`compute/gm.ts` `gmLandPairs`) pairs a grid flake's points by their names and sets, as `gmSteps` writes them: the
edge and the outline by the order of their points, the grids by row and column. By the grid in the specimen frame: each row's columns from either end, its two ends, and the
top and the bottom column by column.

## Sections

A `Section` (display only) is a plane: a point on it, its unit normal, and `across`, the horizontal of its drawing, whose up is
across × normal. It is made by a line drawn on screen, the plane through the line and the eye (`tools/sectionTool.ts`), or by "+" in
the card. The app cuts the model with it at once (`App.cutAt`: `sectionByPlane` with the BVH, a few ms on millions of triangles; the
planes still go by `App.cutModel`, in slices) and, in the present mode only, clips the mesh material to the kept side
(`SectionLayer.clipPlanes`); `render/sectionLayer.ts` draws the outline and the cut face (loops nested and triangulated in the plane,
solid or hatched). Figures render the views without clipping and add the section drawings (`sectionLoops2D`) to the right of the
views, and mark the sections on the views (see "Figures"). The label ("X1", …) can be changed in the section's details
(`setSectionLabel`, one undo step while typing).

* **The arithmetic** is `compute/sectionPlane.ts` (pure): moving along the normal, tilting about `across` or the direction square to it
  in the plane, the standard directions, the position on an axis, where the handles stand, what a line of sight says of them. The normal
  stays a unit vector and `across` square to it. `compute/extents.ts` has the model's extents along the frame's axes, kept per frame (the figure
  takes them too).
* **The standard directions** (`DIRECTION_AXES`; X right, Y up, Z toward the viewer in the front view). The first two are what a line drawn
  on the front view gives, left to right and upward:

  | | `across` | normal | the drawing |
  |---|---|---|---|
  | `cross` | +X | +Y | the right side right, the front up |
  | `long` | +Y | −X | the upper end right, the front up |
  | `parallel` | +X | −Z | the right side right, the upper end up |

  A section has a direction when its normal is within 0.05° of an axis, either way; put onto one, it takes both vectors of the table, and
  `keepSide` changes front and back round when the normal is reversed, so that the same part of the model stays.
* **Position**: with a direction, % of the model's extent on that axis, from the lower end, the left side or the back; else the distance
  from the model's centre along the normal. Neither is stored: the file has the plane alone, and both follow a change of the frame.
* **The handles** (`render/sectionHandles.ts`): shown for the selected section in the present mode with the select tool
  (`App.handledSection`), at the section's point, or at the middle of the outline when the point is far out of it (5% of the diagonal). The
  arrow comes before the rings, of two rings the nearer (`SECTION_HANDLE_PX`: within 12 px); none can be taken within 10° of end or edge on.
* **The drag** (`tools/sectionDrag.ts`, called by the select tool): each move is worked out from where the drag started. The app
  (`ToolContext.sectionGrips`) draws the last one once a frame (`App.drawSectionDrag`: the cut, the clipping, the handles, the numbers in
  the sidebar) and leaves the project alone; letting go is one `updateSection`, none when the section is where it was, and Esc puts it
  back. A tilt within `SECTION_SNAP_DEG` (3°) of an axis goes onto it, not with Shift. The figure's preview waits for the button.
* **Quick enough to drag** (2.1 million triangles, section cut open): the cut face is triangulated from an outline without the points that
  are within `CAP_TOLERANCE` of the diagonal (0.005%, far less than a pixel), some 2 ms in place of 20 to 70, and what is drawn keeps its
  materials, which would be compiled anew in every frame.

## Fitted planes

* A `Plane` stores only its inputs (method, completeness filter, curves, regions or their type, `upHint`);
  `compute/planes.ts` (`computePlane`) derives centre, normal, frame matrix, `rms` and `area` from them. The
  app recomputes all planes on every change of scars, curves or planes (cheap), and stores the
  results under `derived.planes` when saving.
* What a plane is fitted to is chosen as it is added: `planeChoices` lists what the specimen has (the core's edge, the whole model, one line for each
  type of its regions with their number, curves and regions to choose, the arrows' directions and starts), and what it has not is not listed.
* Regions are fitted on the mesh: `regionFitsSteps` (`compute/projectRegions.ts`), in slices, once the regions are known and only when they are others than before
  (`App.updateRegionFits`). `region` is one plane of all its regions; `each_region` a **group**, one `Plane` with a `regionType` and a plane for each region of that type
  (`PlaneResult.regions`), which follows the regions. A group's normals face out of the model, by the triangles' own (area-weighted, `orientationSign`), with no `upHint` and no
  flip; a group is offered for no specimen frame, symmetry reference or bicone. Each fit has the region's outline in its plane (`planarHullSteps`) for the drawing.
* **The angle reference** (`ProjectState.planeReference`: `auto`, `none` or a plane; `SetPlaneReferenceCommand`): the plane whose angles with the others go into
  `planes.csv`. `referencePlane` says which it is: `auto` is the first plane through curves that are all core edges (`onCoreEdge`). `againstReference` gives the angle and the side:
  for a group's planes with the reference's normal turned to the side the plane's centre lies on (0–180°), for a plane whose normal says nothing of in and out the acute one. A
  centre nearer to the reference than `REFERENCE_SIDE_TOLERANCE` of the model's size is on neither side. The angles are only exported, not shown (design principle 22).
* The `all_vertices` plane and the plane frames use the vertex PCA computed with the other
  mesh measurements. Sections of the model by each plane (`intersectPlaneSteps`, using the
  edge table kept from that pass) run in slices and are cached per plane position.
* `render/planeLayer.ts` draws them in the measure and present modes (`PlaneLayer`), and a symmetry reference's plane while its
  row is pointed at (`PlaneVisual` on its own). The shape is `compute/planeShape.ts` (pure, tested in Node): a rounded rectangle
  in the plane fitted to the section — u the section's first principal direction (each segment weighted by its length), v = n × u;
  a nearly round section (λ₂ / λ₁ > `PLANE_ROUND_RATIO`) or none takes the specimen frame's x in the plane, else the world axis
  furthest from the normal; the extent of the points along u and v with a margin of `PLANE_MARGIN` × the longer side, corners of
  `PLANE_CORNER` × the shorter side; with no section (not computed yet, or no cut) the box's eight corners stand for its points, and
  the section arriving changes the shape at once. A group's plane goes by its region's outline in place of the section, with a margin
  of `REGION_MARGIN` (0.05). Its grid: the least step of 1, 2, 5 × 10^k with at most `GRID_MAX_CELLS` cells
  along the longer side, lines through the centre cut to the rounded rectangle (no numbers: no scale). A symmetry reference's
  rectangle is fitted to its plane's section, or to its curve's points.
* `PlaneVisual` draws the fill (a fan, double-sided, no depth writes), the grid (`LineSegments2`, 1 px), the outline (`Line2`,
  1.2 px, no halo), the normal (a 1.5 px line from the centre, 0.4 × the shorter side, ending in a 6 px dot) and the section, in that
  render order; no line writes depth, so none flickers against the fill. Its looks (`PLANE_LOOKS`): not selected (fill 0.06,
  outline 0.5, no grid, no normal), selected (0.12, 0.95, grid 0.28, the normal), of a selected group (0.06, 0.95, no grid, no
  normal) and the present mode's (0.10, 0.9, grid 0.25, no
  normal; no selection there). `PlaneLayer.syncGroups` draws the groups' planes, in the measure mode alone; `PlaneLayer.point` makes that of the region under the cursor
  stand out (`App.groupRegionAt`, which also lets a click select the region). Another look fades in `PLANE_STYLE.FADE_MS` by `Viewer.tween`; a plane coming into view, a button
  held on the view (`Viewer.pressed`) or reduced motion give the end at once.

## Data model

* **Scars are objects of their own** (`ProjectState.scars`). The direction arrow is optional
  (`scar.vector`, `null` for a scar known only by its area); the arrow layer, the arrow CSV and
  the endpoint handles only see scars that have one (`hasVector`). A new scar is given the next label that none has
  (`freeLabelNumber` in `core/actions.ts`): `S4` may have been given by hand.
* **Derived results** (`core/derived.ts`) are computed from the annotations and recomputed when
  their inputs change. `serializeProject` writes the latest values under `derived` for external
  readers; `parseProjectFile` ignores them. Later features add their results there.
* **Orientation is metadata.** `specimen.frame` is a matrix from original to specimen
  coordinates; nothing transforms stored coordinates.
* The project file format and its migrations live in `core/schema.ts`
  (`docs/project-format.md`); format 1 files are converted when read. Codes renamed without a new
  format (34d: "technical" → "technological") are mapped where they are parsed (`upgradeTechnical`;
  `upgradeDerived` for the stored results the summary export reads).

## Data flow

```
pointer event ─▶ ToolController ─▶ active Tool ─▶ core/actions ─▶ Command ─▶ ProjectStore
                                                                              │
             ArrowLayer.sync ◀── App.onStoreChange ◀── store.subscribe ◀──────┘
             Sidebar.refresh  ◀─┘          └─▶ autosave (localStorage, by mesh SHA-256 and folder path)
```

## Opening and closing a model

* `io/loadMesh.ts` turns every format into an indexed mesh with shared vertices: STL and OBJ are
  welded from triangle soup (`weldExact`), and an indexed PLY is welded too (`weldIndexed`:
  vertices with bit-identical coordinates merged, in the order of their first occurrence, the
  first colour kept), since some writers give every face vertices of its own; triangles that
  become degenerate are dropped. A mesh without repeated vertices comes back unchanged. The
  checksum is taken over the file's bytes before any of this.
* `io/readMesh.ts` reads the files, on the page and in the batch worker, with three.js's loaders, and what these leave
  out: the faces of a PLY file with more than four corners (`io/plyPolygons.ts`: a fan of triangles from the first
  corner, as the OBJ loader makes), and the bytes after the last triangle of a binary STL file, for which one that begins with "solid"
  would be taken for text (`stlWithoutTail`).
* **A model far from the origin.** Coordinates are kept in 32 bits, which is all an STL file has: the larger they are, the
  larger the step from one to the next. `centredMesh` calls a model `coarse` where that step is more than `COARSE_COORDINATES`
  (0.08) of the mean edge, and a toast says so when it opens. On a sphere far out along all three axes the area comes out 0.1 % too large
  there, growing with the square of the step (`tests/readMesh.test.ts`). One that has no triangle left is refused with the same words.
* **Which model is on the screen** is told by `App.modelPath`, its path in the open folder (null: it is not the folder's). `installMesh`
  alone sets it, together with the model, so it never runs ahead of a file still being read. What is chosen in the list, where
  the annotations are written and what the tables and manifests name go by it, never by a place in the list or a file name. "Open model"
  leaves the folder open with none of its models chosen, and nothing of the model opened is written into it.
* **Of several openings only the last asked for counts** (`App.beginOpening`): it writes what is on the screen, gives up one
  still under way (`openToken`; that one stops with `Overtaken` where it next looks) and can tell at every step whether it is still wanted. Until the next
  model is read the one on the screen stays and can be worked on; one that cannot be read leaves the screen and the list as they are,
  with the reason in a toast, and the keys go on from it (`notOpened`). A question about a model (`about: 'model'`) goes with that
  model (`Feedback.dismiss`) and counts as not answered.
* **The annotations of a folder's model** (`App.findProject`, `App.takeUp`) are looked for on the disk at that moment, since another
  window or computer may have written them after the folder was opened. The first of: what this window could not write yet; the browser's
  autosave, if the user wants it back; its project file, or the one an earlier version kept next to the model, made on this very model (checksum). Without
  them the user is asked about
  * a project file at its place that was made on another model: this one was **exported anew**. The question gives the number of annotations and
    whether the size, the place and the number of triangles are the same (`modelFit`: within 0.5 % of the diagonal). To keep them is the main choice
    while the box is the same, to start anew where it is not;
  * a project file made on this very model at the place of one that is gone: it was **renamed or moved** (`App.movedProject`). Whatever the answer, that
    file goes into the backups with the first write (`retiring`), or the model would have two sets of rows in a summary. While that other model
    is there the two are copies with annotations of their own, and nothing is asked.

  With Esc nothing is loaded and nothing written; the first edit writes, with a backup of what was there. The same holds where the project file cannot be read,
  with the reason in a toast.
* **A project opened for the model on the screen** (`App.replaceWith`; also one of another model after "Load anyway", or dropped together with the model,
  `openDropped`) asks before it takes the place of others: those on the screen that are in no file, or any the folder keeps for the model. In a folder it is written at once and the old
  file goes into the backups; without one the question offers to save first.
* `App.releaseMesh` lets go of the model and of everything drawn or computed for it (snapping,
  curvature, layers, partition, regions, borders, cuts, observers); `installMesh` calls it before
  a new model, `App.closeModel` (File ▸ Close) to end with none: it cancels the tool, finishes the
  pending saves, asks only when edits would be lost, then releases the model, clears the
  view (`Viewer.clearMesh`), leaves the folder and resets the store (which clears the history); the start page shows again.
  The measures of the mesh (`measureBase`, with its table of edges) go too: resetting the store asks for the surface to be split, and
  that has to wait for the new model's own (`startMeasuring`).
* **What would be lost** (`App.lossOnLeaving`, for closing the model, opening another folder and closing the tab): edits of a read-only folder not downloaded, or any that
  are in no file and that the browser's autosave does not hold either (`screenUnkept`; `autosaveHolds`), those of a folder's models still waiting to be written and what a batch run has put aside included.
  Before a model that is not the folder's gives way to another, `mayDrop` asks the same of it.

## Saving the project

`App.saveProject` (Save, Ctrl+S; `as` for File ▸ Save as…, Ctrl+Shift+S) writes the project where it
is kept, and downloads only where nothing else can be done. Other files (tables, figures, the
Harris matrix) are downloads as before (`io/saveFile.ts`).

| Where | Save | Save as |
|---|---|---|
| a writable folder, the open model one of its own | its `LithicAnalyst/projects/…` file, now (`saveToFolder`; the pending folder save is cancelled), changed or not | the save dialog: a copy; the folder's file stays the project |
| a model or project on its own, `showSaveFilePicker` there, not in a frame | the first time the save dialog; then the file chosen, without asking | the save dialog; the new file from then on |
| a project opened through `showOpenFilePicker`, or dropped with a handle (`getAsFileSystemHandle`) | that file, after `requestPermission({ mode: 'readwrite' })` the first time | as above |
| a read-only folder; the artifact viewer | a download, as before | a download |
| no such API, a frame, or a dialog that fails other than by being closed | a download; the first of the session says that this browser can only download | a download |

* The handle (`App.projectHandle`, `io/fileHandle.ts`) belongs to the open model by its checksum:
  opening a model (`installMesh`), closing it and opening a folder drop it; a project opened for
  another model waits with that in `pendingProject` and is the model's once that model
  opens; a project of another model loaded onto the open one keeps no handle (its file is that
  model's). A handle whose checksum is not the open model's is not used.
* The dialog and the permission are asked for in the click or key press itself, before anything is
  awaited, or the browser refuses them. Closing the dialog does nothing; a write that fails or is not
  allowed says so and leaves the changes unsaved (Save as is the way out): it never falls back to a
  download, which would make another copy.
* What is written is the state when Save was pressed (`history.stateId`); `App.savedMark` runs when the
  write has gone through: it drops the model's autosave, and unless another model is open by then
  clears the dot on the button (`markSaved`) and, with no edit made since, `unsaved`.
* Saves into a file chosen by the user follow each other (`App.inTurn`), and so do the writes into a folder, so an earlier state never lands after a
  later one; `flushFolderSave` waits for one under way before a model is closed or another opened.

### A folder's project files

`io/projectFiles.ts` (no DOM) is the one way into them: `ProjectFiles.write`, for the open model (`App.saveToFolder`) as for the import of a folder's IGES
files. No annotations are written over that are not kept somewhere.

* **The file on the disk is looked at before each write** (`judge`):

  | The file there | |
  |---|---|
  | none; or its annotations are those this window last read or wrote there (`took`), or those about to be written | is written over |
  | cannot be read (broken, or by a newer version), or was made on another model (checksum) | is copied into `LithicAnalyst/backups/` first; a toast says where |
  | was made on this model and has changed (another window, another computer) | stays, and the user is asked which of the two does (`App.askWhichStays`); the other goes into the backups |

  It goes by the contents, never by the date, which a synchronised folder changes. Compared are the annotations (`annotationsText`: all of the project but
  its model, its times, its counters and the ids' own values, so that a kind added later is in it too), not the results, nor what the folder gives every specimen: its settings, of
  which a project has a copy, and a default frame nobody touched (`sameAnnotations`).
* **The backups** (`backupPathFor`) are outside `projects/`, where a summary and the comparison would take them for another observer's. Where a backup cannot be made, nothing is
  written. A copy that is there already is not made again (`aside`).
* **A write that fails** waits (`waiting`) and is tried again every 5 s (`RETRY_FOLDER_MS`) and whenever another model is opened, the folder left or the page closed.
  It is said once, until one has gone through.
* **The question comes by itself**, 0.8 s after a stroke, when the hand is on the way to the next one. So its dialog is `firm` (`Feedback.choose`): a press beside it does nothing, and the focus is on
  the dialog, not on one of its buttons, so that a key meant for the model does not answer it.
* **Put off with Esc** or its close button, which a toast says each time (`toast.notInFolder`), the question comes again with the next Save or when the model is opened again. Until it is answered nothing is written, and the browser's autosave holds the edits.
* **In a read-only folder** the files are written for the session. The ZIP has, among its backups, the files of the folder that unpacking it writes over (`App.downloadProjects`).

### Results that are not out yet

A save, and going to another model, never wait for a computation, so a project file may be written before its results are out. It then says so:
`derived.unfinished` (`docs/project-format.md`).

* **What is due** (`App.due`, by `StoredResult`): every result that goes into `derived` is asked for through `deriveSoon` or `derive`, which note it as
  due at the moment its input changes and take it off when what they ran is out and nothing newer was asked for. One that fails stays due. The symmetry
  runner says so for its own (`valuesDue`). What no project file stores (curvature, the compare mode, the figures' preview) is not noted.
* **Written** by every place that writes a project file from `projectFile` (Save, a download) or `keptProjectFile` (the folder's copy, a
  read-only folder's session copy, the autosave), so there is one judgement of it (`resultsDue`). `computeDerived` puts the mark in, also when it is given no results at all.
* **Written again** (`resultsIn`) once the last one is out, when the app's own copy had the mark (`savedUnfinished`), and after a folder's model with such a file
  has been opened (`openFolderModel`). A file saved elsewhere is only written when the user saves.
* **Read** by nobody: `upgradeDerived` leaves nothing of such results but the mark. A folder's summary measures them again ("Settings of the measurements"); one model's own
  export waits for them (`resultsOut`, with the busy cover); the export dialog estimates its rows meanwhile, and the folder's list does not take the points for geometric morphometrics as complete.

### The browser's autosave

`io/autosave.ts` keeps the edits that are in no project file yet, so a crash loses little. It is
small (about 5 MB in all) and only a convenience: the project file is the durable copy.

* **Keys** (`localStorage`, all beginning with `STORAGE` of `io/storage.ts`): `lithicanalyst:autosave:<sha256>` for a model opened on its own,
  `lithicanalyst:autosave:<sha256>:<path in the folder>` for a folder's, so models with the same bytes
  each keep theirs. Earlier versions wrote the first for a folder's models too: it is still read, after those
  by path, where it can be this model's (`autosaveFits`). Where another window has written one meanwhile, this
  window's goes beside it (`…#<window>`): neither writes over the other's before it has been looked at (`passAutosave`).
* **Written** 600 ms after the last change, and at once on leaving the page or the model
  (`flushAutosave`), while there are edits in no project file (`unsaved`); a folder's default frame as it was given is
  none (`givenAt`). Derived results that come in
  later are written too (`resultsIn`: "Results that are not out yet"). With it goes which annotations its changes were made on (`base`, a hash of the project file's).
* **Offered** when the model opens (`autosaveToRestore`), if its annotations are neither those of a new specimen nor those of the project file, and it is later than that file or
  was made on it as it was before something else wrote it. The projects are compared whole (`textHere`): what is annotated need not be listed anywhere for that. Taken back up, it counts as unsaved
  and is written into the folder at once. Declined, empty or unreadable, the project file opens instead: an empty project in its place would be written over it with the next edit.
* **Removed** (`clearAutosave`) once the project is written: to a writable folder, or to the file chosen
  or opened. One with changes later than what was written (`modifiedAt`) stays, and one of another window. It also stays after a
  download, noting that (`downloaded`), since the browser does not say whether the file was kept, and in a read-only folder.
* **Full** (`QuotaExceededError`): of the other models' autosaves those that were downloaded since (`downloaded`) make room, the
  oldest `savedAt` first, one at a time until it fits. One that is in no file may be the only copy, and stays, and so does one
  that cannot be read; saving that model to a file makes the room. Preferences and the theme are never removed.
* **Warnings**, only when there is still no room (or no storage at all): while working, one toast a session,
  not in a writable folder, where the project file has the edits 800 ms after the last one; on closing the model or the tab, the question that the
  edits will be lost ("Opening and closing a model"), while they are in no file.

## Performance notes

* Ray picking uses three-mesh-bvh; a 2-million-triangle scan loads in a few seconds and
  picking stays well under a millisecond per pointer move.
* Curvature is linear in mesh size. Smoothing (0–100 passes) keeps every 10th level as a
  checkpoint, so moving the slider only recomputes the passes since the nearest one.
* The BVH build reorders the index buffer in place, so `buildLoadedMesh` always works on
  its own copy.
* `npm run bench` (`scripts/bench.ts`) times the heavy steps on a generated core of about 2 million
  triangles, each with its total and its longest stretch between two yields: the measure pass, the
  box, the specimen frame by the normals, the preview's lighter model, the configuration, the symmetry references (once a model: edges, tree, the two sets of samples; then a reference on a curve by its three parts — sides, mirror deviation, shape symmetry — and the deviation at every vertex for the shading), the bicone, "Complete loop", a flake's frame, hull, sections and paths, and along the edge the sections, the angles at a distance added, what typing one draws and a sweep, the triangles beside the stations, the waviness and roughness, the retouch layers, the points for geometric morphometrics, the retouch indices and what the retouch mode draws. The proximal end (reference plane, bulb, BSA, VI, IPA's band, the mesh at P, shading by height and the bulb page's lines) is timed on T8 (`tests/meshes.ts`) made as dense (rings 0.02 mm apart). The longest stretch is what
  design principle 10 limits to about 100 ms.

## Interface text

`scripts/i18n.ts` (`npm run i18n -- export | import <file> | check`, bundled like the bench) with
`scripts/i18nTable.ts`, which `tests/i18n.test.ts` tests. It finds every literal of language codes
with English among them (`{ zh: '…', en: '…' }`) in `src/` with the TypeScript parser: in `STRINGS`
its id is its key, elsewhere the file, the variable and the `key` / `value` of the objects it is in
(`fields.scar.completeness.point_complete.short`). `export` writes `i18n/texts.xlsx` (not committed): a
column per language, every cell text (so Excel reads nothing as a number, date or formula), plus where
a text is seen, notes (placeholders to keep) and what the check found; the rows `@lang.name` and
`@lang.short` hold `LANGS`. `import` reads the sheet `texts` (shared strings, runs and phonetic
guides as Excel and WPS save them, by a small unzip over `node:zlib`), and rewrites only the literals
that changed, in their own layout; a new language column becomes a property in every literal it has a
text for and an entry at the end of `LANGS` (whose order, the menus', is set by hand: English and Chinese, then
the others by their own names). An empty English or Chinese cell, placeholders unlike the English, or
a new language without its name stops it with nothing written. `check` lists placeholders that differ,
empty texts, keys the code asks for and the table lacks, keys no code names (whole, by a template
prefix, or by a prefix passed as a literal), and one English text said two ways in Chinese and back.

## About and credit

Who made the program, where to ask, how to cite it and its licence are written in one place: `package.json` (`author` with `name`, `email` and `url`, the contact; `contributors`; `repository`; `bugs`; `homepage`), the authors in `CITATION.cff` and the copyright line of `LICENSE`. `vite.config.ts` reads them into `__APP_ABOUT__` (`author`, the top-level authors of `CITATION.cff` joined with commas (`cffAuthors`); `email`, `repository` without `git+` and `.git`, `license`, `copyright`, `year`, the build's year, and `doi`), declared in `src/env.d.ts`. From there:

* **Help.** The "?" button (`App.showHelp`) opens one dialog with a segmented control (`#help-tab-about`, `#help-tab-shortcuts`) over two pages: `aboutPanel()` in `ui/about.ts` (`#help-about`) and the shortcut columns (`#help-cols`). The page last looked at is `App.helpTab` (view state, the shortcuts at first); the ? key opens the shortcuts. The about page is labels and links only: author, source, requests and issues (`ISSUES_URL`, mailto), the reference with a copy button (plain text through the clipboard; without one the reference is selected), the licence (`LICENSE_URL`) and the third-party libraries (`THIRD_PARTY`). Links open in a new tab.
* **The reference.** `core/citation.ts` writes it in APA 7 for software from the authors, the year, the version and the address (`apaCitationParts` gives the title apart, for italics). The authors are those of the `preferred-citation` in `CITATION.cff` (`cffCitationAuthors`, read by `vite.config.ts` into `citationAuthors`), so the reference can give initials apart from the display name: "Xiao, P. Y." for Peiyuan Xiao. GitHub's "Cite this repository" reads the same entry. Its DOI (`cffCitationDoi`: the `preferred-citation`'s, else the top-level one), read into `doi`, is Zenodo's concept DOI, which stands for all versions; with one the reference ends "Zenodo. https://doi.org/…" in place of "GitHub." and the repository's address. A preprint or paper later goes into the `preferred-citation` as well.
* **The start page.** `#start-credit` (`creditLine()`) sits under the version, right-aligned and out of the flow (`.start-title` is its containing block), so the page's layout is unchanged.
* **The file.** The `credit()` plugin in `vite.config.ts` puts a comment on the line after the doctype (`<!-- LithicAnalyst <version> · © <copyright> · MIT License · <repository> -->`), the third-party notices after it (`<!-- Third-party software notices … -->`: for each package in `THIRD_PARTY`, its name, version and `LICENSE` in full, read from `node_modules` at build time; three.js keeps its own `@license` comment in the script) and an author meta in the head; `scripts/make-artifact.mjs` keeps all three in `dist/artifact.html` (and stops if the notices are missing), and `npm run pages` leaves them as they are.
* **Exports.** `manifest.json`'s `app` is `appInfo()`: name, version, author, licence, repository and this version's reference.
* **The version** (`__APP_VERSION__`, by `scripts/buildVersion.ts` in `vite.config.ts`) is `package.json`'s alone only in a build made exactly at the tag `v<version>`. A build of any other commit has that commit's date and first seven digits after it, `1.0.0+20261223.562f265`, and `.modified` when files of the repository differ from the commit (files it does not know do not count). Without git or its tags, as in an archive of the source, it is `package.json`'s. So a page, a project file, an export and a reference say which build they are from, and results stored in project files stand only for the build that computed them (`savedResultsUsable`). Two `.modified` builds of one commit cannot be told apart. The start page and the About page have room for the longest one down to 320 px.

## Hosting

The wordmark and the cards' ghost words are outlines of IBM Plex Sans Condensed (SIL OFL 1.1), made once from the official release (`scripts/gen-wordmark.py`, no font file in the repository). The IBM Plex fonts (SIL OFL 1.1) come from `@fontsource`: `src/fonts.css` declares three subsets, Latin,
Vietnamese and Cyrillic, of the weights the interface uses (a face per subset and weight, each with a
`unicode-range`, so the browser takes the last two only for the letters in their range), and the build
inlines them, so the page requests no font server. IBM Plex Sans Condensed has no Cyrillic: Russian titles are in
IBM Plex Sans. Chinese, Japanese and Korean text uses the system fonts; `src/styles.css` names those of Japanese and
Korean by the page's `lang`, since the Chinese ones would draw kanji in their Chinese forms, and has Korean break at its spaces.

`npm run build` writes `dist/index.html` (complete page, works from `file://` and any static
host such as GitHub Pages) and `dist/artifact.html` (the same app without the document
skeleton, for hosts that wrap pages themselves). In the claude.ai artifact viewer plain
downloads are blocked, so `io/saveFile.ts` uses the viewer's `downloads` capability there
and falls back to a copy dialog.

`npm run pages` makes the site, in `dist/pages/` (`scripts/pages.ts`, with `scripts/webApp.ts`): the
release as an app that can be installed, and in `dev/` the development version.

* **The release** is the page attached to the last release, given by `--release <file>`, not built again
  from old code (without `--release`, the built page is both). It gets four tags more in its
  head, right after the theme script (the manifest; a `theme-color` meta that a small script keeps to
  the shell's `data-theme`, so the window's title bar follows the appearance; the touch icon; the
  service worker's registration), `manifest.webmanifest` (`id`, `start_url` and `scope` all `./`, so
  the site can live in any folder), `sw.js` and `icons/`. The worker keeps every file of the release from the first
  visit on and answers from what it keeps while fetching the file again behind it (past the HTTP
  cache): the app opens offline, and a new release is there at the next launch, never in the middle of
  a session. Its first line carries the version and a hash of the release's files, so each release is installed
  anew. The page must be kept; any other file the site lacks is skipped. The icons in
  `src/assets/brand/app-icon/` are made from `logo-small.svg` by `scripts/app-icons.mjs` (Playwright's
  Chromium); run it again when the logo changes.
* **The development version**, `dev/index.html`, is `dist/index.html` as it was built: a page and no more,
  with no manifest and no worker of its own. It is in the scope of the release's worker, which answers every page
  with the release's; so the worker lets everything under `dev/` pass (`DEV`), and the browser fetches it as if there were none.
  A new development version leaves the worker, and what a browser keeps of the release, as they were. The
  worker of 1.0.0 does not let it pass: in a browser that has that one, `dev/` shows the release until the browser has put the new
  worker in its place, a few seconds after the page was opened, and the page is reloaded.
* **One storage for both.** A browser's storage goes by the site, not by the folder. On a page whose folder is `dev/`
  every entry (autosaves, preferences, theme, language) begins with `lithicanalyst-dev:` in place of `lithicanalyst:`
  (`STORAGE` in `io/storage.ts`, by the address alone; a file opened from the disk has the usual one wherever it lies). The
  theme script in `index.html` has the same rule by hand. Nothing else of the browser's is used, but the room, about 5 MB, is one for both.
* **When it is put up.** Always the whole site, by `.github/workflows/site.yml`: the page of the last release that has one, and the newest
  commit of `main`. `ci.yml` calls it for a push to `main` whose type check, unit tests and build passed, without waiting for the
  end-to-end tests; `pages.yml` (Release) for a published release, after attaching `dist/index.html` to it as
  `LithicAnalyst-<version>.html`, and by hand. A release whose page does not say exactly the version of its tag fails there, before
  anything is attached. Both calls wait in one queue (`concurrency` with `queue: max`): neither cuts the other
  short. Which commit is the newest is asked after the wait, and a push that another has overtaken leaves the site to that one. The
  checkouts that build have the whole history (`fetch-depth: 0`): the version goes by the tags.

`dist/index.html` is not touched by any of this, so the file opened from the disk still asks nothing of the network.

## Tests

* `tests/` (vitest, `npm test`): `core/`, `compute/` and `io/` in Node, checked against known answers.
* `e2e/` (Playwright, `npm run e2e`): drives the built `dist/index.html` in Chromium (WebGL on
  SwiftShader when there is no GPU). Test models are generated by `e2e/fixtures/meshes.ts`; the
  tests read the project state and map model coordinates to screen positions through
  `window.lithicanalyst` (end of `ui/app.ts`). Add methods there when a new feature needs them.
  `idle()` is true when nothing is computed in the background or waits to be: the debounced computations
  (`App.computeSoon`: flake measures, edge and retouch angles, retouch indices, GM points, the comparison, curvature), everything run in slices (`slicedRunning`,
  `compute/steps.ts`: regions, planes, measures, paths …), the symmetry's and the curvature's workers and the comparison, and a folder's batch.
  Saving and the figure's preview have their own (`folderSavePending`, `figurePreview`). A test that says nothing
  changes, flashes or opens polls it first: a result still on its way would otherwise come in later and be taken for the fault.
  Software rendering spreads each browser over all the cores, so more workers only compete:
  `playwright.config.ts` fixes 2 locally and 1 on CI (the measurements are in a comment there), where two machines take
  half of the files each (`--shard` in `.github/workflows/ci.yml`). Tests
  wait for a state (`expect.poll`, an element appearing), never a fixed time, and do not count on which of two things
  comes first: reading a model waits for a few frames, so where drawing is slow the results of the model left are out
  before the next one is on the screen (`e2e/unfinished.spec.ts`). A toast is gone after some seconds: count those that came
  (`timesSaid` in `e2e/keep.spec.ts`) rather than look for one after other steps. Two pictures of the same view are compared
  pixel by pixel within 2 levels of 255 (`differing` in `e2e/hideAll.spec.ts`), not byte by byte: without a GPU on Linux the
  edges of a label drawn again can come out a level off. A test of a layout goes by what is on the page
  (the lines a name takes, a label's own width), not by sizes from one computer: on GitHub's Ubuntu each letter takes whole
  pixels, and the 11 px of a table's heads are 6 % wider than on Windows.
  `e2e/webApp.spec.ts` packs the site as `npm run pages` does, its release and its development version told apart by
  a meta tag, and serves it over http (`serveDir`): the one spec that does not open the file. A test that needs the version of
  the build takes it from the file (`appVersion`), not from `package.json`.
* **That no annotations are lost** is tested on the files, not on what the screen says: `mockFolder` (`e2e/helpers.ts`) puts a folder in memory behind the File System Access
  API (a `SharedFolder` where two windows have it open), and `folderText` reads what is in it. `folderTrouble` makes it unwritable or a file unreadable,
  `holdRead` / `letRead` keep a file from being read for a while. `e2e/keepRandom.spec.ts` does such things at random (opening another model, drawing, opening a project, renaming a model, a folder
  that cannot be written to …) and looks after each step whether every arrow drawn so far is still in `projects/`, in `backups/` or in an autosave; the seeds are fixed, and `KEEP_SEEDS` and `KEEP_STEPS` try others.
