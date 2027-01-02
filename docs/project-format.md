# LithicAnalyst project file — format version 3

A project file (`*.lithicanalyst.json`) holds everything one annotator (`specimen.annotator`)
recorded on one mesh in one session of annotation. It does not contain the mesh itself; it
records the mesh's SHA-256 so the app can tell when a project is opened on a different file.
Comparing annotators means loading several project files of the same mesh; a single file never
holds layers from several annotators.

The format is the long-lived contract of the tool. Any change that existing readers cannot
ignore needs a new `formatVersion` and a migration in `src/core/schema.ts`.

## Coordinates

* Every coordinate is in the **original coordinate system of the mesh file**, in the unit
  given by `specimen.unit` (coordinates are never rescaled).
* The app re-centres geometry internally for float precision; that offset never reaches the file.
* Orientations (the specimen frame, later the plane frames) are stored as matrices next to the
  data; they never change stored coordinates.

## Top level

| key | type | notes |
|---|---|---|
| `format` | `"lithicanalyst-project"` | required |
| `formatVersion` | `3` | required |
| `app` | `{ name, version }` | software that wrote the file. The version of a build between two releases has the date and the commit it was made from, `1.0.0+20261223.562f265`, and `.modified` at the end when the code had changes in no commit |
| `savedAt`, `createdAt`, `modifiedAt` | ISO 8601 strings | |
| `specimen` | `{ id, annotator, unit, notes, frame, type }` | see below |
| `mesh` | object or `null` | `fileName`, `format`, `fileSize`, `sha256`, `vertexCount`, `triangleCount`, `bboxMin`, `bboxMax` |
| `annotations.scars` | array | in creation order |
| `annotations.curves` | array | in creation order |
| `annotations.measurements` | array | manual measurements, in creation order |
| `annotations.planes` | array | fitted planes and groups of them (their inputs), in creation order, see "Fitted plane" |
| `annotations.regions` | array | surface regions as seeds (`{ id, label, seed, type, scarId }`) |
| `annotations.relations` | array | stratigraphic relations between scars (`{ id, a, b, kind }`), see below |
| `annotations.sequences` | array | removal sequences, earliest first (`{ id, label, scarIds, ordered }`), see below |
| `annotations.landmarks` | array | named landmarks in export order (`{ id, name, point, code? }`) |
| `annotations.sections` | array | display sections (`{ id, label, point, normal, across, keep, fill, inFigure }`); no measurements. `label` is `X{n}` when made and can be changed by the user (any text; figures write it) |
| `planeReference` | string | the plane the exported angles of the others are taken against: a plane's `id`, `none` or `auto`, see "Fitted plane"; files without it: `auto` |
| `symmetry` | array | the references for measuring symmetry (`{ id, label, note, source, upHint, swap, createdAt, modifiedAt }`), see "Symmetry"; files without it: none, or the `split` of a file of before stage 34 as S1 |
| `configuration` | `{ roles, joins, surfaceType, axis, polarity, model, biconeRef, bicone }` | the model of the volumetric configuration and its manual corrections, see below; files without it: the box, no corrections |
| `flake` | `{ axis, otherFrame, retouch, bsa }` | a flake's own data, see "Flakes" and "Retouch indices"; files without it: none |
| `gm` | object | which points a specimen has for geometric morphometrics, see "Geometric morphometrics"; files without it: the default |
| `sampling` | `{ edge, bulb, retouch_fit_pct, bsa_level_mm }` | the settings of the measurements, a folder's own when the model is in one: the distances the edge angles (with a flake's exterior platform angle) and its bulb angle are taken at, the fitted length of the retouch indices and the level of the bulb's outline, see "Settings of the measurements"; files without it: no distances, the other two at their defaults |
| `workingEdges` | array | stretches of a flake's `edge` curves, measured on their own, see "Working edges"; files without it: none |
| `imports` | array | one record per import of annotations from another program's file, oldest first, see "Imports"; files without it: none |
| `derived` | object | latest computed results, see below |
| `nextLabelNumber` | integer | next automatic scar label (`S{n}`) |
| `nextCurveNumber` | integer | next automatic curve label (`C{n}`) |
| `nextWorkingEdgeNumber` | integer | next working edge label (`E{n}`) |
| `nextMeasureNumber` | integer | next measurement label (`M{n}`) |
| `nextPlaneNumber` | integer | next plane label (`P{n}`) |
| `nextSectionNumber` | integer | next section label (`X{n}`) |
| `nextRegionNumber` | integer | next region label (`R{n}`) |
| `nextSequenceNumber` | integer | next sequence label (`Q{n}`) |
| `nextLandmarkNumber` | integer | next default landmark name (`LM{n}`) |
| `nextSymmetryNumber` | integer | next symmetry reference label (`S{n}`); files without it: one more than the largest `S{n}` among the references |

Readers should ignore keys they do not know. Future annotation layers will be added next to
`scars` and `curves` inside `annotations`.

`mesh.sha256` is the checksum of the file's bytes; `vertexCount` and `triangleCount` describe the
mesh as the app uses it: vertices with identical coordinates merged (also in PLY files whose
faces each have vertices of their own), faces with more than three corners parted into triangles,
and degenerate triangles left out.

## Imports

Annotations brought in from another program's file are new annotations like any other, in the model's original coordinates; only
they were moved to fit the model, never the model. Each import adds one record to `imports`, so that where they came from and how
they were placed can be traced and done again:

