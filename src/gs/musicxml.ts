import type { Clef, KeySignature, Measure, NoteEvent, Notehead, Part, Score, StringInstrument, TimeSignature } from "./model.ts";
import { loss, type LossReport } from "./loss.ts";
import { STEP_NAMES, midiOf, type SpelledPitch, type Step } from "./pitch.ts";
import { rat, ratEq, type Rational } from "./rational.ts";
import { validateScore } from "./validate.ts";
import { soundingMidi, stringsInDisplayOrder, tabStringNumber } from "./tab.ts";

const DIVISIONS = 480;

export const MUSICXML_IMPORT_JIANPU = {
  policy: { kind: "movable-do-major" as const },
  referenceOctave: 4,
};

type XNode = { name: string; attrs: Record<string, string>; children: XNode[]; text: string };

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function decodeXml(value: string): string {
  if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/i.test(value)) {
    throw new Error("XML contains an unknown or unterminated entity reference");
  }
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_match, entity: string) => {
    switch (entity.toLowerCase()) {
      case "amp": return "&";
      case "lt": return "<";
      case "gt": return ">";
      case "quot": return '"';
      case "apos": return "'";
      default: {
        const codePoint = entity[1].toLowerCase() === "x"
          ? Number.parseInt(entity.slice(2), 16)
          : Number.parseInt(entity.slice(1), 10);
        const validXmlCharacter =
          codePoint === 0x9 ||
          codePoint === 0xa ||
          codePoint === 0xd ||
          (codePoint >= 0x20 && codePoint <= 0xd7ff) ||
          (codePoint >= 0xe000 && codePoint <= 0xfffd) ||
          (codePoint >= 0x10000 && codePoint <= 0x10ffff);
        if (!Number.isInteger(codePoint) || !validXmlCharacter) {
          throw new Error("XML contains an invalid XML 1.0 character reference");
        }
        return String.fromCodePoint(codePoint);
      }
    }
  });
}

function stripDoctype(source: string): string {
  const start = source.search(/<!DOCTYPE\b/i);
  if (start < 0) return source;
  let quote = "";
  let subsetDepth = 0;
  for (let index = start + 9; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (character === quote) quote = "";
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
    } else if (character === "[") {
      subsetDepth += 1;
    } else if (character === "]") {
      subsetDepth = Math.max(0, subsetDepth - 1);
    } else if (character === ">" && subsetDepth === 0) {
      return source.slice(0, start) + source.slice(index + 1);
    }
  }
  throw new Error("XML contains an unterminated DOCTYPE declaration");
}

