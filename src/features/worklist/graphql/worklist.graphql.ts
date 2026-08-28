import { graphql } from "../../../gql";

/**
 * The worklist asks the server what needs attention and why. It does not derive
 * "needs details" from a status field — that rule is business logic, and the
 * frontend re-implementing it is how two surfaces start disagreeing.
 */
export const WorkListQuery = graphql(`
  query WorkList {
    attention {
      cupReferenceRoasts {
        id
        batch
        roastDate
        dtrPct
        execution
        cuppingVerdict
        greenLot {
          id
          name
        }
      }
      recheckTolerance {
        missedCount
        worstDryDeltaSeconds
        greenLot {
          id
          name
        }
      }
    }
    workItems {
      id
      kind
      note
      roast {
        id
        batch
        roastDate
        status
        greenLot {
          id
          name
        }
        roaster {
          id
          name
        }
      }
    }

    # Recently cupped is NOT here. It is a roast list, GET /api/roasts already
    # projects one with the same fields, and asking a second transport for the
    # same rows is how two surfaces start disagreeing about a roast.
    #
    # The board above stays on GraphQL: attention and workItems are the
    # server's judgement about what needs attention, which the REST roast list
    # does not answer and this task is not rewriting.
    greenLots {
      id
      name
      stats {
        averageScore
      }
    }
  }
`);
