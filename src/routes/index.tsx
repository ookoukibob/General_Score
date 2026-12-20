import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  FileMusic,
  FolderOpen,
  Guitar,
  Layers,
  Keyboard,
  MoreHorizontal,
  Music2,
  Plus,
  Redo2,
  Save,
  Search,
  Settings2,
  SlidersHorizontal,
  Trash2,
  Undo2,
} from "lucide-react";
import { AlphaTabView } from "@/components/alphatab-view";
import { addString, findNote, listCandidates, moveFingering, moveString, removeString, setMeta, setPitch, updateString, type OpResult } from "@/gs/operations";
import { addChordTone, addNoteToRest, addPart, addVoice, findEvent, removeNote, removePart, removeVoice, renamePart, setEventDuration, splitEvent } from "@/gs/editing";
import { findVoiceCursorIndex, listVoiceCursorPositions, type VoiceCursorPosition } from "@/gs/navigation";
import { entryDurationForKey, entryDurationName, pitchForLetter } from "@/gs/keyboard";
import { bassStandard, guitarStandard, ukuleleReentrant } from "@/gs/instrument";
import { rat } from "@/gs/rational";
import { createDemoScore } from "@/gs/demo";
import { exportAlphaTex, type AlphaTexView } from "@/gs/alphatex";
import { parseGsJson, serializeGsJson } from "@/gs/format";
import { canRedoScore, canUndoScore, commitScore, createScoreHistory, executeScoreOperation, redoScore, undoScore } from "@/gs/history";
import { formatPitch, midiOf, parsePitch, spellNear } from "@/gs/pitch";
import { stringsInDisplayOrder } from "@/gs/tab";
import type { Score } from "@/gs/model";

export const Route = createFileRoute("/")({
  component: Home,
});

