import type {
  BaseProcessValue,
  ProcessingTrait,
} from "../roast/generic-v1";

/**
 * Free-text process, normalised into a base process and a LIST of traits.
 *
 * TWO INDEPENDENT DIMENSIONS. Anaerobic is a treatment that coexists with a
 * base process, not a peer of washed and natural — one flat bucket would file
 * an anaerobic natural beside an anaerobic washed, and those do not behave
 * alike in the drum.
 *
 * AN EMPTY TRAIT LIST MEANS NOTHING WAS STATED — never "conventional".
 * Recording conventional would assert a fact nobody entered, in a field nobody
 * would think to check. There is no UNSPECIFIED member for the same reason: it
 * would be a second spelling of "nothing stated" that sorts and matches like a
 * real value.
 *
 * `originalProcessText` is never replaced. This sits beside it.
 */

interface Rule {
  type: ProcessingTrait["type"];
  pattern: RegExp;
  /** Pulls a detail out of the text, e.g. the duration on an extended ferment. */
  label?: (text: string) => string | undefined;
}

const BASE_RULES: { value: BaseProcessValue; pattern: RegExp }[] = [
  // Order matters: honey and pulped natural mention "natural" too.
  { value: "HONEY_PULPED_NATURAL", pattern: /honey|pulped natural|semi[- ]?washed/i },
  { value: "WET_HULLED", pattern: /wet[- ]?hull|giling basah/i },
  { value: "WASHED", pattern: /washed|fully washed|wet process/i },
  { value: "NATURAL", pattern: /natural|dry process/i },
];

const TRAIT_RULES: Rule[] = [
  { type: "CARBONIC_MACERATION", pattern: /carbonic(\s*macerat\w*)?/i },
  { type: "ANAEROBIC", pattern: /anaerobic/i },
  {
    type: "EXTENDED_FERMENTATION",
    pattern: /extended ferment\w*|\d+\s*h(?:ours?|rs?)?\b/i,
    label: (text) => /(\d+\s*h)(?:ours?|rs?)?\b/i.exec(text)?.[1]?.replace(/\s+/, " "),
  },
  { type: "YEAST_INOCULATED", pattern: /yeast|inoculat\w*/i },
  { type: "THERMAL_SHOCK", pattern: /thermal shock/i },
  { type: "CO_FERMENTED", pattern: /co[- ]?ferment\w*/i },
  { type: "DECAF", pattern: /decaf|swiss water|e\.?a\.? process/i },
];

/** Everything a rule above already accounts for. */
const UNDERSTOOD = new RegExp(
  [...BASE_RULES.map((r) => r.pattern.source), ...TRAIT_RULES.map((r) => r.pattern.source)].join("|"),
  "gi",
);

/**
 * What is left after removing every phrase a rule matched.
 *
 * Splitting on commas was not enough: "72 h xyz-pressure enzymatic
 * fermentation" is one clause, and the "72 h" inside it made the whole thing
 * look understood — losing the part nobody has a rule for, which is precisely
 * the part worth keeping.
 */
const unrecognisedRemainder = (text: string): string =>
  text
    .replace(UNDERSTOOD, " ")
    .replace(/[^a-z]/gi, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2)
    .join(" ");

export const classifyProcess = (
  text: string,
): { baseProcess: BaseProcessValue; processingTraits: ProcessingTrait[] } => {
  const trimmed = text.trim();
  const baseProcess =
    BASE_RULES.find((r) => r.pattern.test(trimmed))?.value ?? "UNKNOWN_OTHER";

  const processingTraits: ProcessingTrait[] = [];
  for (const rule of TRAIT_RULES) {
    if (!rule.pattern.test(trimmed)) continue;
    const label = rule.label?.(trimmed);
    processingTraits.push(label ? { type: rule.type, label } : { type: rule.type });
  }

  /**
   * The escape hatch. Text carrying something we recognised AND something we
   * did not keeps the whole original as an OTHER trait, so a method nobody has
   * named is stored rather than silently dropped.
   *
   * Not added when the text was fully understood: "Anaerobic Natural" needs no
   * OTHER, and adding one would make every ordinary lot look experimental.
   */
  if (processingTraits.length > 0 && unrecognisedRemainder(trimmed).length > 0)
    processingTraits.push({ type: "OTHER", label: trimmed });

  return { baseProcess, processingTraits };
};
