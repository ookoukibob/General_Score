# General Score Timeline Model — RFC 0001

**Status:** Draft proposal — not an implemented schema and not yet approved  
**Target format:** General Score v2 (proposal)  
**Scope:** Exact musical time, overlapping voices, ties, tuplets, grace groups, tempo and dynamics

## 1. Executive summary

The v1 model stores each measure's voices as an ordered array of independent event streams. It therefore can represent multiple simultaneous sequential voices, including separate note/rest patterns. Within each voice, however, event position is implicit: the next event begins when the previous event ends, and each voice must fill its measure exactly. Voice correspondence across measures is positional by array index; there is no persistent voice identity.

This is sufficient for basic polyphonic parts, but it cannot represent same-voice overlaps, intentional gaps, pickups, or persistent staff/voice identity. It also lacks ties, tuplets, grace notes, and time-anchored directions. Those are not UI features that can be safely layered on top. They require a more expressive canonical timeline.

This RFC proposes the following direction:

1. Use one score-wide musical time axis measured in exact rational whole-note units. A quarter note is 1/4, an eighth note is 1/8. Never use floating-point beat positions as canonical data.
2. Give every metric event an explicit absolute onset and positive duration. A chord remains one event containing multiple noteheads. Different voices may overlap; events within one voice may not overlap.
3. Treat measures as a barline, meter, and key map over the timeline, not as the only container that determines note order. Each measure has a start and an actual length; its nominal time signature remains separate.
4. Represent ties as relationships between noteheads, tuplets as explicit notation groups whose actual durations remain exact, and grace notes as zero-metric-time groups anchored to an ordinary event.
5. Keep tempo and dynamics as typed, time-anchored musical directions. Their interpretation is separate from notation rendering and from any future human-performance timing layer.
6. Separate voice identity from staff identity. A piano grand staff has multiple staves and voices; a monophonic instrument may have one staff with one voice. A voice is not a staff.

The proposal intentionally does not define a finished TypeScript API. The main unresolved design gate is the exact ownership of staff and meter maps. No v2 schema migration or UI work should begin until that decision is reviewed.

## 2. Why v1 stops scaling

Current v1 shape, simplified:

    Measure = { id, key, time, voices[] }
    Voice = { id, events[] }
    Event = NoteEvent | RestEvent
    NoteEvent = { id, duration, notes[] }

The array order in each voice acts as a hidden cursor. For events with durations d1, d2, ..., the onset of event n is the sum of all earlier durations. Separate voice arrays can run simultaneously, but this gives no explicit place to put an event at a known offset within a voice without inserting rests or splitting events. A voice also has no stable cross-measure ID: the v1 editor correlates voice slots by array index and validates a consistent voice count.

Consequences:

- Separate voices can run independently and simultaneously, but two events in one voice cannot overlap or begin independently.
- A MusicXML backup or forward cannot be represented without flattening or rejecting the score.
- Every voice must sum to exactly the nominal measure length, so an incomplete pickup measure has no honest representation.
- A tie has no stable relationship between its source and destination noteheads.
- Tuplet membership and written ratio are not represented even when the actual duration could be expressed rationally.
- Grace notes cannot be represented without assigning them ordinary metric duration.
- Tempo and dynamics have no canonical position in the score.
- A chord is representable, and separate voice streams can carry independent simultaneous rhythms; arbitrary onset placement and intentional gaps within a voice are not representable.

Adding booleans such as isTied, isTuplet, or isGrace to the current event shape would not solve these problems. The underlying timeline and identity model must change first.

## 3. Time coordinate and measure map

### 3.1 Canonical unit

All metric time values use the existing normalized Rational type, measured in whole-note units:

| Musical value | Rational value |
|---|---:|
| Whole note | 1/1 |
| Half note | 1/2 |
| Quarter note | 1/4 |
| Eighth note | 1/8 |
| Dotted quarter | 3/8 |
| Eighth-note triplet (one member of 3:2) | 1/12 |

A rational value is reduced, has a positive denominator, and uses safe integer numerator and denominator values. Arithmetic must continue to use the BigInt-backed helpers in rational.ts; no tick resolution is chosen by the file format.

### 3.2 Absolute score position

The preferred direction is to store metric event onsets as absolute offsets from the start of the score, rather than as array indices or floating-point beat numbers.

Conceptual shape:

    TimedEvent = {
      id: string;
      onset: Rational;   // absolute offset from score start
      duration: Rational;
      // note/chord or rest payload
    }

