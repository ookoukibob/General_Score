# General Score

[![CI](https://github.com/ookoukibob/General_Score/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ookoukibob/General_Score/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

General Score (GS) is an early-stage interactive score editor and open music-representation project. Its goal is to maintain one canonical musical model and project it into staff notation, numbered notation (jianpu), and tablature.

## Current capabilities

- Canonical TypeScript model for scores, parts, measures, voices, notes, and rests.
- Spelled pitch kept distinct from sounding pitch.
- Exact rational rhythm primitives.
- Configurable fretted-string model with arbitrary string count, tuning, display order, and per-string fret limits.
- Initial TAB fingering solver, with explicit manual and automatic fingering operations.
- Read-only staff, jianpu, and TAB projections from canonical score events.
- Initial editor workspace with alphaTab rendering and playback.
- Versioned General Score v1 JSON codec.
- Limited MusicXML `score-partwise` import/export with explicit rejection and loss reporting.
- Bounded score history with success-only operation dispatch.
- Foundational v1 editing: fill all or part of an existing rest with a note, delete noteheads, add chord tones, adjust note duration against adjacent rests, and split events into equal-duration attacks.
- Part and voice editing: create the first part from an empty score, add/remove/rename parts, add/remove independent voices across all measures, and initialize new parts/voices with valid full-measure rests.
- Keyboard note input: toggle input mode, enter/repitch notes with A–G, add chord tones with Shift+A–G, choose binary note values with 1–7, apply accidentals, and navigate a voice chronologically.

## Project status

This is an early editor prototype, not a finished notation editor. Keyboard note entry is available as a first editing mode, but insertion is still constrained to existing rests; partial note insertion leaves the unused duration as a rest, and duration increases consume only contiguous following rests; split segments are separate attacks and do not imply ties. v1 stores voices inside each measure, so their array index—not a persistent voice ID—defines correspondence across measures; every voice must fill every measure. Part templates currently use fretted-string instruments. Free-position insertion, arbitrary rhythmic reflow, explicit staff identity, ties/tuplets, grace notes, MIDI/Guitar Pro/MXL import, ZIP asset bundles, and desktop packaging remain future work. MusicXML import remains limited to one sequential voice. See [GENERAL_SCORE_ARCHITECTURE.md](GENERAL_SCORE_ARCHITECTURE.md) and [GENERAL_SCORE_FORMAT.md](GENERAL_SCORE_FORMAT.md).

## Development

```bash
npm ci
npm run dev
npm test
npm run typecheck
npm run lint
```

The canonical core is exported from `src/gs/index.ts`. Project-specific engineering constraints are documented in [AGENTS.md](AGENTS.md).

## External regression fixtures

The MusicXML importer is regression-tested against the public-domain *Echigo-Jishi* transcription (47 measures, one sequential part), exported by Finale 27. The fixture provenance and attribution are documented in [src/gs/fixtures/README.md](src/gs/fixtures/README.md).

## Configuration and security

Authentication is disabled by default. Runtime credentials, database URLs, and provider secrets must be supplied through server-side environment variables; never commit them to the repository. The public configuration under `config/` contains non-secret feature flags only.

## License

This project is licensed under the [MIT License](LICENSE).
