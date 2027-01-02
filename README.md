# LithicAnalyst <a href="https://github.com/PeiyuanXiao/LithicAnalyst"><picture><source media="(prefers-color-scheme: dark)" srcset="src/assets/brand/logo-readme-dark.svg" /><img src="src/assets/brand/logo-readme.svg" alt="LithicAnalyst logo" align="right" height="180"/></picture></a>

<!-- badges: start -->

[![Project Status: Active – The project has reached a stable, usable state and is being actively developed.](https://www.repostatus.org/badges/latest/active.svg)](https://www.repostatus.org/#active) [![Release](https://img.shields.io/github/v/release/PeiyuanXiao/LithicAnalyst)](https://github.com/PeiyuanXiao/LithicAnalyst/releases/latest) [![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.24069150.svg)](https://doi.org/10.5281/zenodo.24069150) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT) [![Browser: Chrome \| Edge](https://img.shields.io/badge/browser-Chrome%20%7C%20Edge-4285F4?logo=googlechrome&logoColor=white)](https://peiyuanxiao.github.io/LithicAnalyst/) [![Tests](https://github.com/PeiyuanXiao/LithicAnalyst/actions/workflows/ci.yml/badge.svg)](https://github.com/PeiyuanXiao/LithicAnalyst/actions/workflows/ci.yml) [![Downloads](https://img.shields.io/github/downloads/PeiyuanXiao/LithicAnalyst/total)](https://github.com/PeiyuanXiao/LithicAnalyst/releases) [![ORCID](https://img.shields.io/badge/ORCID-0009--0000--9733--5875-A6CE39?logo=orcid&logoColor=white)](https://orcid.org/0009-0000-9733-5875)

<!-- badges: end -->

**LithicAnalyst** is a browser application for the 3D analysis of stone artefacts. It brings together **annotation** and **measurement** of **cores/core-tools** and **flakes/flake-tools**, publication figures and observer agreement, with exports ready for R. It is a single HTML file that runs offline: models and data never leave your computer.

Online app: <https://peiyuanxiao.github.io/LithicAnalyst/>

Development version: <https://peiyuanxiao.github.io/LithicAnalyst/dev/>

------------------------------------------------------------------------

### 📝 Citation

If you use **LithicAnalyst** in your research, please cite the version you used:

> Xiao, P. Y., & Marwick, B. (2026). *LithicAnalyst* (Version 1.0.0) [Computer software]. Zenodo. <https://doi.org/10.5281/zenodo.24069150>

and refer to it in your text, for example:

> “Scar directions were recorded with LithicAnalyst (Version 1.0.0; Xiao & Marwick, 2026).”

The DOI in the reference stands for all versions and leads to the latest. Each version also has a DOI of its own, listed under **Versions** on [Zenodo](https://doi.org/10.5281/zenodo.24069150): use that one to point to exactly the version you used.

The About page in the app (the **?** button) gives the reference for the version you have, with a button to copy it; **Cite this repository** on this page gives it in APA and BibTeX.

``` bibtex
@software{Xiao_LithicAnalyst_2026,
  author  = {Xiao, P. Y. and Marwick, B.},
  title   = {{LithicAnalyst}},
  year    = {2026},
  version = {1.0.0},
  doi     = {10.5281/zenodo.24069150},
  url     = {https://github.com/PeiyuanXiao/LithicAnalyst}
}
```

------------------------------------------------------------------------

### 📦 Installation

Nothing needs to be installed. Chrome or Edge is recommended; in Firefox and Safari everything works, but a folder can be read and not written to.

#### Option A — Use it online

Open <https://peiyuanxiao.github.io/LithicAnalyst/>. In Chrome or Edge it can also be installed as an app (the install button in the address bar): it then opens in a window of its own and works offline. A new version arrives the next time it starts.

The development version is at <https://peiyuanxiao.github.io/LithicAnalyst/dev/>. It has everything added since the last release, is updated a few minutes after every change to the code, and may contain errors that are not fixed yet. For research, use the release. If you do collect data with the development version, record its version as well, for example `1.0.0+20261223.562f265`; it is on the start page. If you have opened the release in the same browser before, the first visit may still show it: wait a few seconds and reload the page.

**Do not open a folder annotated in the development version with version 1.0.0 again.** The format of the project files has changed since, and 1.0.0 cannot read them: it reports an error, and then writes over the project file with the next thing you draw.

#### Option B — Download the single file

Download `LithicAnalyst-<version>.html` from the [latest release](https://github.com/PeiyuanXiao/LithicAnalyst/releases/latest) and open it in the browser. Keep the file to stay on one version, for example for the whole of a project.

#### Option C — Build from source

``` bash
git clone https://github.com/PeiyuanXiao/LithicAnalyst.git
cd LithicAnalyst
npm ci
npm run build    # writes dist/index.html
```

Requires Node.js ≥ 20.

------------------------------------------------------------------------

### 🚀 Quick Start

1.  On the start page, choose the type of specimen: **Core**, **Flake** or **General**.
2.  Open a model (PLY, STL or OBJ) or a whole folder of models, and set the unit of its coordinates in the specimen panel.
3.  Annotate in **Annotate**, read the automatic measurements in **Measure**, and the retouch indices in **Retouch** (flakes). Press **?** for the keyboard shortcuts.
4.  **Export** from the bottom of the sidebar. With a folder open, the summary of the whole folder goes to `LithicAnalyst/exports/<YYYY-MM-DD_HHMMSS>/` inside it.

------------------------------------------------------------------------

### 🔧 Feature Reference

#### Annotation

| Tool | Key | Description |
|:-----------------------|:-----------------------|:-----------------------|
| Draw arrow | A | Direction of a flake scar, from the point of percussion to the termination; completeness and termination type (feather unless changed) |
| Draw curve | P | Polyline on the surface that follows ridges and valleys: scar outlines, edges, platform outlines, back ridges |
| Region | R | Surfaces bounded by curves: scar, cortex, joint, damage, retouch; a core’s faces (flaking surfaces, platforms), parted by its edge or outlined roughly, each scar whole in one of them; a flake’s platform, ventral and dorsal faces and back; the pieces the curves leave can be filled all at once, scars by their arrows; each can be exported as a PLY mesh |
| Relation, Sequence | B, Q | Which scar cuts which, and removal sequences, with a live Harris matrix, framed by a core’s faces when it has them |
| Landmark | K | Named landmarks |
| Technological axis | T | A flake’s axis from the point of percussion, which sets its coordinate system |
| Working edge | W | Stretches of an edge (E1, E2 …) measured on their own |
| Hide annotations | Shift+H | Everything drawn on the model out of the way of the surface, and back; also in the measure mode |

#### Measurement

| Measure | Description |
|:-----------------------------------|:-----------------------------------|
| Dimensions | Length, width and thickness along a flake’s technological axis; morphological length, width and thickness whatever the orientation (largest dimension, then the widths across it), also for cores and generic specimens |
| Dimensions along the specimen frame | Length, width and thickness as the specimen is oriented, for cores and generic specimens; the width and thickness at every 1 % of the length as a table for R, for measures such as Roe’s (1968) of handaxes |
| Surface area, volume | Of the whole model (volume on closed meshes only) |
| Platform and bulb | Width and depth (straight and along the surface), area; exterior platform angle (EPA; Grosman et al., 2022), interior platform angle (IPA) and platform surface interior angle (PSIA; McPherron et al., 2020); bulb angle (Li et al., 2022); bulb surface angle (BSA) and vertical interval (VI) of the bulb (Nagai, 2026). The EPA is taken at the distances of the edge angles, the bulb angle at its own, set by the user as a percentage of specimen size (the cube root of its volume), also as a continuous series |
| Edge angles | Of a flake’s edge, a core’s edge or any curve the user ticks, on flakes, cores and generic specimens, every 1 mm along it, at distances from it the user sets as a percentage of specimen size (the cube root of its volume), also as a continuous series; by three methods: three points, two lines (Schunk et al., 2023) and surface average (Valletta et al., 2020, Artifact3-D) |
| Edge waviness and roughness | Of an edge, such as a handaxe’s, closed or drawn only where it is sharp: how far its wide bends lie from a smooth outline (waviness) and its fine ones from the wide (roughness), the mean over the sharp part of the edge in % of its greatest length across; after [Muller et al. (2025)](https://doi.org/10.1007/s10816-025-09705-9) and the code they published ([Zenodo 14534846](https://doi.org/10.5281/zenodo.14534846), CC BY 4.0) |
| Fitted planes | Least-squares planes of a core’s edge or other curves, of the whole model, of chosen regions together, or of every region of a type by itself (such as each scar); `planes.csv` has each plane’s angle with a reference plane, such as that of a discoid core’s edge |
| Volumetric configuration | Cores: faciality, flaking surfaces and their relations, platforms and polarity, on a box or bicone model, drawing on the Logical Analytical System |
| Symmetry | About a plane the user chooses (a fitted plane, an edge, closed or with its cortex and blunt parts left open, or a frame’s mid-plane): volume, area and shape symmetry (shape as mirror overlap, the flip test in 3D; Hardaker & Dunn, 2005), the two sides’ volumes and areas and, as a supplement, mirror deviation |
| Manual | Distances (straight and along the surface), angles; sections in any plane, or at a set position across, along or parallel to the front of the specimen |

#### Retouch (flakes)

| Index | Description |
|:-----------------------------------|:-----------------------------------|
| ERP | Estimated reduction percentage, from original edges reconstructed in 3D (Eren et al., 2005; Morales et al., 2015) |
| GIUR | Geometric index of unifacial reduction (Kuhn, 1990) |
| Invasiveness | Index of invasiveness (Clarkson, 2002) |
| Retouched perimeter | Share of the edge that is retouched (Brumm & McLaren, 2011) |
| Edge curvature | R6/R3 of the longest retouched stretch (Hiscock & Attenbrow, 2003, 2005) |
| Retouch layers | Angles of each layer of retouch |

#### Morphometrics, Figures and Comparison

| Feature | Description |
|:-----------------------------------|:-----------------------------------|
| Geometric morphometrics | The same points on every specimen: landmarks, semilandmarks along curves, and on surfaces a grid in a flake’s technological frame or points laid on one specimen as the template and carried to the others by thin-plate spline; for cores and generic specimens such as handaxes also a grid over both faces and round the outline, from the specimen frame alone |
| Landmark exports | TPS, 3D Slicer `.fcsv` and CSV, with sliding definitions for geomorph and Morpho, and left–right pairs of a grid’s points for Procrustes asymmetry (Klingenberg et al., 2002) |
| Orientation | A specimen frame from the view, a plane, an arrow, the model file’s axes or the surface normals (Normal Positioning; Grosman et al., 2022), the last with what its front and top rest on and a mark until it is confirmed; the model’s coordinates are never changed; exported as `frames.csv` |
| Figures | Six orthographic views with a scale bar, as PNG or SVG, in the specimen frame; for one specimen or a folder |
| Compare | Agreement between observers on what they annotated: matched arrows, curves, landmarks and technological axes, region overlap, Cohen’s and Fleiss’ κ, ICC of manual measurements |
| Folders | Every model of a folder, its project files kept alongside, a default frame for new cores and generic specimens, and summary exports |
| IGES import | Scar vectors drawn in other programs, from IGES line segments; placed on the model by pairs of points (Kabsch, by Horn, 1987) and a trimmed point-to-plane ICP (Chen & Medioni, 1992; Chetverikov et al., 2002), the model never moved |

The project file and every exported column are described in [docs/project-format.md](docs/project-format.md).

------------------------------------------------------------------------

### 💬 Getting Help and Contributing

- Questions, problems and feature requests are welcome as [GitHub issues](https://github.com/PeiyuanXiao/LithicAnalyst/issues/new/choose) or by e-mail to [pyxiao.sci\@gmail.com](mailto:pyxiao.sci@gmail.com).

- To contribute code, see [CONTRIBUTING.md](CONTRIBUTING.md); what has changed between versions is in [CHANGELOG.md](CHANGELOG.md).

------------------------------------------------------------------------

### 🤖 Generative AI Disclosure

Generative AI was used to assist with programming during the development of this project. Claude Code, using Claude Opus 5.5, assisted with writing, debugging, and optimizing the code. The project developer was responsible for the overall software architecture, feature planning, visual style design, and technical decisions, and retains full responsibility for the final code and software functionality.

------------------------------------------------------------------------

### ⚖️ License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details. © 2026 Peiyuan Xiao. Bundled with the app: three.js and three-mesh-bvh (MIT), and the IBM Plex fonts (SIL Open Font License 1.1).
