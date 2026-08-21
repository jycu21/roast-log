import { graphql } from "../../../gql";

/**
 * The cupping sheet's own documents.
 *
 * They overlap with the roast log's — both ask for a Roast — and that is
 * correct: features never import each other (§2). Apollo normalises both into
 * the same cached entity, so the duplication costs a few lines of query text
 * and buys total independence between the two features.
 */

export const CuppingSheetQuery = graphql(`
  query CuppingSheet($roastId: ID!) {
    roast(id: $roastId) {
      id
      batch
      roastDate
      status
      notes
      tastingNotes
      greenLot {
        id
        name
      }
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
    tastingNoteVocabulary
  }
`);

export const RecordCuppingMutation = graphql(`
  mutation RecordCupping($input: RecordCuppingInput!) {
    recordCupping(input: $input) {
      roast {
        id
        status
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
        cuppingVerdict
        advisor {
          ruleId
          header
          text
          tag
          state
        }
      }
      greenLot {
        id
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
    }
  }
`);
