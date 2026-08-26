import { graphql } from "../../../gql";
import type {
  LogRoastMutation as LogRoastData,
  RoastFilter,
  RoastSort,
  RoastSortField as GqlRoastSortField,
  RoastStatus,
  SortDirection,
} from "../../../gql/graphql";

/**
 * Roast log documents.
 *
 * This module is also the feature's only door onto `src/gql` (§2 boundary
 * rule), so the generated input types the query layer needs are re-exported
 * from here rather than imported directly by lib/ or components/.
 *
 * Codegen emits the schema's enums as string-literal unions, so these are all
 * type-only — there is no runtime enum object to import.
 */
export type {
  LogRoastData,
  RoastFilter,
  RoastSort,
  GqlRoastSortField,
  RoastStatus,
  SortDirection,
};

/**
 * The persistent nav's counter: "14 roasts · 1 ready to cup".
 *
 * Deliberately built from facet counts rather than `roasts(first: 0)`. The
 * roast list field is keyed on filter + sort (§3), so an unfiltered
 * `roasts(first: 0)` would share a cache entry with the table's own unfiltered
 * query and overwrite its edges with an empty page. Facets are a different
 * field, so the shell and the table cannot collide.
 */
export const ShellStatsQuery = graphql(`
  query ShellStats {
    roastFilterFacets {
      statuses {
        value
        label
        count
      }
    }
  }
`);

export const RoastRowFragment = graphql(`
  fragment RoastRow on Roast {
    id
    batch
    roastDate
    status
    greenLot {
      id
      name
      slug
      origin
      process
      processSlug
      heatTolerance
    }
    roaster {
      id
      name
    }
    greenInGrams
    roastedOutGrams
    firstCrackSeconds
    dropSeconds
    dryEndSeconds
    dryEndTempC
    turningPointSeconds
    chargeTempC
    weightLossPct
    developmentSeconds
    totalSeconds
    dtrPct
    cupping {
      total
    }
  }
`);

export const RoastDetailFragment = graphql(`
  fragment RoastDetail on Roast {
    ...RoastRow
    turningPointTempC
    firstCrackTempC
    dropTempC
    deltaBtC
    execution
    cuppingVerdict
    isReference
    plan {
      heatTolerance
      cupGoal
      chargeTempC { low high display }
      drying { low high display }
      maillard { low high display }
      firstCrackProjected { low high display }
      development { low high display }
      deltaBtC { low high display }
      referenceRoast {
        id
        batch
        turningPointSeconds
        dryEndSeconds
        firstCrackSeconds
        dropSeconds
        chargeTempC
        firstCrackTempC
        dropTempC
        greenLot {
          id
          name
        }
      }
    }
    advisor {
      ruleId
      header
      text
      tag
      state
    }
    curvePhotoUrl
    notes
    tastingNotes
    cupping {
      fragranceAroma
      flavour
      aftertaste
      acidity
      body
      balance
      overall
      judgedTotal
      baseScore
      total
      cuppedAt
      primaryOutcome
      secondaryOutcome
      versusPrevious
    }
  }
`);

export const RoastListQuery = graphql(`
  query RoastList(
    $filter: RoastFilter
    $sort: RoastSort
    $first: Int
    $after: String
  ) {
    roasts(filter: $filter, sort: $sort, first: $first, after: $after) {
      totalCount
      unfilteredCount
      pageInfo {
        hasNextPage
        endCursor
      }
      edges {
        cursor
        node {
          ...RoastRow
        }
      }
    }
  }
`);

export const RoastDetailQuery = graphql(`
  query RoastDetailById($id: ID!) {
    roast(id: $id) {
      ...RoastDetail
    }
  }
`);

/**
 * Every scored batch of one lot — the "same bean, other batches" comparison in
 * the detail pane, and the numbers behind its rank line.
 *
 * Its own query rather than a nested field: the pane needs siblings of the
 * SELECTED roast, which is one lot, not the whole page's worth of lots.
 */
export const RoastSiblingsQuery = graphql(`
  query RoastSiblings($lotSlug: String!) {
    roasts(filter: { lotSlugs: [$lotSlug] }, first: 100) {
      edges {
        node {
          id
          batch
          dtrPct
          cupping {
            total
          }
        }
      }
    }
  }
`);

export const RoastFacetsQuery = graphql(`
  query RoastFacets {
    roastFilterFacets {
      lots {
        value
        label
        count
      }
      processes {
        value
        label
        count
      }
      roasters {
        value
        label
        count
      }
      origins {
        value
        label
        count
      }
      batchSizes {
        value
        label
        count
      }
      statuses {
        value
        label
        count
      }
    }
  }
`);

/**
 * Options for the quick-entry picker.
 *
 * The green-lots feature has its own version of the lot query, and that
 * duplication is the point: features never import each other (§2). Apollo
 * normalises both into the same cached entities.
 *
 * `origin` and `process` are here for the picker's meta line ("Ethiopia ·
 * Washed"); `nextBatch` for the badge. No roasters: the design's quick entry
 * has no roaster field — see the note on QuickEntry.
 */