export function parseXml(source: string): XNode {
  const text = stripDoctype(source.replace(/^\uFEFF/, "").replace(/<!--[\s\S]*?-->/g, ""));
  let index = 0;

  const skipWhitespace = () => {
    while (index < text.length && /\s/.test(text[index])) index += 1;
  };

  const skipUntil = (terminator: string, description: string) => {
    const end = text.indexOf(terminator, index);
    if (end < 0) throw new Error("Unterminated XML " + description);
    index = end + terminator.length;
  };

  const readName = () => {
    const start = index;
    while (index < text.length && /[A-Za-z0-9_.:-]/.test(text[index])) index += 1;
    return text.slice(start, index);
  };

  const skipMisc = () => {
    for (;;) {
      skipWhitespace();
      if (text.startsWith("<!--", index)) {
        index += 4;
        skipUntil("-->", "comment");
      } else if (text.startsWith("<?", index)) {
        index += 2;
        skipUntil("?>", "processing instruction");
      } else {
        return;
      }
    }
  };

  const parseElement = (): XNode => {
    if (text[index] !== "<" || text.startsWith("</", index) || text.startsWith("<!", index)) {
      throw new Error("Expected XML element at offset " + index);
    }
    index += 1;
    const name = readName();
    if (!name) throw new Error("Missing XML element name at offset " + index);
    const attrs: Record<string, string> = {};

    for (;;) {
      skipWhitespace();
      if (text.startsWith("/>", index)) {
        index += 2;
        return { name, attrs, children: [], text: "" };
      }
      if (text[index] === ">") {
        index += 1;
        break;
      }
      const attributeName = readName();
      if (!attributeName) throw new Error("Invalid attribute in <" + name + ">");
      skipWhitespace();
      if (text[index] !== "=") throw new Error("Expected '=' after " + attributeName);
      index += 1;
      skipWhitespace();
      const quote = text[index];
      if (quote !== '"' && quote !== "'") throw new Error("Expected quoted value for " + attributeName);
      index += 1;
      const valueStart = index;
      while (index < text.length && text[index] !== quote) index += 1;
      if (index >= text.length) throw new Error("Unterminated attribute " + attributeName);
      attrs[attributeName] = decodeXml(text.slice(valueStart, index));
      index += 1;
    }

    const children: XNode[] = [];
    let body = "";
    for (;;) {
      if (index >= text.length) throw new Error("Unterminated <" + name + "> element");
      if (text.startsWith("</", index)) {
        index += 2;
        const closingName = readName();
        skipWhitespace();
        if (text[index] !== ">") throw new Error("Malformed closing tag for <" + name + ">");
        index += 1;
        if (closingName !== name) {
          throw new Error("Mismatched XML tag: expected </" + name + ">, got </" + closingName + ">");
        }
        return { name, attrs, children, text: body.trim() };
      }
      if (text.startsWith("<!--", index)) {
        index += 4;
        skipUntil("-->", "comment");
        continue;
      }
      if (text.startsWith("<?", index)) {
        index += 2;
        skipUntil("?>", "processing instruction");
        continue;
      }
      if (text.startsWith("<![CDATA[", index)) {
        index += 9;
        const cdataEnd = text.indexOf("]]>", index);
        if (cdataEnd < 0) throw new Error("Unterminated XML CDATA section");
        body += text.slice(index, cdataEnd);
        index = cdataEnd + 3;
        continue;
      }
      if (text.startsWith("<!", index)) throw new Error("Unsupported XML declaration inside document");
      if (text[index] === "<") {
        children.push(parseElement());
        continue;
      }
      const textStart = index;
      while (index < text.length && text[index] !== "<") index += 1;
      body += decodeXml(text.slice(textStart, index));
    }
  };

  skipMisc();
  const root = parseElement();
  skipMisc();
  if (index !== text.length) throw new Error("Unexpected XML content at offset " + index);
  return root;
}

function localName(name: string): string {
  const separator = name.lastIndexOf(":");
  return separator < 0 ? name : name.slice(separator + 1);
}

function child(node: XNode | undefined, name: string): XNode | undefined {
  return node?.children.find((item) => localName(item.name) === name);
}

function children(node: XNode | undefined, name: string): XNode[] {
  return node?.children.filter((item) => localName(item.name) === name) ?? [];
}

function ticksOf(duration: Rational): number | null {
  const ticks = (duration.num * 4 * DIVISIONS) / duration.den;
  return Number.isInteger(ticks) ? ticks : null;
}

function typeOf(ticks: number): { type: string; dots: number } | null {
  const table: ReadonlyArray<readonly [number, string, number]> = [
    [1920, "whole", 0],
    [2880, "whole", 1],
    [960, "half", 0],
    [1440, "half", 1],
    [480, "quarter", 0],
    [720, "quarter", 1],
    [240, "eighth", 0],
    [360, "eighth", 1],
    [120, "16th", 0],
    [180, "16th", 1],
    [60, "32nd", 0],
  ];
  const found = table.find((item) => item[0] === ticks);
  return found ? { type: found[1], dots: found[2] } : null;
}

function pitchXml(pitch: SpelledPitch): string {
  const alter = pitch.alter === 0 ? "" : `<alter>${pitch.alter}</alter>`;
  return `<pitch><step>${STEP_NAMES[pitch.step]}</step>${alter}<octave>${pitch.octave}</octave></pitch>`;
}