| key | type | notes |
|---|---|---|
| `kind` | `"iges-scars"` | scar vectors from the line segments of an IGES file |
| `file` | string | the file's name |
| `sha256` | string | SHA-256 of the file's bytes, hex; a file with the same checksum imported into the same specimen again is asked about first |
| `date` | ISO 8601 string | when it was imported; also the new scars' `createdAt` and `modifiedAt` |
| `unitsFlag`, `unitsName` | integer or `null`, string | what the file's global section says of its units (fields 14 and 15); not trusted, see `scale` |
| `scale` | number | the factor taken on the file's coordinates: its unit to the model's (`1` as they are, `10` centimetres to millimetres …) |
| `transform` | 16 numbers | file coordinates → model coordinates, a row-major 4×4 matrix: `scale` times a rotation, and a translation |
| `pairs` | array of `{ from, to }` | points of the file (its own coordinates) the user put where they belong on the model; empty when none were needed |
| `residual` | `{ median, p90, max }` | the placed ends' distances to the surface (model units) before they were put on it |
| `arrows` | array of scar ids | the scars made, in the order of the file's segments |
| `review` | array of scar ids | those with an end further than three times the tolerance (0.5 % of the model's box diagonal) from the surface: to be checked. The app marks such a scar until it is edited once (its `modifiedAt` no longer equals its `createdAt`) |
| `parameters` | object or `null` | the import's constants when it was made, all of `IGES_IMPORT` (`compute/igesAlign.ts`): `SAME_SHARE`, `TOL_SHARE`, `QUANTILE`, `P90_TOLS`, `REVIEW_TOLS`, `SIZE_RATIO`, `UNIT_FACTORS`, `GRAB_PX`, `MOVE_MS`, `ICP_KEEP`, `ICP_MAX_ROUNDS`, `ICP_STOP_SHARE`; `null` in a record of before 34d, which did not keep them |

The scars themselves are ordinary scars: `vector.start` and `vector.end` the surface points nearest the placed ends,
`startNormal` and `endNormal` both the outward normal at the surface point nearest the arrow's middle, every attribute not filled
in, labels on from `nextLabelNumber`. The IGES file's first point of a line is the arrow's start (the point-of-percussion side),
unless the user reversed them all before confirming. Undoing the import removes its scars and its record.

## Specimen

```json
{
  "id": "LB-1023",
  "annotator": "PX",
  "unit": "mm",
  "notes": "",
  "frame": { "matrix": [1, 0, 0, -12.5, 0, 1, 0, 3.2, 0, 0, 1, -8.1, 0, 0, 0, 1], "source": "view", "checked": true },
  "type": "core"
}
```

* `annotator` is the observer. One project file = one annotator's annotation of one mesh.
* `unit` (`mm`, `cm`, `m`, `in`, or `""` for not stated) is a declaration only; coordinates
  are never scaled.
* `frame` is the specimen coordinate system used for display, figures, the box of a core's
  volumetric configuration and the sizes along it (`frames.csv`, `profile.csv`), or `null` when none is set (the length, width and thickness of
  `derived.measurements`, the morphological ones, do not use it). `matrix` is a row-major 4×4 matrix (16 numbers) that
  maps original coordinates to specimen coordinates: +Z points toward the viewer of the main
  face, +Y is up on the page, +X is to the right; the origin is the centre of the mesh's
  bounding box, unless said otherwise below. `source` records how it was set: `view`, or `plane:P1`, or `technological_axis` (a
  flake's technological frame, see "Flakes"), or `model` (the model file's own x, y, z as X, Y, Z), or `normals`
  (from the surface normals: Z the normal tensor's axis of the largest eigenvalue, Y of the smallest, X = Y × Z; +Y toward
  the end away from the centroid, +Z toward the more convex face; see `docs/architecture.md`, "Specimen frame"), or `vertices` (from the
  plane fitted to all the vertices, as `all_vertices` under "Fitted plane": Z its normal, toward the more convex face, a tie included, as for
  `normals`; the origin the vertices' mean; X their first principal axis, along the plane; only a folder's default frame sets it), followed by `; vertical:S3` when
  an arrow set the vertical (pointing up, origin at the bottom) or `; turned` when the frame was turned by hand
  so that the source alone no longer gives the matrix: any turn of `technological_axis`, `model`, `normals` or `vertices`,
  and a turn about X or Y (or a flip) of any frame. A file with a source not understood keeps its matrix.
* `frame.checked`: whether someone has looked at the frame and found the right face and the right end first. `false` for a frame made by a computation
  (`normals`, `vertices`, `model`, also as a folder's default frame) until it is confirmed; `true` for one set by hand (the view, a plane, an arrow for the
  vertical) and for a flake's technological frame. Turning a frame leaves it as it is. A file without it is read as `false` when `source` begins with `normals`, `vertices` or
  `model`, else as `true`. It came without a new format version.
* `frame.normals` (with a frame from `normals` or `vertices`, also once turned): `centroid`, which centroid gave +Y: `volume`, or `surface`
  (area-weighted) when the mesh is not closed and encloses no volume; `parameters` (`NORMAL_FRAME`): `CONVEXITY_CELL` 0.05 (the side of the cells the faces are
  smoothed in, as a share of S), `OPEN_SIZE` 0.8 (this times the cube root of the product of the box's sides stands for S when the mesh is not closed),
  `CONVEXITY_TIE` 0.001 (the two faces' convexity differs by less than this: the sign of Z is a tie), `CENTROID_TIE` 0.001 (the centroid lies nearer
  the middle than this share of the length along Y: the sign of Y is a tie), `CONVEXITY_SMALL` 0.03 and `CENTROID_SMALL` 0.01 (below these the difference is shown as
  small, to be checked), `EDGE_ON` 0.001 (a triangle whose normal has a smaller
  component along Z counts for neither face), `COMPONENT` 0.000001 (in a tie the axis's first component larger than this is made
  positive). Frames of before stage 34h have no `normals`; their signs were by the surface's skewness. Those of before stage 34m have `AREA_TIE` in place of
  the `CONVEXITY_…` ones and `OPEN_SIZE`: +Z was toward the side with the larger area. Frames in a file stay as they are.
* **What the front and the top go by** is worked out from the mesh along the frame as it is now, shown in the app and not stored. The **convexity difference**: each face (the triangles
  whose normals point to that side) is smoothed to its mean height, weighted by the area seen from the front, in square cells in the XY plane; A₁ and A₂ are the areas of the two smoothed faces, toward +Z and −Z, over the
  cells both have, and the difference is (A₁ − A₂) ÷ (A₁ + A₂). Above 0 the face toward +Z is the more convex. A rough face, by cortex or by the scan's noise, has more
  surface without being more convex; smoothed first, it no longer comes out in front for that. The **centroid below the middle**: how far the centroid lies below the middle of the length, in % of the length.
* `defaultFrameApplied`: `true` once the folder's default frame (`LithicAnalyst/default-frame.json`, see "Folders") was given to this
  specimen; left out otherwise. It is never given again, also after the frame was cleared or changed.
* `type`: `core`, `flake` or `generic`; files without it are read as `core`. It decides which tools, panels
  and exports the specimen has, nothing else: the other types' data stay in the file. Edge angles are every type's; working edges and retouch layers a flake's alone: `workingEdges` is kept as it is on any type and read again when the type has them. On a core and a generic specimen `derived.retouchAngles` is empty, `retouch_angles.csv` has no rows for it, and `derived.workingEdges` has the whole of each curve measured (no label). The symmetry references are every type's. On a `generic` specimen curve and region types
  are the annotator's own text (a preset code from another type stays as it is); a new region's type is `region` until changed, its `scarId` is
  null and it makes no scar, whatever its text says; all regions lie in one layer, cut by all the curves (a region typed `platform` is that word, not
  an upper region, and has `parent: null`), and those with `auto: true` are left aside, as a flake's are on a core. `derived.configuration`, `derived.flake` and `derived.retouchAngles` are empty. Arrows keep
  their `attributes` in the file; `scar_vectors.csv` leaves those columns empty.

## Derived results

`derived` holds the latest results computed from the mesh and the annotations, so that R or
Python can read them without recomputing. They are recomputed whenever their inputs change; when
a file is opened, the app ignores the stored values and computes them again. Later versions add
fitted planes, volumes ….

**`unfinished`** (`true`; absent otherwise): the file was written while some of these results were still being computed, or none
were (scar vectors imported into a model that was not opened). The others in it may be missing or those of the annotations as they
were before: **do not use them**, nor does the app. A file is never held back for them; the app writes it again, without the mark,
once they are out, and when such a file of a folder is opened again. A summary export measures such a model anew (below). Curvature
and the compare mode are not stored, so they do not count.

```json
{
  "measurements": {
    "length": 61.204, "width": 38.551, "thickness": 14.093,
    "surfaceArea": 4410.25, "volume": 19873.6, "sizeS": 27.086,
    "closed": true
  },
  "frameSize": { "length": 60.118, "width": 40.02, "thickness": 14.871 },
  "manualMeasurements": [
    { "id": "…", "label": "M1", "type": "distance", "value": 23.412, "unit": "mm" }
  ]
}
```

* `measurements` (null until the mesh has been measured): length, width and thickness whatever
  the orientation, as a flake's morphological ones (`morphDimensionsSteps`): the length is the
  largest distance between two vertices (found on the convex hull's vertices), the width the largest
  width with every vertex projected onto the plane perpendicular to the length, the thickness the
  range perpendicular to both. Neither `specimen.frame` nor turning the model changes them. Files
  saved before kept `frame` here (`specimen` or `principal`: the ranges along that frame's or
  the principal axes); it is not read (`derived` is not read back, and a folder export measures
  such a model again). `surfaceArea` is in unit², `volume` in unit³ and
  only computed when the mesh is closed (otherwise null; holes are not filled). `sizeS` is S, the
  specimen's size (see "Settings of the measurements"): the cube root of `volume`, in the unit, null with it. Files saved earlier
  also have `surfaceToVolumeRatio` and `wadellSphericity` here; `derived` is not read back, so they
  are simply gone when the file is saved again.
* `frameSize` (null without `specimen.frame`, or before the mesh has been measured): the ranges of the vertices along the frame's Y (`length`), X (`width`) and Z (`thickness`), in the unit. Unlike the ones in `measurements`
  they change with the frame. A summary export measures them anew.
* `vertices`: the principal axes of all mesh vertices (`{ mean, axes, variances }`, original
  coordinates; the `all_vertices` plane and the plane frames use them), or null.
* `manualMeasurements`: the value of each manual measurement (length in the specimen unit, or
  degrees for angles).
* `regions`: each region as found on the mesh: `{ id, label, type, scarId, area, centroid, conflict, parent, retouchLayer }`
  (area in unit², null when the seed is off the mesh; `centroid`: that of its triangles weighted by their areas, `[x, y, z]` in original
  coordinates, null with the area; `conflict` when another region has the
  same piece of its layer; `parent`: the id of the upper region a lower region lies in, of several (cortex may lie in two faces of a core) the one with the
  most of it, else null; `retouchLayer`: of a retouch region, else null).
  `regionTotals`: `{ scar, cortex, joint, damage, retouch, flaking_surface, platform, flaking_platform, ventral, dorsal, back }` — areas
  by type (in each layer, each piece counted once, for the first region in it; the layers overlap, so the sum means nothing; the annotator's
  own types have no total). Files of before 34s also have `cortexRatio` here, which is ignored.
* `symmetry`: `{ parameters, refs }`, each symmetry reference's plane, its three symmetries, sides and mirror deviation, see "Symmetry"
  (null: no references; a reference not yet computed in full is left out).
* `relations`: checks of the relations and sequences, by scar and sequence id:
  `{ cycles, cycleEdges, sequenceConflicts, orderConflicts, unassigned, count, direct }`.
  Only `a_cuts_b` relations take part (as `{ later, earlier }`). `cycles`: groups of scars whose
  relations go round in a circle (strongly connected components), `cycleEdges` the relations
  inside them. `sequenceConflicts`: A cuts B but A's sequence comes before B's
  (`laterSequence`, `earlierSequence`). `orderConflicts`: A cuts B in the same ordered sequence
  but A is listed first (`sequence`). `unassigned`: scars in no sequence (only when there are
  sequences). `count` = cycles + conflicts + 1 when some scars are unassigned. `direct`: the
  relations left after the transitive reduction (relations in a cycle are kept) — the lines of
  the Harris matrix.
* `landmarks`: the landmarks in export order, `{ rows }`; `rows`: `{ index, name, kind, setId, point }`, `index` from 1, `kind` always `fixed` and `setId` empty.
* `planes`: each fitted plane as computed from its inputs: `{ id, label, method, valid, center,
  normal, matrix, inputCount, rms, area }`. `valid` is false when the inputs are not enough (then `center`,
  `normal` and `matrix` are null). `matrix` is row-major 4×4 and maps original coordinates to the
  plane frame (origin = centre, +Z = normal, +X = the model's first principal axis of the
  vertices projected onto the plane, or the second when the first is almost along the normal,
  with its largest component positive; +Y = Z × X). `inputCount`: how many points, or directions, it was fitted to (0 for
  `all_vertices`). `rms`: the root mean square distance of what it was fitted to from the plane, in the unit (of regions weighted as in the fit), null
  for `scar_directions`; `area`: of the regions it was fitted to, in unit², null for the other methods. A group (`each_region`) has no plane
  of its own (`valid` false; `inputCount` how many regions) but `regions`, one for each of its regions in the order of `annotations.regions`:
  `{ regionId, valid, center, normal, matrix, inputCount, rms, area }`.
* `startRegions`: `[{ scarId, regionId }]`, the region of the upper layer each scar is of, of the scars that are of one: a core's face (see "The faces of a
  core"), on a flake the face its arrow starts in (as `start_region` in "CSV export"); absent when not known.
* `coreFaces`: `[{ regionId, n_scars, scar, cortex, joint, damage, other, unfilled }]`, what each face of a core that lies on the mesh is made of, areas in
  unit² (as `core_faces.csv` in "CSV export"); absent for a core without a face, on another type of specimen, and when not known.
* `stationRegions`: `[{ curveId, left, right }]`, of each curve of `edgeAngles` the region on either side of each of its stations, by id, in
  their order, null for none (as `region_left` and `region_right` in "CSV export"); `[]` when no region lies on the mesh, absent when not known.

* `configuration`: the volumetric configuration of the core by the box or the bicone (null for a flake,
  without scars with an arrow, before the mesh is measured, or for the bicone without the volumes of a
  symmetry reference on a closed curve of a closed mesh), see "Volumetric configuration".
* `flake`: a flake's measurements, see "Flakes" (null for a core, or before they are computed).
* `edgeAngles`: the edge angles of the curves measured, see "Edge angles" (null: none).
* `edgeSinuosity`: the waviness and roughness of the edges those curves are of, see "Edge sinuosity" (null: none).
* `retouchAngles`: the retouch layers along a flake's `edge` curves measured, see "Retouch layers" (null: none).
* `retouchIndices`: a flake's retouch indices, see "Retouch indices" (absent for a core, or before they are computed).
* `measuredLines` (absent when there are none): the edges not measured along all of their curve, see "The line measured" under "Edge angles": `{ parameters: { EDGE_RIM_REACH_MM, EDGE_RIM_MIN_MM }, curves: [{ curveId, start, end }] }`.
* `gm`: a specimen's points for geometric morphometrics, see "Geometric morphometrics" (null before they are computed, and for a core or a generic specimen that goes by empty lists).

## Volumetric configuration

After the Logical Analytical System (Carbonell et al. 1999; Lombao et al. 2023), six basic traits
of a core. The automatic values are a starting point with no thresholds for counting a face (one
scar makes a flaking surface); every one can be corrected by hand. Only scars with an arrow take part.

**The box.** Three axes: the specimen frame's X, Y, Z when `specimen.frame` is set (`frame:
"specimen"`), else the surface's principal axes (Y the first, Z the third, X = Y × Z; `frame:
"principal"` — this orientation is not written to
`specimen.frame`). The box is the range of the vertices along each axis. Its six faces:

| code | direction | | code | direction |
|---|---|---|---|---|
| `front` | +Z | | `back` | −Z |
| `right` | +X | | `left` | −X |
| `top` | +Y | | `bottom` | −Y |

"Face order" is front, back, left, right, top, bottom.

**Scars.** d = the arrow's unit direction (start → end). A scar is on the face its normal points to,
without the normal's component along the arrow (a scar runs in its own face, so that component says
nothing about the face; the start's normal, tilted toward the platform at the edge, no longer pulls
the scar onto it): n = the start and end normals added and normalised (else the start normal),
n⊥ = n − (n·d) d, and the face whose outward direction has the largest dot product with n⊥. When
|n⊥| < 0.2 (`minNormalAcross`), the end normal without its component along d is used; when that is
shorter than 0.2 too, the end normal itself. Its platform is the one of the four adjacent faces whose
outward direction has the largest dot product with −d (wherever the arrow starts, so also when the
point of percussion is missing). Ties go to the first in face order.

**Roles** (`roles`): `both` (scars on it, and the platform of other scars), `flaking` (scars only),
`platform` (a platform only), `none` (unexploited). The role used is the correction, else the
automatic role. Which faces are flaking surfaces comes first, with the corrections: a face corrected
to `flaking` or `both`, or, without a correction, a face with scars. Only the scars on those faces
make their platforms platforms (so the scars of a face set to `platform` or `none` by hand make
none). The automatic role of a face follows from its scars and from being such a platform.

**Flaking surfaces.** Faces with the role `flaking` or `both` are grouped: two adjacent (not
opposite) such faces are one surface when the correction in `joins` says so, or, without one, when a
face with the platform role is the platform of scars on both (flaking round the core). Surfaces are
named `F1`, `F2` … by their first face in face order; the main face of a surface has most scars
(the first in face order when tied). A face set to `flaking` by hand without scars is a surface
without platforms. The platforms a surface uses are its scars' platforms that have the role
`platform` or `both`; the platform faces are all faces with one of those roles. A surface is
`alsoPlatform` when one of its faces is a platform used by another surface.

| trait | key / codes | rule |
|---|---|---|
| facial character | `facialCharacter`: `unifacial`, `bifacial`, `multifacial` | 1, 2, ≥ 3 surfaces; without a surface every trait is null |
| flaking surface relation | `flakingSurfaceRelation`: `opposite`, `adjacent`, `mixed` | the main faces two by two: on one axis = opposite, else adjacent; all opposite, all adjacent or both; null with one surface |
| platform relation | `platformRelation`: `peripheral`, `single`, `opposite`, `adjacent`, `mixed` | a surface uses ≥ 3 platforms: peripheral; else one platform face: single; else the platform faces two by two as above; null without platform faces |
| overall polarity | `polarity` (and `autoPolarity`): `unipolar_longitudinal`, `bipolar_opposed`, `bipolar_orthogonal`, `multipolar_centripetal`, `multipolar_orthogonal`, `multipolar_multidirectional` | U = the platforms used by all surfaces. One: unipolar. Two: on one axis opposed, else orthogonal. Three or more: centripetal when a surface is; else orthogonal when ≥ 75 % of the scars (on surfaces) run, in their face, within 25° of a box axis; else multidirectional. Null without U |
| surface type | per surface `autoType` / `type`: `wide`, `narrow`, `unclear` | thickness axis = the box's shortest side; the shorter other side / thickness < 1.25: unclear; else the main face across the thickness axis: wide, otherwise narrow |
| exploitation axis | per surface `autoAxis` / `axis`: `long`, `short`, `na` | `na` when the surface is centripetal, uses no platform, or uses platforms on different axes; else a = the platforms' axis, b = the axis of the main face across a: long when the box is at least as long along a as along b |

A surface is centripetal when it is one face, uses ≥ 3 platforms and ≥ 75 % of its scars point to the
face's centre (in the face, the cosine between the scar's direction and start → centre exceeds 0.5).

**Corrections** (`configuration` at the top level):

```json
{ "roles": { "back": "flaking" }, "joins": { "front|right": false }, "surfaceType": { "front": "narrow" }, "axis": {}, "polarity": null, "model": "box", "biconeRef": null, "bicone": { "roles": {} } }
```

* `roles`: face code → role. `joins`: two adjacent face codes in face order joined by `|` →
  whether they are one surface. `surfaceType` (`wide` / `narrow`) and `axis` (`long` / `short`):
  written to every face of the surface; a surface takes the value of its first face (in face order)
  that has one, else the automatic value. `polarity`: one of the polarity codes, or null.
* `model`: `box` (default; files without it) or `bicone`, see below. `biconeRef`: the id of the symmetry reference the bicone
  stands on (one with a closed curve as its source), or null. `bicone.roles`: the bicone's
  role corrections by physical side, `positive` / `negative` → `flaking` / `none`.
* Faces follow the box's orientation, so a change of `specimen.frame` (also setting or clearing it)
  clears `roles`, `joins`, `surfaceType` and `axis` in the same undo step; `polarity`, `model`,
  `biconeRef` and `bicone` stay.
* Unknown faces and codes are dropped when a file is read.

**Derived** (`derived.configuration`): `frame`; `axes` (X, Y, Z, unit vectors in original
coordinates) and `min` / `max` (the box: the vertices' range along each, as dot products with
original coordinates); `thresholds` (`centripetalShare` 0.75, `centripetalCos` 0.5,
`orthogonalToleranceDeg` 25, `orthogonalShare` 0.75, `wideRatio` 1.25, `minNormalAcross` 0.2); `scars` (`{ id, face,
platform, surface }`, `surface` null when the face is not a flaking surface); `faces` (`{ face,
autoRole, role, scars }`); `joins` (`{ faces, auto, joined }` for each pair of adjacent flaking
faces); `surfaces` (`{ id, faces, mainFace, platforms, alsoPlatform, scarIds, centripetal, autoType, type,
autoAxis, axis }`); and `facialCharacter`, `flakingSurfaceRelation`, `platformRelation`,
`autoPolarity`, `polarity`; `model` is `"box"`.

### The bicone model

For cores made of two surfaces round one plane of intersection (Levallois, discoid, prepared,
centripetal cores): two cones sharing one round base, as large as the two sides of a closed curve make them. A
conceptual aid only: it does not tell discoid from Levallois, gives no polarity (taken as
centripetal) and no platforms. It stands on a symmetry reference whose source is a closed curve
(`configuration.biconeRef`, see "Symmetry"); it uses that reference's volumes (upper = side A, lower = side B) and nothing else is
computed for it. Choosing the curve in the configuration panel takes the reference with that curve as its source (the one the bicone
stood on, else the first), or makes one (side A toward the side with more scars by their ends; when even, toward the viewer), and
sets the model, in one undo step; "swap upper and lower" is that reference's `swap`. Deleting the reference sets `biconeRef` to null.

* **Base**: the plane fitted to the curve's points (principal components, through their
  mean), its normal pointing to the upper side (oriented by the reference's `upHint`, the other
  way when its `swap`). The curve projected onto the plane gives the area A and its area centroid
  O (shoelace formula); R = √(A / π).
* **Heights**: h(upper) = 3 V(upper) / A, h(lower) = 3 V(lower) / A (cones on that base with the
  reference's volumes). Stored as they are; the sketch draws each at least 0.1 R high.
* **Scars**: a scar is on the upper cone when its end is on the upper side of the plane through O
  (its start is on the rim and says nothing).
* **Roles** (codes `flaking`, `none`): a cone with a scar is `flaking`, else `none`; the role used is
  the correction, else the automatic role. Corrections are kept by physical side: `positive` is the
  side the curve's normal points to when oriented by the reference's `upHint` (the upper cone unless swapped),
  `negative` the other, so a correction stays with its cone when upper and lower are swapped.
* **Traits**: only the facial character (one flaking cone `unifacial`, two `bifacial`, none null)
  and the flaking surfaces: the flaking cones, upper first, `F1`, `F2`.
* "Up" in the base (`reference`): the specimen frame's Y projected onto the plane; without a frame
  (or when Y is nearly along the normal), the curve's first principal axis.

**Derived** (`derived.configuration` with `model: "bicone"`): `frame` (`specimen` when
`specimen.frame` is set, else `principal`); `plane` (`{ point, normal }`, the normal toward the
upper cone); `centre` (O); `area`; `radius`; `upperHeight`, `lowerHeight` (true values);
`reference`; `scars` (`{ id, cone, surface }`, `cone` `upper` / `lower`, `surface` null when the cone
is not flaking); `cones` (`{ cone, side, autoRole, role, scars }`, upper then lower); `surfaces`
(`{ id, cone, scarIds }`); `facialCharacter`.

## Symmetry

A symmetry reference is a plane and the two sides it parts, A and B. The user chooses the plane for the question at hand: a flake's
bilateral symmetry by its technological frame's mid-plane, a handaxe's bifacial symmetry by the plane of its edge curve, a core's upper and
lower volumes by its junction curve (which the bicone stands on: a closed one).

```json
{ "id": "5d0e…", "label": "S1", "note": "", "source": { "kind": "frame", "frame": "technological", "axis": "x" }, "upHint": [0, 0, 1], "swap": false, "createdAt": "…", "modifiedAt": "…" }
```

* `label`: `S{n}` when made, editable (any text; `symmetry.csv` writes it). `note`: the annotator's.
* `source`, one of: `{ kind: "plane", planeId }`, a fitted plane (its `center` and `normal`); `{ kind: "curve", curveId }`, an edge (see
  "An edge as a ring"): the closed curve, or the open curves of which this is one, all of them by the one `curveId`. Its plane is the one
  fitted to the closed curve's points (principal components, through their mean) or that of the ring the open ones make (through the mean of
  its places), and the edge itself parts the two sides; `{ kind: "frame",
  frame, axis }`, a frame's mid-plane, normal to its axis `x`, `y` or `z`: `technological` (a flake's technological frame only) through the point
  of percussion, `specimen` (the specimen frame) through the surface centroid (the triangles' centroids weighted by their areas).
* Side A is the side the plane's normal points to; for an edge, the normal turned toward `upHint` (set when the reference is made: toward the
  side with more scars by their ends, when even toward the viewer; for the other sources it is kept but does not count). `swap: true`
  exchanges A and B. A new source starts again: `upHint` anew, not swapped.
* A reference whose source is gone (a plane or curve deleted, a frame not set) stays, with no values (`no_source`). One on open curves
  whose own `curveId` is deleted, or is no longer part of the edge, goes on with another curve of that edge while there is one. Every change is one undo step.
* Files of before stage 34 had `split: { source: "plane" | "curve", id, upHint, swap }` (upper / lower volume) instead: it is read as S1
  with that source, `upHint` and `swap`; a split along a curve was the bicone's, so `configuration.biconeRef` is S1. A reference of a source
  not understood is left out when a file is read. Stage 34 had `optimize` (a best plane of symmetry searched from the source's): it is
  ignored when a file is read — the symmetry measured is that of the feature the user chose, not of a plane found for it.

**Computed** for each reference (on the mesh as it is, in its own coordinate unit):

1. The plane: point p0, unit normal n, the source's.
2. The sides: by the plane, each triangle with its side for drawing and, for the sums below, clipped where the plane crosses it; along
   an edge (a curve's source), the two pieces of surface its mesh edges part (each point of the curve to its nearest vertex, joined along
   the surface); the edge's plane is the mirror. Over the gaps between open curves the line goes on by the ring's places there, the blunt ones
   at the mean height beside them, in the same way: so the model is parted along the curves as they were drawn, and half way up the cortex or
   the blunt side between them. Following the mesh's edges a curve may go round a few triangles, which
   are then pieces of their own: of more than two pieces the two largest by area are the sides, and every other of at most `LOOP_FRAGMENT_SHARE`
   (0.001) of the whole surface goes with the side it shares more of the curve's edges with (the larger one when as many with both; one among
   other such pieces, after them). A larger piece beside the curve says that it crosses itself: there are no sides (`curve_crosses`);
   nor are there where a larger piece lies away from it, another body in the file (`no_cut`).
3. Volumes `volumeA`, `volumeB` (unit³): by the plane, each side closed by its section, which with the plane's point as the reference adds
   no volume (divergence theorem); along the edge, each side closed by a fan from the line's centre. Closed meshes only (`not_closed`).
   Round a hollow, such as a scar's outline, the fan lies outside the specimen and the volume of that side is below 0: then neither volume says how
   large a side is, and both are empty with their symmetry (`negative_volume`; less than `EMPTY_SIDE_SHARE` of the two together is rounding, and counts as 0).
   The areas, the shape symmetry and the deviation do not go by the fan and stay.
4. Areas `areaA`, `areaB` (unit²): the model's own surface on either side (the clipped triangles' parts on their sides; no cap); open
   meshes too.
5. The three symmetries, each without unit, 0 to 1, 1 symmetric:
   * `volumeSymmetry` = min(A, B) / max(A, B) of the volumes (closed meshes only);
   * `areaSymmetry` = min(A, B) / max(A, B) of the areas;
   * `shapeSymmetry`, the mirror overlap V(S ∩ S′) / V(S): S the specimen as a solid, S′ its mirror image in the plane; that is, of the
     points inside S, the share by volume whose mirror image is inside S too — the flip test in three dimensions (Hardaker, T., & Dunn,
     S. (2005). The flip test – a new statistical measure for quantifying symmetry in stone tools. *Antiquity*, 79(306), Project Gallery).
     Closed meshes only (`not_closed`). Computed on a regular grid laid once a model over its box: step h = (V / `SYM_OVERLAP_SAMPLES`)^(1/3),
     V the model's volume, the first point half a step in from the box's corner on each axis (so the same each time); the grid points
     inside S are the interior samples (about `SYM_OVERLAP_SAMPLES`), and the shape symmetry is the share of them whose mirror image is
     inside S. Inside or not: from the point a ray along each of the three `SYM_RAY_DIRECTIONS` (none along an axis), the triangles it
     crosses counted, odd = inside, the majority of the three.

   Swapping A and B changes none of the three, only exchanges the sides' values.
6. Mirror deviation, as a supplement (coordinate units, not scaled by size): the distance of the mirror image of a point of the surface
   from the surface (the same as the point's distance from the mirrored surface). Over `SYM_DEVIATION_SAMPLES` points of the surface,
   laid once a model by systematic sampling along the running sum of the triangles' areas, in the order of their vertices' numbers (not
   of the triangles in the file or in memory), each point's place within its triangle from the R2 low-discrepancy sequence (the same each time), each the same weight: `deviationMean`, `deviationRms` and `deviationP95` (the
   `DEVIATION_QUANTILE` quantile). The deviation at every vertex (for the shading by it) is not stored.
7. A plane that leaves one side empty (less than `EMPTY_SIDE_SHARE` of the surface) has no sides and none of the three symmetries
   (`no_cut`); its mirror deviation is still computed.
8. Open curves that make no ring (`too_short`, `overlap`) give no plane, and none of the values.

**A handaxe's edge**: draw the sharp part alone and leave out cortex and blunt stretches, as "An edge as a ring" says. The volume symmetry goes
by where the line crosses a blunt stretch. Of a closed curve that is as high up as it was drawn: the same handaxe drawn along the upper rim of its
blunt side and along the lower one has volume symmetries that differ by 0.28 (the median of 19 made by a program; at most 0.53). Left out and
filled in, the difference between two people's lines is 0.012. "Complete loop" follows one of the two rims: of 20 handaxes finished with it the
volume symmetry has next to nothing to do with that of the code of Muller, Sharon & Grosman (2025) (r 0.16); left open, r is 0.94.

**Derived** (`derived.symmetry`): `parameters` (`SYM_OVERLAP_SAMPLES` 50000, `SYM_DEVIATION_SAMPLES` 50000, `DEVIATION_QUANTILE` 0.95,
`EMPTY_SIDE_SHARE` 1e-9, `LOOP_FRAGMENT_SHARE` 0.001, `SYM_RAY_DIRECTIONS` three unit vectors, and the seven of "An edge as a ring"; also in the exports' `manifest.json`) and `refs`: one per reference
computed in full, in their order:

```json
{ "id": "5d0e…", "plane": { "point": [12.1, 40.3, 5.0], "normal": [1, 0, 0] }, "volumeSymmetry": 0.968, "areaSymmetry": 0.981,
  "shapeSymmetry": 0.912, "volumeA": 15071.5, "volumeB": 14590.2, "areaA": 2614.8, "areaB": 2565.3, "deviationMean": 0.41,
  "deviationRms": 0.62, "deviationP95": 1.37, "reasons": { "volume": null, "area": null, "shape": null, "deviation": null } }
```

`plane` is in original coordinates, the normal toward side A (after `swap`). `reasons` say why a value is empty: `volume` (the volume
symmetry and the volumes), `area` (the area symmetry and the areas), `shape`, `deviation`; each `no_source`, `not_closed`, `no_cut`, `curve_crosses`, `negative_volume` (of `volume` alone), `too_short`, `overlap` or null.
A file of before 34u may have a volume below 0: read for the summary export, both volumes and their symmetry are empty with that reason.
The values of a reference on open curves in a file whose `parameters` are not these are not used but measured again; the others stand.
A file of stage 34 stored no symmetries (`sourcePlane`, `optimized`, `rounds`, `angleToSourceDeg`, `offsetToSource` and `volumeRatio`
instead): read for the summary export, its volume and area symmetries follow from its sides, its shape symmetry is empty.

## Flakes

A specimen of type `flake` has a technological axis, a platform and the measurements below. Switching
the type deletes nothing: the other type's data stay in the file and come back with it.

```json
"flake": {
  "axis": { "id": "…", "start": [0, 0, 0], "end": [0, 40, 0], "startNormal": [0, 0, -1], "endNormal": [0, 0, -1],
            "matrix": [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], "failure": null, "createdAt": "…", "modifiedAt": "…" },
  "otherFrame": null,
  "retouch": { "axis": "auto", "flip": false },
  "bsa": { "ends": null }
}
```

* `axis` (null without one; one per flake): the arrow on the ventral face from the point of percussion
  P (`start`) toward the distal end A (`end`).
* `matrix`: the **technological frame**, row-major, from original to technological coordinates (null when none
  could be made; then `failure`: `short` — |PA| under 5 mean edge lengths of the mesh —, or `few` —
  fewer than 10 triangles left below). Origin P. n = the mean outward normal of the ventral strip:
  the triangles whose centroid is within `STRIP_HALF_WIDTH_RATIO` × |PA| of the segment PA, weighted by
  area; again without those at `STRIP_NORMAL_OUTLIER_DEG` or more from that mean. **Z** = −n (toward the
  dorsal face), **Y** = A − P without its Z component (distal), **X** = Y × Z (to the right when the dorsal face
  is toward the viewer and the platform down). It is stored because it needs the mesh; the mesh does not change.
* `specimen.frame` is set to it (`source: "technological_axis"`) when the axis is drawn or moved, and back
  to null when the axis is deleted or gives no frame. The standard views then show the dorsal face in
  front, the ventral at the back and the platform from below. `otherFrame`: the frame of the type not in use (a flake has its own; `core` and `generic` share one).
* The landmark `pop` (`code: "pop"`, named `pop`) is the arrow's start: it moves and goes with the axis
  and cannot be moved or deleted by itself.
* Platform ends: landmarks with `code: "platform_end"`, at most two, on the platform outline. With `auto: true` one follows the curves: it is the point of the outline nearest an end of the edge, off what runs along the outline (see "The line measured"; an end counts within 4 mean segments of the two curves; with several edges, the two points furthest apart), and it moves or goes with them in the same step. Moved by hand it loses the key and stays where it was put; a file without the key has its ends placed by hand, which take the nearest such point, and the rest come when the file is opened. No edge or no closed outline: none. In the landmark
  exports they are named `platform_left` (−X) and `platform_right` (+X) of the technological frame (with both on one
  side, by X), without an axis `platform_end`. Landmarks with a `code` are shown and exported only for flakes.
* The platform: the curve of type `platform_outline` (one per flake; a new one takes the place of the old in
  one step; closed) parts the surface in two. The region of type `platform` with `auto: true` is the smaller of the two. All
  regions of type `platform` make the platform region.
* The faces: with an `edge` curve and a technological frame, the regions of type `ventral` and `dorsal` with `auto: true`: among the pieces of the
  upper layer, the one under the axis's end, and the largest other than it and the platform (at least 5 % of the surface; else the edge and
  the platform outline leave a way round, and neither is assigned). So the edge is open with its ends on a platform outline, and closed where there is none.
* The back (33): a core-edge (débordant) flake's back, the face of the former core's edge, beside a curve of type `back_ridge` (open,
  on the ridge between the back and the dorsal face, its ends on the edge or the platform outline; one or more). Each back ridge has a
  region that follows it: `type: "back"`, `auto: true`, `curveId`: the ridge; its piece is the one beside the ridge (of the triangles
  with a side on it) that is none of the platform, ventral and dorsal faces. The dorsal face stays the largest piece but those two, so the
  back is the smaller side of a ridge. A ridge that parts nothing (its ends not on a boundary curve, so both its sides are the dorsal face)
  has no back; its details say so. Given another type by hand (or deleted), the region becomes the user's and the ridge gets
  `retouchSide: "off"` (a curve with no region following it), as a retouch curve does. Any upper region may also be typed `back` by
  hand. Lower regions on the back (cortex, scars, joints) have it as their `parent_region`.
* A region with `auto: true` follows those annotations, and its `seed` says nothing. Given another type by hand it becomes an ordinary region
  at that place; a region the user has typed in that piece stands instead. These regions are the flake's: a core neither shows nor exports them.
* `bsa`: what was set by hand of the bulb surface angle. `ends` (null: the outline's own): the two ends of the angle set by hand on the
  bulb page, original coordinates on the ventral surface, left (−X) first; once one is moved both are kept, and they stand whatever the
  level or the outline does. Absent: `{ "ends": null }`. Saving writes it always. The level of the bulb's outline is no specimen's: it is
  `sampling.bsa_level_mm` (see "Settings of the measurements").

**Derived** (`derived.flake`): `parameters`, `frameSource`, `measures`, `geometry` (points of the measures, for the
profile panel and external readers, original coordinates: `P`, `E`, `platformLine`, `ipaFrom`, `ipaTo`, `ipaLine`), `angles`, `ipaBand`,
`bsaReference` and `bsaLevel`.

* `geometry.ipaFrom`, `ipaTo`: where S's ventral side reaches the band's two ends (technological Y `from`, `to`); `ipaLine`: where the band's
  plane meets the plane of S, from Y `from` to `to`; null while IPA is empty. Files from before 32a have `ventral` and `ventralLine` (the
  old IPA's line) in their place; they are not read.
* `angles` (null before the measures are computed): `epa`, the exterior platform angle, at the distances of `sampling.edge`, and `bulb`, the bulb angle, at those of `sampling.bulb` (a
  sweep's are not stored). Each `{ pcts, distances, three_points, two_lines, corner, at, chords, reasons }`: `pcts` in % of S, `distances` the same
  in the unit (null without S), the angles in degrees, `corner` the point they are taken from (E; S₀ for the bulb angle), `at` the point Q_d (Q_v) and `chords` the
  ends of the two lines' chord there (original coordinates; null where there is none), all in the order of `pcts`; `reasons` the code of why a method is empty there.
* `ipaBand` (null when no band was fitted, as without a stated unit): `{ from, to, area, fallback, trimmed }` — the band's technological Y range (coordinate units), the
  area of the triangles the plane was fitted to at last (unit²), `true` when it started at `IPA_BAND_FALLBACK_START` for want of a bulb, and
  how many triangles the trim left out. It is not in the CSV.
* `bsaReference` (null without a ventral region near P, or without a stated unit): `{ radius, noise }` — how far round P the BSA's reference plane was fitted, and the
  surface's robust deviation from it there (σ̂ as last taken; coordinate units). It is not in the CSV.
* `bsaLevel`: the level (mm) of the bulb's outline these results were taken at: `bsa` and `ipa` go by it, and whether there is a bulb at all
  (so whether `vi_…` has a value). A summary export measures a flake again when it is not the folder's level now, or is not there.

Lengths are in the coordinate unit. Millimetre parameters are converted by `specimen.unit`; without a stated unit
what needs them is not measured.

| `measures` | definition |
|---|---|
| `tech_length` | the vertices' largest Y (P is at 0) |
| `tech_width`, `tech_thickness` | the range of the vertices' X, Z |
| `morph_length` | the largest distance between two vertices (found on the convex hull's vertices) |
| `morph_width` | every vertex projected onto the plane perpendicular to `morph_length`: the largest distance in it |
| `morph_thickness` | the range perpendicular to both |
| `morph_tech_angle_deg` | the `morph_length` direction projected onto the technological XY plane: its angle with the Y axis, 0–90° |
| `platform_width_chord`, `platform_width_path` | between the two ends: the straight distance; the shortest path along the surface within the platform region |
| `platform_depth_chord`, `platform_depth_path` | between S₀ (where the platform stretch starts, at the platform's edge) and E: the same |
| `platform_area` | the area of the platform region's triangles |
| `ipa` | between the platform line (P→E) and the line where the plane of the ventral band meets S's plane, toward +Y |
| `psia` | platform surface interior angle, PSIA (McPherron et al. 2020): the angle at P between the lines to the two platform ends, in 3D; no unit needed |
| `bsa` | bulb surface angle (Nagai 2026): the angle at P, on the proximal ventral plane, between the lines to the bulb outline's two ends |
| `vi_0_5mm`, `vi_1_0mm`, `vi_1_5mm` | vertical interval (Nagai 2026): the range of the ventral surface's heights over the reference plane in a strip 0.5, 1.0, 1.5 mm wide from P to the bulb's top |
| `pop_mesh_edge` | the mean length of the mesh's edges with both ends within `POP_MESH_RADIUS_MM` of P (how fine the mesh is where the bulb is measured) |

| `angles` | definition (at each distance d: of `sampling.edge` for `epa`, of `sampling.bulb` for `bulb`, see "Settings of the measurements") |
|---|---|
| `epa`, `three_points` | the exterior platform angle (EPA), the angle of the edge between the platform and the dorsal face: between E→P along the platform line and E→Q_d |
| `epa`, `two_lines` | EPA: between E→P along the platform line and the tangent at Q_d, away from E |
| `bulb`, `three_points` | bulb angle (Li et al. 2022): at the platform stretch's near end, between the platform line (P→E) and the line to Q_v |
| `bulb`, `two_lines` | bulb angle: between the platform line (P→E) and the tangent at Q_v, away from the platform |

* **S**, the longitudinal section: where the plane X = 0 cuts the mesh, the line nearest P.
* **What needs S** (from 32b): the platform depth, EPA, the bulb angle and IPA. The platform area needs the platform region only, the two
  widths the region and two ends: they are measured whatever S does. **The reach**: `PLATFORM_REACH_MM` (1.0), or without a stated unit
  `PLATFORM_REACH_EDGES` (5) mean edge lengths. When P lies farther than that from the platform region (its nearest point on the region's
  triangles), what needs S is empty (`pop_off_platform`).
* **The platform stretch**: the part of S on the platform region nearest P; its end nearer P, **S₀**, must be within the reach of P, else
  there is none and what needs S is empty (`section_misses_platform`). S₀ is where the section meets the platform's edge on the ventral side:
  the platform depth is measured from it, and it is the vertex of EPA's platform line and of the bulb angle. P is a vertex only in PSIA.
  **E**: its far end. **The platform line**: the stretch resampled to `FIT_RESAMPLE_COUNT` equally spaced points, total least squares,
  directed S₀→E (written P→E below, as before).
* **Q_d**: from E along S away from the stretch (the dorsal side), arc length d. **The tangent** at Q_d:
  the chord between the points `TWO_LINES_LENGTH_MM` / 2 before and after it along S. Empty when S ends first (`section_ends`), and the tangent
  when d is less than half the chord (`chord_short`).
* A line takes `MIN_FIT_POINTS` (2) points before resampling: a platform stretch always gives one. Fewer than two ends: the two widths are empty.
* **IPA's band** (from 32a): the triangles of the ventral region whose centroid has technological Y from `from` to `to` = `IPA_BAND_END` (0.75)
  × `tech_length`. `from` is the largest technological Y of the main bulb's vertices when it is a bulb (found, above the noise, closed at the
  sides; the bulb as the BSA takes it, at the level of `sampling.bsa_level_mm`, so changing the level moves it); otherwise
  `IPA_BAND_FALLBACK_START` (0.25) × `tech_length`. Left out: the triangles with a vertex in the main bulb (only when it is a bulb), and
  those of the lower layer's `retouch` and `damage` regions (other types, custom ones included, stay in). IPA needs the platform line and
  the ventral region, not a BSA. **Its plane**: those triangles' least-squares plane, each by its area (as the BSA's plane), its normal away
  from the dorsal face; then, once, each triangle's centroid's signed distance to it, their median m and σ̂ = 1.4826 × the median of
  |distance − m|; the triangles farther than `IPA_TRIM_SIGMA` (3) × σ̂ from m left out, and the plane fitted again. **IPA**: the angle between
  the platform line (P→E) and normalize(normal × X), the line where the plane meets S's plane, directed +Y.
* IPA is empty without a stated unit (`no_unit`: the bulb its band starts from is sought in mm, so the band would start elsewhere
  without one), without a ventral region (`no_ventral`), and when the triangles fitted at last cover less than `IPA_MIN_BAND_SHARE` (0.05) of
  the ventral region's area (`band_too_small`: a band all retouch, say).
* **Q_v**: from the platform stretch's near end along S away from it (the ventral side), arc length d;
  the tangent there as for Q_d. Empty as Q_d is.
* **The proximal ventral plane** (the BSA's reference, from 32b; also "Proximal ventral" in shading by height): the triangles of the
  ventral region whose centroid lies within R = min(`BSA_REF_RADIUS_MM` (10), 0.5 × `tech_length`) of P (without a stated unit there is
  none: it serves only the BSA, the VI and where IPA's band starts), less the lower layer's `retouch` and `damage` triangles; their least-squares plane (each triangle by its area and its own
  second moments), normal away from the dorsal face; then at most `BSA_REF_ITERATIONS` (3) times: each centroid's signed distance r over
  it (outward positive), their median m and σ̂ = 1.4826 × the median of |r − m| (both weighted by the triangles' areas); left out those
  with r − m > `BSA_REF_TRIM_UP` (2) × σ̂ (the bulb) or |r − m| > 3 × σ̂; the rest fitted again; stopping when the rest stays the same. The
  last σ̂ is the surface's noise there (`bsaReference.noise`). `BSA_REF_TRIM` (3) is that 3. **Height**: the distance above that plane, outward positive.
* **The main bulb**: the ventral vertices at or above the level (`sampling.bsa_level_mm`) joined along the triangles' edges into parts; the part that
  comes nearest P, within `BSA_NEAR_POP_MM` (2) (of two as near, the larger). **Its outline**: where the triangles round it cross the level.
  **Its ends**: seen from P laid onto the plane, the outline's points farthest round from the technological +Y (laid onto the plane) each way;
  both must lie on their own side of +Y. **Its top**: its highest vertex.
* **A bulb**: the main bulb is no bulb when its top is lower than `BSA_MIN_PROMINENCE` (3) × the noise. It is **not closed at the sides**
  when one of its vertices lies on the ventral region's border (an edge of one ventral triangle only) farther than `BSA_OPEN_REACH_MM` (2)
  from P.
* **VI's strips**: on the plane, from P to the top, `VI_WIDTHS_MM` [0.5, 1.0, 1.5] wide, sampled every `VI_SAMPLE_MM` (0.02) (where
  several layers of the surface lie over a sample, the outermost).
* Empty: without a unit, EPA, the bulb angle, BSA, VI, IPA and `pop_mesh_edge` (`no_unit`); on a mesh that is not closed, EPA and the bulb angle (`not_closed`: there is no size S); without a ventral region near P, BSA and VI
  (`no_ventral`); with no part near P, no outline or a top under the noise, BSA and VI (`no_bulb`, whatever the ends: the index is of a
  bulb); not closed at the sides, BSA and VI (`bulb_open`) unless the ends were set by hand; with both ends on one side, BSA
  (`bulb_one_side`) unless the ends were set by hand.
* **Paths** run on the region's triangles only: the shortest way over its mesh edges; then, on the triangles that way passes
  through, over 3 points on each side, those crossings pulled taut.
* `parameters`: `STRIP_HALF_WIDTH_RATIO` 0.1, `STRIP_NORMAL_OUTLIER_DEG` 60, `MIN_AXIS_EDGES` 5 and `MIN_STRIP_TRIANGLES` 10 (the
  technological frame's `short` and `few`), `FIT_RESAMPLE_COUNT` 200,
  `TWO_LINES_LENGTH_MM` 0.5, `IPA_BAND_END` 0.75, `IPA_BAND_FALLBACK_START` 0.25, `IPA_TRIM_SIGMA` 3,
  `IPA_MIN_BAND_SHARE` 0.05, `MIN_FIT_POINTS` 2, `PLATFORM_REACH_MM` 1, `PLATFORM_REACH_EDGES` 5,
  `BSA_LEVEL_DEFAULT_MM` 0.1, `BSA_LEVEL_RANGE_MM` [−1, 1], `BSA_NEAR_POP_MM` 2, `BSA_REF_RADIUS_MM` 10,
  `BSA_REF_ITERATIONS` 3, `BSA_REF_TRIM_UP` 2, `BSA_REF_TRIM` 3, `BSA_MIN_PROMINENCE` 3, `BSA_OPEN_REACH_MM` 2, `VI_WIDTHS_MM` [0.5, 1, 1.5],
  `VI_SAMPLE_MM` 0.02, `POP_MESH_RADIUS_MM` 2.

## Settings of the measurements

```json
"sampling": {
  "edge": { "values": [5, 10], "sweep": { "on": true, "start": 2, "end": 30, "step": 2 } },
  "bulb": { "values": [], "sweep": { "on": false, "start": 2, "end": 30, "step": 2 } },
  "retouch_fit_pct": 15,
  "bsa_level_mm": 0.1
}
```

What a measurement is taken with and no annotation shows: how far from the edge an angle is taken (`edge`, `bulb`), how much of the section the original surface of the retouch indices is fitted to (`retouch_fit_pct`), and
the level of the bulb's outline (`bsa_level_mm`). **In a folder they are the folder's**: `LithicAnalyst/sampling.json` holds them, and they stand in for those of each project, so every model is measured alike; no specimen has its own.

**S** is the specimen's size, the cube root of its volume, in the coordinate unit. Lengths that go by it are a percentage of it, so that one shape at two sizes has the same angles and the same reduction at the same percentage.
Without S (the mesh is not closed) what goes by it is empty; without a stated unit nothing is measured, since the other lengths of these measurements (the stations' spacing, the smoothing, the chords, the slab) are in mm.

* `edge`, `bulb`: the distances of the angles: **d = k × S**, along the section from the edge (or the platform's edge). `edge`: the edge angles and a flake's exterior platform angle (EPA), which is the angle of the edge between the platform and the dorsal face; `bulb`: its bulb angle.
  * `values`: the percentages k added one by one, smallest first, each over 0 and at most 100, to two decimals; at most `SAMPLING_MAX_VALUES` (4). With none, no angle is measured.
  * `sweep`: while `on`, the percentages from `start` to `end` (included when a step falls on it) every `step`; over `SWEEP_MAX_VALUES` (50) of them, or an end before the start, none. They are worked out only for an export
    (rows of `edge_angles.csv` and `flake_angles.csv`), and the project file has the settings alone, not the results.
* `retouch_fit_pct`: the length w the original surface lines are fitted to, in % of S (see "Retouch indices"); over 0 and at most 100, to two decimals; default `ORIGINAL_FIT_DEFAULT_PCT` (15).
* `bsa_level_mm`: the level (mm, −1 to 1 in steps of 0.01; default `BSA_LEVEL_DEFAULT_MM` 0.1) above the ventral reference plane at which the bulb's outline is taken (see "Flakes").

A key that is missing or not understood takes its default. The stored results say which settings they were taken with (`pcts` of `derived.edgeAngles` and `derived.flake.angles`, `fitPct` of `derived.retouchIndices`, `bsaLevel` of `derived.flake`). A summary export
measures on the model what was stored with other settings than the folder's now, or does not say which, before writing it; and all of it when the results are marked `unfinished` (see "Derived results").

The manifest has them (`parameters.sampling`: `settings`, and the constants `SAMPLING_MAX_VALUES` 4, `SWEEP_MAX_VALUES` 50, `COARSE_DISTANCE_EDGES` 3: a distance, or w, shorter than that many mean edge lengths has the interface warn that the mesh is too coarse; it is measured all the same), and each specimen's S (`size_s`).

## Edge angles

Three points and two lines after Schunk et al. 2023 (3D-EdgeAngle); the surface average after Valletta et al. 2020 (Artifact3-D). On a flake, a core or a generic specimen. Measured on curves of any type with `edgeAngle: true` (the box before the curve in the measure mode); without that key, on `core_edge` curves of a core or a flake and `edge` curves of a flake. A generic specimen's curves are measured only with it. Working edges, the retouch layers and the retouch indices are only for a flake's `edge` curves among them; any other curve has its angles alone.
Lengths are in the coordinate unit; without a stated unit nothing is measured. The distances d are those of `sampling.edge` (see "Settings of the measurements").

* **The line measured**: the curve, but for a flake's `edge` with a closed `platform_outline`: a run of its points within `EDGE_RIM_REACH_MM` (1 mm) of the outline and at least `EDGE_RIM_MIN_MM` (2 mm) long lies along the platform and is no part of the edge. What is measured is the longest stretch off such runs, an open line, each end going on to where it comes nearest the outline; an edge merely reaching the outline keeps all its points. The stations, edge angles, working edges and retouch indices all go by this line, positions along it. The curve in the file keeps its points and `closed`, and goes on cutting the regions.
* **Reference curve**: the curve resampled every 1 mm, then a moving average `SMOOTH_WINDOW_MM` long (a closed curve goes round; an open
  one takes fewer points near its ends, which stay). It only sets the sections' direction.
* **Stations**: every `EDGE_ANGLE_STEP_MM` along it from its start; once round a closed curve (⌈length / step⌉), to the end of an open one (⌊length / step⌋ + 1).
* **At each station**: the section by the plane through the reference point, square to the reference curve, one section for every distance, as far as the largest needs. A: the plane's crossing of the original curve nearest the reference point, on the section line nearest it (the station has no values when there is
  no crossing, or the line is over 3 mean edge lengths away). Q1, Q2: arc length d from A along the line each way.
* `three_points`: the angle Q1 A Q2. `two_lines`: the angle between the chords `TWO_LINES_LENGTH_MM` long centred on Q1 and Q2, pointing away from A.
* Those two are empty (null) where the line ends before d, or, on a closed line, where the two ways would meet.
* `surface_average`: with t the section's normal, the triangles whose centre c has |(c − A) · t| ≤ half the slab and lies within d of the line through A along t. The slab is `SURFACE_SLAB_MM` (1 mm) thick, or `SLAB_MIN_EDGES` (2) × the mesh's mean edge length where that is more, so that a coarse mesh has triangles in it. m: the sum of their area-weighted normals. A triangle is on one side or the other by the sign of n · (t × m); N₁, N₂: each side's sum of area-weighted normals. The angle is 180° − ∠(N₁, N₂). Empty when a side has no triangle (a flat surface; or a mesh whose triangles are about as large as d). A rounded edge opens the angle, the more the nearer d is to its radius, as it does for three points.
* The angles are each station's own: no mean over a stretch is worked out (a curve often has stretches with very different angles, and their mean is none of them). It is taken from `edge_angles.csv`, over the stations wanted (the example in "CSV export"). For the surface average such a mean differs from Artifact3-D's value, which measures a stretch once, from all its triangles.

Valletta, F., Smilansky, U., Goring-Morris, A. N., & Grosman, L. (2020). On measuring the mean edge angle of lithic tools based on 3-D models – a case study from the southern Levantine Epipalaeolithic. *Archaeological and Anthropological Sciences*, 12, 49. <https://doi.org/10.1007/s12520-019-00954-w>

**Derived** (`derived.edgeAngles`): `parameters` (`SMOOTH_WINDOW_MM` 5, `EDGE_ANGLE_STEP_MM` 1,
`TWO_LINES_LENGTH_MM` 0.5, `LINE_REACH_EDGES` 3: the 3 mean edge lengths above, `SURFACE_SLAB_MM` 1, `SLAB_MIN_EDGES` 2, and `slab_mm`, the slab as it was on this mesh); `curves`: `{ curveId, size, empty, pcts, distances, length, stations }`: `size` S, or null and `empty` `not_closed`; `pcts` the percentages, `distances` the same in the coordinate unit (null without S); `length` (of the reference curve) in the coordinate unit; each station `{ position, point, three_points, two_lines, surface_average }` (`position`
along the reference curve, `point` A in original coordinates, the angles in the order of `pcts`).

## An edge as a ring

Two results need an edge that goes all round the specimen: its waviness and roughness ("Edge sinuosity"), and the symmetry of the two sides it parts ("Symmetry"). A closed curve is such an edge by itself. Of an edge that is not sharp all the way only the sharp part is drawn; the program fills in the rest, for these two results alone.

**How to draw it.** Draw where there is an edge, and end the curve where the edge ends: cortex and blunt stretches are left out. Where they part the edge, draw a curve for each piece, all of the same type (`core_edge`, on a flake `edge`): they are taken together. Where the edge is said to end still makes a difference: of the 19 handaxes tried, in the worst case ends 2.5 % of the way round apart changed the waviness by 10 %. An edge that is sharp all round, as on most discoidal cores, is drawn closed, or in part and finished with "Complete loop". "Complete loop" is not for an edge with cortex or a blunt stretch in it: it draws the line onto the ridges nearby, which there are the upper or the lower rim of the blunt side, and what it adds is part of the edge from then on, with edge angles and a length.

**Which curves.** A closed curve: itself, but the outline of a core's face (`face_outline`) only when its edge angles are measured. Open curves: those of one type together, of these: type `core_edge`, and on a flake `edge`, whether their edge angles are measured or not; of any other type, a generic specimen's too, those whose edge angles are measured. An open curve of another type (a scar's outline) is part of no edge.

**The ring** of open curves:

1. N, the unit normal of the plane fitted to all their points (principal components). The centre is the mean of the mesh's vertices; everything is seen along N.
2. Each curve covers a stretch of the way round the centre. All are taken the same way round (the curves in the file stay as they were drawn), in the order of the angles they start at.
3. Together less than `RING_MIN_TURN_DEG` (90) round it, there is no ring: `too_short`. Nor is there where a curve goes over a stretch that another one, or itself, has covered: `overlap`.
4. In each gap, from the end of one curve to the start of the next (or, of a single one, to its own), the vertex farthest from the centre in every `RING_STEP_DEG` (2) degrees. ("Complete loop" finds the outline in the same way; here its points stay where they are, and are not moved onto a ridge.)
5. N is fitted again, to 1000 places evenly along the ring so made, and steps 2 to 4 are done once more with it.

**Its places**, on a closed curve alike (whose N is that of the plane fitted to its points, through their mean): `SINUOSITY_POINTS` (1000) by linear interpolation, at even steps of the ring's length **as it is seen square to its plane**, not of its length in space, by which the places would crowd where the edge climbs. A place is *drawn* when it lies between two points of the same curve; on a closed curve all are.

**Sharp or blunt**: at each place the mean of |n · N| over the mesh's vertices (n: the vertex normal) that lie nearer to it in the plane than `SHARP_REACH` (1/50) of its distance from the farthest place, those of both faces alike; with none so near, that of the nearest vertex in the plane. Above `SHARP_LEAN` (0.35) the edge is sharp there, else blunt.

**A blunt place**, drawn or not, is moved along N to the mean height of the vertices beside it, so that it does not matter how high up a wide blunt stretch the line runs: those nearer to it in the plane than `BLUNT_REACH` (1/10) of its distance from the farthest place, and outside the ring's outline shrunk to `BLUNT_RIM` (0.90) about the places' mean. Its position in the plane stays; without such a vertex it is not moved.

## Edge sinuosity

The waviness and roughness of an edge, after Muller, Sharon & Grosman (2025). The steps are those of the code they published, which has some the paper does not mention; it was written anew here, not translated. The edges are those of "An edge as a ring" with a curve whose edge angles are measured (see "Edge angles"), on any type of specimen. No distance, stated unit or closed mesh is needed.

1. **The ring** and its 1000 places, the blunt ones moved to the mean height beside them (see "An edge as a ring").
2. **Smoothing**: each place becomes the mean of the `SINUOSITY_SMOOTH_POINTS` (11) round it, on round the ring.
3. **Fourier series**: x, y and z of the smoothed places, each as a function of the length in the plane. With its first `LOW_HARMONICS` (4), `HIGH_HARMONICS` (8) and `ALL_HARMONICS` (100) harmonics, each time with the constant term, the series gives three lines, P₄, P₈ and P₁₀₀.
4. **The length** L (`extent`): the greatest distance between two places, in the plane.
5. **Waviness**: the mean of |P₈ − P₄| over the places that are drawn and sharp, those of all the edge's curves together, in % of L. **Roughness**: the mean of |P₁₀₀ − P₈| over them, in % of L. The series are those of the whole ring; what was filled in, and what is blunt, is only left out of the means.
6. **Sharp part**: the places drawn and sharp, in % of all 1000.

How much the line of a blunt stretch matters, on 19 handaxes made by a program: between two closed lines that cross it at different heights the waviness differs by 2.8 % and the roughness by 3.9 % (medians); between two people's lines that leave it out, by 1.0 % and 2.5 %. The values of edges left open there and of the same edges drawn all round are correlated with r 0.999 and 0.996.

As in their code: the 1000 places by the length in the plane, the mean height of the blunt ones, the average of 11, the Fourier series of x, y and z, the differences between 4 and 8 and between 8 and 100 harmonics, the rule that tells sharp from blunt and the mean over the sharp places alone, and the division by the length. They give shares of the length: theirs × 100 are the values here. Not as there:

* they take the outline by themselves from the front view, all round; here the edge is the curves that were drawn, and the outline only fills in what was not, which does not count;
* their average stops at the tip, which leaves a seam; here it goes on round the ring;
* their length is the specimen's, along its long axis; here it is the ring's own greatest, which needs no orientation. On most handaxes tried the two differ by less than 1 %, on those with a wide and blunt base by up to about 10 %.

Muller, A., Sharon, G., & Grosman, L. (2025). The skills of handaxe making: Quantifying and explaining variability in 3D sinuosity and bifacial asymmetry. *Journal of Archaeological Method and Theory*, 32, 35. <https://doi.org/10.1007/s10816-025-09705-9>. Their code: Muller, A., & Grosman, L., *3D Models and Code for the Analysis of Later Acheulean Southern Levantine Handaxes*, Zenodo, <https://doi.org/10.5281/zenodo.14534846> (CC BY 4.0).

**Derived** (`derived.edgeSinuosity`): `parameters` (the eleven above; also in the exports' `manifest.json`) and `edges`, one for each edge measured:

```json
{ "curveIds": ["…", "…"], "extent": 162.172, "waviness": 0.882, "roughness": 0.295, "sharp": 79.8, "empty": null,
  "ring": [{ "curve": 0, "reversed": false, "filled": [] }, { "curve": 1, "reversed": true, "filled": [[-60.2, 14.6, 3.1], …] }],
  "normal": [0.003, -0.018, 1.0], "stretches": [[0, 412], [524, 999]], "shifts": [[413, [-0.42, -0.57, …]]] }
```

`curveIds`: its curves, in the file's order. `extent` in the coordinate unit, the other three in %. `empty` says why there is no waviness or roughness: `too_short` or `overlap`, there is no ring (the numbers are all null); `no_sharp`, no place that was drawn is sharp (`sharp` is 0). The rest is what the lines are made of again without the mesh. `ring`: the curves in the order they go round, each by its number in `curveIds` from 0, whether it is taken from its last point to its first, and the points filled in after it (original coordinates; none on a closed curve). `normal`: N (null on a closed curve: that of the plane fitted to its points). `stretches`: the sharp places, drawn or not, as runs of their numbers, first and last, counted from 0 at the ring's first point; a run across that point is two. `shifts`: the blunt places, each run by its first number, with how far each of them is moved along N.

A file whose `parameters` are not these, as one from before the ring and the mean height, counts as one without results: they are measured again, when the specimen is opened and in a folder's summary.

## Retouch layers

On a flake, an open curve of type `retouch` with both ends within reach of an `edge` curve (`JOIN_REACH_EDGES`, 4, mean segments of those curves) has a region that follows it: `type: "retouch"`, `auto: true`, `curveId`: that curve, `retouchLayer`: 1 until changed. Its `seed` says nothing. It is what lies between the curve and the edge: of the two sides of the curve, on the surface cut along the boundary curves and this curve, the smaller. On the curve, `retouchSide: "larger"` takes the other side, and `retouchSide: "off"` says the curve has no such region: the user deleted it, or gave it another type, which makes it an ordinary region at that place. All the pieces of the lower layer on that side are one region; a piece a region typed by hand holds stays that region's, and a piece in the bands of two curves goes to the smaller. A file from before these curves gains none: on opening, a curve that would qualify and has no such region is marked `off`.

A region of type `retouch` has a `retouchLayer` (integer from 1; 1 is the layer nearest the edge). Along the `edge` curves measured for edge angles, at the same
stations: the whole section by the same plane, followed from A both ways across the retouch regions it meets, without leaving them. A stretch shorter than
`SLIVER_EDGES` (2) mean edge lengths is no layer (the constant is recorded with the retouch indices' parameters, which use it too), and two regions of one layer in a row are one (region borders follow mesh edges, so the points are good to about one edge).
For each layer: Pk its outer end, s the length from A along the section, Q the point at s on the other side.

* `three_points`: the angle Pk A Q. `two_lines`: the angle between the chords `TWO_LINES_LENGTH_MM` long centred on Pk and Q, pointing away from A.
* `layer_face`: the angle between this layer's own chord (its inner end to Pk) and the chord A to Q.
* Null where the other side ends before s, or, on a closed line, where the two ways would meet. A layer that has no end goes all the way round: s is then the length of the whole line, on both sides. A station without a layer has no stretch for it.

**Derived** (`derived.retouchAngles`): `curves`: `{ curveId, stations }`, each station `{ position, point, stretches }`, each stretch `{ region, layer, distance, three_points, two_lines, layer_face }`
(`region`: the id of the region where the layer begins; `distance`: s).

## Retouch indices

Worked out from the retouch regions and the edge, with no further annotation; flakes only.

```json
"flake": { "retouch": { "axis": "auto", "flip": false } }
```

`axis`: the frame of the plan, `auto` (the technological frame when there is one, else the longest axis), `technological` or `longest`. `flip`: the longest axis the other way round, the two ends exchanged. Files without it: these defaults. The fitted length w below is no specimen's: it is `sampling.retouch_fit_pct` (see "Settings of the measurements"), w = that percentage of the specimen's size S.

Lengths are in the coordinate unit, millimetre parameters converted by `specimen.unit`. Without a stated unit there are no stations, and what needs them is empty. On a mesh that is not closed there is no S, so no w: the original edge angle, the recession, the missing area and what is worked out from them (`removed_volume`, `erp`, `erp_filled_share`) are empty (`mesh_open`); the rest does not go by w and has its values.

**At a station.** The curves are those of type `edge` with edge angles, the stations theirs (one every 1 mm). A station is retouched when a layer lies on either side of it. A weight goes with each: the spacing; the two ends of an open curve half of it, so that 30 mm have 31 stations and weigh 30.

* A triangle's part of the flake: the type of the upper region it lies in (`dorsal`, `ventral`, `platform` or none; a `back` counts as `dorsal`, the side it is on). A side's part: where it first runs, stretches shorter than 2 mean edge lengths not counting (region borders follow mesh edges and the curve need not). One side must be dorsal and the other ventral, else the part is not told (`no_faces`).
* D: on a side, from the edge along the section to the outer end of its deepest layer, R; without retouch D = 0 and R = A.

**The original surface** (after Morales et al. 2015). On each side a line is fitted to the section from arc length D on, up to w further, stopping earlier where the side leaves its part, where other retouch begins (stretches of less than 2 mean edge lengths do not count) or at the end of the section. Then again, the stretch ending at the side's ridge as well: of the points of the side within its part, the one furthest from the other side's first line; peaks of that distance within a mean edge length of the highest are as high, and the last along the section is taken. A stretch shorter than `ORIGINAL_FIT_MIN_SHARE` × w gives no line (`no_original_surface`; so does a ridge before R). Lines: resampled to `FIT_RESAMPLE_COUNT` points, total least squares.

The two lines meet at A0. Each runs from F (R, or A without retouch) toward the edge; where they meet must lie at least −`MEET_TOLERANCE_EDGES` mean edge lengths along both, and they must be `MIN_MEET_DEG` apart or more, else `lines_do_not_meet`. The missing area: the polygon A0, F₁, along the section to A, along the section to F₂, by the shoelace formula in the section's plane. `original_angle_deg`: between the two lines. `recession`: from A to A0. With A0 farther than `RECESSION_MAX_SIZES` (1) × S from A the two faces are nearly parallel there and say nothing of the original edge: the station has no missing area of its own, nor an original edge angle or a recession (`edge_too_far`).

**The reduction** (Eren et al. 2005). A retouched station without a missing area takes one (`filled`) from the retouched stations on either side along the curve, by position (a closed curve goes round); from one side, that one. With none on the curve there is nothing to fill in from: `removed_area` and `filled` stay empty (null), never 0; the station still counts as one filled in. `erp_filled_share`: filled stations / retouched stations. `removed_volume`: Σ weight × missing area. `erp`: `removed_volume` / (`removed_volume` + the model's volume).

**GIUR** (Kuhn 1990). The stations with retouch on one side only, dorsal or ventral (both sides: `bifacial`). The reference line: fitted to the ventral side, from R (A when it has no retouch) to where it leaves the ventral face; no such stretch: `no_original_surface`. t (`retouch_height`): the thickness where the retouch ends, from R on the dorsal side to that line; with the retouch on the ventral side, from the first point of the dorsal side straight above R. T (`thickness`): the largest distance to the line of the dorsal side, from A to where it leaves the dorsal face. `giur`: the mean of t/T over those stations, of both faces; `giur_stations`: how many.

**The plan.** `technological`: the technological frame, Y from 0 to the technological length (what lies below 0 goes to the first row). `longest`: Y along the morphological length, so that its dot product with the specimen frame's +Y is not negative (as the length's direction falls without a specimen frame), the other way with `flip`; Z the area-weighted mean normal of the dorsal triangles without its Y component (no dorsal face: of the ventral ones, turned round); X = Y × Z; Y from the vertices' smallest to their largest, the origin the origin of the file's coordinates. Fails (`frame_failed`) without a dorsal or a ventral face. Y: the range [y0, y1], L = y1 − y0.

**Invasiveness** (Clarkson 2002). Rows: ⌊5(y − y0)/L⌋, from 0 at the proximal end. The outline: the vertices in `OUTLINE_BINS` cells along y give xL and xR (mid, half width), along x they give yTop and yBot; empty cells between their neighbours. Each retouch triangle on the dorsal or ventral face goes by its centroid to a segment: row 1 is segment 1, row 5 segment 8, rows 2 to 4 left and right of mid(y) by the plan's X, 2 / 4 / 6 and 3 / 5 / 7. The ventral face is not mirrored: its segments are 8 more, 9 to 16. How far in (p, 0 to 1): from the sides, 1 − |x − mid(y)| / half width(y), which is p in rows 2 to 4; in row 5 the lesser of that and (yTop(x) − y) / (yTop(x) − (y0 + 0.8 L)); in row 1 the lesser of that and (y − yBot(x)) / ((y0 + 0.2 L) − yBot(x)); each limited to [0, 1], 1 where the divisor is not positive. A segment's p_max (`penetration`) is the largest of its triangles (none: 0). `score`: 0 without retouch, 0.5 up to `INVASIVE_BOUNDARY`, else 1. `invasiveness`: the sum of the scores / 16. `invasiveness_continuous`: the sum of p_max / 16.

**The perimeter** (Barton 1988; Brumm & McLaren 2011). `retouch_perimeter`: the weights of the retouched stations (each once) / of all the stations. `retouch_perimeter_dorsal`, `_ventral`: of the stations retouched on that side.

**The curvature** (R6/R3, Hiscock & Attenbrow 2003, 2005). Retouched stations next to each other along an `edge` curve, gaps of up to `RETOUCH_MERGE_GAP_MM` included, make a stretch; the one with most weight counts. Its A points on the plan: `edge_curvature_chord` (R3) from the first to the last; `edge_curvature_depth` (R6) the point furthest from that chord, positive away from the outline's centre (the mean of all the vertices; convex), negative toward it; `edge_curvature` = R6 / R3.

**A retouch region on a curve** (`segments`; a notch marked as a region of its own has its diameter and depth here): the stations where it is a stretch of the section. `start_position`, `end_position`: round a closed curve from behind its widest gap, so `start_position` may lie after `end_position`. `length`: their weights. `chord`, `depth`: as above over their A points; null where it goes all the way round. `face`: the side it mostly lies on.

**Not retouched.** A flake without any retouch region has 0 for all of these but the curvature, whatever else is missing, and sixteen rows of 0.

**Empty values.** The reasons are for the screen: neither in the file nor in the tables. In order: the reduction: `no_unit`, `no_retouch_on_edge`, `mesh_open`, `no_faces` (no retouched station is told), and with `erp_filled_share` above `ERP_MAX_FILLED_SHARE` `edge_too_far` when at least half of the stations filled in are so, else `too_many_gaps`. GIUR: `no_unit`, `no_retouch_on_edge`, `no_faces`, `no_unifacial_station`. Invasiveness: `no_faces`, `no_axis` (`technological` chosen, no technological frame), `frame_failed`. The perimeter: `no_unit`, `no_edge`; the two faces also `no_faces`. The curvature: `no_unit`, `no_retouch_on_edge`, `whole_edge`, `no_axis`, `frame_failed`.

**Derived** (`derived.retouchIndices`): `parameters` (`FIT_RESAMPLE_COUNT` 200, `ORIGINAL_FIT_DEFAULT_PCT` 15, `ORIGINAL_FIT_MIN_SHARE` 0.5, `MIN_MEET_DEG` 1, `MEET_TOLERANCE_EDGES` 1, `RECESSION_MAX_SIZES` 1, `ERP_MAX_FILLED_SHARE` 0.25, `OUTLINE_BINS` 200, `INVASIVE_BOUNDARY` 0.5, `RETOUCH_MERGE_GAP_MM` 2, `SLIVER_EDGES` 2: a stretch of section shorter than so many mean edge lengths is no piece of a face, and no layer of `retouch_angles.csv`, see "Retouch layers"); `fitPct` (% of S) and `fitLength` (the same in mm; null without S or a stated unit), the fitted length as used; `axis` (`technological`, `longest` or null) as used; `frame` (`{ origin, x, y, z, y0, y1 }`, original coordinates; null: none); the values `removed_volume`, `erp`, `erp_filled_share`, `giur`, `giur_stations`, `invasiveness`, `invasiveness_continuous`, `retouch_perimeter`, `retouch_perimeter_dorsal`, `retouch_perimeter_ventral`, `edge_curvature`, `edge_curvature_chord`, `edge_curvature_depth`; `stations` (`{ curveId, station, position, segment, x, y, depth_dorsal, depth_ventral, removed_area, filled, original_angle_deg, recession, retouch_height, thickness, giur }`, the retouched ones); `segments` (`{ curveId, region, layer, face, start_position, end_position, length, chord, depth, middle }`, `region` by id; `middle`: where its middle station is along the curve); `penetration` (`{ face, segment, penetration, score }`, sixteen; none when they cannot be told).

## Working edges

A working edge is a stretch of a flake's `edge` curve measured for edge angles (the `edge` is one outline, on which geometric morphometrics and the faces depend; two edges of a scraper are stretches of it). On another type of specimen or curve they stay in the file with nothing measured on them (the curves measured on a core or a generic specimen each count as one implied edge).

```json
"workingEdges": [
  { "id": "…", "label": "E1", "name": "left side", "curveId": "…", "start": [12.1, 3.4, 0.2], "end": [-11.8, 4.0, 0.1], "note": "", "createdAt": "…", "modifiedAt": "…" }
],
"nextWorkingEdgeNumber": 2
```

* `label`: `E{n}`, given in turn, never used again. `name`: the user's, may be empty. `curveId`: its curve; one on a curve the file does not have is dropped on reading.
* `note`: the annotator's free text, may be empty; a file written before it has none (read as empty). Last column of `working_edges.csv`.
* `start`, `end`: points on the curve, original coordinates. They are placed on the curve's reference curve (see "Edge angles": the nearest point) whenever they are used, so they follow the curve when it changes. Without a stated unit there is no reference curve, and positions are along the curve itself.
* **Its stretch**: on an open curve, between the two, in either order. Round a closed curve, from `start` in the curve's direction to `end`, which may go on past the curve's start; exchanging the two gives the other stretch.
* **Limits**: at least `WORKING_EDGE_MIN_MM` (2) long (no check of the length without a stated unit), and no overlap with another on the curve; they may share an end. A curve deleted takes its working edges with it. A curve no longer measured, or no longer an `edge`, keeps them, and they take no part in anything until it is again.
* **A curve measured without any** counts as one implied working edge, its whole length. It is not in `workingEdges`; in the tables its `working_edge` is empty, and `curve_id` tells it. A curve with some has no implied edge: what lies outside them counts only for the specimen as a whole.
* **Stations**: each stands for the stretch from half a step before it to half a step after it, within the curve (round a closed curve the last, possibly shorter, gap is shared in its middle). A station's weight (see "Retouch indices") goes to the working edges by the share of that stretch in each, so that edges parting a curve add up exactly to it. A station belongs to the edge whose stretch holds its position; on the boundary of two, to the one that begins there; at the end of one with nothing after it, to that one. That is the `working_edge` of the per-station tables.

**What is measured** on each, with those weights; on a flake only, except the length:

* `removed_volume`: Σ weight × missing area, the missing areas as filled in along the whole curve. `erp_filled_share`: the weight of its filled stations / of its retouched stations; above `ERP_MAX_FILLED_SHARE` its `removed_volume` and `erp` are empty (`too_many_gaps`, or `edge_too_far` as the specimen's), whatever the specimen has. `erp`: `removed_volume` / (the specimen's `removed_volume` + the model's volume), so the edges' add up to the specimen's, less the stations in none; empty as the specimen's is, or when the specimen's `removed_volume` is.
* `giur`, `giur_stations`: as the specimen's, over the stations that belong to it. `retouched_length`: the weights of its retouched stations. `retouch_perimeter`, `_dorsal`, `_ventral`: those weights (of that side's) / its `length`.
* `edge_curvature`, `_chord`, `_depth`: R6 / R3, R3, R6 as the specimen's, over all the stations it takes in (both ends included, retouched or not) on the plan. An implied edge on a closed curve has none (`whole_edge`).
* A working edge with no retouched station counts as not retouched: 0 for all of these but the curvature.
* `length`: the weights of all its stations (the length of its stretch without stations).

**Derived** (`derived.workingEdges`, absent while no curve is measured): `parameters` (`WORKING_EDGE_MIN_MM` 2); `edges`: per row of `working_edges.csv`, `{ id, label, name, curveId, start_position, end_position, length, retouched_length, retouch_perimeter, retouch_perimeter_dorsal, retouch_perimeter_ventral, removed_volume, erp, erp_filled_share, giur, giur_stations, edge_curvature, edge_curvature_chord, edge_curvature_depth }` (`id`: the curve's for an implied edge, whose `label` is empty). `start_position`, `end_position`: along the reference curve; round a closed curve the first may lie after the second. `segments` of `derived.retouchIndices` also have `middle`: the position of the region's middle station, which says its working edge.

## Geometric morphometrics

```json
"gm": {
  "version": 3,
  "fixed": { "pop": true, "platform_left": true, "platform_right": true },
  "edge": { "on": true, "points": 50 },
  "platformOutline": { "on": true, "points": 10 },
  "ventral": { "on": true, "rows": 15, "cols": 10 },
  "dorsal": { "on": true, "rows": 15, "cols": 10 },
  "platform": { "on": true, "rows": 4, "cols": 8 },
  "surfaceMethod": "grid",
  "coreMethod": "template",
  "coreGrid": { "rows": 16, "cols": 16 },
  "landmarks": [{ "on": true, "name": "tip" }, { "on": true, "name": "base" }],
  "curves": [
    { "on": true, "curveType": "midline", "count": 20, "start": "tip", "end": "base" },
    { "on": true, "curveType": "rim", "count": 30, "closed": true, "start": "tip", "via": "base", "leftRegion": "cortex" }
  ],
  "patches": [{ "on": true, "regionType": "cortex", "count": 100 }],
  "template": {
    "file": "site1/A.ply",
    "sha256": "…",
    "seed": 1,
    "patches": [{ "regionType": "cortex", "points": [{ "face": 12, "bary": [0.2, 0.3, 0.5], "point": [1, 2, 3] }] }],
    "anchors": [[1, 2, 3]],
    "anchorsHash": "…",
    "regionsHash": "…"
  }
}
```

In a folder the configuration is the folder's: `LithicAnalyst/gm-config.json` holds it, and it stands in for the value in each project. What a file does not have takes its default: files without `version` (written before the lists) read as `grid` with empty lists and no template, those of version 2 with every item of the lists `on`, `coreMethod` `template` and no `leftRegion`.

* `on`, of any item: `false` leaves it out of the points, of what lacks and of the exports, and it keeps its place in its list.
* A flake: `fixed` to `platform`, and besides them the landmarks and curves of the two lists. `points`: of a curve (`platformOutline`: of each of its three parts), both its ends among them, at least 2; `rows`, `cols`: at least 1; at most 500.
  `surfaceMethod`: `grid` (the rows and columns below) or `template` (`patches`, in place of the grids).
* A core or a generic specimen, by `coreMethod`: `template`, the three lists, whose order is the order of the export (no names are preset, and with nothing `on` it has no points); or `grid`, `coreGrid` in its frame ("By the grid in the specimen frame"; `rows`, `cols` 4 to 50), for which the lists and the template do not count and stay as they are.
* The lists:
  * `landmarks`: matched by name to the specimen's landmarks. A landmark that is in no list is in no table of these points.
  * `curves`: of `curveType`, `count` points equally spaced by arc length, both ends among them. Open: the stretch between the points nearest the landmarks `start` and `end`. `closed`: from the point nearest `start` once round; its end is its start, which `count` holds twice. An end that is a listed landmark is that one point; any other is written once, where it is first needed. On a flake `start`, `end` and `via` may also be `pop`, `platform_left` or `platform_right`. A landmark has to stand on the curve that begins, ends or goes by it: further from it than 10 % of the curve's length (`NEAR_SHARE`, the limit below), it counts as lacking for that curve (`landmark_far`), and none of the curve's points are made.
  * **The way round a closed curve**: the one that has the region of type `leftRegion` on its left, seen from outside the model. The triangles beside the curve tell it, each side by the length of the curve they lie along. Where `leftRegion` is empty, or no such region lies along the curve on this specimen, the way that reaches the landmark `via` sooner. When the two ways to `via` differ by less than 10 % of the curve's length, or the region lies along the two sides by lengths less than 10 % apart (`GM_WAY_ROUND_SHARE`), the points are made and the curve is to be looked at (`uncertain`): a landmark about half-way round is reached sooner one way on one specimen and the other way on the next. With neither, the curve lacks its ends (`curve_ends`).
  * `patches`: by the template. `count`: 10 to 2000. `regionType`, like `leftRegion`, is a text alone: where a core has a face and a lower region of the same text, the face is meant.
* **The lists by one specimen's own annotations** ("Use this specimen as the template"; `GM_LIST_PARAMETERS`), on a core or a generic specimen: its landmarks whose names are given once; the curves and regions that are the only ones of their type, with 20 and 100 points (the outline of a core's face is left out, since it may be drawn roughly; it can be listed by hand). An open curve goes between the landmarks nearest its two ends, a closed one from the landmark nearest it, none of them further than 10 % of the curve's length. `leftRegion` is the first region of the list that lies along the closed curve on one side only; without one, `via` is the next nearest landmark. A curve that lacks a landmark, or a way round, is listed with `on` false. The template's points are then laid. All of it is one step.
* `template`: the specimen the points were laid on, by the model's path and checksum, and the `seed` they were laid by. `patches`: per item of `patches`, in order, each point's triangle and barycentric coordinates and its place in original coordinates (`point`; `face` is the triangle's number in the app's mesh, whose order may not be the file's). `anchors`: its fixed and curve points in order. The two hashes: of those anchors, and of the annotations the regions come from.

A landmark, curve or region type that a specimen lacks, or has more than one of, makes the specimen incomplete, with its reason.

The points, in their order. None can be moved on its own; a change of the configuration changes no annotation.

**A flake by the grid:**

1. **Fixed**: `pop`, `platform_left`, `platform_right` (as asked for), then the landmarks of the list, in its order.
2. **Curves**, equally spaced, both ends among them. A curve's end is a single point: the fixed landmark, or, when that is left out, a point (kind `curve`) written where it is first needed.
   * `edge`: from the left end, by the distal end, to the right end (clockwise with the dorsal face toward the viewer). A closed curve is cut at the points nearest the ends, and the part reaching further distally taken. Without platform ends it begins and ends at the point of percussion, clockwise.
   * `platform_left_pop`, `platform_pop_right` (the inner rim), `platform_right_left` (the outer rim): the closed platform outline, parted at the points nearest the three landmarks; each part ends on its landmark.
   * The landmarks a flake's own curves are cut at have to stand on them as those of the list do (`landmark_far`): the platform ends on the edge, all three on the platform outline. Without platform ends the point of percussion has to stand on a closed edge; an open one stops at the platform, and the line goes on across it to that point, however wide the platform is.
   * Then the curves of the list, in its order, their points named `<type>_<n>` with their type as `set_id`; an end that has not been written yet comes where it is first needed.
3. **Surfaces**, row by row:
   * `ventral`, `dorsal`: in the technological frame (the lines are cast at the whole mesh, so a back, told apart or not, gives the dorsal face the same points). The polygon of the edge and the inner rim (a point platform: the edge alone) in the XY plane. Row i of R at Y = Ymin + i/(R+1) × (Ymax − Ymin); between the row's leftmost and rightmost crossings of the polygon, column j of C at i/(C+1). A line along Z there: the lowest crossing of the mesh for the ventral face, the highest for the dorsal.
   * `platform`: the plane fitted to the platform region's vertices, weighted by area, its normal n away from the flake's middle; u the direction from the left end to the right in it, v = n × u from the inner rim to the outer. Column j of C at j/(C+1) between the two ends' u; row i of R at i/(R+1) from the inner rim to the outer along v; down n onto the region's triangles.

Without an item in its lists a flake's points, their order and their numbers are those of before stage 34m; a landmark or a set of semilandmarks of the user's own is no longer added by itself.

**By the grid in the specimen frame** (a core or a generic specimen with `coreMethod` `grid`; `compute/frameGrid.ts`). It needs `specimen.frame` and no annotation. R rows and C columns, as seen from the front (along −Z, Y up); 2RC + 2R + 2C points, 576 with 16 and 16, all `fixed` (none slides), named and ordered so, i from below and j from the left:

1. `front_i_j`, then `back_i_j`, row by row. Row i at Ymin + i/(R+1) × (Ymax − Ymin) of the model along Y. The plane across Y there cuts the model; the cut's points of lowest and highest X are the row's two ends, and column j stands at j/(C+1) of the way between them. There the point of the cut with the highest Z is the front's, the one with the lowest the back's.
2. `outline_left_i`, then `outline_right_i`: the ends of the rows.
3. `outline_top_j`, then `outline_bottom_j`: at the columns of the uppermost row the highest point (Y) of the cut across X, at those of the lowest row the lowest. The single highest point of the model is not used: on a straight cutting edge it jumps from one corner to the other.

Where the line at a column meets the mesh an odd number of times one of the faces has a hole, and that face's point is missing (`front_miss`, `back_miss`, `outline_miss`, with how many in `details`); the specimen is exported with `NA` there. The points go with the frame, so the frame's front and top have to be right on every specimen first ("To check" in the app, `checked` in `frames.csv`). A core of nearly round outline, such as a Levallois core, has no narrow end to go by: set its top by the arrow of its main scar (Orientation ▸ Vertical axis ▸ Arrow).

**By a template** (a core or a generic specimen with `coreMethod` `template`, a flake with `surfaceMethod` `template`): the fixed and curve points as above, or as the lists say, then the patches. A flake's anchors are its fixed landmarks and the curve points of the edge and the outline.

* **Laying**, on the template, region by region: `20 × count` candidates drawn by area with the seed (mulberry32; the n-th patch by `seed + n`), those nearer the region's boundary than `0.5 × s` left out (`s = sqrt(area / count)`), then farthest-point sampling (Euclidean), the first the first candidate left. The order taken is the points' order. Laying again goes on to the next seed. Parameters: `GM_TEMPLATE_PARAMETERS`.
* **Passing on**, to any other specimen: with at least 4 anchors, a similarity (Kabsch and one scale, never a mirror image) takes the template's anchors and points onto the specimen's; a thin-plate spline fits what is left at the anchors (the displacements; kernel `U(r) = r`; the affine part the least-norm solution by the pseudo-inverse, relative cutoff `1e-8`, so anchors in a plane leave what lies across it to the similarity); then each point goes to the nearest place on the triangles of its region. Pairs repeating an anchor count once. Parameters: `TPS_PARAMETERS`.
* **The check**: a point is flagged when it moved further than `0.5 × s` onto the region, or lies nearer another of its patch than `0.25 × s` (`s` by the region on this specimen). It is neither moved nor left out.
* The template's own points are those laid. Every specimen has the same rows; what it lacks has `missing: true` and no coordinates (`null` in the file, `NA` in the exports).
* A flake's patch of type `dorsal` takes its backs with it: the dorsal region and every `back` region, laid on and projected onto together.

**Derived** (`derived.gm`): `config` (as above, of `template` only `file`, `sha256`, `seed`, the two hashes and `points`, how many), `complete`, `missing` (codes, below), `rows` (`{ index, name, kind, setId, point }`, original coordinates; `kind`: `fixed`, `curve` or `surface`), `curves` (`[before, slide, after]` by point number from 1), `surfaces` (point numbers). A result saved before the lists has in `config` the grid's fields alone. By a template also: `method: "template"`, `details` (`{ code, name }`: which landmark, curve or region a code is about; with `landmark_far` also `curve`, the type of the curve it is too far from; by a flake's grids there too), `flagged` (point numbers), `key` (a hash of what the points are made from: the template's points and anchors, the specimen's anchors, regions and mesh, the configuration's version; while it is the same a summary uses them), and in `rows` `setIndex` (the number within its curve), `flagged` and `missing`. By the grid `method: "grid"`. Points of a grid have `row` and `col` in `rows` (a point of the outline of the specimen frame's grid one of the two; numbers from 1), and what the specimen frame's grid lacks has `missing` and in `details` how many points (`n`). `uncertain`: the types of the closed curves whose way round is to be looked at; absent when there are none. `key` goes with the grid in the frame too, made from the frame, the numbers of rows and columns and the mesh.

`missing`: `technological_axis`, `platform_ends`, `edge`, `platform_outline` (a closed one), `platform_region`, `ventral_miss`, `dorsal_miss`, `platform_miss` (a point finds no triangle), `point_count`; `landmark_missing`, `landmark_ambiguous`, `curve_missing`, `curve_ambiguous`, `curve_ends` (a row without its ends), `landmark_far` (a landmark too far from the curve that begins, ends or goes by it), `region_missing`, `region_ambiguous`, `no_template`, `template_missing` (its model is not in the folder: nothing is passed on), `template_stale` (the lists no longer match what was laid), `too_few_anchors`, `no_fit`; `no_frame`, `front_miss`, `back_miss`, `outline_miss` (the grid in the specimen frame). By a flake's grids a specimen lacking any of them has no GM exports; in a summary it is listed instead, with `point_count` for one whose number of points, or way of making them, differs from the others'. By a template, or by the grid in the specimen frame, it is exported with `NA` where it lacks, and listed in the manifest's `gmIncomplete`; only a specimen with no point at all is left out.

## Surface region

```json
{ "id": "…", "label": "R1", "seed": [12.1, -3.4, 8.8], "type": "cortex", "scarId": null, "note": "", "createdAt": "…", "modifiedAt": "…" }
```

* `note`: the annotator's free text, may be empty; a file written before it has none (read as empty). Last column of `regions.csv`.

* The curves split the surface into pieces: each curve is turned into mesh edges (each point to
  its nearest vertex, gaps joined by shortest paths over mesh edges), and triangles are grouped
  across all other edges. A region is the piece that holds its `seed` (the clicked surface point).
  The nearest vertex is the nearest corner of the triangle nearest the point. A point on an edge or
  at a corner of the mesh is as near to several triangles: of these the one counts whose vertex numbers,
  sorted by size, come first (vertices are numbered as a PLY file lists them, and as the triangles of an
  STL or OBJ file first use them). The same goes for a seed.
* `type`, in two layers. **Lower** (the pieces between all the curves): `scar` (worked), `cortex`, `joint` (unworked surfaces), `damage`, `retouch` (see "Retouch layers"); **a value that is none of the codes is the annotator's own text**, a type of the lower layer unless the region has `face`. **Upper** (the pieces between the boundary curves alone): `flaking_surface`, `platform` and `flaking_platform` (one that is both) on a core, whose boundary curves are its `core_edge` curves, with what the outlines of its faces hold (see "The faces of a core"); `platform`, `ventral`, `dorsal` and `back` on a flake, whose boundary curves are its `edge`, `platform_outline` and `back_ridge` curves. The lower layer is cut along every curve the upper one is, so a lower region lies wholly in one upper piece (where a core's face has an outline, only its scars do); a scar crossing a boundary is two pieces (two regions, which may name the same `scarId`). Two regions in one piece of the same layer are a conflict; a region and the part it lies in are not. A scar region links
  to a scar (`scarId`): the one whose arrow starts in it, or a scar without a direction created
  with the region.
* `face` (a core's, optional): `true` on a region of the upper layer whose type is the annotator's own text. A lower region may have the same text, so the text alone
  does not say the layer. On reading it is dropped from a region whose type is a code, which says its layer itself.
* `auto` (optional): `true` on a region that follows other annotations; its `seed` then says nothing. `curveId`: the curve it follows. On a core that is a face with an
  outline (see "The faces of a core"), on a flake see "Flakes" and "Retouch layers". One that belongs to the other type of specimen stays in the file and is left aside.
* The interface offers the types in this order, a number key each: 1 to 9, then 0 for a tenth; the annotator's own text is always the
  last. A core's regions: 1 `scar`, 2 `cortex`, 3 `joint`, 4 `damage`, 5 `flaking_surface`, 6 `platform`, 7 `flaking_platform`, 8 `retouch`, 9 own text; those of a
  face, while one is selected: 1 `flaking_surface`, 2 `platform`, 3 `flaking_platform`, 4 own text; its curves: 1 `scar_boundary`, 2 `core_edge`, 3 `cortex`, 4 `joint`,
  5 `face_outline`, 6 `retouch`, 7 own text. A flake's regions: 1 `scar`, 2 `cortex`, 3 `joint`, 4 `damage`, 5 `platform`, 6 `ventral`, 7 `dorsal`, 8 `back`, 9 `retouch`,
  0 own text; its curves: 1 `scar_boundary`, 2 `edge`, 3 `cortex`, 4 `joint`, 5 `platform_outline`, 6 `retouch`, 7 `back_ridge`, 8 own text.

### The faces of a core

A core's scars are grouped in two ways that have nothing to do with each other. Its **faces** say where a scar lies, its **sequences** (see "Relation and sequence") which round
of flaking it belongs to. A face may hold scars of several sequences, and a sequence may go over several faces. What share of a face or a sequence a scar has is not shown in the
app; it is worked out from the tables ("Shares of area").

A face is a region of the upper layer, made in one of two ways:

* **A part the core's edge cuts out**, by a seed, less what outlines take from it (6). "+ Face" lists the parts that are no face yet, and what the faces with an outline leave; a click
  with the region tool on a part not divided further makes one too.
* **What an outline holds**: a closed `face_outline` curve has a region with `auto: true` and its `curveId`, a `flaking_surface` until it is given another type; it goes on following the
  curve whatever its type. It comes and goes with the curve (closed, deleted, given another type) in the same undo step.

An outline parts the surface in two. The face is on the smaller side, as the line cuts them, or on the larger when the curve has `retouchSide: "larger"`; with `"off"` it has none
(the face was deleted and the curve kept) and parts nothing. Of two sides as large as each other (to 1e-9) the one that lies lower in the model file's coordinates counts as the larger:
by the z of their centroids, then y, then x. The line may be drawn roughly: it cuts no lower region, so that scars, cortex and the rest keep their pieces, areas and labels, and no line
drawn after it goes onto it (it does go onto theirs).

What a face holds:

1. The lower layer is cut along all the curves but the outlines, the upper one along the core's edges and the outlines that have a face.
2. **A scar goes to one face whole**, never cut by an outline: to the one with the most of it (as much in two: the smaller), or to none when more of it lies outside them all. A piece that
   has no region yet is taken for a scar when filling would make it one by its arrow: a single arrow starts in it, of a scar without a region, and it is no larger than 4 times the square of
   that arrow's length.
3. **Everything else is cut along the outline**: of cortex, joints, damage, retouch, the annotator's own regions and pieces that are not filled, a face has what lies within.
4. Where outlines overlap, or one lies in another, the face whose outline holds the least has the surface.
5. What an outline holds is one face, even where a core's edge runs through it.
6. A face with a seed is what the outlines leave of the side of the core's edge its seed lies on (of the whole surface, without an edge): the piece the seed lies in, or, where an outline
   has gone round the seed, the largest piece left on that side that no other face has. Of two as large as each other it is the lower one, as above; strips no wider than 4 % of S, or than
   two mean edge lengths where that is more, do not count, as in filling. Several such faces take theirs in the project's order. With nothing left, the face and that of the outline are a
   conflict. The seed is never changed: when the outline is moved, turned to its other side or deleted, the face is what is left then.

The area of a face with an outline is thus that of its whole scars and of its part of all the rest. Its centroid, the planes fitted to it, the points laid on it, its PLY and `core_faces.csv` go by the
same pieces. Filling, and where a click makes a region, go by the core's edges alone.

**The face a scar is of**: the one its region lies in (its `parent`; of several regions the largest's). A scar without a region: the one it would be in once filled (2), else the one its arrow
starts in (see "The region an arrow starts in" under "CSV export").

## Relation and sequence

```json
{ "id": "…", "a": "<scar id>", "b": "<scar id>", "kind": "a_cuts_b", "createdAt": "…", "modifiedAt": "…" }
{ "id": "…", "label": "Q1", "scarIds": ["<scar id>", "…"], "ordered": true, "createdAt": "…", "modifiedAt": "…" }
```

* `kind`: `a_cuts_b` — scar `a` cuts scar `b` (a is later than b) — or `indeterminate` (looked
  at, cannot tell; kept apart from pairs not judged yet, which have no relation). One relation
  per pair of scars. On reading, relations with unknown scars and repeated pairs are dropped.
* Sequences are listed earliest first. A scar is in one sequence at most; within an `ordered`
  sequence `scarIds` runs from the earliest scar, otherwise their order means nothing.
* A sequence the app creates is `ordered: true` (its members follow the relations, in the order
  they were added where the relations decide nothing); the user can switch it off. Sequences read
  from a file keep the value written there (a missing `ordered` reads as `false`).
* The app keeps both orders as the relations have them (`orderSequences` in
  `src/compute/relations.ts`), whenever relations or memberships change: A is earlier than B when
  B cuts A through one or more `a_cuts_b` relations (also through scars in other sequences or
  none). Within an ordered sequence the scars are sorted so; sequence P comes before Q when a
  scar of Q is later than one of P and none of P is later than one of Q. What the relations do
  not decide keeps the order it had (set by hand), and scars or sequences in a cycle keep theirs.
  Files written otherwise (by hand, or by earlier versions) are read as they are.
* Deleting a scar removes its relations and takes it out of its sequence.

**The Harris matrix**, in the app and as `<specimen>_harris.svg` (the "SVG" of its panel), has each scar once, the later ones higher, and a line for each relation of
`derived.relations.direct`. The rows go by the relations alone. When a scar of the core is of a face, the dashed frames are its faces, one for each that has a scar, all of one height: flaking
surfaces, those that are platforms too, platforms, then the annotator's own types, by their numbers, with the label after the name where there are several of a type ("Flaking surface
R19"). The colours then tell the sequences, which a legend under the matrix names; within a row the scars of a sequence stand side by side, and the scars of no face stand last, without a
frame. On a core without a face, and on a flake, the frames are the sequences. A scar without an `a_cuts_b` relation has a dashed outline, since nothing says how early or late it is: it stands
in its own frame on the right of a thin line, or, when no frame has it, in a last column of its own.

## Landmarks

```json
{ "id": "…", "name": "apex", "point": [12.1, -3.4, 8.8], "note": "", "createdAt": "…", "modifiedAt": "…" }
```

* `note` (those of a flake's own too): the annotator's free text, may be empty; a file written before it has none (read as empty). Last column of `landmarks.csv`.
* A surface point (snapped onto the nearest place of a ridge or valley when the snap setting
  says so) and a free name. Their order in the list is the export order.
* Points along curves and on surfaces are asked for in the configuration of geometric morphometrics ("Geometric morphometrics"). Sliding is done in R
  (`geomorph::gpagen(curves = …, surfaces = …)`, `Morpho::slider3d`); the app only writes the definition.

## Fitted plane

```json
{
  "id": "9a1b…",
  "label": "P1",
  "method": "scar_starts",
  "excludeCompleteness": ["both_missing"],
  "curveIds": [],
  "regionIds": [],
  "regionType": null,
  "upHint": [0.12, -0.31, 0.94],
  "visible": true,
  "createdAt": "…",
  "modifiedAt": "…"
}
```

Only the inputs are stored; the plane is recomputed whenever they change.

| `method` | plane | centre |
|---|---|---|
| `all_vertices` (Lin et al. 2024) | least-squares plane of all mesh vertices, unweighted | mean of the vertices |
| `scar_directions` (Xiao et al. 2026) | normal = eigenvector of the smallest eigenvalue of T = Σ u uᵀ over the unit directions u of all scars with an arrow | mean of the arrows' midpoints |
| `scar_starts` | least-squares plane of the arrow origins, leaving out the completeness codes in `excludeCompleteness` | mean of the origins used |
| `curves` | least-squares plane of the curves in `curveIds`, resampled at equal arc length (256 points over all of them) | mean of the resampled points |
| `region` | one least-squares plane of the vertices of all the surface regions in `regionIds` together, each vertex weighted by a third of the area of its triangles there | the weighted mean |
| `each_region` | a group: for each region of the type `regionType` a plane of its own, fitted as for `region` | the weighted mean of that region |

A core offers them all, a flake `curves`, `region` and `each_region`, a generic specimen these and `all_vertices` (a plane made on another type keeps its method).

* A plane is invalid with fewer than 3 points, or (`scar_directions`) fewer than 2 non-parallel
  directions.
* The normal is taken on the side of `upHint`, which points toward the viewer when the plane is
  created; flipping the plane negates it.
* **A group** is one item, with one label and one `visible`. Its planes follow the regions: one added, deleted or given another type
  adds or takes away a plane; a region without a place on the mesh is in the group without one. `regionType` is a code or the
  annotator's own text (where a core has a face and a lower region of the same text, the faces are meant), null for the other methods. Each normal faces out of the model (the way the region's triangles face on average, each
  by its area; turned round where the mesh's triangles are wound inward), whatever `upHint` says, and is not flipped. A group is no source of a specimen frame or
  a symmetry reference.

**`planeReference`** (top level) says which plane the angles in `planes.csv` are taken against: the `id` of a plane that is not a group, `none`, or
`auto`: the first plane fitted to curves of type `core_edge` alone (`curves`), when there is one. The id of a plane that is gone stands
for `auto`. The angles are only exported: the app does not show them, and the project file does not hold them.

## Manual measurement

```json
{
  "id": "5d2f…",
  "label": "M2",
  "type": "geodesic",
  "points": [[10.5, -4.2, 8.9], [22.1, 3.0, 7.6]],
  "path": [[10.5, -4.2, 8.9], [11.9, -3.4, 9.0], "…", [22.1, 3.0, 7.6]],
  "createdAt": "2026-10-17T20:41:12.502Z",
  "modifiedAt": "2026-10-17T20:41:12.502Z"
}
```

* `type`: `distance` (straight line between two points), `geodesic` (along the surface between
  two points) or `angle` (three points; the angle is at the middle one, in degrees).
* `points` are surface points in original coordinates; for `geodesic` they are mesh vertices.
* `path` (geodesic only, else null): the line along the surface, found as the shortest path over
  mesh edges, pulled taut along the surface (relaxPath) and kept on the surface where it crosses
  edges. The value is its length.

## Scar

```json
{
  "id": "6f0c1c2e-6b0e-4d3f-9a7e-3a1f2b9c8d10",
  "label": "S4",
  "vector": {
    "start": [12.734, -3.118, 9.905],
    "end": [2.051, 1.877, 11.402],
    "startNormal": [0.12, -0.05, 0.99],
    "endNormal": [0.02, 0.01, 0.99]
  },
  "attributes": { "completeness": "bulb_truncated", "termination": "na", "certainty": "certain", "note": "" },
  "createdAt": "2026-10-15T20:31:02.114Z",
  "modifiedAt": "2026-10-15T20:31:40.551Z"
}
```

* A scar is an object of its own. Its direction arrow (`vector`) is optional: a scar known only
  by its surface area, whose direction cannot be read, has `"vector": null`.
* `vector.start` is the origin of the removal (point-of-percussion side); `vector.end` is the
  termination.
* `startNormal` / `endNormal` are unit surface normals at the picked points (facing the viewer
  when picked); the app uses them only to lift arrows off the surface for display.
* `id` is permanent; `label` is editable and need not be unique.

### Attributes

Defined in `src/core/fields.ts`.

| key | values |
|---|---|
| `completeness` | `point_complete` 可见打击点+尾端完整 · `bulb_complete` 可见负向打击泡+尾端完整 · `proximal_missing` 打击点缺失+尾端完整 · `point_truncated` 可见打击点+尾端缺失 · `bulb_truncated` 可见负向打击泡+尾端缺失 · `both_missing` 两端缺失 |
| `termination` | `feather` 羽状 · `step` 阶梯状 · `hinge` 铰链状 · `overshot` 过击 · `na` 缺失 (there is no termination) · `null` not filled in, only in older files |
| `certainty` | `certain` · `probable` · `uncertain` |
| `note` | free text |

* The codes are listed in the order the interface shows them (number keys 1–6 for the
  completeness, Shift + 1–5 for the termination). `proximal_missing` was added after the others;
  no code has changed.
* `termination` follows the completeness: with `point_truncated`, `bulb_truncated` or
  `both_missing` it is `na` (and cannot be set otherwise); when the completeness changes back to
  one with a termination, an `na` termination becomes `feather`.
* A new scar, whether drawn, imported or made from a region, starts at `feather`, the commonest
  termination, and the annotator changes the others. So `feather` does not say that somebody looked
  at this scar's termination and judged it to be one. Up to version 1.0.0 a new scar started at
  `null`; files with `null`, or without the key, still read as `null`, whatever their completeness,
  and are saved so, until the annotator fills it in: the scar arrows card counts the arrows whose
  termination is empty and sets them all to `feather` at once (and to `na` where the completeness
  says there is none).
* Readers should keep attribute keys they do not know; adding a field or a code needs no new
  `formatVersion`.

## Curve

```json
{
  "id": "0b8e6d1a-2f3c-4c55-9d1e-7a0c4b9e2f11",
  "label": "C2",
  "anchors": [[10.512, -4.208, 8.931], [11.204, -3.380, 9.112], [11.640, -2.215, 9.204]],
  "points": [
    [10.512, -4.208, 8.931], [10.861, -3.795, 9.020], [11.204, -3.380, 9.112],
    [11.433, -2.801, 9.170], [11.640, -2.215, 9.204]
  ],
  "anchorIndex": [0, 2, 4],
  "closed": false,
  "attributes": { "type": "ridge", "note": "" },
  "createdAt": "2026-10-15T20:41:12.502Z",
  "modifiedAt": "2026-10-15T20:43:05.007Z"
}
```

* `anchors` are the points placed by the annotator (after snapping), in drawing order. They are
  mesh vertices.
* `points` is the traced line through all anchors, in order. Every point lies on the surface.
  Between two anchors the line was found as the cheapest path over mesh edges, where edges on
  pronounced ridges (or valleys, or neither, depending on the snap setting) cost less, and was
  then pulled taut along the surface; points on the snapped feature are held in place.
* `anchorIndex[i]` is the position of `anchors[i]` in `points`.
* `closed`: the last point connects back to the first, which is not repeated.
* `retouchSide` (optional, on a curve a region follows: a closed `face_outline` of a core, a `retouch` or `back_ridge` curve of a flake): `larger`, the region is on the larger of
  the curve's two sides; `off`, it has none. Without it, on the smaller.
* Coordinates are stored to 6 decimals.
* `points` are kept as traced: later versions of the tracing method do not change saved curves
  until an anchor is moved.
* `completion` (optional): the curve was closed by "Complete loop" —
  `{ "method": "outline", "firstAutoAnchor": n, "stepDeg": 2, "anchorStepDeg": 12 }`, and
  `userAnchors` (ascending indices) when some of them were moved since. The anchors from
  `firstAutoAnchor` on were placed automatically: the curve's points were fitted with a plane
  (rejected when the second principal variance is under 1 % of the first); the mesh's vertex
  centroid projected onto it is the centre; the curve had to go at least 90° round it. Seen along
  the plane's normal, the gap was sampled: cut into stretches of about `stepDeg` degrees (centred
  every step from the curve's end), and in each the vertex furthest from the centre taken (one more
  than 10 % nearer the centre than another within three stretches is left out). Each sample was
  snapped onto a ridge within 5 % of its distance from the centre, and they were joined by the curve
  tracing (ridge mode) from the curve's end round to its start. Then the anchors were thinned: the
  sample nearest each multiple of `anchorStepDeg` degrees stays, and the line is traced again between
  those; where it runs more than 2 mean edge lengths of the mesh from the line through all samples,
  the sample furthest from it stays too (and so on). Curves completed before this have no
  `anchorStepDeg`: an anchor for every sample. An automatic anchor the user moves is added to
  `userAnchors`; when all are there, `completion` is removed. Segments with an automatic anchor at either end are drawn dashed. A
  `completion` that does not fit the curve's anchors is dropped when the file is read.

### Curve attributes

| key | values |
|---|---|
| `type` | `scar_boundary` 片疤轮廓 / Scar outline · `core_edge` 石核边缘 / Core edge (offered for cores; bounds the upper layer of regions) · `edge` 边缘 / Edge (flakes; bounds it too) · `cortex` 石皮 / Cortex · `joint` 节理面 / Joint surface · `face_outline` 面的轮廓 / Face outline (cores; closed, any number; a face follows it, and it cuts no lower region, see "The faces of a core") · `platform_outline` 台面轮廓 / Platform outline (flakes; closed, one per flake; bounds it too) · `retouch` 修理 / Retouch · `back_ridge` 核缘棱线 / Back ridge (flakes; open, between a back and the dorsal face; bounds it too); empty: not filled in (new curves). Older codes `ridge` 棱脊 and `other` 其他 are read and written as they are but no longer offered; a code of the other type of specimen is shown but not offered. **A value that is none of these codes is the annotator's own text** (a custom type) |
| `note` | free text |

`edgeAngle` (optional, on the curve, on any type of specimen): whether its edge angles are measured; without it, as its type says (see "Edge angles").

A custom type is stored trimmed; text that is a code or a name (Chinese or English, any case) of one
of the four offered types is stored as that code. In the observer agreement, curves are matched
within one type, a custom text being a type of its own.

## CSV export

One row per scar that has a direction arrow (scars with `"vector": null` are left out;
`termination` is `feather` on a new scar until the annotator changes it, so it does not tell a judgement from the default, and empty only for scars of older files in which it was not filled in; `platform_face` is the scar's platform in the volumetric
configuration, a face code, and `flaking_surface` its flaking surface, e.g. `F1` — empty when the
scar's face is no flaking surface, and both empty before the mesh is measured or for a flake;
`tech_angle_deg`, for a flake with a technological frame: the arrow projected onto the frame's XY plane, +Y
being 0° and counter-clockwise as seen from the dorsal side positive, in (−180°, 180°]; else empty;
`start_region` the region of the upper layer the scar is of, by its `region_id` in `regions.csv`, which has its type: a core's face, on a flake the face the arrow
starts in (see below); empty for none and on a generic specimen;
`source`: where an imported arrow came from, `iges:<file name>` (see "Imports"), empty for one drawn in the app):

```
specimen_id,scar_id,start_x,start_y,start_z,end_x,end_y,end_z,length,completeness,termination,certainty,note,platform_face,flaking_surface,start_region,unit,tech_angle_deg,source
```

**`start_region`** of a core's scar is the face its region lies in, or would lie in once it is filled (see "The faces of a core"). Of a core's other scars, and on a flake, it is the
region the arrow starts in:

**The region an arrow starts in** is that of the piece of the upper layer its start lies in. An arrow whose start lies on a curve that parts the layer, as
on a core's edge, is followed toward its end, at most a tenth of its length and 4 mean edge lengths, to the first piece beyond the curve. When it runs in that piece for
less than a tenth of its length or for less than 3 % of the specimen's size S (2 mean edge lengths for a mesh that is not closed, which has no S), or when no piece is that
near, it is the piece the arrow runs in the longest, the first of them along the arrow where two are as long: an edge curve drawn by hand misses the edge by a little, and
an arrow drawn from the edge itself may then start on the other face. How long an arrow runs in a piece is told by 80 places evenly spaced along it, each in the piece of
surface nearest it; those on a dividing curve are in none.

Flakes (`<specimen>_flakes.csv`, one row per flake, empty where there is no value; see "Flakes"; `frame_source` is
`specimen.frame.source`, or `principal` without a frame):

```
specimen_id,unit,frame_source,tech_length,tech_width,tech_thickness,morph_length,morph_width,morph_thickness,morph_tech_angle_deg,platform_width_chord,platform_width_path,platform_depth_chord,platform_depth_path,platform_area,ipa,retouch_axis,retouch_fit_pct,retouch_fit_length,removed_volume,erp,erp_filled_share,giur,giur_stations,invasiveness,invasiveness_continuous,retouch_perimeter,retouch_perimeter_dorsal,retouch_perimeter_ventral,edge_curvature,edge_curvature_chord,edge_curvature_depth,psia,bsa,bsa_level_mm,bsa_ends_moved,vi_0_5mm,vi_1_0mm,vi_1_5mm,pop_mesh_edge
```

The sixteen from `retouch_axis` to `edge_curvature_depth` are the retouch indices, see "Retouch indices": `retouch_axis` `technological` or `longest`, empty without a frame; `retouch_fit_pct` the fitted length w in % of the specimen's size S, `retouch_fit_length` the same in mm (empty without S); lengths in the unit, `removed_volume` in unit³; shares as decimals from 0 to 1.

The last eight are the proximal end, see "Flakes": `psia`, `bsa` in degrees; `bsa_level_mm` the level the BSA was taken at (mm); `bsa_ends_moved` `true` when its ends were set by hand, else `false`; `vi_0_5mm`, `vi_1_0mm`, `vi_1_5mm` in mm; `pop_mesh_edge` in the unit.

A flake's exterior platform angle and bulb angle (`<specimen>_flake_angles.csv`, one row per angle, distance and method; `angle` `epa` or `bulb`; `method` `three_points` or `two_lines`; `distance_pct` k in % of the specimen's size S, `distance` the same in the coordinate unit; `angle_deg` empty where there is none, `distance` too without S; see "Flakes"). The distances are those of `sampling.edge` for `epa` and of `sampling.bulb` for `bulb`, with those of a sweep that is on (see "Settings of the measurements"): smallest first, one that is both a value and the sweep's once:

```
specimen_id,angle,method,distance_pct,distance,angle_deg
```

Retouched stations (`<specimen>_retouch_stations.csv`, one row per retouched station; `station` counts from 0; `segment` the segment of A, 1 to 8, on the plan, whichever face; `x`, `y` A on the plan; `removed_area` in unit²; `filled` `true` when that area comes from the stations on either side, and then `original_angle_deg` and `recession` are empty; where there is no area, because no station of the curve has one of its own or the mesh is not closed, all four are empty; `retouch_height`, `thickness`, `giur` empty where the station takes no part in GIUR; `working_edge` the label of the working edge it belongs to, empty when in none or on a curve without any):

```
specimen_id,curve_id,station,position,segment,x,y,depth_dorsal,depth_ventral,removed_area,filled,original_angle_deg,recession,retouch_height,thickness,giur,working_edge
```

Retouch regions along the curves (`<specimen>_retouch_regions.csv`, one row per region and curve; `retouch_region` by label; `face` `dorsal` or `ventral`; `chord` and `depth` empty where it goes all round a closed curve; `working_edge` that of the region's middle station):

```
specimen_id,curve_id,retouch_region,retouch_layer,face,start_position,end_position,length,chord,depth,working_edge
```

Invasiveness (`<specimen>_invasiveness.csv`, sixteen rows per flake; `segment` 1 to 16, the ventral face's 9 to 16; `penetration` p_max; `score` 0, 0.5 or 1):

```
specimen_id,face,segment,penetration,score
```

Volumetric configuration (`<specimen>_configuration.csv`, one row; codes as in the project file,
empty where a trait has no value; `model` is `box` or `bicone`, written for both — the bicone
leaves the two relations and the polarity empty; with the bicone `platform_face` in the arrow CSV
is empty and `flaking_surface` is the scar's cone's surface):

```
specimen_id,model,frame,facial_character,flaking_surface_relation,platform_relation,polarity
```

Flaking surfaces (`<specimen>_flaking_surfaces.csv`, one row per surface; `faces` and `platforms`
are face codes joined by `;`; `also_platform` is `true` when one of its faces is a platform of
another surface's scars; for the bicone, one row per flaking cone, upper first, `faces` `upper` or
`lower` and `platforms`, `also_platform`, `surface_type`, `exploitation_axis` empty):

```
specimen_id,surface_id,faces,platforms,also_platform,n_scars,surface_type,exploitation_axis
```

Curves (`<specimen>_curves.csv`, one row per curve point, in order along each curve; `type` and `note` are the curve's attributes, `closed` `true` or `false`; the summary export merges them):

```
specimen_id,curve_id,point_index,x,y,z,arc_length,anchor,waviness,roughness,sharp,closed,length,type,note,unit
```

`arc_length` is the distance along the curve from its first point, `anchor` is `true` for
points placed by the annotator, and `length` is the whole curve (for a closed curve including
the segment back to the first point). `waviness` and `roughness`: how far P₈ lies from P₄ there, and P₁₀₀ from P₈ (see "Edge sinuosity"), in the unit, interpolated between the 1000 places along the
length in the plane; `sharp`: whether the nearest place is, `true` or `false`. Open curves have them from the ring they make together. All three are empty for a curve of no edge that is measured, and where open curves make no ring. `edge_sinuosity.csv` has the means over
the sharp part; an example of others is given there.

Specimen frame (`<specimen>_frames.csv`, one row; the folder's summary, `frames.csv`, has one per project file, also without a frame):

```
specimen_id,source,x_axis_x,x_axis_y,x_axis_z,y_axis_x,y_axis_y,y_axis_z,z_axis_x,z_axis_y,z_axis_z,origin_x,origin_y,origin_z,length,width,thickness,unit,checked
```

`source` is `specimen.frame.source` (see "Specimen": `normals` for "Automatic", `vertices` for "Whole-model plane", `model` for "Model file axes"). The axes are unit vectors and the origin a point, all in the model file's coordinates, to nine
decimals. The rows of R are the X, Y and Z axes, and a point p of the model file has the specimen coordinates **R · (p − origin)**
(+Z toward the viewer, +Y up, +X to the right); back again, p = Rᵀ · q + origin. This is `specimen.frame.matrix`, whose last column is
−R · origin. `length`, `width` and `thickness`: the size of the model along the frame, its ranges along Y, X and Z, in `unit` (for a flake with a specimen frame too). `checked`: `1` when the frame was set by hand
or has been looked at and confirmed, `0` when it still is to be (see "Specimen"). Without a frame everything after `specimen_id` is empty.

**These are not the length, width and thickness of `measurements.csv`**, the morphological ones, which are the same however the specimen lies. Those along the frame are what is
wanted where the specimen has an up and a front, as a handaxe does, and are only as good as its orientation: use the rows with `checked` 1.

**Several tables together, in R.** The examples from here on that use more than one table of specimens read them with this function: run it before any of them.

```r
read_table <- function(file) {
  d <- read.csv(file, colClasses = "character")
  as_text <- c("specimen_id", "annotator", "curve_id", "working_edge", "region_id", "parent_region", "scar_id", "series_id", "note")
  others <- setdiff(names(d), as_text)
  d[others] <- type.convert(d[others], as.is = TRUE)
  d$record <- trimws(paste(d$specimen_id, d$annotator))               # one annotator's record of one specimen
  d
}
```

Names, labels and notes stay text. `read.csv` by itself turns a column of digits into numbers: where all specimens of one table have such names, 012 becomes 12 there and no longer matches its rows in a table that has
an F1 as well. `record` is what the rows of two tables are matched by: in a folder's summary each annotator of a specimen has rows of their own. The files of a single specimen (`<specimen>_curves.csv` and so on) have no
`annotator` and are read in the same way.

Every other file keeps the model file's coordinates. To have the points of the curves in the specimen frame, in R:

```r
frames <- read_table("frames.csv")
curves <- read_table("curves.csv")
to_frame <- function(d, f) {
  R <- rbind(unlist(f[c("x_axis_x", "x_axis_y", "x_axis_z")]),
             unlist(f[c("y_axis_x", "y_axis_y", "y_axis_z")]),
             unlist(f[c("z_axis_x", "z_axis_y", "z_axis_z")]))
  o <- unlist(f[c("origin_x", "origin_y", "origin_z")])
  q <- R %*% (t(as.matrix(d[, c("x", "y", "z")])) - o)
  cbind(d, sx = q[1, ], sy = q[2, ], sz = q[3, ])
}
framed <- frames[!is.na(frames$x_axis_x), ]
out <- do.call(rbind, lapply(seq_len(nrow(framed)), function(i)
  to_frame(curves[curves$record == framed$record[i], ], framed[i, ])))
```

Widths and thicknesses along the length (`<specimen>_profile.csv`, 99 rows; the folder's summary, `profile.csv`, has those of every project file with a frame):

```
specimen_id,frame,position_pct,y,left,right,back,front,unit
```

The model is cut across its length at every 1 % of it (`parameters.profile.STEP_PCT` in the manifest), from 1 to 99: `position_pct` 0 is its lowest place along the frame's Y and 100 its highest, as a section's position
"from the lower end". `frame`: `specimen` (`specimen.frame`, a core's or a generic specimen's), or `technological` for a flake, whose 0 is the proximal end; without that frame there are no rows. `y`: the
height; `left` and `right`: the lowest and highest X of what is cut there, `back` and `front`: the lowest and highest Z, all in the frame's coordinates and in `unit` (`unspecified` where none is stated). So
**the width there is `right − left` and the thickness `front − back`**, over all the pieces where the cut has several (between the lobes of a bilobate piece the gap is in it). The four are empty at a height where nothing is cut. The mesh need not be closed.
The rows are worked out for the export: they are neither shown nor stored in the project file.

*Which way round it lies.* Turned over (the other face in front) a specimen has the same widths and thicknesses, `left` and `right`, `back` and `front` changing places. Upside down, the upper end's are the lower end's: row k is what row 100 − k was. So check
the orientation first. A specimen of a nearly round outline, such as many Levallois cores, has no long axis of its own, and the sizes along one mean little: use the morphological
ones of `measurements.csv`.

The measures a handaxe's outline is described by, one row a specimen, from the checked ones, in R. These are quantities of the kind Roe used (1968, *Proceedings of the Prehistoric Society* 34: 1–82); with the point up, 80 % is a fifth of
the length from the tip:

```r
frames <- read_table("frames.csv")
profile <- read_table("profile.csv")
# the specimens whose orientation has been checked (in a summary, an observer's own rows by `annotator`)
key <- intersect(c("specimen_id", "annotator"), names(frames))
checked <- frames[!is.na(frames$checked) & frames$checked == 1, c(key, "length", "width", "thickness")]
p <- merge(profile[profile$frame == "specimen", ], checked, by = key)
p <- p[order(p$position_pct), ]
p$across <- p$right - p$left
p$through <- p$front - p$back
at <- function(d, pct, what) d[[what]][match(pct, d$position_pct)]
shape <- do.call(rbind, lapply(split(p, p[key], drop = TRUE), function(d) data.frame(
  d[1, c(key, "length", "width", "thickness")],
  width_20 = at(d, 20, "across"), width_50 = at(d, 50, "across"), width_80 = at(d, 80, "across"),
  thickness_80 = at(d, 80, "through"),
  widest_at = d$length[1] * d$position_pct[which.max(d$across)] / 100)))   # from the lower end
shape <- transform(shape,
  width_length = width / length,              # how elongated
  thickness_width = thickness / width,        # how refined
  upper_lower = width_80 / width_20,          # how pointed
  widest_length = widest_at / length)         # where the widest place lies
rownames(shape) <- NULL
```

Automatic measurements (`<specimen>_measurements.csv`, one row):

```
specimen_id,unit,length,width,thickness,surface_area,volume,size_s,closed
```

`size_s`: S, the specimen's size, the cube root of the volume, in the unit (empty with the volume); the distances of the angles and the fitted length of the retouch indices are percentages of it (see "Settings of the measurements"). The volume is empty when the mesh is not closed, and
with the area when a vertex of the file has an invalid coordinate.

Manual measurements (`<specimen>_manual_measurements.csv`, one row each; unused points empty,
angles with unit `deg`):

```
specimen_id,measure_id,type,value,unit,p1_x,p1_y,p1_z,p2_x,p2_y,p2_z,p3_x,p3_y,p3_z
```

Fitted planes (`<specimen>_planes.csv`, one row for each plane, and one for each region of a group; numbers empty for an invalid plane):

```
specimen_id,plane_id,method,region_type,region_id,scar_id,curve_ids,area,rms,center_x,center_y,center_z,normal_x,normal_y,normal_z,m00,m01,…,m33,reference_plane,reference_angle_deg,reference_side
```

| column | |
|---|---|
| `plane_id` | the plane's label; a group's is the same in all its rows |
| `method` | its code, see "Fitted plane" |
| `region_type` | of a group (`each_region`): the type of its regions, a code or the annotator's own text; else empty |
| `region_id` | of a group: the region of the row; of `region`: the labels of all its regions, spaces between |
| `scar_id` | of a group: the scar the region belongs to; else empty |
| `curve_ids` | of `curves`: the labels of its curves, spaces between |
| `area` | the area of the region, or of all the regions of `region`, in the unit²; empty for the other methods. Small remnants of scars can be left out by it |
| `rms` | the root mean square distance of what the plane was fitted to from the plane, in the unit: near 0 for a flat scar, larger for a hollow or twisted one. The points of regions count by the area each stands for, as in the fit. Empty for `scar_directions`, which has no points |
| `center_x` … `normal_z` | the plane's centre and unit normal, in the model file's coordinates; a group's normals face out of the model |
| `m00` … `m33` | the row-major matrix from the model file's coordinates to the plane's own (`derived.planes`) |
| `reference_plane` | the label of the plane the angle is taken against (`planeReference`) |
| `reference_angle_deg` | the angle between the reference plane and this one, in degrees. Of a group's planes: the reference's normal is first taken on the side of it that this plane's centre lies on, then its angle with this plane's normal, 0–180°. For the scars of a discoid core and the plane of its edge that is how far each scar is inclined to the plane of intersection; over 90° it overhangs. The normal of a single plane says nothing of in and out: the acute angle, 0–90° |
| `reference_side` | the side of the reference plane this plane's centre lies on: `positive`, where the reference's normal points, or `negative`; empty when it is nearer than 1e-9 of the model's size (the diagonal of its box), and the angle is then the acute one |

The last three are empty without a reference, with one that is not valid, and in the reference's own row.

The median inclination of the scars on either side of the edge, leaving out remnants under 20 mm² (of models in mm), in R:

```r
planes <- read.csv("planes.csv")
scars <- subset(planes, method == "each_region" & region_type == "scar" & area >= 20 & reference_side != "")
aggregate(reference_angle_deg ~ specimen_id + reference_side, data = scars, FUN = median)
```

Surface regions (`<specimen>_regions.csv`, one row each; `type` a code or the annotator's own text; `series_id`, `series_order`, `order_in_series`: of a scar in a sequence what `series.csv` says of it, else
empty; `parent_region`: the upper region a lower one lies in, by its `region_id`, of several the one with the most of it, else empty):

```
specimen_id,region_id,type,scar_id,series_id,series_order,order_in_series,area,unit,centroid_x,centroid_y,centroid_z,parent_region,retouch_layer,note
```

`centroid_x`, `centroid_y`, `centroid_z`: the centroid of the region's triangles, each weighted by its area, in the model file's coordinates; empty for a region off the mesh. **It need not lie on the
surface**: that of a region bent round an edge lies inside the model. `retouch_layer`: of a retouch region, else empty. `note`: the region's.

Where the cortex lies on the specimen, in R: how far up its length, and on which side. The specimen's length is taken from its edge (a closed `core_edge` curve, as a handaxe has), in its specimen frame:

```r
frames <- read_table("frames.csv")
curves <- read_table("curves.csv")
regions <- read_table("regions.csv")
edges <- subset(curves, type == "core_edge")
# places in the model file's coordinates as x (to the right), y (up) and z (toward the viewer) of the specimen frame
in_frame <- function(id, places) {
  f <- frames[frames$record == id, ]
  R <- rbind(unlist(f[c("x_axis_x", "x_axis_y", "x_axis_z")]),
             unlist(f[c("y_axis_x", "y_axis_y", "y_axis_z")]),
             unlist(f[c("z_axis_x", "z_axis_y", "z_axis_z")]))
  t(R %*% (t(as.matrix(places)) - unlist(f[c("origin_x", "origin_y", "origin_z")])))
}
# (of the specimens that have a frame and such an edge)
cortex <- subset(regions, type == "cortex" & !is.na(centroid_x) & record %in% frames$record[!is.na(frames$origin_x)] & record %in% edges$record)
where <- do.call(rbind, lapply(split(cortex, cortex$record), function(d) {
  id <- d$record[1]
  edge <- in_frame(id, edges[edges$record == id, c("x", "y", "z")])
  at <- in_frame(id, d[c("centroid_x", "centroid_y", "centroid_z")])
  data.frame(d[c("record", "region_id", "area")],
             up_pct = 100 * (at[, 2] - min(edge[, 2])) / diff(range(edge[, 2])),   # 0 at the lower end, 100 at the upper one
             side = ifelse(at[, 1] < mean(range(edge[, 1])), "left", "right"),     # as seen from the front
             face = ifelse(at[, 3] > mean(edge[, 3]), "front", "back"))
}))
```

A core's faces (`<specimen>_core_faces.csv`, one row per face; written only when there is one; areas in `unit`²; see "The faces of a core"):

```
specimen_id,region_id,type,area,unit,n_scars,area_scar,area_cortex,area_joint,area_damage,area_other,area_unfilled,note
```

`region_id`, `type`, `area` and `note` are those of `regions.csv`. `n_scars`: how many scars are of the face, with those that have an arrow and no region. `area_scar` to `area_unfilled`: how much of the face lies
in regions of each type, `area_other` in retouch and the annotator's own types, `area_unfilled` in no region yet; together they are `area`. A piece of cortex may lie in two faces: `regions.csv` has it in one row,
with its whole area and the face that has the most of it, and here each face has its own part. A face that lies nowhere on the mesh has no numbers. "Shares of area" has examples in R.

Retouch layers (`<specimen>_retouch_angles.csv`, long format: one row per station, layer and method; see "Retouch layers"; `retouch_region`: where the layer begins; `distance`: from the edge to the layer's outer end, along the section; `method` `three_points`, `two_lines` or `layer_face`; `working_edge` that of the station):

```
specimen_id,curve_id,station,position,retouch_region,retouch_layer,distance,method,angle_deg,working_edge
```

Geometric morphometrics (see "Geometric morphometrics"), in the export's subfolder `gm/`: one item of the dialog writes the coordinates and the definitions that go with them, for geomorph:

```
specimen_id,index,name,kind,set_id,x,y,z,row,col     <specimen>_gm_landmarks.csv (kind: fixed, curve or surface; set_id: the curve, the part of a grid or the patch; row, col: of a point of a grid, one of them for a point of an outline, else empty)
before,slide,after      <specimen>_gm_curves.csv (by point number from 1; the ends of a curve do not slide)
index                   <specimen>_gm_surfaces.csv
left,right              <specimen>_gm_land_pairs.csv (by a grid only: its points in left–right pairs)
```

A second item, "Other formats", off at first, adds `<specimen>_gm_landmarks.tps` and `<specimen>_gm_landmarks.fcsv`, as the landmarks'. A file that has none of its kind to list is not written. When a single file is downloaded by itself it is in no folder, and has the same name.

`gm_land_pairs.csv` pairs each point of a flake's grid configuration with its mirror image across the technological frame's X = 0, by the
same point numbers, the left point (technological X < 0 on a symmetric flake) first: the platform's two ends; along the edge (from its left
end by the distal end to its right end) the i-th point and the i-th from the end; the platform outline's stretch from the left end to the
point of percussion against the stretch from it to the right end, reversed; the outline's outer rim against itself, reversed; in each row
of the ventral, dorsal and platform grids the j-th column and the j-th from the other side. Points on the middle (the point of percussion,
a middle point of the edge or rim, a middle column) are not listed, nor are the landmarks and curves of the lists. By the grid in the specimen frame: in each row of the front and of the
back the j-th column and the j-th from the other side, the two ends of each row, and the top and the bottom column by column. Not written by a template. For Procrustes analysis of object symmetry (Klingenberg, C. P., Barluenga, M., & Meyer, A. (2002). Shape analysis of symmetric structures: quantifying variation among individuals and asymmetry. *Evolution*, 56(10), 1909–1920), e.g. in R:

```r
library(geomorph)
lm  <- read_table("gm/gm_landmarks.csv")       # summary export: every specimen, the same points
pairs <- as.matrix(read.csv("gm/gm_land_pairs.csv"))                 # (of point numbers alone, as the next two: no specimens to match)
p <- max(lm$index); ids <- unique(lm$specimen_id)
A <- array(NA, c(p, 3, length(ids)), dimnames = list(NULL, c("x", "y", "z"), ids))
for (s in ids) { d <- lm[lm$specimen_id == s, ]; A[d$index, , s] <- as.matrix(d[, c("x", "y", "z")]) }
curves <- as.matrix(read.csv("gm/gm_curves.csv")); surfaces <- read.csv("gm/gm_surfaces.csv")$index   # (the grid in a specimen frame has neither)
gpa <- gpagen(A, curves = curves, surfaces = surfaces)
sym <- bilat.symmetry(A = gpa$coords, ind = dimnames(gpa$coords)[[3]], object.sym = TRUE, land.pairs = pairs)
summary(sym)   # the symmetric component and the fluctuating asymmetry
```

By a template the table has two more columns before the last two, what is missing is `NA` in all three coordinate files, and there is what Morpho's `slider3d` takes:

```
specimen_id,index,name,kind,set_id,x,y,z,set_index,flagged,row,col     <specimen>_gm_landmarks.csv (name: the landmark, curve type or region type; index: the point's number in the specimen; set_index: within its curve or patch; flagged: 0 or 1)
index                   <specimen>_gm_smvector.csv (SMvector: all the points that slide, along a curve or on a surface)
outline,index           <specimen>_gm_outlines.csv (outlines: each curve's points in order, ends included)
index                   <specimen>_gm_surp.csv (surp: those of them that slide on a surface; the same as gm_surfaces.csv)
specimen_id,model       <specimen>_gm_models.csv (the path of each specimen's model, within the folder, for sur.path)
```

Morpho holds a point fixed that is not in `SMvector`, whatever `surp` says of it. Files exported earlier, by 1.0.0 too, have no points on surfaces in `gm_smvector.csv`: slid with it, those stayed where they were. In R
`unique(c(smvector$index, surp$index))` is the `SMvector` for old files and new (`smvector` and `surp`: the two files, read by `read.csv`; where only one of them was written, that one alone).

A flake's files by the grid are, but for the last two columns, what they always were (a specimen without items in the lists). The summary of a folder has one `gm/gm_landmarks.csv` of its specimens (all by the same way of making the points, and with as many), and one definition of each; with "Other formats" one `gm/gm_landmarks.tps` of them all, and a `gm/<specimen>_gm_landmarks.fcsv` for each, since Slicer's markups hold one specimen's points. Without the item no points are made for the summary.

Working edges (`<specimen>_working_edges.csv`, one row per working edge of each curve measured, and one per such curve without any, `working_edge` empty; see "Working edges"; lengths in the coordinate unit, the volume in unit³, ratios as 0 to 1; a flake's curves of other types have no row; a core or a generic specimen has a row per curve measured, its columns from `retouched_length` to `edge_curvature_depth` empty):

```
specimen_id,working_edge,name,curve_id,start_position,end_position,length,retouched_length,retouch_perimeter,retouch_perimeter_dorsal,retouch_perimeter_ventral,removed_volume,erp,erp_filled_share,giur,giur_stations,edge_curvature,edge_curvature_chord,edge_curvature_depth,note
```

`note`: the working edge's (empty for an implied edge).

Edge angles (`<specimen>_edge_angles.csv`, long format: one row per station, distance and method of each curve measured; `station` counts from 0, `position` along the reference curve; `x`, `y`, `z` the station's place on the edge (A) in the model file's coordinates, empty when it has none; `region_left`, `region_right` the regions beside it, see below; `distance_pct` k in % of the specimen's size S, `distance` d = k × S in the coordinate unit (empty without S); `method` `three_points`, `two_lines` or `surface_average`; `angle_deg` empty where there is none; `working_edge` that of the station; see "Edge angles"). The distances are those of `sampling.edge`, with those of its sweep while it is on (see "Settings of the measurements"): smallest first within a station, one that is both a value and the sweep's once. The sweep's angles are worked out for the export; the manifest's `parameters.sampling.settings` says which distances are its own:

```
specimen_id,curve_id,curve_type,station,position,x,y,z,region_left,region_right,distance_pct,distance,method,angle_deg,working_edge
```

**The regions beside a station** (`region_left`, `region_right`, by their `region_id` in `regions.csv`, which has their type): on the left and on the right as one goes along the curve the way `point_index` counts
in `curves.csv`, seen from outside the model. Each is the region in which the station's section lies at 2 mean edge lengths of the mesh or 1 % of S from the edge, whichever is more (`STATION_SIDE_EDGES`,
`STATION_SIDE_SIZE_PCT`; without S the first of them): nearer, the border of a region, which follows the mesh's edges, may lie on the other side of the edge drawn. A region of the lower layer (scar, cortex, joint,
damage, retouch, the annotator's own) comes before the one of the upper layer (platform, flaking surface, a flake's faces) it lies in; empty where there is neither, or where the section ends before that.
They are worked out for the exports, with the project's other results, and not shown.

In R, the mean angle of each curve and working edge (or of any other stations wanted), by method and distance, and how it goes with the distance, along a sweep (in a folder's summary; for one specimen's export, its own file):

```r
angles <- read.csv("edge_angles.csv", colClasses = c(working_edge = "character"))
# the mean of the stations of each curve and working edge (rows without an angle are left out)
means <- aggregate(angle_deg ~ specimen_id + curve_id + working_edge + method + distance_pct, data = angles, FUN = mean)

# how the edge angle goes with the distance from the edge: the mean over all the stations of a specimen
by_distance <- aggregate(angle_deg ~ specimen_id + method + distance_pct, data = angles, FUN = mean)
one <- subset(by_distance, method == "three_points")
plot(one$distance_pct, one$angle_deg, xlab = "Distance from the edge (% of specimen size)", ylab = "Mean edge angle (°)")
# (in a summary with several annotators, add annotator beside specimen_id)
```

The mean edge angle where the edge is retouched on both faces, the stations with a `retouch` region on either side:

```r
angles <- read_table("edge_angles.csv")
regions <- read_table("regions.csv")
# the type of each station's region (NA: none)
type_of <- function(region) regions$type[match(paste(angles$record, region), paste(regions$record, regions$region_id))]
retouched <- type_of(angles$region_left) %in% "retouch" & type_of(angles$region_right) %in% "retouch"
aggregate(angle_deg ~ record + method + distance_pct, data = angles[retouched, ], FUN = mean)
```

Edge sinuosity (`<specimen>_edge_sinuosity.csv`, one row for each edge measured, also one without values: a closed curve, or the open curves of one type together; see "Edge sinuosity"):

```
specimen_id,curve_id,curve_type,closed,length,extent,waviness_pct,roughness_pct,sharp_pct,unit
```

`curve_id`: a closed curve's label, or those of the open curves the edge is made of, joined by `+` (`C1+C2`); `closed`: `true` or `false`. `length`: the curve's, as in `curves.csv`, of several curves their sum. `extent`: L, the ring's greatest length across, in its plane. `waviness_pct` and `roughness_pct` in % of L; `sharp_pct`: what was drawn and is sharp, in % of the way all round. Open curves that make no ring have their `length` alone;
an edge without a sharp part has `extent` and a `sharp_pct` of 0, and no waviness or roughness.

Each specimen's waviness and roughness, and the same over other parts of the edge, in R. The points of a curve are not evenly apart, so each counts by the stretch of the curve it stands for:

```r
edges <- read_table("edge_sinuosity.csv")
edges[c("record", "curve_id", "waviness_pct", "roughness_pct", "sharp_pct")]   # over the sharp part of what was drawn

curves <- read_table("curves.csv")
# the edge each curve is of, and that edge's greatest length across: "C1+C2" is the edge of C1 and of C2
pieces <- strsplit(edges$curve_id, "+", fixed = TRUE)
row <- rep(seq_along(pieces), lengths(pieces))
row <- row[match(paste(curves$record, curves$curve_id), paste(edges$record[row], unlist(pieces)))]
curves$edge <- edges$curve_id[row]
curves$extent <- edges$extent[row]
curves$sharp <- as.logical(curves$sharp)
# how much of its curve a point stands for: half the way to the point before and half the way to the next, on round a closed curve
curves$stands_for <- NA
for (d in split(seq_len(nrow(curves)), paste(curves$record, curves$curve_id))) {
  at <- curves$arc_length[d]
  n <- length(d)
  round <- as.logical(curves$closed[d[1]])
  before <- if (round) at[n] - curves$length[d[1]] else at[1]
  after <- if (round) curves$length[d[1]] else at[n]
  curves$stands_for[d] <- (c(at[-1], after) - c(before, at[-n])) / 2
}
measured <- curves[!is.na(curves$waviness), ]
# the means over some points of an edge, in % of its greatest length across
over <- function(d, use) {
  data.frame(d[1, c("record", "edge")],
             waviness_pct = 100 * weighted.mean(d$waviness[use], d$stands_for[use]) / d$extent[1],
             roughness_pct = 100 * weighted.mean(d$roughness[use], d$stands_for[use]) / d$extent[1])
}
by_edge <- split(measured, paste(measured$record, measured$edge))
# all that was drawn, a blunt part with it
all_drawn <- do.call(rbind, lapply(by_edge, function(d) over(d, rep(TRUE, nrow(d)))))
# one stretch alone: here the second quarter of each curve, from its first point on
stretch <- do.call(rbind, lapply(by_edge, function(d) over(d, d$arc_length >= 0.25 * d$length & d$arc_length <= 0.5 * d$length)))
# the sharp part again: as in edge_sinuosity.csv, but for the points not being its 1000 places (the waviness within about 1 %, the roughness within about 5 %)
sharp_part <- do.call(rbind, lapply(by_edge, function(d) over(d, d$sharp)))
```

Relations (`<specimen>_relations.csv`, one row each; scars by label; `relation` is `a_cuts_b`
— scar_a is later than scar_b — or `indeterminate`):

```
specimen_id,scar_a,scar_b,relation
```

Sequences (`<specimen>_series.csv`, one row per scar in a sequence; `series_order` counts the
sequences from the earliest, 1; `order_in_series` counts the scars from the earliest, and is
empty when the sequence is not ordered):

```
specimen_id,series_id,series_order,scar_id,order_in_series
```

Landmarks — all three files list the named landmarks in the order of the list, numbered from 1:

* `<specimen>_landmarks.tps`: `LM3=<n>`, one `x y z` line per point, `ID=<specimen>`.
* `<specimen>_landmarks.fcsv`: 3D Slicer markups (`# Markups fiducial file version = 4.11`,
  `# CoordinateSystem = LPS`), label = name; coordinates as in the mesh
  file (Slicer reads model files as LPS by default).
* `<specimen>_landmarks.csv`: `specimen_id,index,name,x,y,z,note`. (The points for geometric morphometrics have
  a table of their own, `gm_landmarks.csv`.)

Observer agreement (compare mode; not part of the project file):

* `<specimen>_agreement.csv`: `specimen_id,item_type,item_key,annotator_a,annotator_b,metric,value`
  — one row per value, for every pair of observers; with three or more, Fleiss' κ rows have
  `annotator_a = all` and an empty `annotator_b`. `item_type` / `metric`: `arrow` (per matched
  pair `item_key = <label a>|<label b>`: `angle_deg`, `start_distance`, `end_distance`; `all`:
  `matched`, `unmatched_a`, `unmatched_b`), `scar_attribute` (field key, e.g. `completeness`,
  `termination`: `agreement`, `cohen_kappa` / `fleiss_kappa`, `n_items`; scars an observer left
  unfilled are left out, a termination only in older files; as new scars start at `feather`, two
  observers who both left it there agree), `relation` (`all`: same), `curve` (pairs:
  `mean_distance`, `hausdorff`; `all`: counts), `technological_axis` (flakes where both drew one, `item_key = axis`:
  `pop_distance`, between the two points of percussion, in the coordinate unit, and `angle_deg`, between the two axes' directions
  start → end, 0–180°; the ends are not compared, they only set the direction; no `all` row), `region` (type: `iou` by area;
  scar region pairs likewise), `region_type` (`all`: `agreement`, kappa, `area` typed by both), `landmark` (by the name
  `landmarks.csv` gives it: `distance`), `measurement` (manual measurements, by label:
  `difference` = b − a). Empty values are undefined (e.g. κ when only one category occurs).

Only what the observers annotated is compared: arrows, scar attributes, relations, curves, regions, landmarks, the
technological axis and manual measurements. What is computed from them is not (fitted planes, which come from arrows, curves and
regions compared already; the automatic measurements and a flake's measures; region areas); for those, the
summary export has each project file's rows, told apart by `annotator`, to compare in R. Before 34d the table also had `plane` rows
(`normal_angle_deg`, `center_distance`) and `measurement` rows of `length`, `width`, `thickness`, `area_<type>`, `cortex_ratio` and a
flake's measures.
* `<specimen>_agreement_summary.csv`: `specimen_id,item_type,metric,annotator_a,annotator_b,n,mean,sd,min,max`
  — the long table grouped by item type, metric and pair.

Matching: arrows by the mean distance of their two ends, curves (same type) by their mean
distance (both resampled to `AGREEMENT_CURVE_MATCH_SAMPLES`, 32 points, for the pairing, and to
`AGREEMENT_CURVE_SAMPLES`, 128, for the distances written), both with the Hungarian method and a distance limit (default a tenth of
the model's diagonal); scars known only by their regions through the scar regions' largest overlaps; fixed landmarks by the name they
are exported with — a flake's two platform ends as `platform_left` and `platform_right`, each observer's by its own technological
frame, so that two ends of the same name listed the other way round still pair by side (without a frame, by name); manual measurements by label and type. The technological axis needs no pairing (one per flake). Kappas: Cohen for two observers, Fleiss for all of them on
the scars of the first that every other has matched (relations: pairs of those scars that
someone related; regions: triangles typed by all, weighted by area).

Folders. When a folder is open, the app keeps its own files in `LithicAnalyst/` at the top of it:

```
<folder>/
  …models (in subfolders too; folders starting with "." are left out)
  LithicAnalyst/
    sampling.json                                 the settings of its measurements, as `sampling` of a project file
    default-frame.json                            the specimen frame given to cores and generic specimens opened without one
    gm-config.json                                which points its specimens have for geometric morphometrics, and the template's
    projects/<model path>.lithicanalyst.json     e.g. projects/site1/EXP03.ply.lithicanalyst.json
    backups/<model path>.<YYYY-MM-DD_HHMMSS>.json project files that others took the place of, never overwritten
    exports/<YYYY-MM-DD_HHMMSS>/                  one new folder per export, never overwritten
      manifest.json, failures.csv (only when something failed)
      measurements.csv, frames.csv, profile.csv, scar_vectors.csv …   (whole folder)
      <specimen>_<kind>.csv …                     (one specimen)
      gm/                                         the points for geometric morphometrics, of a folder or of one specimen
    figures/<YYYY-MM-DD_HHMMSS>/<model's subfolder>/<specimen>_figure.png|svg, manifest.json
```

* A model's project file name keeps the model's extension, so `EXP03.ply` and `EXP03.stl` have
  one each. Projects are always written to `LithicAnalyst/projects/`. Earlier versions kept them
  next to the model as `<name without extension>.lithicanalyst.json`; such a file is still read
  when there is none in the new place, if its `mesh.sha256` is the model's, and is never changed
  or deleted (it can be removed by hand once the new one exists). Any other project file of the
  folder belongs to a model by `mesh.sha256` (other observers). When the folder holds the same model
  more than once (files with the same bytes), a summary export gives each project file to one of them: the
  one it is kept for by its path, else one named as its `mesh.fileName`, else the first in path order.
* **`backups/`** has the annotations that others took the place of: a project file that could not be read (broken, or written by a newer version); one
  made on another model (the model was exported anew); of two versions, this window's and that of another window or computer, the one the user let go of; what an opened project took the place of; and the
  file of a model that was renamed or moved, whose annotations go on under the new path. Each is copied before the new file is written, and the app deletes none (`-2`, `-3` … go after the time where there is one of the
  same second). Nothing reads them: they are in no summary and no comparison. To take one back up, open it with File ▸ Open project.
  Two versions differ when their annotations do. Results, times, ids, the app's version and a project's copy of the folder's settings (`sampling`, `gm`) are no difference.
* A subfolder that was opened by itself before has a `LithicAnalyst/projects/` of its own. Opened from above, its project files can be copied to where this
  folder keeps them; they are not read otherwise, and are not changed.
* `default-frame.json`: `{ "source": "normals" }`, `"vertices"`, `"model"` or `"none"` (as without the file). It is given when a core or a generic
  specimen is opened that has no frame and was never given one, and noted in its project (`specimen.defaultFrameApplied`). Flakes,
  specimens with a frame and models never opened are left as they are.
* Specimen IDs of models without a project: the file name without its extension; where two
  models share it (different subfolders or extensions), the path without the extension
  (`site1/EXP03`), and with the extension when that is still the same (`EXP03.ply`). The manifest
  lists these names (`duplicateNames`).
* A read-only folder (a directory upload) gets the same layout in one ZIP to unpack into it: the
  exports, and "Download all project files" (`LithicAnalyst/projects/…`, with the files that unpacking it writes over in `LithicAnalyst/backups/`).
* Where specimens whose figures go into the same subfolder have the same ID, the model's file name goes after it: `SDG-1_a.ply_figure.svg`, `SDG-1_b.ply_figure.svg`.
* `manifest.json`: `app` (`name`, `version`, as in a project file, `author`: the authors, joined with commas, `license`, `repository`, `citation`: how to cite
  this version, APA style), `createdAt`, `scope` (`specimen` or `folder`), `folder`, `kind`
  (`tables` or `figures`), `options` (figures: `format` and `figure`, the figure settings: `views`, `lightElevation`, `overlays` — `arrows`, `curves`, `planes`, `regions`, `landmarks`, `scaleBar`, `sections` (where the sections cut the model, marked on the views), `legend` (what the colours drawn stand for; `false` by default) —, `scale`, `dpi` and `background`: `white` or `transparent`), `parameters` (`flake`, `symmetry`, `edgeAngle`, `stationRegion`, `edgeSinuosity`, `measuredLine`, `retouchIndex`, `workingEdge`, `sampling`, `normalFrame`, `profile`: the named parameters of the flake measurements, the symmetry references, the edge angles, the regions beside their stations, the waviness and roughness, the line measured, the retouch indices, the working edges, the settings of the measurements, with the `settings` themselves (see "Settings of the measurements"), the frame by the surface normals and what the front goes by, and the heights of `profile.csv` (`STEP_PCT`); `defaultFrame`: the folder's default frame, `none`, `normals`, `vertices` or `model`; `gm`: the configuration; `gmTemplate`, `tps`: the laying's and the spline's; from 34d `flake` has `MIN_AXIS_EDGES`, `MIN_STRIP_TRIANGLES` and `BSA_REF_TRIM`, `edgeAngle` `LINE_REACH_EDGES` and `SLAB_MIN_EDGES`, `retouchIndex` `SLIVER_EDGES`), an export of the compare mode `options.agreement` (`distanceLimit`: the distance limit of the pairing, coordinate units, as it was set; `curveSamples` 128 and `curveMatchSamples` 32: how the curves were resampled), `gm` (how the points for geometric morphometrics were made: `method`, `grid` or `template`, null when none are asked for; `configVersion`; `grids`: by a grid the `rows` and `cols` of each face, by the `set_id` of its points, `ventral`, `dorsal` and `platform` or `front` and `back`; `template`: the template's model, and its `seed`; `framesToCheck`: by the grid in the specimen frame, how many of the specimens have a frame nobody has confirmed, else null), and of a summary `gmSkipped` (`file`, `id`, `missing`: specimens left out of the coordinates), `gmIncomplete` (the same: those in them with `NA` where they lack) and `gmUncertain` (`file`, `id`, `curves`: those with closed curves whose way round is to be looked at, by type), `specimens` (`id`, `file` = model path, `sha256`, `project`
  = the project file used, `annotator`, `size_s` = its S in the coordinate unit, null without one, `surface_slab_mm` = the surface average's slab on its mesh, null without edge angles; a summary export lists each project file of a model, as its rows), `duplicateNames`, `framesToCheck` (`file`, `id`, `annotator`: the specimens, a summary export's project files, whose frame nobody has confirmed yet; left out when there are none), `failures` (`file`, `reason`) and
  `files` (the files of the export). `failures.csv`: `file,reason`.

Summary export (the whole folder): one file per kind with the columns of the per-specimen files and, after `specimen_id`, `annotator`
(the project file's `specimen.annotator`, empty when not filled in; a table without `specimen_id`, such as `icc.csv` or `failures.csv`,
has none, and the per-specimen files have none: their manifest names the annotator). One set of rows per project file of a model (from
34d; before, only the model's own project file's): the model's own project file first, else the first found, then the model's other
project files (other observers) by `annotator`; each with the results it stored, by the same rules; a model without a project file gets
a fresh project's rows. `file` is the model's path. With one project file per model the tables are as before but for the `annotator`
column. **The points of geometric morphometrics** (the files in `gm/`, and
`landmarks.tps`) stay one set per model, its first project file's: an analysis takes one configuration per specimen, and how observers'
landmarks differ is the agreement's (`landmarks.csv`, a table, has each project file's rows). And — with several observers per model,
told apart by `specimen.annotator` (else by the project file) —
`icc.csv`: `measure,n_specimens,n_raters,icc` (ICC(2,1), two-way random, absolute agreement,
single rater; over the models every observer measured; measures: the manual measurements, by label; written only when there is a
row). From 34d only what was annotated by hand: before, it also had length, width, thickness, `cortex_ratio` and a
flake's measures, which are computed from the annotations (and length, width and thickness the same for every observer); their
agreement can be had from each project file's rows. A model that cannot be read or measured is left out
and listed in `failures`; so is one whose own project file cannot be read, or was made on another model (it was exported anew since), but for the rows of other observers' files. Figures of a whole folder leave such a model out as well. The stored results of a model's project files are used instead of
reading the model when every one of them was written by the same version of the app, to the commit, and holds
`derived.measurements` (and `derived.vertices` when it has planes); the tables are the same
either way. A project file marked `unfinished` (see "Derived results") is never used so: everything a table takes from the model is measured
anew by its annotations: the measurements, the regions and their areas, the fitted planes, symmetry, the configuration, a flake's
measures and angles, the edge angles, the retouch layers and indices, the working edges and the points of geometric morphometrics.
What cannot be measured is left empty and listed in `failures`. **The sizes along the frames** (`length`, `width`, `thickness` of `frames.csv`, and `profile.csv`) are always measured on the model, whatever the project files stored, for every model a project file has a frame for. So is what a file written before these did not store: with a plane of `region` and no `rms`, or arrows and
regions of the upper layer and no `startRegions`, or a core's face and no `coreFaces`, or a face with a seed marked as a conflict on a core with outlined faces (rule 6 of "The faces of a core" was once otherwise), or a region without its `centroid`, the regions are found again on the model with what goes by them; with an edge whose angles are measured and no `edgeSinuosity` by the present
`parameters`, that is measured, and so are the symmetry references on open curves of a file that has not the present ones for them. **What goes by the settings of the measurements** is always by the folder's as they are now (a folder without its file: each project's own): the angles, the BSA, the VI and
IPA, the reduction with its stations, and the columns of `working_edges.csv` that come from it. What a project file stored of them with other settings, or without saying
which, is measured again on the model, as is every sweep, and the reduction of a flake that has retouch regions but no retouched station stored; where that fails the specimen is listed in `failures` and keeps its other values, and those are empty.

The measurement CSV ends with `area_scar,area_cortex,area_joint,area_damage,file` (`file`: the model, its path in a folder); before 34s it also had `cortex_ratio`, which is `area_cortex` over `surface_area`. The upper and lower volumes of before stage 34 (`volume_upper`, `volume_lower`, `volume_ratio`) are those of a symmetry reference now, in `symmetry.csv`. Symmetry is not in `icc.csv`: observers may choose different references.

Symmetry (`<specimen>_symmetry.csv`, one row per symmetry reference; see "Symmetry"; the summary export merges them):

```
specimen_id,symmetry_id,source,source_id,volume_symmetry,area_symmetry,shape_symmetry,volume_a,volume_b,area_a,area_b,deviation_mean,deviation_rms,deviation_p95,unit,note
```

`symmetry_id`: its label; `source`: `plane`, `curve` or `frame`; `source_id`: the plane's label, the curve's, or those of the open curves the edge is made of (`C1+C2`), or `technological_x`, `specimen_x`,
`specimen_y`, `specimen_z`; `volume_symmetry`, `area_symmetry`, `shape_symmetry`: 0–1, no unit (see "Symmetry"); volumes in `unit`³, areas
in `unit`², the deviation in `unit`; empty when not computed or as the reasons say (an open mesh has no volume or shape symmetry and no
volumes; a curve round a hollow, no volume symmetry and no volumes; a plane that does not cut the mesh, none of the three and no sides; open curves that make no ring, nothing). Dropped in stage 34a: `optimized`, `angle_to_source_deg`,
`offset_to_source` (the best plane of symmetry is gone) and `volume_ratio` (A / B: from `volume_a` and `volume_b` when needed).

In the summary export, `flakes.csv` holds the flakes, from the `derived.flake` their project files stored
(the open model: as measured now). `configuration.csv` and `flaking_surfaces.csv` hold the cores that have a
configuration (arrows on a measured model) and end with a `file` column as well. A project's stored
box (`derived.configuration`) stands for its model like the other stored results; the bicone needs
no box and uses the stored volumes of its symmetry reference (`derived.symmetry`; a file of before stage 34: its stored `derived.split` as S1's).

Enumerated fields are written as their codes, which are the same in every interface language.
Numbers use `.` as the decimal separator and up to six decimals (the axes and origins in `frames.csv`: nine). In a unit other than `mm`, and without a stated one, a number below 0.1 has as many decimals as
six significant digits take, 15 at most: a flake's volume of 7.18 cm³ is `0.00000718` in m³, not `0.000007`. Text is quoted per RFC 4180.
The optional UTF-8 byte-order mark helps Excel read non-ASCII notes.

Notes on regions, landmarks and working edges (`note`) came without a new format version: a file without them reads as one with empty notes, and a reader that ignores unknown keys reads the new files. So did the outlines
of a core's faces: the codes `face_outline` and `flaking_platform`, a region's `face` and `derived.coreFaces`.

A region exported as a mesh (the region's details, "PLY"; a download, not part of the project or of a folder's exports): `<specimen>_<region>_<type>.ply`, binary little-endian PLY with `element vertex` (`float x, y, z`, the model file's own coordinates; the vertices the region's triangles use, each once) and `element face` (`list uchar int vertex_indices`), no colours or normals. Its header comments: `LithicAnalyst <version>`, `specimen <id>`, `region <label> <type>`, `unit <unit>` (`unit unspecified` without one), `source <model file> sha256 <checksum>`.

## Ratios of two columns

A ratio of two exported columns is neither shown in the app nor exported. Some that are often asked for, in R, from the tables of a folder's summary (for one specimen its own files, `<specimen>_flakes.csv` and
so on), the blocks one after another. `read_table` and the `record` it gives each row are those of "Several tables together, in R", under "CSV export".

```r
measured <- read_table("measurements.csv")
flakes <- if (file.exists("flakes.csv")) read_table("flakes.csv")     # (a folder of cores alone has none)
```

A flake's proportions by its technological measures, its platform's, and the platform's width over the flake's volume. The platform's width and depth are the straight distances here; along the surface they are
`platform_width_path` and `platform_depth_path`.

```r
flakes$length_to_width <- flakes$tech_length / flakes$tech_width
flakes$width_to_thickness <- flakes$tech_width / flakes$tech_thickness
flakes$platform_width_to_depth <- flakes$platform_width_chord / flakes$platform_depth_chord
flakes$volume <- measured$volume[match(flakes$record, measured$record)]
flakes$platform_width_to_volume <- flakes$platform_width_chord / flakes$volume    # in 1/unit²: compare only flakes in the same unit
```

How much of a flake's dorsal face is cortex. Only the cortex in that face counts (`parent_region`), not what is on the platform, the ventral face or a back. `NA` where no dorsal face is marked, 0 where one is and
has no cortex:

```r
regions <- read_table("regions.csv")
dorsal <- subset(regions, type == "dorsal" & !is.na(area))
cortex <- subset(regions, type == "cortex" & !is.na(area))
cortex <- cortex[paste(cortex$record, cortex$parent_region) %in% paste(dorsal$record, dorsal$region_id), ]
area_of <- function(d) vapply(flakes$record, function(r) sum(d$area[d$record == r]), 0)
flakes$dorsal_cortex <- ifelse(area_of(dorsal) > 0, area_of(cortex) / area_of(dorsal), NA)
```

How much of a core's whole surface is cortex, 0 where none is marked:

```r
cores <- subset(measured, !record %in% flakes$record)                 # (and generic specimens, where there are any)
cores$cortex <- cores$area_cortex / cores$surface_area
```

## Shares of area

How much of a core is flaked, and what share a scar has of its face or of its sequence: which scars are set against what is the analyst's choice, and each share is one column over another, so the app shows
none of them. In R, from the tables of a folder's summary (for one specimen its own files, `<specimen>_regions.csv` and so on), the blocks one after another; `read_table` is that of "Several tables together, in R",
under "CSV export". Two things to keep in mind:

* **A scar's area is what is left of it.** Only the last removal still has its whole scar. Every earlier one has lost what the later ones took, and a small share does not mean a small flake.
* **`order_in_series` rests on the relations only where there are some.** Scars that no relation orders stand in the order they were clicked. `relations.csv` says which pairs were judged.

A scar with an arrow and no region has no area and takes no part; `area_unfilled` in `core_faces.csv` says how much of a face has no region yet.

The flaked area index (FAI; Li, Kuman & Li 2015), the flaked part of the whole surface, needs a region for every scar. Where only what is not flaked was outlined, cortex, joints and damage, it is all the rest:

```r
measured <- read_table("measurements.csv")
measured$fai <- measured$area_scar / measured$surface_area
measured$fai_by_rest <- 1 - (measured$area_cortex + measured$area_joint + measured$area_damage) / measured$surface_area
```

Each scar's share of the face it lies in and of its sequence, and what each sequence has of a face:

```r
regions <- read_table("regions.csv")
faces <- read_table("core_faces.csv")

scars <- subset(regions, type == "scar" & !is.na(area))
scars$last <- grepl("\\blast\\b", scars$note)
# one row for a scar in a face: a later scar may have cut it into several regions
scars <- aggregate(cbind(area, last) ~ record + parent_region + scar_id + series_id, data = scars, FUN = sum)
scars$face_area <- faces$area[match(paste(scars$record, scars$parent_region), paste(faces$record, faces$region_id))]
scars$of_face <- scars$area / scars$face_area                        # NA: of no face
scars$of_series <- ifelse(scars$series_id == "", NA, scars$area / ave(scars$area, scars$record, scars$series_id, FUN = sum))

# what the part of a sequence in a face has of that face
scars$series_of_face <- ifelse(scars$series_id == "", NA, ave(scars$area, scars$record, scars$parent_region, scars$series_id, FUN = sum) / scars$face_area)
in_faces <- unique(subset(scars, !is.na(series_of_face), c(record, parent_region, series_id, series_of_face)))
```

Whether one large flake was taken from a face or several alike, by the three ratios Muller & Clarkson (2026) use. Which removal was the last is the analyst's to say: here by the word `last` in the note of its region.

```r
last <- do.call(rbind, lapply(split(scars, scars[c("record", "parent_region")], drop = TRUE), function(d) {
  k <- which(d$last > 0)
  if (length(k) != 1 || is.na(d$face_area[k])) return(NULL)          # no such scar, more than one, or no face
  sizes <- sort(d$area, decreasing = TRUE)
  data.frame(d[k, c("record", "parent_region", "scar_id")],
             last_of_face = d$of_face[k],                            # the last scar, of its face
             second_of_largest = sizes[2] / sizes[1],                # the second largest scar of the face, of the largest
             mean_of_last = mean(d$area) / d$area[k])                # the mean scar of the face, the last with it, of the last one
}))
```

The faces of each type, of the whole surface:

```r
by_type <- aggregate(area ~ record + type, data = faces, FUN = sum)
by_type$of_core <- by_type$area / measured$surface_area[match(by_type$record, measured$record)]
```

Li, H., Kuman, K., & Li, C. (2015). Quantifying the reduction intensity of handaxes with 3D technology: A pilot study on handaxes in the Danjiangkou Reservoir Region, Central China. *PLoS ONE*, 10(9), e0135613. <https://doi.org/10.1371/journal.pone.0135613>

Muller, A., & Clarkson, C. (2026). Getting into shape: computing continua of Middle Stone Age prepared core technology. *World Archaeology*, 57(4), 401–426. <https://doi.org/10.1080/00438243.2026.2641452>

## Codes renamed in 34d (format version 3 still)

"Technical" became "technological" wherever it named a flake's technological axis or frame. A file written before reads with the new
codes: `specimen.frame.source` (and `flake.otherFrame.source`) `technical_axis` → `technological_axis` (with `; turned` and the like
kept), a symmetry reference's `source.frame` `technical` → `technological`, `flake.retouch.axis` `technical` → `technological`; in the
stored results read for a summary export, `derived.flake.frameSource`, `derived.retouchIndices.axis` and `derived.gm.missing` likewise.
The exports follow: `flakes.csv`'s `frame_source` `technological_axis`, its `retouch_axis` `technological`, `symmetry.csv`'s
`source_id` `technological_x`, the manifest's `gmSkipped` / `gmIncomplete` `technological_axis`.

## Taken out in 34m (format version 3 still)

The sets of semilandmarks along curves that belonged to the landmarks: `annotations.semilandmarks`, `nextSemilandmarkNumber`, `sliders` and `sets` of
`derived.landmarks`, the export `<specimen>_sliders.csv` and the comparison's `semilandmark` rows. A file that has them opens as one without. Such points
are asked for by the configuration of geometric morphometrics, for every specimen alike (`gm.curves`), with `gm/gm_curves.csv` as their sliding definition.

## Changes from format version 2

Format 3 adds `imports` (see "Imports"); a file of format 2 reads as one with none, and saving writes format 3. Nothing else
changed, so a reader of format 2 that ignores unknown keys reads format 3 files too. `scar_vectors.csv` gains `source` as its
last column.

## Changes from format version 1

Files of format 1 (written by 0.1.0 and the curve update) open unchanged; the app converts them
when reading, and saving writes format 2.

| format 1 | format 2 |
|---|---|
| `annotations.scarVectors[]` with `start`, `end`, `startNormal`, `endNormal` at the top level of each item | `annotations.scars[]`; the four keys move into `vector`, which may be `null` |
| `specimen` without `frame` | `specimen.frame` (matrix or `null`) |
| no `derived` | `derived` (computed results) |
| — | `specimen.type`, `flake`, `annotations.measurements`, `nextMeasureNumber`, `annotations.planes`, `nextPlaneNumber`, `annotations.sections`, `nextSectionNumber`, `annotations.regions`, `nextRegionNumber`, `annotations.relations`, `annotations.sequences`, `nextSequenceNumber`, `annotations.landmarks`, `nextLandmarkNumber`, `configuration` |
| `annotations.curves`, `nextCurveNumber` optional | always written |

The arrow CSV is unchanged.