Absolute positions make the following share one coordinate system:

- events in different voices and parts;
- tie endpoints and tuplet groups;
- tempo changes;
- dynamics and hairpin endpoints;
- import/export cursor positions;
- playback scheduling.

A renderer can derive a measure-local position by subtracting the containing measure's start. The canonical event does not need to be moved when a layout system changes.

### 3.3 Measure map

A measure is a notational and metrical region on the timeline. Conceptually:

    Measure = {
      id: string;
      start: Rational;
      time: TimeSignature;       // nominal meter
      actualLength?: Rational;   // omitted => nominal measure length
      key: KeySignature;
    }

The measure's actual end is start + (actualLength ?? measureLength(time)).

This separates the nominal meter from the amount of music actually present in a bar. A pickup can therefore have a shorter actual length without lying about its time signature. Irregular bars can use a different explicit length. The measure map must be ordered, non-overlapping, and must define the bar context for every metric event. Gaps between measures are not silently filled.

**Open question A — measure-map ownership:** The current model stores measures under each Part. A score-wide tempo map is easiest when all parts share a common measure grid, but polymetric scores need independent measure maps. The implementation proposal should choose one of:

- a score-level shared measure grid, with each part/staff referring to it; or
- per-part measure maps, with absolute rational positions providing cross-part alignment.

This RFC leans toward per-staff measure maps plus absolute event positions, because different staves can have independent barlines or meter while voices assigned to one staff share its notational measure context. Global tempo remains unambiguous because it uses absolute score position rather than a measure ID. A one-staff part is simply the common case.

### 3.4 Meter changes and additive grouping

The nominal time signature belongs to the measure region. Additive grouping (for example, 2+2+3/8) is a notation attribute, not a different arithmetic unit. The first v2 migration need not implement arbitrary additive meters, but the schema must not make them impossible. A future groups: number[] field must sum to the numerator and must not change the measure's rational length.

## 4. Voice, staff, and part are different dimensions

The v2 design must not overload Voice to mean a staff.

- Part: an instrument or musical role (piano, guitar, voice, strings).
- Staff: a notational lane with its own clef and display policy. One part can own multiple staves.
- Voice: an independent rhythmic stream assigned to a staff. Several voices may share one staff.
- Event: a timed note/chord or rest in one voice.

A likely hierarchy is:

    Score
    ├── Part (instrument / role)
    │   ├── Staff (clef, notation policy, display identity, measure map)
    │   └── Voice (staffId, event stream)
    ├── Score-level tempo map
    └── Timed directions (part/staff/voice scoped dynamics, expressions)

This is a conceptual separation, not a final serialized property layout. Existing Part.clef and Part.jianpu are currently part-level fields; they should move to an explicit staff representation when multi-staff support is implemented. The migration must preserve their values exactly by creating one default staff per v1 part.

TAB remains a projection constrained by the instrument configuration. It is not a separate canonical voice or a second copy of the sounding pitches.

## 5. Metric events and occupancy rules

### 5.1 Notes, chords, and rests

Note/chord and rest events gain explicit absolute onsets. Durations remain positive rationals. A chord remains a single note event with multiple noteheads at the same onset and duration.

Recommended validation:

1. Every metric event has a unique stable ID, valid non-negative onset, and positive normalized duration.
2. Every event lies wholly inside exactly one measure region for its assigned staff. Notes crossing a barline are represented as tied segments, not as an event that ambiguously spans two notational measures.
3. Events in the same voice may not overlap. Two events at the same onset in one voice are invalid; simultaneous pitches intended as one chord belong in one event.
4. Events in different voices may overlap freely.
5. Rests are explicit notational events. A gap with no event is silence in the timeline but is not automatically equivalent to a printed rest.
6. Events are serialized in deterministic order (onset, then stable ID); input order is never used as a hidden timing source.

This model allows a voice to contain an intentional gap without fabricating a rest, while still preserving explicitly notated rests.

### 5.2 Ties are notehead relationships

A tie joins two noteheads, not two arbitrary events. The proposed relation is:

    Tie = {
      id: string;
      fromNoteId: string;
      toNoteId: string;
    }

Validation should require:

- both notehead IDs exist and are distinct;
- both noteheads belong to the same part and voice;
- the source note ends exactly when the destination note begins;
- both have the same sounding pitch (derived MIDI), while spelling may be preserved independently;
- a notehead has at most one incoming and one outgoing tie, preventing branches;
- the graph is acyclic.