export const RoastEntryOptionsQuery = graphql(`
  query RoastEntryOptions {
    nextBatch
    greenLots {
      id
      name
      slug
      origin
      process
      remainingGrams
      heatTolerance
      toleranceConfidence
    }
  }
`);

/**
 * Options for the edit form, which is where a roast acquires everything quick
 * entry deliberately skipped — including which machine it came off.
 */
export const RoastEditOptionsQuery = graphql(`
  query RoastEditOptions {
    greenLots {
      id
      name
      slug
      process
      remainingGrams
    }
    roasters {
      id
      name
      active
    }
  }
`);

export const LogRoastMutation = graphql(`
  mutation LogRoast($input: LogRoastInput!) {
    logRoast(input: $input) {
      roast {
        ...RoastDetail
      }
      greenLot {
        id
        remainingGrams
        stats {
          roastCount
          scoredCount
          averageScore
          bestScore
          bestBatch
          spread
          lastRoastedAt
        }
      }
      roaster {
        id
        roastCount
        lastUsedAt
      }
      removedWorkItemId
      createdWorkItem {
        id
        kind
        note
        roast {
          ...RoastRow
        }
      }
    }
  }
`);

export const UpdateRoastMutation = graphql(`
  mutation UpdateRoast($input: UpdateRoastInput!) {
    updateRoast(input: $input) {
      roast {
        ...RoastDetail
      }
      greenLot {
        id
        remainingGrams
        stats {
          roastCount
          scoredCount
          averageScore
          bestScore
          bestBatch
          spread
          lastRoastedAt
        }
      }
      removedWorkItemId
      createdWorkItem {
        id
        kind
        note
        roast {
          ...RoastRow
        }
      }
    }
  }
`);

/**
 * Execution and advisor state are their own mutations rather than fields on
 * updateRoast: they are single-value judgements the user makes from the detail
 * pane without opening the form, and folding them into the form's save would
 * mean a stray keystroke in a temperature box could ride along with them.
 */
export const SetRoastExecutionMutation = graphql(`
  mutation SetRoastExecution($input: SetRoastExecutionInput!) {
    setRoastExecution(input: $input) {
      roast {
        id
        execution
        advisor {
          ruleId
          header
          text
          tag
          state
        }
      }
    }
  }
`);

export const SetAdvisorStateMutation = graphql(`
  mutation SetAdvisorState($input: SetAdvisorStateInput!) {
    setAdvisorState(input: $input) {
      roast {
        id
        advisor {
          ruleId
          header
          text
          tag
          state
        }
      }
    }
  }
`);

export const SaveRoastPlanMutation = graphql(`
  mutation SaveRoastPlan($input: RoastPlanInput!) {
    saveRoastPlan(input: $input) {
      roast {
        id
        plan {
          heatTolerance
          cupGoal
          chargeTempC { low high display }
          drying { low high display }
          maillard { low high display }
          firstCrackProjected { low high display }
          development { low high display }
          deltaBtC { low high display }
          referenceRoast {
            id
            batch
            greenLot {
              id
              name
            }
          }
        }
      }
    }
  }
`);

/** Reference roasts offered as a starting profile on the plan step. */
export const ReferenceRoastsQuery = graphql(`
  query ReferenceRoasts {
    roasts(first: 50) {
      edges {
        node {
          id
          batch
          isReference
          execution
          cuppingVerdict
          dryEndSeconds
          firstCrackSeconds
          dropSeconds
          greenLot {
            id
            name
          }
        }
      }
    }
  }
`);

/**
 * Machines the plan step can choose from, with their planning capability.
 *
 * `firstRoastHeuristicId` is null for a machine nobody has configured a rule
 * for. It still appears and can still log roasts — the plan step says which of
 * "no profiles" and "no rule" applies rather than one flat "unavailable".
 */
export const PlanMachinesQuery = graphql(`
  query PlanMachines {
    roasters {
      id
      name
      active
      firstRoastHeuristicId
    }
  }
`);

/**
 * One machine's batch profiles.
 *
 * `id` is the identity everything downstream uses. `nominalBatchSizeG` is
 * display and input context only — nothing is handed 800 and left to go and
 * find the profile again.
 */
export const MachineBatchProfilesQuery = graphql(`
  query MachineBatchProfiles($machineId: ID!) {
    machineBatchProfiles(machineId: $machineId) {
      id
      machineId
      nominalBatchSizeG
      revision
      firstRoastHeuristicId
    }
  }
`);

/** Evidence for the plan step's ΔBT row. Never changes the number by itself. */
export const ObservedDeltaBtQuery = graphql(`
  query ObservedDeltaBt(
    $machineBatchProfileId: ID!
    $cupGoal: CupGoal!
    $excludeRoastId: ID
  ) {
    observedDeltaBt(
      machineBatchProfileId: $machineBatchProfileId
      cupGoal: $cupGoal
      excludeRoastId: $excludeRoastId
    ) {
      excludedCount
      approved { n uniqueCoffeeCount values median q1 q3 min max }
      rejectedUnder { n uniqueCoffeeCount values median q1 q3 min max }
      rejectedOver { n uniqueCoffeeCount values median q1 q3 min max }
    }
  }
`);
