import { graphql } from "../../../gql";

/**
 * The worklist asks the server what needs attention and why. It does not derive
 * "needs details" from a status field — that rule is business logic, and the
 * frontend re-implementing it is how two surfaces start disagreeing.
 */
export const WorkListQuery = graphql(`
  query WorkList {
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
  }
`);