function tuningXml(pitch: SpelledPitch, line: number): string {
  const alter = pitch.alter === 0 ? "" : `<tuning-alter>${pitch.alter}</tuning-alter>`;
  return `<staff-tuning line="${line}"><tuning-step>${STEP_NAMES[pitch.step]}</tuning-step>${alter}<tuning-octave>${pitch.octave}</tuning-octave></staff-tuning>`;
}

export function exportMusicXml(score: Score): { xml: string | null; report: LossReport } {
  const report = loss("musicxml", "export");
  const issues = validateScore(score);
  if (issues.length > 0) {
    report.items.push({
      severity: "dropped",
      code: "invalid-canonical-score",
      detail: issues.map((issue) => `${issue.path} ${issue.code}: ${issue.detail}`).join("; "),
    });
    return { xml: null, report };
  }
  report.items.push({
    severity: "dropped",
    code: "jianpu-policy-not-representable",
    detail: "简谱政策、参考八度和指法锁不是 MusicXML 的概念。只导出被锁定的品位；自动指法不写出，避免导回时被冻结成作者选择。",
  });
  const parts: string[] = [];
  const partList: string[] = [];
  for (const [partIndex, part] of score.parts.entries()) {
    const id = `P${partIndex + 1}`;
    partList.push(`<score-part id="${id}"><part-name>${escapeXml(part.name)}</part-name></score-part>`);
    const ordered = stringsInDisplayOrder(part.instrument);
    const measures: string[] = [];
    for (const [measureIndex, measure] of part.measures.entries()) {
      const attributes = [
        `<divisions>${DIVISIONS}</divisions>`,
        `<key><fifths>${measure.key.fifths}</fifths><mode>${measure.key.mode}</mode></key>`,
        `<time><beats>${measure.time.beats}</beats><beat-type>${measure.time.beatUnit}</beat-type></time>`,
        `<clef><sign>${part.clef.sign}</sign><line>${part.clef.line}</line></clef>`,
      ];
      if (ordered.length > 0) {
        attributes.push(
          `<staff-details><staff-lines>${ordered.length}</staff-lines>${ordered
            .map((string, index) => tuningXml(string.open, ordered.length - index))
            .join("")}</staff-details>`,
        );
      }
      const body: string[] = [`<attributes>${attributes.join("")}</attributes>`];
      const voice = measure.voices[0];
      if (!voice) {
        report.items.push({ severity: "dropped", code: "empty-measure", detail: measure.id });
        measures.push(`<measure number="${measureIndex + 1}">${body.join("")}</measure>`);
        continue;
      }
      if (measure.voices.length > 1) {
        report.items.push({
          severity: "dropped",
          code: "extra-voices-dropped",
          detail: `${part.name} 第 ${measureIndex + 1} 小节只导出了第一声部。`,
        });
      }
      for (const event of voice.events) {
        const ticks = ticksOf(event.duration);
        if (ticks === null) {
          report.items.push({
            severity: "dropped",
            code: "duration-not-representable",
            detail: `${event.id} 的时值 ${event.duration.num}/${event.duration.den} 不能用 divisions=${DIVISIONS} 精确表示，因此没有生成文件。`,
          });
          return { xml: null, report };
        }
        const printed = typeOf(ticks);
        const type = printed ? `<type>${printed.type}</type>${"<dot/>".repeat(printed.dots)}` : "";
        if (!printed) {
          report.items.push({
            severity: "degraded",
            code: "note-type-omitted",
            detail: `${event.id} 只有 divisions 时值，没有标准 note type。`,
          });
        }
        if (event.kind === "rest") {
          body.push(`<note><rest/><duration>${ticks}</duration>${type}<voice>1</voice></note>`);
          continue;
        }
        event.notes.forEach((note, noteIndex) => {
          const chord = noteIndex > 0 ? "<chord/>" : "";
          let technical = "";
          if (note.fingering?.lock === "position" && ordered.length > 0) {
            technical = `<notations><technical><string>${tabStringNumber(part.instrument, note.fingering.stringId)}</string><fret>${note.fingering.fret}</fret></technical></notations>`;
          }
          body.push(
            `<note>${chord}${pitchXml(note.pitch)}<duration>${ticks}</duration>${type}<voice>1</voice>${technical}</note>`,
          );
        });
      }
      measures.push(`<measure number="${measureIndex + 1}">${body.join("")}</measure>`);
    }
    parts.push(`<part id="${id}">${measures.join("")}</part>`);
  }
  const xml = `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>${escapeXml(score.title)}</work-title></work><identification><creator type="composer">${escapeXml(score.composer)}</creator></identification><part-list>${partList.join("")}</part-list>${parts.join("")}</score-partwise>`;
  return { xml, report };
}