Tied segments remain distinct events for notation, measure boundaries, and editing. Playback may combine a chain into one sustained note, but the canonical score must retain segment identity. A tie is not a slur and must not be inferred from adjacent equal pitches.

### 5.3 Tuplets are explicit groups over exact durations

The actual duration remains a rational number. Tuplet metadata explains the written relationship and engraving:

    TupletGroup = {
      id: string;
      voiceId: string;
      members: Array<{ eventId: string; writtenDuration: Rational }>;
      actualCount: number;
      normalCount: number;
      parentTupletId?: string;
    }

For a simple 3:2 eighth-note triplet, each member has writtenDuration = 1/8, actualCount = 3, normalCount = 2, and actual duration = 1/8 × 2/3 = 1/12. Keeping written duration per member supports mixed-value tuplets (for example, an eighth plus two sixteenths) without pretending every member has one shared note value. Dots are part of writtenDuration.

A group must define a contiguous, ordered set of events in one voice. Each member's actual event duration must equal its writtenDuration multiplied by normalCount / actualCount. Nested tuplet ratios multiply along the parent chain. Nested tuplets can refer to a parent group, but nesting-depth limits and ratio validation must be explicit. A tuplet flag on one note is insufficient because grouping and bracket/number presentation are group-level semantics.

### 5.4 Grace notes are non-metric groups

Grace notes must not consume the ordinary measure timeline. They should be modeled as a group attached to an anchor event or notehead:

    GraceGroup = {
      id: string;
      voiceId: string;
      anchorEventId: string;
      placement: "before" | "after";
      kind: "acciaccatura" | "appoggiatura" | "unspecified";
      notes: Notehead[];
      slash: boolean;
    }

A grace group has order relative to its anchor but no ordinary metric duration. Any playback realization (steal time from the previous event, steal time from the following event, or use a playback-specific allocation) belongs in a separate playback policy, not in the canonical notated duration. This keeps notation and performance scheduling from being conflated.

The first implementation should reject orphaned anchors, cross-voice anchors, and ambiguous ordering. Grace groups containing chords or nested grace groups should be deferred unless a real fixture requires them.

## 6. Tempo and dynamics

### 6.1 Tempo map

Tempo is a score-wide timed direction. It should use the same absolute rational coordinate as note events.

Conceptual shape:

    TempoChange = {
      id: string;
      at: Rational;
      beatUnit: Rational;       // e.g. 1/4 for quarter note
      beatsPerMinute: Rational; // positive exact rational
    }

A tempo change applies from its position until the next change. The score may define a default tempo or leave it unspecified. A renderer converts rational tempo to audio clock units only at the playback boundary. No floating-point seconds are stored as the authoritative musical position.

A future playback layer may add swing, rubato, tempo curves, and humanization. Those are performance mappings from notated score time to real time; they must not rewrite the source score's metric positions.

### 6.2 Dynamics and expression

Dynamics are scoped to a part, staff, or voice and are anchored at an absolute position. They should be typed symbols (for example, pp, p, mp, mf, f, ff, sfz) rather than only a numeric velocity. Playback velocity is an interpretation derived from a dynamic mark and instrument/playback profile; it is not the canonical meaning of the mark.

Hairpins are spans with explicit start and end positions, direction (crescendo/diminuendo), and optional niente endpoints. They are not two unrelated text annotations. Text expressions (dolce, marcato, etc.) remain distinct from dynamic level.

**Open question B — direction ownership:** MusicXML can place a direction inside any part while its tempo meaning is global and dynamic meaning is often part-specific. A v2 importer must normalize direction scope and detect conflicting duplicate tempo changes. The proposed canonical representation is a score-level direction collection with an explicit target scope, rather than hiding tempo in a part.

## 7. MusicXML implications

With explicit event onsets, MusicXML's sequential cursor can be interpreted without flattening:

1. Maintain the MusicXML measure cursor in divisions.
2. On a note, attach the current cursor position to the event and advance by its duration (except grace notes).
3. On backup, move the cursor backward; on forward, move it forward.
4. Route the event to a voice and staff identified by the MusicXML fields.
5. Convert divisions to whole-note rational positions exactly.
6. Build tie and tuplet relationships from both playback and notation tags, checking their consistency.
7. Interpret directions into global tempo or scoped dynamics.
8. Reject or report semantics that still have no v2 representation.

