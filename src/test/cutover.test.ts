import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { execSync } from "node:child_process";
import {
  CorrectRoastEventRequestSchema,
  ResolvePlanRequestSchema,
} from "../shared/api/contracts";
import {
  RUN_SHEET_RULES,
  STEP_ACTIONS,
} from "../features/roasts/lib/run-sheet-actions";

/**
 * PROOF THE OLD PLANNING PATH IS GONE, not merely undocumented.
 *
 * The engine can be perfect and the product still plan through the old one.
 * These assertions are about the repository, because that is the only place the
 * question can actually be answered.
 */
describe("the heat-tolerance path is dead", () => {
  const sourceFiles = execSync(
    "git ls-files 'src/**/*.ts' 'src/**/*.tsx' 'schema.graphql'",
    { cwd: process.cwd(), encoding: "utf8" },
  )
    .split("\n")
    // This file names the very patterns it forbids, so it would match itself
    // once committed. src/gql is generated from schema.graphql and cannot
    // reintroduce a concept the schema no longer has.
    .filter((f) => f && existsSync(f) && !f.startsWith("src/gql/") && f !== "src/test/cutover.test.ts");

  const hits = (pattern: RegExp) =>
    sourceFiles.filter((f) => pattern.test(readFileSync(f, "utf8")));

  it("has no heat-tolerance field, type, table or module left", () => {
    expect(hits(/heatTolerance|toleranceConfidence|HEAT_TOLERANCE|HeatTolerance/)).toEqual([]);
  });

  it("has no Confidence rating on a green lot", () => {
    expect(hits(/toleranceConfidence|ConfidenceValue/)).toEqual([]);
  });

  it("keeps no fallback that plans without a batch profile", () => {
    // The failure mode this guards: `profile ? resolvePlan(...) : planDefaults(tolerance)`.
    // If a profile or rule is missing the app has honest product states for it,
    // and the old path must not survive as a hidden default.
    expect(hits(/planDefaults\(\s*"(HIGH|MEDIUM|LOW)"/)).toEqual([]);
  });

  it("asks the schema for a charge bias, not a tolerance", () => {
    const schema = readFileSync("schema.graphql", "utf8");
    expect(schema).toMatch(/chargeBias: Bias!/);
    expect(schema).not.toMatch(/HeatTolerance/);
  });

  it("keys every roast's evidence and every plan request to a batch profile", () => {
    const schema = readFileSync("schema.graphql", "utf8");
    expect(schema).toMatch(/machineBatchProfileId: ID/);
    expect(ResolvePlanRequestSchema.safeParse({
      greenLotId: "lot-1",
      cupGoal: "OMNI",
    }).success).toBe(false);
    expect(ResolvePlanRequestSchema.parse({
      machineBatchProfileId: "machine-a:600",
      greenLotId: "lot-1",
      cupGoal: "OMNI",
    }).machineBatchProfileId).toBe("machine-a:600");
  });
});

/**
 * PROOF THE FABRICATED RUN-SHEET SCHEDULE IS GONE.
 *
 * The sheet used to manufacture a clock position for every stage: `preDry`
 * interpolated an elapsed time from a bead temperature, `maillardAt` converted
 * a phase fraction into an elapsed-time window, and `maillardBt` re-derived a
 * temperature the plan had already resolved. Sixteen of the M10's seventeen
 * stages fire on cues, so all three were inventing a timetable the machine does
 * not follow.
 *
 * These are repository assertions for the same reason the ones above are: the
 * projection can be correct and a helper can quietly come back beside it.
 */
describe("the run sheet invents no schedule", () => {
  // Two files name the helpers in order to record WHY they must not return —
  // the same self-reference cutover.test.ts exempts itself for. Excluding them
  // keeps the warning readable without the grep matching the warning.
  const DOCUMENTS_THE_REMOVAL = [
    "src/features/roasts/lib/run-sheet.ts",
    "src/features/roasts/lib/run-sheet.test.ts",
  ];

  const sourceFiles = execSync(
    "git ls-files 'src/**/*.ts' 'src/**/*.tsx'",
    { cwd: process.cwd(), encoding: "utf8" },
  )
    .split("\n")
    .filter((f) => f && existsSync(f) && !f.startsWith("src/gql/") && f !== "src/test/cutover.test.ts");

  const hits = (pattern: RegExp) =>
    sourceFiles.filter((f) => pattern.test(readFileSync(f, "utf8")));

  it("has no interpolation helpers left", () => {
    expect(
      hits(/\bpreDry\b|\bmaillardAt\b|\bmaillardBt\b/).filter(
        (f) => !DOCUMENTS_THE_REMOVAL.includes(f),
      ),
    ).toEqual([]);
  });

  it("gives run-sheet rows no eta field", () => {
    // The column is gone. A row carrying one again is the timetable returning.
    expect(hits(/\beta:\s*(string|`~|clockRange|eta\()/)).toEqual([]);
  });

  it("hardcodes no heat/air/drum row shape", () => {
    // Columns come from machine.controlChannels. A literal triple here is the
    // M10-shaped table the machine model exists to stop assuming.
    expect(hits(/\{\s*heat[:,][^}]*air[:,][^}]*drum[:,]/i)).toEqual([]);
  });

  it("keeps run-sheet prose free of telemetry the app does not have", () => {
    // Asserted on the VALUES, not the file — the module's own comment explains
    // why rate-of-rise targets are excluded, and a text grep cannot tell an
    // explanation from the thing it forbids.
    const prose = [...Object.values(STEP_ACTIONS), ...RUN_SHEET_RULES].join(" ");
    expect(prose).not.toMatch(/\bRoR\b/);
    expect(prose).not.toMatch(/BT still climbing|bead temperature flattening/i);
    // And it still says something useful at the step that used to report it.
    expect(STEP_ACTIONS["s11"]).toMatch(/Aim for easing momentum/);
  });
});

/**
 * PROOF THE POST-ROAST REVIEW IS REST-ONLY.
 *
 * The empirical layer — source classification, deferred work, roast colour,
 * experiments, attachments and the three outcome axes — is new capability, and
 * new capability goes over REST. A field quietly added to the GraphQL schema
 * would split the same concept across two transports, and the two would drift.
 */
describe("the review layer adds no GraphQL capability", () => {
  const schema = readFileSync("schema.graphql", "utf8");

  it("keeps the empirical vocabulary out of the schema", () => {
    for (const term of [
      "sourceClassification",
      "SourceClassification",
      "DeferredWorkItem",
      "actionableAt",
      "RoastColourMeasurement",
      "RoastExperiment",
      "RoastAttachment",
      "conclusionNote",
      // Not "descriptive"/"preference" on their own — both are ordinary words
      // that appear in the schema's prose. The structural names above are what
      // would actually indicate the capability had leaked across.
      "DescriptiveSensory",
      "SensoryPreference",
    ])
      expect(schema).not.toContain(term);
  });

  it("adds no experiment, colour or attachment mutation", () => {
    for (const term of [
      "concludeExperiment",
      "recordColour",
      "saveTaste",
      "attachArtifact",
    ])
      expect(schema).not.toContain(term);
  });

  it("keeps the empirical loop's new capabilities out of the schema", () => {
    // Experiments, source attestation, deferred work and comparisons are all
    // REST. A field added here would split one concept across two transports.
    for (const term of [
      "RoastComparison",
      "evaluationMethod",
      "blindVsKnown",
      "createComparison",
      "attestSource",
      "sourceAttestation",
      "createExperiment",
      "createWorkItem",
      "storageKey",
      "contentUrl",
    ])
      expect(schema).not.toContain(term);
  });

  it("reads recently cupped roasts from the roast list, not from GraphQL", () => {
    // GET /api/roasts already projects batch, lot, DTR and cup total. A second
    // transport answering the same question is how two surfaces drift.
    const document = readFileSync(
      "src/features/worklist/graphql/worklist.graphql.ts",
      "utf8",
    );
    expect(document).not.toMatch(/^\s*roasts\(/m);
    expect(
      readFileSync("src/features/worklist/hooks/use-recently-cupped.ts", "utf8"),
    ).toMatch(/\.roasts\(\{ filter: \{ status: \["CUPPED"\]/);
    // The board itself stays where it was — this was not a Worklist rewrite.
    expect(document).toContain("workItems");
    expect(document).toContain("attention");
  });

  it("keeps the artifact's storage locator off the wire", () => {
    // The contract exposes a ROUTE. A key or a path reaching a client is how a
    // filesystem location ends up rendered in a UI or echoed back as input.
    const contracts = readFileSync("src/shared/api/contracts.ts", "utf8");
    expect(contracts).toMatch(/contentUrl: z\.string\(\)\.nullable\(\)/);
    expect(contracts).not.toMatch(/storageKey: z\./);
  });

  it("routes event recovery through the REST contracts", () => {
    // The correction path is PATCH on the event resource, and its request
    // shape is defined once, in the Zod contract both sides validate against.
    expect(
      CorrectRoastEventRequestSchema.safeParse({ occurredAt: "2026-08-28T09:05:24.000Z" })
        .success,
    ).toBe(true);
    expect(schema).not.toContain("correctRoastEvent");
  });
});

describe("core roast screens have completed the REST cutover", () => {
  it("has no roast-screen GraphQL document or mutation field", () => {
    expect(existsSync("src/features/roasts/graphql/roasts.graphql.ts")).toBe(false);
    const schema = readFileSync("schema.graphql", "utf8");
    for (const field of [
      "logRoast", "updateRoast", "saveRoastPlan", "clearRoastPlan",
      "setRoastExecution", "setAdvisorState", "roastFilterFacets", "nextBatch",
    ])
      expect(schema).not.toMatch(new RegExp(`\\b${field}\\b`));
  });

  it("keeps roast feature production code off Apollo", () => {
    const files = execSync(
      "find src/features/roasts src/routes/roasts -type f -name '*.ts' -o -name '*.tsx'",
      { cwd: process.cwd(), encoding: "utf8" },
    ).split("\n").filter((file) => file && !file.includes(".test."));
    const offenders = files.filter((file) =>
      /@apollo\/client|\bgraphql\s*\(/.test(readFileSync(file, "utf8")),
    );
    expect(offenders).toEqual([]);
  });
});

/**
 * PROOF THERE IS ONE TASTING AUTHORITY, AND THAT IT INFERS NOTHING.
 *
 * Two things could go wrong here and both are quiet. A second writable tasting
 * store means an operator's approval lands where the planner cannot see it —
 * they approve a coffee and the next plan ignores it. And an inferred approval
 * means the system decides what to copy from, on the strength of a flavour
 * word, without anybody choosing.
 */
describe("tasting has one authority and infers nothing", () => {
  const schema = readFileSync("schema.graphql", "utf8");

  const productionFiles = readdirSync("src/features/cupping", {
    recursive: true,
    encoding: "utf8",
  })
    .map((entry) => `src/features/cupping/${entry}`)
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file));

  it("has cupping screens to check", () => {
    expect(productionFiles.length).toBeGreaterThan(3);
    expect(productionFiles).toContain(
      "src/features/cupping/components/cupping-sheet.tsx",
    );
  });

  it("keeps the tasting surface off GraphQL", () => {
    const offenders = productionFiles.filter((file) =>
      /@apollo\/client|\bgraphql\s*\(/.test(readFileSync(file, "utf8")),
    );
    expect(offenders).toEqual([]);
    expect(existsSync("src/features/cupping/graphql/cupping.graphql.ts")).toBe(false);
    for (const gone of [
      "recordCupping",
      "RecordCuppingInput",
      "RecordCuppingPayload",
      "tastingNoteVocabulary",
    ])
      expect(schema).not.toContain(gone);
    // The sheet's own read is REST too, so nothing loads a roast twice.
    expect(schema).not.toMatch(/^ {2}roast\(id: ID!\): Roast$/m);
  });

  it("writes a tasting through one route and one derivation", () => {
    // Both the durable handler and the mock call the same function, so what a
    // cupping means for the sensory record cannot fork into two answers.
    for (const file of ["api/cupping/rest.ts", "src/test/db.ts"])
      expect(readFileSync(file, "utf8")).toContain("descriptiveFromCupping(");
    // And the descriptive record itself is written by the empirical service,
    // the same one the deferred tasting task goes through.
    expect(readFileSync("api/cupping/rest.ts", "utf8")).toMatch(
      /service\.saveOutcome\(/,
    );
  });

  it("has no rule anywhere that turns a good cup into an approval", () => {
    // `approvesOnSave` decided the verdict from the primary outcome. It is
    // gone, and nothing may reintroduce it: liking a cup is not approving a
    // roast, and approving a roast is not choosing the reference.
    const files = [
      ...readdirSync("src", { recursive: true, encoding: "utf8" }).map(
        (entry) => `src/${entry}`,
      ),
      ...readdirSync("api", { recursive: true, encoding: "utf8" }).map(
        (entry) => `api/${entry}`,
      ),
    ].filter(
      (file) =>
        /\.tsx?$/.test(file) &&
        existsSync(file) &&
        !file.startsWith("src/gql/") &&
        file !== "src/test/cutover.test.ts" &&
        // Names it in order to record WHY it must not come back — the same
        // self-reference the sections above exempt themselves for.
        file !== "src/entities/roast/outcome.ts",
    );
    expect(files.filter((file) => /approvesOnSave/.test(readFileSync(file, "utf8")))).toEqual(
      [],
    );
    // And the file that documents the removal still documents it.
    expect(readFileSync("src/entities/roast/outcome.ts", "utf8")).toMatch(
      /THERE IS NO RULE HERE THAT APPROVES A ROAST/,
    );

    // The approval that reaches the planner is an explicit, optional block on
    // the request — never derived from the score or the outcome beside it.
    const contracts = readFileSync("src/shared/api/contracts.ts", "utf8");
    expect(contracts).toMatch(/approval: RoastApprovalSchema\.nullable\(\)\.optional\(\)/);
    const handler = readFileSync("api/cupping/rest.ts", "utf8");
    expect(handler).toMatch(/if \(input\.approval\)\s*\n?\s*core\.setApprovalReference/);
  });

  it("gives the planner's approval state exactly one writer", () => {
    const writers = [
      ...readdirSync("api", { recursive: true, encoding: "utf8" }).map(
        (entry) => `api/${entry}`,
      ),
    ].filter(
      (file) =>
        /\.ts$/.test(file) &&
        !/\.test\.ts$/.test(file) &&
        existsSync(file) &&
        /setApprovalReference\(/.test(readFileSync(file, "utf8")),
    );
    // The repository that owns it, and the one route that calls it.
    expect(writers.sort()).toEqual([
      "api/core/sqlite-roast-repository.ts",
      "api/cupping/rest.ts",
    ]);
  });
});

/**
 * PROOF GREEN LOTS HAVE ONE AUTHORITY.
 *
 * A lot's density, moisture, process and origin are PLANNING INPUTS. While the
 * lots screen read them from GraphQL and `resolvePlan` read them from SQLite,
 * the two could differ with nothing on screen to say so — the operator would
 * see 842 g/L and get a plan that had never heard of it. That is not a sync
 * bug to be managed; it is a wrong number waiting to be believed.
 *
 * These assertions are structural because that is the only place the question
 * can be answered: a screen that can still REACH a second store is a screen
 * that will eventually show one.
 */
describe("green lots have one authority", () => {
  const schema = readFileSync("schema.graphql", "utf8");

  // Walked, not listed by git: a rule that stops covering unstaged files stops
  // working exactly when somebody is adding one.
  const productionFiles = [
    ...readdirSync("src/features/green-lots", { recursive: true, encoding: "utf8" })
      .map((entry) => `src/features/green-lots/${entry}`),
    ...readdirSync("src/routes/green-lots", { recursive: true, encoding: "utf8" })
      .map((entry) => `src/routes/green-lots/${entry}`),
  ].filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file));

  it("has green lot screens to check", () => {
    expect(productionFiles.length).toBeGreaterThan(4);
    expect(productionFiles).toContain(
      "src/features/green-lots/components/green-lot-sheet.tsx",
    );
  });

  it("keeps every green lot screen off GraphQL", () => {
    const offenders = productionFiles.filter((file) =>
      /@apollo\/client|\bgraphql\s*\(/.test(readFileSync(file, "utf8")),
    );
    expect(offenders).toEqual([]);
    expect(existsSync("src/features/green-lots/graphql/green-lots.graphql.ts")).toBe(
      false,
    );
  });

  it("puts no planning-relevant lot field on the GraphQL type at all", () => {
    // The strongest form of the guarantee: GraphQL cannot serve a measurement
    // because it no longer has one to serve. Asserted on the TYPE, because
    // `processSlugs` survives as a roast filter argument and that is not a lot.
    const type = /type GreenLot \{[^}]*\}/.exec(schema)?.[0] ?? "";
    expect(type).toContain("stats");
    for (const field of [
      "densityGramsPerLitre",
      "moisturePct",
      "processSlug",
      "remainingGrams",
      "origin",
      "producer",
      "variety",
      "arrivalDate",
    ])
      expect(type).not.toContain(field);

    for (const gone of [
      "GreenLotInput",
      "createGreenLot",
      "updateGreenLot",
      "processVocabulary",
      "densityGramsPerLitre",
      "moisturePct",
    ])
      expect(schema).not.toContain(gone);
    // And the detail query the sheet used is gone with it.
    expect(schema).not.toMatch(/greenLot\(id: ID!\)/);
  });

  it("reads lots and resolves plans from the same repository", () => {
    // One table, one file. If a second lot store ever appears, the planner and
    // the screen can disagree again — so the repository is named here.
    const planning = readFileSync("api/catalogue/rest.ts", "utf8");
    expect(planning).toMatch(/lotById: \(id\) => core\.planningLots\(\)/);
    const lots = readFileSync("api/lots/sqlite-lot-repository.ts", "utf8");
    expect(lots).toMatch(/FROM green_lots/);
    expect(readFileSync("api/core/sqlite-roast-repository.ts", "utf8")).toMatch(
      /FROM green_lots/,
    );
  });

  it("keeps the lot feature's data access on the typed REST client", () => {
    const hooks = readFileSync(
      "src/features/green-lots/hooks/use-green-lots.ts",
      "utf8",
    );
    for (const call of ["api.lots(", "api.lot(", "api.createLot(", "api.patchLot("])
      expect(hooks).toContain(call);
    // No shadow copy of a lot's measurements anywhere in the feature.
    for (const file of productionFiles)
      expect(readFileSync(file, "utf8")).not.toMatch(
        /densityGramsPerLitre\s*[:=]\s*\d/,
      );
  });
});

/**
 * A LAYOUT INVARIANT, asserted in source because jsdom cannot see overlap.
 *
 * An explicit `min-height` REPLACES a flex item's automatic minimum size. That
 * automatic size is what normally stops a column flex child shrinking below its
 * content — so adding `min-h-[…]` to hold a block steady silently converts it
 * into permission to compress. In the needs-a-choice plan state the affected
 * section's content ran several hundred pixels tall, was squashed to 52, and
 * its text overlapped every section beneath it.
 *
 * The pairing is the fix: a min-height on a flex child travels with `shrink-0`.
 */
describe("an explicit min-height never doubles as licence to shrink", () => {
  const componentFiles = execSync(
    "git ls-files 'src/features/**/*.tsx' 'src/shared/**/*.tsx'",
    { cwd: process.cwd(), encoding: "utf8" },
  )
    .split("\n")
    .filter((file) => file && !file.endsWith(".test.tsx") && existsSync(file));

  it("pairs every pixel min-h on a flex block with shrink-0", () => {
    const offenders: string[] = [];
    for (const file of componentFiles) {
      for (const line of readFileSync(file, "utf8").split("\n")) {
        // PIXEL min-heights only. A viewport-relative one — `min-h-[60vh]` on
        // an error screen — is a standalone region establishing its own height,
        // not a content block inside a stack that something else can compress.
        // The costly case is the second kind.
        if (!/min-h-\[\d+px\]/.test(line)) continue;
        if (/\bgrid\b/.test(line)) continue;
        if (!/\bflex\b/.test(line)) continue;
        if (!/shrink-0/.test(line)) offenders.push(`${file}: ${line.trim()}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