function pitchFrom(node: XNode | undefined): SpelledPitch | null {
  if (!node) return null;
  const stepName = child(node, "step")?.text ?? "";
  const step = STEP_NAMES.indexOf(stepName as (typeof STEP_NAMES)[number]);
  const octaveText = child(node, "octave")?.text;
  const alterText = child(node, "alter")?.text;
  const alter = Number(alterText ?? "0");
  const octave = Number(octaveText);
  if (
    step < 0 ||
    octaveText === undefined ||
    !Number.isSafeInteger(octave) ||
    !Number.isInteger(alter) ||
    alter < -2 ||
    alter > 2
  ) {
    return null;
  }
  return { step: step as Step, alter, octave };
}

let importSerial = 0;
function nextId(prefix: string): string {
  importSerial += 1;
  return `${prefix}${importSerial}`;
}

function dedupe(report: LossReport): LossReport {
  const seen = new Set<string>();
  return {
    ...report,
    items: report.items.filter((item) => {
      const key = `${item.severity}|${item.code}|${item.detail}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }),
  };
}

export function importMusicXml(xml: string): { score: Score | null; report: LossReport } {
  const report = loss("musicxml", "import");
  importSerial = 0;
  let root: XNode;
  try {
    root = parseXml(xml);
  } catch (error) {
    report.items.push({ severity: "dropped", code: "xml-unreadable", detail: error instanceof Error ? error.message : "XML 无法解析" });
    return { score: null, report };
  }
  if (localName(root.name) !== "score-partwise") {
    report.items.push({ severity: "dropped", code: "not-partwise", detail: "第一版只读 score-partwise。" });
    return { score: null, report };
  }
  // This first importer intentionally accepts only one sequential voice and one staff.
  // Backup/forward, grace notes, and simultaneous voices/staves need a richer event timeline;
  // refusing them is safer than silently flattening music into the wrong sequence.
  for (const partNode of children(root, "part")) {
    for (const measureNode of children(partNode, "measure")) {
      if (measureNode.attrs.implicit === "yes") {
        report.items.push({
          severity: "dropped",
          code: "implicit-measure-unsupported",
          detail: "当前 Measure 模型要求显式完整拍号时值，不能保留不完整的 pickup/implicit measure。",
        });
        return { score: null, report };
      }
      const noteNodes = children(measureNode, "note");
      for (const attributes of children(measureNode, "attributes")) {
        const supportedAttributeChildren = new Set(["divisions", "key", "time", "clef", "staff-details", "staves"]);
        for (const element of attributes.children) {
          const name = localName(element.name);
          if (!supportedAttributeChildren.has(name)) {
            report.items.push({
              severity: "dropped",
              code: `attributes-element-${name}`,
              detail: `当前 IR 未表达 MusicXML attributes 元素 <${name}>。`,
            });
          }
        }
        const staffCount = Number(child(attributes, "staves")?.text ?? "1");
        const staffDetails = children(attributes, "staff-details");
        const clefs = children(attributes, "clef");
        if (
          !Number.isSafeInteger(staffCount) ||
          staffCount > 1 ||
          staffDetails.length > 1 ||
          staffDetails.some((details) => Number(details.attrs.number ?? "1") !== 1) ||
          clefs.some((clefNode) => Number(clefNode.attrs.number ?? "1") !== 1)
        ) {
          report.items.push({
            severity: "dropped",
            code: "multi-staff-part-unsupported",
            detail: "当前 Part 模型只表示单谱表，检测到多个 staves/staff-details/clef。",
          });
          return { score: null, report };
        }
        if (children(attributes, "transpose").length > 0) {
          report.items.push({
            severity: "dropped",
            code: "transposing-instrument-unsupported",
            detail: "当前 Part 模型尚未表达记谱音高与实际发声音高之间的乐器移调。",
          });
          return { score: null, report };
        }
        for (const details of staffDetails) {
          if (children(details, "capo").length > 0) {
            report.items.push({
              severity: "dropped",
              code: "capo-unsupported",
              detail: "当前 TAB 模型尚未表达变调夹；忽略 capo 会改变空弦实际音高，因此拒绝导入。",
            });
            return { score: null, report };
          }
        }
        if (clefs.some((clefNode) => children(clefNode, "clef-octave-change").length > 0)) {
          report.items.push({
            severity: "dropped",
            code: "octave-transposing-clef-unsupported",
            detail: "当前模型尚未表达谱号八度移位。",
          });
          return { score: null, report };
        }
      }
      const supportedMeasureChildren = new Set(["attributes", "note", "print"]);
      for (const element of measureNode.children) {
        if (!supportedMeasureChildren.has(localName(element.name))) {
          report.items.push({
            severity: "dropped",
            code: `measure-element-${localName(element.name)}`,
            detail: `当前 IR 未表达 MusicXML measure 元素 <${localName(element.name)}>。`,
          });
        }
      }
      const voices = new Set(noteNodes.map((node) => child(node, "voice")?.text ?? "1"));
      const staves = new Set(noteNodes.map((node) => child(node, "staff")?.text ?? "1"));
      if (
        children(measureNode, "backup").length > 0 ||
        children(measureNode, "forward").length > 0 ||
        voices.size > 1 ||
        staves.size > 1
      ) {
        report.items.push({
          severity: "dropped",
          code: "polyphonic-import-unsupported",
          detail: "第一版只导入单声部、单谱表的顺序事件；检测到 backup/forward 或多个 voice/staff，未生成可能失真的乐谱。",
        });
        return { score: null, report };
      }
      if (noteNodes.some((node) => Boolean(child(node, "grace")))) {
        report.items.push({
          severity: "dropped",
          code: "grace-note-import-unsupported",
          detail: "当前 IR 尚未实现装饰音/倚音时值，拒绝将其误读为普通音符。",
        });
        return { score: null, report };
      }
    }
  }

  const title = child(child(root, "work"), "work-title")?.text ?? child(root, "movement-title")?.text ?? "未命名";
  const composer = children(child(root, "identification"), "creator").find((node) => node.attrs.type === "composer")?.text ?? "";
  const partNames = new Map(children(child(root, "part-list"), "score-part").map((node) => [node.attrs.id, child(node, "part-name")?.text ?? node.attrs.id]));
  const parts: Part[] = [];
  for (const partNode of children(root, "part")) {
    const partId = partNode.attrs.id || nextId("P");
    let divisions = DIVISIONS;
    let key: KeySignature = { fifths: 0, mode: "major" };
    let time: TimeSignature = { beats: 4, beatUnit: 4 };
    let clef: Clef = { sign: "G", line: 2 };
    let instrument: StringInstrument = {
      id: `${partId}-instrument`,
      name: partNames.get(partId) || "导入声部",
      temperament: { kind: "12tet" },
      strings: [],
    };
    let sawKey = false;
    let sawTime = false;
    let sawTuning = false;
    const measures: Measure[] = [];
    for (const measureNode of children(partNode, "measure")) {
      const attributes = child(measureNode, "attributes");
      if (attributes) {
        const divisionText = child(attributes, "divisions")?.text;
        if (divisionText) divisions = Number(divisionText);
        const keyNode = child(attributes, "key");
        if (keyNode) {
          const fifthsText = child(keyNode, "fifths")?.text;
          const fifths = Number(fifthsText);
          const modeText = child(keyNode, "mode")?.text ?? "major";
          if (
            fifthsText === undefined ||
            !Number.isInteger(fifths) ||
            fifths < -7 ||
            fifths > 7 ||
            (modeText !== "major" && modeText !== "minor") ||
            children(keyNode, "key-step").length > 0
          ) {
            report.items.push({
              severity: "dropped",
              code: "unsupported-key-signature",
              detail: "当前模型只支持 -7..7 的传统大小调五度圈调号。",
            });
            return { score: null, report };
          }
          sawKey = true;
          key = { fifths, mode: modeText };
        }
        const timeNode = child(attributes, "time");
        if (timeNode) {
          const beatsText = child(timeNode, "beats")?.text;
          const beatUnitText = child(timeNode, "beat-type")?.text;
          const beats = Number(beatsText);
          const beatUnit = Number(beatUnitText);
          if (
            beatsText === undefined ||
            beatUnitText === undefined ||
            !Number.isSafeInteger(beats) ||
            beats <= 0 ||
            !Number.isSafeInteger(beatUnit) ||
            beatUnit <= 0 ||
            children(timeNode, "senza-misura").length > 0
          ) {
            report.items.push({
              severity: "dropped",
              code: "unsupported-time-signature",
              detail: "当前模型只支持正整数 beats/beat-type 拍号。",
            });
            return { score: null, report };
          }
          sawTime = true;
          time = { beats, beatUnit };
        }
        const clefNode = child(attributes, "clef");
        if (clefNode) {
          const sign = child(clefNode, "sign")?.text;
          const line = Number(child(clefNode, "line")?.text ?? "2");
          if (sign === "TAB" || sign === "jianpu" || sign === "none") {
            clef = { sign: "G", line: 2 };
            report.items.push({
              severity: "degraded",
              code: "non-pitched-clef-mapped",
              detail: `MusicXML sign=${sign} 不对应当前 IR 的 G/F/C 五线谱谱号；音高数据保留，五线谱视图暂按 G2 谱号生成。`,
            });
          } else if (sign === "G" || sign === "F" || sign === "C") {
            if (!Number.isInteger(line) || line < 1 || line > 5) {
              report.items.push({
                severity: "dropped",
                code: "unsupported-clef",
                detail: `当前模型只支持第 1–5 行上的 G/F/C 谱号，收到 sign=${sign} line=${line}。`,
              });
              return { score: null, report };
            }
            clef = { sign, line };
          } else {
            report.items.push({
              severity: "dropped",
              code: "unsupported-clef",
              detail: `当前模型不支持 MusicXML clef sign=${sign ?? "(missing)"}。`,
            });
            return { score: null, report };
          }
        }
        const details = child(attributes, "staff-details");
        const tunings = children(details, "staff-tuning");
        if (tunings.length > 0) {
          const ordered = [...tunings].sort((a, b) => Number(a.attrs.line ?? "0") - Number(b.attrs.line ?? "0"));
          const importedStrings: StringInstrument["strings"] = [];
          const seenLines = new Set<number>();
          for (const [lineIndex, tuning] of ordered.entries()) {
            const displayOrder = ordered.length - 1 - lineIndex;
            const lineText = tuning.attrs.line;
            const line = Number(lineText);
            const stepName = child(tuning, "tuning-step")?.text ?? "";
            const step = STEP_NAMES.indexOf(stepName as (typeof STEP_NAMES)[number]);
            const alter = Number(child(tuning, "tuning-alter")?.text ?? "0");
            const octaveText = child(tuning, "tuning-octave")?.text;
            const octave = Number(octaveText);
            if (
              !lineText ||
              !Number.isSafeInteger(line) ||
              line < 1 ||
              step < 0 ||
              !Number.isInteger(alter) ||
              alter < -2 ||
              alter > 2 ||
              octaveText === undefined ||
              !Number.isSafeInteger(octave)
            ) {
              report.items.push({
                severity: "dropped",
                code: "invalid-staff-tuning",
                detail: "MusicXML staff-tuning 必须包含有效 line、tuning-step、整数 alter（-2..2）和 octave。",
              });
              return { score: null, report };
            }
            if (seenLines.has(line)) {
              report.items.push({
                severity: "dropped",
                code: "duplicate-staff-tuning-line",
                detail: `MusicXML staff-tuning line ${line} appears more than once.`,
              });
              return { score: null, report };
            }
            seenLines.add(line);
            importedStrings.push({
              id: `line${line}`,
              displayOrder,
              open: { step: step as Step, alter, octave },
              fretCount: 24,
            });
          }
          if (sawTuning) {
            const previous = instrument.strings;
            const unchanged =
              previous.length === importedStrings.length &&
              previous.every((string, index) => {
                const next = importedStrings[index];
                return (
                  string.id === next.id &&
                  string.open.step === next.open.step &&
                  string.open.alter === next.open.alter &&
                  string.open.octave === next.open.octave
                );
              });
            if (!unchanged) {
              report.items.push({
                severity: "dropped",
                code: "mid-score-tuning-change-unsupported",
                detail: "当前 IR 的调弦配置属于 Part 级属性，无法表示乐曲中途改变的 staff-tuning。",
              });
              return { score: null, report };
            }
          }
          instrument = { ...instrument, strings: importedStrings };
          if (!sawTuning) {
            sawTuning = true;
            report.items.push({
              severity: "degraded",
              code: "fret-count-assumed",
              detail: "MusicXML 没有品数。导入时每根弦暂记 24 品，这是导入策略，不是文件里的事实。",
            });
          }
        }
      }
      const events: Measure["voices"][number]["events"] = [];
      let current: NoteEvent | null = null;
      const knownNote = new Set(["pitch", "duration", "type", "rest", "chord", "voice", "notations", "staff", "dot", "accidental"]);
      for (const noteNode of children(measureNode, "note")) {
        for (const extra of noteNode.children) {
          const elementName = localName(extra.name);
          if (!knownNote.has(elementName)) {
            report.items.push({ severity: "dropped", code: `element-${elementName}`, detail: `没有进入 IR 的 MusicXML 元素 <${elementName}>。` });
          }
          if (elementName === "notations") {
            for (const notation of extra.children) {
              const notationName = localName(notation.name);
              if (notationName !== "technical") {
                report.items.push({
                  severity: "dropped",
                  code: `notation-${notationName}`,
                  detail: `当前 IR 尚未表达 MusicXML notation <${notationName}>。`,
                });
                continue;
              }
              for (const technical of notation.children) {
                const technicalName = localName(technical.name);
                if (technicalName !== "string" && technicalName !== "fret") {
                  report.items.push({
                    severity: "dropped",
                    code: `technical-${technicalName}`,
                    detail: `当前 IR 只保留 TAB 的 string/fret，未保留 technical <${technicalName}>。`,
                  });
                }
              }
            }
          }
        }
        const durationText = child(noteNode, "duration")?.text;
        const ticks = Number(durationText);
        if (!durationText || !Number.isSafeInteger(ticks) || ticks <= 0 || !Number.isSafeInteger(divisions) || divisions <= 0) {
          report.items.push({
            severity: "dropped",
            code: "invalid-or-missing-duration",
            detail: "音符或休止符缺少有效的正整数 duration/divisions，拒绝构造零时值事件。",
          });
          return { score: null, report };
        }
        const duration = rat(ticks, 4 * divisions);
        const isChord = Boolean(child(noteNode, "chord"));
        const isRest = Boolean(child(noteNode, "rest"));
        if (isRest) {
          current = null;
          events.push({ kind: "rest", id: nextId("r"), duration });
          continue;
        }
        const pitch = pitchFrom(child(noteNode, "pitch"));
        if (!pitch) {
          report.items.push({
            severity: "dropped",
            code: "note-without-pitch",
            detail: "当前 IR 只表示有音高的音符；遇到无音高音符，拒绝返回缺少时值的失真乐谱。",
          });
          return { score: null, report };
        }
        const technical = child(child(noteNode, "notations"), "technical");
        let fingering: Notehead["fingering"];
        if (technical) {
          const stringText = child(technical, "string")?.text;
          const fretText = child(technical, "fret")?.text;
          const stringNumber = Number(stringText);
          const fret = Number(fretText);
          const string = Number.isInteger(stringNumber) && stringNumber > 0
            ? instrument.strings.find((item) => tabStringNumber(instrument, item.id) === stringNumber)
            : undefined;
          if (
            string &&
            fretText !== undefined &&
            Number.isInteger(fret) &&
            fret >= 0 &&
            fret <= string.fretCount &&
            soundingMidi(string.open, fret) === midiOf(pitch)
          ) {
            fingering = { stringId: string.id, fret, lock: "position" };
          } else {
            report.items.push({
              severity: "dropped",
              code: "technical-unmapped",
              detail: `弦 ${stringText ?? "(missing)"} 品位 ${fretText ?? "(missing)"} 与导入定弦、品数或音高不匹配，未保留该指法。`,
            });
          }
        }
        const note: Notehead = { id: nextId("n"), pitch, fingering };
        if (isChord && !current) {
          report.items.push({
            severity: "dropped",
            code: "orphan-chord-note",
            detail: "MusicXML chord member has no preceding note to attach to.",
          });
          return { score: null, report };
        }
        if (isChord && current) {
          if (!ratEq(duration, current.duration)) {
            report.items.push({
              severity: "dropped",
              code: "chord-duration-mismatch",
              detail: "同一和弦的成员具有不同 duration，当前 IR 无法保留该不一致结构。",
            });
            return { score: null, report };
          }
          current.notes.push(note);
        } else {
          current = { kind: "notes", id: nextId("e"), duration, notes: [note] };
          events.push(current);
        }
      }
      measures.push({
        id: nextId("m"),
        key: { ...key },
        time: { ...time },
        voices: [{ id: nextId("v"), events }],
      });
    }
    parts.push({
      id: partId,
      name: partNames.get(partId) || "导入声部",
      instrument,
      jianpu: MUSICXML_IMPORT_JIANPU,
      clef,
      measures,
    });
    if (!sawKey) report.items.push({ severity: "degraded", code: "key-assumed", detail: "文件没有调号，导入为 C 大调。" });
    if (!sawTime) report.items.push({ severity: "degraded", code: "time-assumed", detail: "文件没有拍号，导入为 4/4。" });
  }
  report.items.push({
    severity: "degraded",
    code: "jianpu-policy-assumed",
    detail: "MusicXML 没有简谱政策。导入策略是首调、1=调号的大调主音、参考八度 4。这不是文件内容。",
  });
  return { score: { title, composer, parts }, report: dedupe(report) };
}

export function soundingMidis(score: Score): number[] {
  const midis: number[] = [];
  for (const part of score.parts) {
    for (const measure of part.measures) {
      for (const voice of measure.voices) {
        for (const event of voice.events) {
          if (event.kind === "rest") continue;
          for (const note of event.notes) midis.push(midiOf(note.pitch));
        }
      }
    }
  }
  return midis;
}