This is a design target, not a claim that the current importer already supports these constructs. The external fixture added in the parallel MusicXML regression PR remains the first real-world baseline.

## 8. GS document v2 and migration

The v1 document remains immutable and readable. The v2 codec must be an explicit versioned schema, not a relaxed v1 parser.

### v1 → v2 migration

Migration is deterministic:

1. Create one default staff for each v1 part, copying its clef, jianpu policy, and measure map.
2. For every part, compute each measure's absolute start from the preceding nominal measure lengths.
3. For each voice, maintain its v1 sequential cursor from zero at each measure start.
4. Convert each event to onset = measureStart + cursor; then advance the cursor by its exact duration.
5. Preserve notehead, string, fingering, measure, voice, and event IDs wherever their identity remains valid.
6. Create an explicit measure map with the existing key/time attributes and derived actual length.
7. Initialize tempo/direction collections empty or use an explicitly documented default; never invent a tempo or dynamic mark.

The current v1 invariant that every voice exactly fills a measure makes the mapping unambiguous. Migration tests must prove canonical musical snapshot equality, not only JSON shape equality.

### v2 → v1 downgrade

Downgrade is only possible when a v2 score is representable by v1:

- one staff per part;
- no overlapping events or independent offsets beyond the sequential cursor;
- no ties, tuplets, grace groups, tempo changes, dynamics, or unsupported measure lengths;
- each voice is a gap-free sequential stream that exactly fills each measure.

Otherwise the codec must refuse downgrade or produce a separate, explicitly lossy export report. It must never discard advanced semantics silently.

### Version behavior

- Unknown future versions fail closed.
- Parse failure or migration failure never mutates or overwrites the source document.
- v1 and v2 validators remain distinct; a single permissive validator must not blur their invariants.
- Golden migration fixtures should include rests, chords, varied meters, and multiple voices.

## 9. Validation and test plan

The timeline core should have focused tests before UI work:

- Rational onset and duration validation, including overflow boundaries.
- Same-voice overlap rejected; cross-voice overlap accepted.
- Chord noteheads share event onset and duration.
- Event exactly at a measure end is rejected for that measure and must belong to the next measure.
- Pickup/irregular actual measure lengths are validated independently of nominal meter.
- Tie success, missing endpoint, cross-part/voice tie, pitch mismatch, non-adjacent endpoints, branch, and cycle rejection.
- Tuplet ratio arithmetic, event membership, ordering, contiguity, nesting references, and inconsistent actual durations.
- Grace anchor validity, placement ordering, and zero metric occupancy.
- Tempo changes sorted, positive, unique at a position or explicitly ordered, and score-global.
- Dynamics scope references valid part/staff/voice IDs; hairpin spans have positive length and valid endpoints.
- MusicXML backup/forward, two-voice, tie, tuplet, grace, direction and tempo fixtures with semantic assertions.
- v1 → v2 migration golden tests and refusal to downgrade unrepresentable v2 scores.
- Every command/history operation retains immutable success/rejection behavior.

## 10. Implementation sequence

1. Approve the temporal coordinate and measure-map ownership. Do not begin schema changes before the absolute-vs-local coordinate and staff/measure ownership decisions are reviewed.
2. Add v2 model types and strict Zod schema without changing v1 behavior.
3. Implement the explicit v1 → v2 migration with golden fixtures.
4. Add score timeline validation and focused operation tests.
5. Update MusicXML importer incrementally: first backup/forward and multiple voices, then ties/tuplets, then grace/directions.
6. Update projections and alphaTab adapter to partition absolute events into measure-local views.
7. Add editor commands for insertion, duration, onset, and voice assignment.
8. Only after this is stable, evaluate MXL, MIDI and Guitar Pro adapters.

## 11. Decision checklist

The following decisions are intentionally open for review:

- [ ] Absolute whole-note event onsets (recommended) versus measure-local onsets.
- [ ] Per-staff measure maps (recommended) versus one score-wide shared measure grid.
- [ ] Score-level direction collection with explicit scope (recommended) versus part-local directions.
- [ ] Staff as an explicit entity, distinct from Voice (required for correct grand-staff modeling).
- [ ] Whether nested tuplets are in the first v2 release or deferred.
- [ ] Whether grace playback allocation is stored in v2 or deferred to a playback profile.

Until these are resolved, this file is an architectural proposal only. It does not change the v1 model or the current editor.
