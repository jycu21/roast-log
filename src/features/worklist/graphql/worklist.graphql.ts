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
          heatTolerance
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

    # The two panels under the board. Both answer "how is this going" rather
    # than "what do I do next", which is why they sit below the board on this
    # page instead of on the log.
    roasts(filter: { status: [CUPPED] }, first: 6) {
      edges {
        node {
          id
          batch
          dtrPct
          greenLot {
            id
            name
          }
          cupping {
            total
          }
        }
      }
    }

    greenLots {
      id
      name
      stats {
        averageScore
      }
    }
  }
`);