function Home() {
  const [history, setHistory] = useState(() => createScoreHistory(createDemoScore(), 120));
  const score = history.present;
  const [activePartId, setActivePartId] = useState(score.parts[0]?.id ?? "");
  const [activeVoiceIndex, setActiveVoiceIndex] = useState(0);
  const [newPartKind, setNewPartKind] = useState<"guitar" | "bass" | "ukulele">("guitar");
  const [partNameDraft, setPartNameDraft] = useState(score.parts[0]?.name ?? "");
  const part = score.parts.find((item) => item.id === activePartId) ?? score.parts[0];
  const [view, setView] = useState<AlphaTexView>("all");
  const [selectedNoteId, setSelectedNoteId] = useState("note-1-1");
  const [selectedRestEventId, setSelectedRestEventId] = useState("");
  const [restPitchDraft, setRestPitchDraft] = useState("C4");
  const [restDurationDraft, setRestDurationDraft] = useState("rest");
  const [noteInputMode, setNoteInputMode] = useState(false);
  const [entryDuration, setEntryDuration] = useState("1/4");
  const [entryOctave, setEntryOctave] = useState(4);
  const [pendingAlter, setPendingAlter] = useState<-1 | 0 | 1 | null>(null);
  const [chordPitchDraft, setChordPitchDraft] = useState("G4");
  const [notice, setNotice] = useState("Your score is local to this session until you export it.");
  const [titleDraft, setTitleDraft] = useState(score.title);
  const [pitchDrafts, setPitchDrafts] = useState<Record<string, string>>({});
  const [fretDrafts, setFretDrafts] = useState<Record<string, string>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTitleDraft(score.title);
  }, [score.title]);

  useEffect(() => {
    setPartNameDraft(part?.name ?? "");
  }, [part?.id, part?.name]);

  const alphaTex = useMemo(() => exportAlphaTex(score, view), [score, view]);
  const orderedStrings = useMemo(
    () => (part ? stringsInDisplayOrder(part.instrument) : []),
    [part],
  );
  const voiceCount = part?.measures[0]?.voices.length ?? 0;
  const safeVoiceIndex = Math.min(activeVoiceIndex, Math.max(0, voiceCount - 1));
  const selectedLocation = selectedNoteId ? findNote(score, selectedNoteId) : null;
  const selectedNote = selectedLocation?.note ?? null;
  const selectedRestLocation = selectedRestEventId ? findEvent(score, selectedRestEventId) : null;
  const selectedRest = selectedRestLocation?.event.kind === "rest" ? selectedRestLocation.event : null;
  const cursorPositions = useMemo(
    () => (part ? listVoiceCursorPositions(part, safeVoiceIndex) : []),
    [part, safeVoiceIndex],
  );
  const selectedCursorEventId = selectedLocation?.event.id ?? selectedRestLocation?.event.id ?? "";
  const selectedCursorIndex = findVoiceCursorIndex(cursorPositions, selectedCursorEventId);
  const candidates = selectedNote ? listCandidates(score, selectedNote.id) : [];
  const noteCount = score.parts.reduce(
    (total, scorePart) =>
      total +
      scorePart.measures.reduce(
        (measureTotal, measure) =>
          measureTotal +
          measure.voices.reduce(
            (voiceTotal, voice) =>
              voiceTotal +
              voice.events.reduce(
                (eventTotal, event) => eventTotal + (event.kind === "notes" ? event.notes.length : 0),
                0,
              ),
            0,
          ),
        0,
      ),
    0,
  );

  function applyOperation(operation: (current: Score) => OpResult): Score | null {
    const result = executeScoreOperation(history, operation);
    if (!result.ok) {
      setNotice(result.audit.summary);
      return null;
    }
    setHistory(result.history);
    setNotice(result.audit.summary);
    return result.history.present;
  }

  function focusCursorPosition(position: VoiceCursorPosition | undefined, sourceScore: Score = score) {
    if (!position) return;
    if (position.kind === "note") {
      setSelectedNoteId(position.noteId);
      setSelectedRestEventId("");
      const event = findEvent(sourceScore, position.eventId)?.event;
      const note = findNote(sourceScore, position.noteId)?.note;
      if (event) setEntryDuration(event.duration.num + "/" + event.duration.den);
      if (note) setEntryOctave(note.pitch.octave);
      return;
    }
    setSelectedNoteId("");
    setSelectedRestEventId(position.eventId);
    setRestDurationDraft("rest");
  }

  function focusVoice(targetPart: typeof part, voiceIndex: number) {
    if (!targetPart) return;
    setActiveVoiceIndex(voiceIndex);
    const first = listVoiceCursorPositions(targetPart, voiceIndex)[0];
    if (!first) {
      setSelectedNoteId("");
      setSelectedRestEventId("");
      return;
    }
    if (first.kind === "note") {
      const event = targetPart.measures[first.measureIndex]?.voices[voiceIndex]?.events[first.eventIndex];
      const note = event?.kind === "notes" ? event.notes.find((item) => item.id === first.noteId) : undefined;
      setSelectedNoteId(first.noteId);
      setSelectedRestEventId("");
      if (event) setEntryDuration(event.duration.num + "/" + event.duration.den);
      if (note) setEntryOctave(note.pitch.octave);
    } else {
      setSelectedNoteId("");
      setSelectedRestEventId(first.eventId);
      setRestDurationDraft("rest");
    }
  }

  function handleAddPart() {
    const instrument = newPartKind === "bass"
      ? bassStandard()
      : newPartKind === "ukulele"
        ? ukuleleReentrant()
        : guitarStandard();
    const clef = newPartKind === "bass" ? { sign: "F" as const, line: 4 } : { sign: "G" as const, line: 2 };
    const updated = applyOperation((current) => addPart(current, {
      instrument,
      name: instrument.name,
      sourcePartId: part?.id,
      clef,
    }));
    if (!updated) return;
    const nextPart = updated.parts[updated.parts.length - 1];
    setActivePartId(nextPart.id);
    focusVoice(nextPart, 0);
  }

  function handleRemovePart() {
    if (!part) return;
    const partIndex = score.parts.findIndex((item) => item.id === part.id);
    const updated = applyOperation((current) => removePart(current, part.id));
    if (!updated) return;
    const nextPart = updated.parts[Math.max(0, partIndex - 1)];
    setActivePartId(nextPart.id);
    focusVoice(nextPart, 0);
  }

  function handleAddVoice() {
    if (!part) return;
    const nextVoiceIndex = part.measures[0]?.voices.length ?? 0;
    const updated = applyOperation((current) => addVoice(current, part.id));
    if (!updated) return;
    const nextPart = updated.parts.find((item) => item.id === part.id);
    if (nextPart) focusVoice(nextPart, nextVoiceIndex);
  }

  function handleRemoveVoice() {
    if (!part) return;
    const updated = applyOperation((current) => removeVoice(current, part.id, safeVoiceIndex));
    if (!updated) return;
    const nextPart = updated.parts.find((item) => item.id === part.id);
    if (nextPart) focusVoice(nextPart, Math.min(safeVoiceIndex, (nextPart.measures[0]?.voices.length ?? 1) - 1));
  }

  function commitPartName() {
    if (!part || partNameDraft.trim() === part.name) return;
    applyOperation((current) => renamePart(current, part.id, partNameDraft));
  }

  function updateTitle() {
    const trimmed = titleDraft.trim() || "Untitled Score";
    if (trimmed === score.title) return;
    setHistory(commitScore(history, setMeta(score, { title: trimmed })));
    setNotice("Score title updated.");
  }

  function handlePitchStep(delta: number) {
    if (!selectedNote) {
      setEntryOctave((current) => Math.max(0, Math.min(8, current + Math.sign(delta))));
      return;
    }
    const nextPitch = spellNear(
      selectedNote.pitch,
      midiOf(selectedNote.pitch) + delta,
    );
    applyOperation((current) => setPitch(current, selectedNote.id, nextPitch));
  }

  function moveVoiceCursor(direction: -1 | 1) {
    if (cursorPositions.length === 0) return;
    const baseIndex = selectedCursorIndex >= 0
      ? selectedCursorIndex
      : direction > 0 ? -1 : cursorPositions.length;
    const nextIndex = Math.max(0, Math.min(cursorPositions.length - 1, baseIndex + direction));
    if (nextIndex === baseIndex) return;
    focusCursorPosition(cursorPositions[nextIndex]);
  }

  function moveVoiceCursorToEdge(edge: "first" | "last") {
    const position = edge === "first" ? cursorPositions[0] : cursorPositions[cursorPositions.length - 1];
    focusCursorPosition(position);
  }

  function handlePitchEntry(letter: string, addToChord: boolean) {
    if (!part) return;
    const noteLocation = selectedLocation?.part.id === part.id &&
      selectedLocation.voiceIndex === safeVoiceIndex
      ? selectedLocation
      : null;
    const restLocation = selectedRestLocation?.part.id === part.id &&
      selectedRestLocation.voiceIndex === safeVoiceIndex &&
      selectedRestLocation.event.kind === "rest"
      ? selectedRestLocation
      : null;
    const octave = noteLocation?.note.pitch.octave ?? entryOctave;
    const measureIndex = noteLocation?.measureIndex ?? restLocation?.measureIndex ?? 0;
    const fifths = part.measures[measureIndex]?.key.fifths ?? 0;
    const pitch = pitchForLetter(letter, octave, pendingAlter ?? undefined, fifths);
    if (!pitch) return;

    if (noteLocation) {
      if (addToChord) {
        const updated = applyOperation((current) => addChordTone(current, noteLocation.event.id, pitch));
        if (updated) {
          const event = findEvent(updated, noteLocation.event.id)?.event;
          if (event?.kind === "notes") setSelectedNoteId(event.notes[event.notes.length - 1]?.id ?? "");
          setSelectedRestEventId("");
          setEntryOctave(octave);
          setPendingAlter(null);
        }
        return;
      }
      const updated = applyOperation((current) => setPitch(current, noteLocation.note.id, pitch));
      if (updated) {
        const nextPart = updated.parts.find((item) => item.id === part.id);
        if (nextPart) {
          const positions = listVoiceCursorPositions(nextPart, safeVoiceIndex);
          const index = findVoiceCursorIndex(positions, noteLocation.event.id);
          focusCursorPosition(positions[index + 1] ?? positions[index], updated);
        }
        setEntryOctave(octave);
        setPendingAlter(null);
      }
      return;
    }

    if (restLocation) {
      const restId = restLocation.event.id;
      const [numerator, denominator] = entryDuration.split("/").map(Number);
      const updated = applyOperation((current) => addNoteToRest(
        current,
        restId,
        pitch,
        rat(numerator, denominator),
      ));
      if (!updated) return;
      const nextPart = updated.parts.find((item) => item.id === part.id);
      if (nextPart) {
        const positions = listVoiceCursorPositions(nextPart, safeVoiceIndex);
        const index = findVoiceCursorIndex(positions, restId);
        focusCursorPosition(positions[index + 1] ?? positions[index], updated);
      }
      setEntryOctave(octave);
      setPendingAlter(null);
      return;
    }

    setNotice("Select a note or rest in the active voice before entering a pitch.");
  }

  function handleDurationShortcut(key: string) {
    const duration = entryDurationForKey(key);
    if (!duration) return;
    const value = duration.num + "/" + duration.den;
    const activeNote = selectedLocation?.part.id === part?.id &&
      selectedLocation.voiceIndex === safeVoiceIndex
      ? selectedLocation
      : null;
    setEntryDuration(value);
    setNotice("Next note duration: " + entryDurationName(value) + ".");
  }

  function toggleNoteInputMode() {
    const next = !noteInputMode;
    setNoteInputMode(next);
    setPendingAlter(null);
    setNotice(next ? "Keyboard note input enabled." : "Keyboard note input disabled.");
  }

  function handleEditorKeyDown(event: KeyboardEvent<HTMLElement>) {
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, select, [contenteditable='true']")) return;

    const key = event.key;
    const lowerKey = key.toLowerCase();
    const command = event.metaKey || event.ctrlKey;

    if (command && lowerKey === "z") {
      event.preventDefault();
      if (event.shiftKey) {
        setHistory(redoScore(history));
        setNotice("Redo completed.");
      } else {
        setHistory(undoScore(history));
        setNotice("Undo completed.");
      }
      return;
    }
    if (command && lowerKey === "y") {
      event.preventDefault();
      setHistory(redoScore(history));
      setNotice("Redo completed.");
      return;
    }
    if (command || event.altKey) return;

    if (lowerKey === "n" && !event.shiftKey) {
      event.preventDefault();
      toggleNoteInputMode();
      return;
    }
    if (key === "Escape" && noteInputMode) {
      event.preventDefault();
      setNoteInputMode(false);
      setPendingAlter(null);
      setNotice("Keyboard note input disabled.");
      return;
    }
    if (key === "ArrowLeft" || key === "ArrowRight") {
      event.preventDefault();
      moveVoiceCursor(key === "ArrowRight" ? 1 : -1);
      return;
    }
    if (key === "Home" || key === "End") {
      event.preventDefault();
      moveVoiceCursorToEdge(key === "Home" ? "first" : "last");
      return;
    }
    if (!noteInputMode) return;

    if (key === "ArrowUp" || key === "ArrowDown") {
      event.preventDefault();
      handlePitchStep((key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 12 : 1));
      return;
    }
    if (/^[1-7]$/.test(key)) {
      event.preventDefault();
      handleDurationShortcut(key);
      return;
    }
    if (key === "-" || key === "+" || key === "=") {
      event.preventDefault();
      const alter = key === "-" ? -1 : key === "+" ? 1 : 0;
      setPendingAlter(alter);
      setNotice(alter < 0 ? "Flat armed." : alter > 0 ? "Sharp armed." : "Natural armed.");
      return;
    }
    if (/^[a-g]$/i.test(key)) {
      event.preventDefault();
      handlePitchEntry(key, event.shiftKey);
      return;
    }
    if (key === "Backspace" || key === "Delete") {
      if (selectedNote) {
        event.preventDefault();
        handleDeleteSelectedNote();
      }
    }
  }

  function handleDurationChange(value: string) {
    if (!selectedLocation) return;
    const [numerator, denominator] = value.split("/").map(Number);
    if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator <= 0) return;
    applyOperation((current) => setEventDuration(
      current,
      selectedLocation.event.id,
      rat(numerator, denominator),
    ));
  }

  function handleSplitSelected(divisions: number) {
    if (!selectedLocation) return;
    const location = selectedLocation;
    const updated = applyOperation((current) => splitEvent(current, location.event.id, divisions));
    if (!updated) return;
    const nextEvent = updated.parts[location.partIndex]
      ?.measures[location.measureIndex]
      ?.voices[location.voiceIndex]
      ?.events[location.eventIndex + 1];
    if (nextEvent?.kind === "notes") {
      setSelectedNoteId(nextEvent.notes[0]?.id ?? "");
      setSelectedRestEventId("");
    }
  }

  function handleDeleteSelectedNote() {
    if (!selectedNote || !selectedLocation) return;
    const location = selectedLocation;
    const updated = applyOperation((current) => removeNote(current, selectedNote.id));
    if (!updated) return;
    const event = findEvent(updated, location.event.id)?.event;
    if (event?.kind === "notes") {
      setSelectedNoteId(event.notes[0]?.id ?? "");
      setSelectedRestEventId("");
    } else {
      setSelectedNoteId("");
      setSelectedRestEventId(location.event.id);
    }
  }

  function handleAddChordTone() {
    if (!selectedLocation) return;
    try {
      const updated = applyOperation((current) => addChordTone(
        current,
        selectedLocation.event.id,
        parsePitch(chordPitchDraft),
      ));
      if (!updated) return;
      const event = findEvent(updated, selectedLocation.event.id)?.event;
      if (event?.kind === "notes") setSelectedNoteId(event.notes[event.notes.length - 1]?.id ?? "");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Invalid pitch.");
    }
  }

  function handleAddNoteToSelectedRest() {
    if (!selectedRestLocation || selectedRestLocation.event.kind !== "rest") return;
    try {
      const restId = selectedRestLocation.event.id;
      const durationParts = restDurationDraft === "rest" ? null : restDurationDraft.split("/").map(Number);
      const requestedDuration = durationParts
        ? rat(durationParts[0], durationParts[1])
        : undefined;
      const updated = applyOperation((current) => addNoteToRest(
        current,
        restId,
        parsePitch(restPitchDraft),
        requestedDuration,
      ));
      if (!updated) return;
      const event = findEvent(updated, restId)?.event;
      if (event?.kind === "notes") {
        setSelectedNoteId(event.notes[0]?.id ?? "");
        setSelectedRestEventId("");
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Invalid pitch.");
    }
  }

  function handleSave() {
    try {
      const content = serializeGsJson(score);
      downloadText(content, fileName(score.title, "gs.json"), "application/json");
      setNotice("General Score v1 JSON exported.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not export this score.");
    }
  }

  async function handleImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    try {
      const parsed = parseGsJson(await file.text());
      if (!parsed.ok) {
        setNotice(parsed.message);
        return;
      }
      setHistory(createScoreHistory(parsed.score, 120));
      setSelectedRestEventId("");
      setActivePartId(parsed.score.parts[0]?.id ?? "");
      if (parsed.score.parts[0]) focusVoice(parsed.score.parts[0], 0);
      setNotice("Opened General Score v" + parsed.version + " document.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not open this document.");
    }
  }

  function commitStringPitch(stringId: string) {
    const value = pitchDrafts[stringId];
    if (!value) return;
    try {
      const open = parsePitch(value);
      applyOperation((current) => updateString(current, part.id, stringId, { open }));
      setPitchDrafts((current) => {
        const next = { ...current };
        delete next[stringId];
        return next;
      });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Invalid open-string pitch.");
      setPitchDrafts((current) => {
        const next = { ...current };
        delete next[stringId];
        return next;
      });
    }
  }

  function commitStringFretCount(stringId: string) {
    const value = fretDrafts[stringId];
    if (value === undefined) return;
    const fretCount = Number(value);
    if (!Number.isSafeInteger(fretCount) || fretCount < 0) {
      setNotice("Fret count must be a non-negative integer.");
      setFretDrafts((current) => {
        const next = { ...current };
        delete next[stringId];
        return next;
      });
      return;
    }
    applyOperation((current) => updateString(current, part.id, stringId, { fretCount }));
    setFretDrafts((current) => {
      const next = { ...current };
      delete next[stringId];
      return next;
    });
  }

  function handleTitleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") event.currentTarget.blur();
    if (event.key === "Escape") setTitleDraft(score.title);
  }

  if (!part) {
    return (
      <main className="empty-workspace">
        <div className="empty-workspace-mark"><Music2 size={22} /></div>
        <h1>Start a score</h1>
        <p>This General Score document has no parts yet.</p>
        <div className="empty-add-part-controls">
          <select
            className="voice-select"
            aria-label="First instrument type"
            value={newPartKind}
            onChange={(event) => setNewPartKind(event.currentTarget.value as "guitar" | "bass" | "ukulele")}
          >
            <option value="guitar">Guitar</option>
            <option value="bass">Bass</option>
            <option value="ukulele">Ukulele</option>
          </select>
          <button type="button" className="toolbar-button primary-button" onClick={handleAddPart}>
            <Plus size={15} /> Start with this instrument
          </button>
        </div>
        <button type="button" className="toolbar-button subtle-button" onClick={() => {
          const demo = createDemoScore();
          setHistory(createScoreHistory(demo, 120));
          setActivePartId(demo.parts[0]?.id ?? "");
          focusVoice(demo.parts[0], 0);
        }}>Load example score</button>
      </main>
    );
  }

  const activeFingering = selectedNote?.fingering;
  const selectedString = activeFingering
    ? part.instrument.strings.find((string) => string.id === activeFingering.stringId)
    : null;

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <div className="brand-mark"><Music2 size={19} strokeWidth={2.1} /></div>
          <div className="brand-lockup">
            <span className="brand-name">GENERAL SCORE</span>
            <span className="brand-edition">OPEN MUSIC WORKSPACE</span>
          </div>
        </div>

        <div className="topbar-document">
          <span className="document-eyebrow">PROJECT / 001</span>
          <input
            className="document-title-input"
            aria-label="Score title"
            value={titleDraft}
            onChange={(event) => setTitleDraft(event.currentTarget.value)}
            onBlur={updateTitle}
            onKeyDown={handleTitleKey}
          />
          <span className="document-save-state"><span className="save-dot" /> Local draft</span>
        </div>

        <div className="topbar-actions">
          <button type="button" className="toolbar-button subtle-button" onClick={() => fileInputRef.current?.click()}>
            <FolderOpen size={15} />
            <span>Open</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="visually-hidden"
            onChange={handleImport}
          />
          <button type="button" className="toolbar-button primary-button" onClick={handleSave}>
            <Save size={15} />
            <span>Export</span>
          </button>
          <button type="button" className="avatar-button" aria-label="Workspace menu">
            <MoreHorizontal size={18} />
          </button>
        </div>
      </header>

      <div className="workspace-grid">
        <aside className="left-rail">
          <div className="rail-section rail-project">
            <div className="section-kicker">WORKSPACE</div>
            <div className="project-row">
              <div className="project-icon"><FileMusic size={16} /></div>
              <div className="project-copy">
                <strong>{score.title}</strong>
                <span>{score.parts.length} part · {noteCount} notes</span>
              </div>
              <ChevronDown size={14} className="muted-icon" />
            </div>
          </div>

          <div className="rail-section">
            <div className="section-heading">
              <span className="section-kicker">ARRANGEMENT</span>
              <button type="button" className="tiny-icon-button" aria-label="Arrangement options">
                <MoreHorizontal size={15} />
              </button>
            </div>
            {score.parts.map((scorePart, index) => (
              <button
                type="button"
                key={scorePart.id}
                className={"part-row" + (scorePart.id === part?.id ? " active" : "")}
                onClick={() => {
                  setActivePartId(scorePart.id);
                  setSelectedRestEventId("");
                  focusVoice(scorePart, 0);
                }}
              >
                <span className="part-index">{String(index + 1).padStart(2, "0")}</span>
                <span className="part-glyph"><Guitar size={15} /></span>
                <span className="part-name">{scorePart.name}</span>
                <span className="part-state" />
              </button>
            ))}
            <div className="part-add-controls">
              <select
                className="part-add-select"
                aria-label="New instrument type"
                value={newPartKind}
                onChange={(event) => setNewPartKind(event.currentTarget.value as "guitar" | "bass" | "ukulele")}
              >
                <option value="guitar">Guitar</option>
                <option value="bass">Bass</option>
                <option value="ukulele">Ukulele</option>
              </select>
              <button type="button" className="add-part-button" onClick={handleAddPart}>
                <Plus size={14} /> Add part
              </button>
            </div>
          </div>

          <div className="rail-section rail-navigation">
            <div className="section-kicker">NAVIGATION</div>
            <div className="nav-item active"><Layers size={15} /><span>Score editor</span><ChevronRight size={14} /></div>
            <div className="nav-item disabled"><Search size={15} /><span>Find in score</span><span className="coming-soon">SOON</span></div>
            <div className="nav-item disabled"><SlidersHorizontal size={15} /><span>Mix & playback</span><span className="coming-soon">SOON</span></div>
          </div>

          <div className="rail-bottom">
            <div className="rail-bottom-card">
              <div className="rail-bottom-icon"><CircleHelp size={16} /></div>
              <div>
                <strong>Built on one score</strong>
                <span>Three notations, one source.</span>
              </div>
            </div>
            <span className="version-label">GENERAL SCORE · FORMAT V1 DRAFT</span>
          </div>
        </aside>

        <section
          className="editor-column"
          tabIndex={0}
          onKeyDown={handleEditorKeyDown}
          onPointerDown={(event) => {
            const target = event.target as HTMLElement;
            if (!target.closest("input, textarea, select, button, [contenteditable='true']")) {
              event.currentTarget.focus();
            }
          }}
        >
          <div className="editor-toolbar">
            <div className="breadcrumb">
              <span>Scores</span><ChevronRight size={13} /><strong>{score.title}</strong>
            </div>
            <div className="editor-toolbar-actions">
              <button
                type="button"
                className="icon-button"
                disabled={!canUndoScore(history)}
                aria-label="Undo"
                title="Undo"
                onClick={() => {
                  setHistory(undoScore(history));
                  setNotice("Undo completed.");
                }}
              >
                <Undo2 size={16} />
              </button>
              <button
                type="button"
                className="icon-button"
                disabled={!canRedoScore(history)}
                aria-label="Redo"
                title="Redo"
                onClick={() => {
                  setHistory(redoScore(history));
                  setNotice("Redo completed.");
                }}
              >
                <Redo2 size={16} />
              </button>
              <span className="toolbar-divider" />
              <button type="button" className="icon-button" aria-label="Editor settings" title="Editor settings" onClick={() => setNotice("Layout settings are not wired yet.")}>
                <Settings2 size={16} />
              </button>
            </div>
          </div>

          <div className="editor-heading">
            <div>
              <div className="section-kicker">CANONICAL SCORE / LIVE PROJECTION</div>
              <h1>{score.title}</h1>
              <p>{score.composer || "No composer"} <span className="heading-dot">·</span> C major <span className="heading-dot">·</span> 4/4 <span className="heading-dot">·</span> {score.parts[0]?.measures.length ?? 0} measures</p>
            </div>
            <div className="score-heading-tags">
              <span className="tag tag-green"><Check size={12} /> Model valid</span>
              <span className="tag">12-TET</span>
            </div>
          </div>

          <div className="notation-switcher">
            <div className="switcher-label"><Layers size={14} /> NOTATION VIEW</div>
            <div className="view-switch">
              <ViewButton active={view === "all"} onClick={() => setView("all")}>All views</ViewButton>
              <ViewButton active={view === "staff"} onClick={() => setView("staff")}>Staff</ViewButton>
              <ViewButton active={view === "jianpu"} onClick={() => setView("jianpu")}>Jianpu</ViewButton>
              <ViewButton active={view === "tab"} onClick={() => setView("tab")}>TAB</ViewButton>
            </div>
            <span className="sync-caption"><span className="sync-led" /> Same canonical data</span>
          </div>

          <div className="score-canvas-wrap">
            {alphaTex.tex ? (
              <AlphaTabView tex={alphaTex.tex} className="score-canvas" />
            ) : (
              <div className="projection-warning">
                <strong>Cannot render this projection</strong>
                <span>{alphaTex.report.items.map((item) => item.detail).join(" ")}</span>
              </div>
            )}
          </div>

          <div className="note-lane">
            <div className="note-lane-heading">
              <div>
                <span className="section-kicker">VOICE {safeVoiceIndex + 1} / NOTE EVENTS</span>
                <strong>Independent rhythmic stream</strong>
              </div>
              <div className="voice-controls">
                <select
                  className="voice-select"
                  aria-label="Active voice"
                  value={safeVoiceIndex}
                  onChange={(event) => focusVoice(part, Number(event.currentTarget.value))}
                >
                  {part.measures[0]?.voices.map((_, index) => (
                    <option key={index} value={index}>Voice {index + 1}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className={"voice-action note-input-toggle" + (noteInputMode ? " active" : "")}
                  aria-pressed={noteInputMode}
                  onClick={toggleNoteInputMode}
                >
                  <Keyboard size={12} /> {noteInputMode ? "Input on" : "Input"}
                </button>
                <select
                  className="voice-select octave-select"
                  aria-label="Note entry octave"
                  value={entryOctave}
                  onChange={(event) => setEntryOctave(Number(event.currentTarget.value))}
                >
                  {Array.from({ length: 9 }, (_, index) => index).map((octave) => (
                    <option key={octave} value={octave}>Octave {octave}</option>
                  ))}
                </select>
                <span className="entry-duration-pill" title="Current note-entry duration">
                  {entryDurationName(entryDuration)}
                </span>
                <button type="button" className="voice-action" onClick={handleAddVoice}>
                  <Plus size={12} /> Add voice
                </button>
                <button
                  type="button"
                  className="voice-action danger"
                  disabled={(part.measures[0]?.voices.length ?? 1) <= 1}
                  onClick={handleRemoveVoice}
                >
                  <Trash2 size={12} /> Remove
                </button>
              </div>
            </div>
            <div className={"keyboard-hint" + (noteInputMode ? " enabled" : "")} aria-live="polite">
              <span className="keyboard-hint-state">{noteInputMode ? "INPUT ON" : "INPUT OFF"}</span>
              {noteInputMode
                ? "A–G enter or repitch · Shift+A–G add chord tone · 1–7 duration · − flat / + sharp / = natural · ←/→ move · ↑/↓ pitch · Esc exit"
                : "Press N or click Input to enable note entry. ←/→ moves the cursor; text fields keep their normal shortcuts."}
            </div>
            <div className="note-lane-scroll">
              {part.measures.map((measure, measureIndex) => {
                const voice = measure.voices[safeVoiceIndex];
                return (
                  <div className="measure-lane" key={measure.id}>
                    <span className="measure-label">BAR {String(measureIndex + 1).padStart(2, "0")}</span>
                    <div className="measure-note-buttons">
                      {voice?.events.flatMap((event) =>
                        event.kind === "notes" ? event.notes.map((note) => (
                          <button
                            type="button"
                            key={note.id}
                            className={"note-chip" + (selectedNoteId === note.id ? " selected" : "")}
                            onClick={() => {
                              const location = findNote(score, note.id);
                              setSelectedNoteId(note.id);
                              setSelectedRestEventId("");
                              if (location) {
                                setEntryDuration(location.event.duration.num + "/" + location.event.duration.den);
                                setEntryOctave(location.note.pitch.octave);
                              }
                            }}
                          >
                            <span>{formatPitch(note.pitch)}</span>
                            <small>{note.fingering ? note.fingering.fret + "fr" : "—"}</small>
                          </button>
                        )) : [
                          <button
                            type="button"
                            key={event.id}
                            className={"note-chip" + (selectedRestEventId === event.id ? " selected" : "")}
                            onClick={() => {
                              setSelectedNoteId("");
                              setSelectedRestEventId(event.id);
                            }}
                          >
                            <span>Rest</span>
                            <small>{event.duration.num}/{event.duration.den}</small>
                          </button>
                        ],
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="statusbar">
            <div className="status-message"><span className="status-indicator" />{notice}</div>
            <div className="status-right">
              <span>{noteCount} notes</span>
              <span className="status-separator" />
              <span>GS JSON v1</span>
            </div>
          </div>
        </section>

        <aside className="inspector">
          <div className="inspector-header">
            <div>
              <div className="section-kicker">INSPECTOR</div>
              <h2>Instrument & note</h2>
            </div>
            <button type="button" className="tiny-icon-button" aria-label="Inspector options"><MoreHorizontal size={16} /></button>
          </div>

          <section className="inspector-section">
            <div className="inspector-section-heading">
              <div className="inspector-icon"><Guitar size={16} /></div>
              <div><strong>{part.instrument.name}</strong><span>Configurable fretted instrument</span></div>
            </div>
            <label className="section-kicker part-name-label" htmlFor="part-name">PART NAME</label>
            <input
              id="part-name"
              className="string-pitch-input part-name-input"
              value={partNameDraft}
              onChange={(event) => setPartNameDraft(event.currentTarget.value)}
              onBlur={commitPartName}
              onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
            />
            <div className="instrument-meta">
              <span><b>{part.instrument.strings.length}</b> strings</span>
              <span><b>12-TET</b> temperament</span>
            </div>
            <div className="string-table-header">
              <span>STRING</span><span>OPEN PITCH</span><span>FRETS</span><span />
            </div>
            <div className="string-list">
              {orderedStrings.map((string, index) => (
                <div className="string-config-row" key={string.id}>
                  <div className="string-order">
                    <span>{index + 1}</span>
                    <div className="order-buttons">
                      <button type="button" aria-label={"Move string " + (index + 1) + " up"} disabled={index === 0} onClick={() => applyOperation((current) => moveString(current, part.id, string.id, -1))}><ArrowUp size={10} /></button>
                      <button type="button" aria-label={"Move string " + (index + 1) + " down"} disabled={index === orderedStrings.length - 1} onClick={() => applyOperation((current) => moveString(current, part.id, string.id, 1))}><ArrowDown size={10} /></button>
                    </div>
                  </div>
                  <input
                    className="string-pitch-input"
                    aria-label={"Open pitch for string " + (index + 1)}
                    value={pitchDrafts[string.id] ?? formatPitch(string.open)}
                    onChange={(event) => setPitchDrafts((current) => ({ ...current, [string.id]: event.currentTarget.value }))}
                    onBlur={() => commitStringPitch(string.id)}
                    onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
                  />
                  <input
                    className="string-fret-input"
                    aria-label={"Fret count for string " + (index + 1)}
                    type="number"
                    min={0}
                    step={1}
                    value={fretDrafts[string.id] ?? String(string.fretCount)}
                    onChange={(event) => setFretDrafts((current) => ({ ...current, [string.id]: event.currentTarget.value }))}
                    onBlur={() => commitStringFretCount(string.id)}
                    onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
                  />
                  <button
                    type="button"
                    className="string-delete-button"
                    aria-label={"Remove string " + (index + 1)}
                    title="Remove string"
                    onClick={() => applyOperation((current) => removeString(current, part.id, string.id))}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="add-string-button"
              onClick={() => applyOperation((current) => addString(current, part.id, parsePitch("C2"), 22))}
            >
              <Plus size={14} /> Add string
            </button>
            <p className="inspector-footnote">Fret 0 is open string. Each fret raises pitch by one semitone.</p>
            <button type="button" className="remove-part-button" disabled={score.parts.length <= 1} onClick={handleRemovePart}>
              <Trash2 size={13} /> Remove this part
            </button>
          </section>

          <section className="inspector-section note-inspector-section">
            <div className="section-kicker">SELECTED NOTE</div>
            {selectedNote ? (
              <>
                <div className="selected-note-title">
                  <div className="selected-note-pitch">{formatPitch(selectedNote.pitch)}</div>
                  <div>
                    <strong>{selectedLocation?.event.id}</strong>
                    <span>MIDI {midiOf(selectedNote.pitch)}</span>
                  </div>
                </div>
                <div className="pitch-stepper">
                  <button type="button" onClick={() => handlePitchStep(-1)}><ArrowDown size={14} /> Semitone</button>
                  <button type="button" onClick={() => handlePitchStep(1)}><ArrowUp size={14} /> Semitone</button>
                </div>
                <div className="fingering-summary">
                  <span>ASSIGNED POSITION</span>
                  <strong>{activeFingering && selectedString ? "String " + (orderedStrings.findIndex((item) => item.id === selectedString.id) + 1) + " · fret " + activeFingering.fret : "Unassigned"}</strong>
                  <small>{activeFingering?.lock === "position" ? "Manual lock" : activeFingering ? "Automatic" : "No playable position found"}</small>
                </div>
                <div className="candidate-heading">ALTERNATE POSITIONS</div>
                <div className="candidate-list">
                  {candidates.slice(0, 4).map((candidate) => {
                    const stringIndex = orderedStrings.findIndex((item) => item.id === candidate.stringId);
                    return (
                      <button
                        type="button"
                        key={candidate.stringId + "-" + candidate.fret}
                        className={"candidate-button" + (candidate.blocked ? " blocked" : "")}
                        disabled={candidate.blocked}
                        onClick={() => applyOperation((current) => moveFingering(current, selectedNote.id, candidate.stringId, candidate.fret))}
                      >
                        <span>String {stringIndex + 1} · fret {candidate.fret}</span>
                        <small>cost {candidate.cost}</small>
                      </button>
                    );
                  })}
                  {candidates.length === 0 && <span className="empty-candidates">No playable alternative found.</span>}
                </div>
                <div className="candidate-heading">EDIT RHYTHM</div>
                <div className="candidate-list">
                  <label className="section-kicker" htmlFor="note-duration">NOTE DURATION</label>
                  <select
                    id="note-duration"
                    className="string-pitch-input"
                    value={selectedLocation?.event.duration.num + "/" + selectedLocation?.event.duration.den}
                    onChange={(event) => { setEntryDuration(event.currentTarget.value); handleDurationChange(event.currentTarget.value); }}
                  >
                    <option value="1/1">Whole</option>
                    <option value="1/2">Half</option>
                    <option value="1/4">Quarter</option>
                    <option value="1/8">Eighth</option>
                    <option value="1/16">Sixteenth</option>
                    <option value="1/32">Thirty-second</option>
                    <option value="1/64">Sixty-fourth</option>
                    <option value="1/128">One hundred twenty-eighth</option>
                    {selectedLocation && !(
                      selectedLocation.event.duration.num === 1 &&
                      [1, 2, 4, 8, 16, 32, 64, 128].includes(selectedLocation.event.duration.den)
                    ) && (
                      <option value={selectedLocation.event.duration.num + "/" + selectedLocation.event.duration.den}>
                        Current ({selectedLocation.event.duration.num}/{selectedLocation.event.duration.den})
                      </option>
                    )}
                  </select>
                  {selectedLocation?.event.duration.num === 1 &&
                    [1, 2, 4, 8, 16, 32, 64].includes(selectedLocation.event.duration.den) && (
                      <button type="button" className="candidate-button" onClick={() => handleSplitSelected(2)}>
                        <span>Split into 2</span>
                        <small>Equal durations</small>
                      </button>
                    )}
                  {selectedLocation?.event.duration.num === 1 &&
                    [1, 2, 4, 8, 16, 32].includes(selectedLocation.event.duration.den) && (
                      <button type="button" className="candidate-button" onClick={() => handleSplitSelected(4)}>
                        <span>Split into 4</span>
                        <small>Equal durations</small>
                      </button>
                    )}
                  <button type="button" className="candidate-button" onClick={handleDeleteSelectedNote}>
                    <span>Delete selected note</span>
                    <small>Keep the rhythmic space as a rest</small>
                  </button>
                </div>
                <div className="candidate-heading">ADD CHORD TONE</div>
                <div className="candidate-list">
                  <input
                    className="string-pitch-input"
                    aria-label="Pitch for new chord tone"
                    value={chordPitchDraft}
                    onChange={(event) => setChordPitchDraft(event.currentTarget.value)}
                  />
                  <button type="button" className="candidate-button" onClick={handleAddChordTone}>
                    <span>Add chord tone</span>
                    <small>Same onset and duration</small>
                  </button>
                </div>
              </>
            ) : (
              <p className="empty-inspector">Select a note from the sequence below the score.</p>
            )}
          </section>

          {selectedRest ? (
            <section className="inspector-section">
              <div className="section-kicker">SELECTED REST</div>
              <div className="selected-note-title">
                <div className="selected-note-pitch">Rest</div>
                <div>
                  <strong>{selectedRest.id}</strong>
                  <span>{selectedRest.duration.num}/{selectedRest.duration.den} whole notes</span>
                </div>
              </div>
              <input
                className="string-pitch-input"
                aria-label="Pitch to insert into selected rest"
                value={restPitchDraft}
                onChange={(event) => setRestPitchDraft(event.currentTarget.value)}
              />
              <label className="section-kicker insert-duration-label" htmlFor="insert-duration">NOTE DURATION</label>
              <select
                id="insert-duration"
                className="string-pitch-input"
                value={restDurationDraft}
                onChange={(event) => setRestDurationDraft(event.currentTarget.value)}
              >
                <option value="rest">Fill entire rest ({selectedRest.duration.num}/{selectedRest.duration.den})</option>
                <option value="1/1">Whole</option>
                <option value="1/2">Half</option>
                <option value="1/4">Quarter</option>
                <option value="1/8">Eighth</option>
                <option value="1/16">Sixteenth</option>
                <option value="1/32">Thirty-second</option>
                <option value="1/64">Sixty-fourth</option>
                <option value="1/128">One hundred twenty-eighth</option>
              </select>
              <button type="button" className="candidate-button" onClick={handleAddNoteToSelectedRest}>
                <span>Insert note</span>
                <small>Fill selected rest with {restPitchDraft}</small>
              </button>
            </section>
          ) : null}

          <div className="inspector-bottom">
            <div className="help-card">
              <div className="help-card-icon"><Settings2 size={15} /></div>
              <div><strong>Notation is a projection</strong><span>Change the canonical pitch once. Every view follows.</span></div>
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}

function ViewButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button type="button" className={"view-button" + (active ? " active" : "")} onClick={onClick}>
      {children}
    </button>
  );
}

function downloadText(content: string, name: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function fileName(title: string, extension: string) {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "general-score";
  return slug + "." + extension;
}
