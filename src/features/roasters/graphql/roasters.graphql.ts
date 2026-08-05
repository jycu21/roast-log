import { graphql } from "../../../gql";

/**
 * Roasters — the first vertical slice (§8). Query, list, mutate, cache-update,
 * before any of the harder tabs exist.
 */

export const RoasterFieldsFragment = graphql(`
  fragment RoasterFields on Roaster {
    id
    name
    type
    active
    roastCount
    lastUsedAt
  }
`);

export const RoasterListQuery = graphql(`
  query RoasterList {
    roasters {
      ...RoasterFields
    }
  }
`);

export const RoasterDetailQuery = graphql(`
  query RoasterDetail($id: ID!) {
    roaster(id: $id) {
      ...RoasterFields
    }
  }
`);

export const CreateRoasterMutation = graphql(`
  mutation CreateRoaster($input: RoasterInput!) {
    createRoaster(input: $input) {
      roaster {
        ...RoasterFields
      }
    }
  }
`);

export const UpdateRoasterMutation = graphql(`
  mutation UpdateRoaster($id: ID!, $input: RoasterInput!) {
    updateRoaster(id: $id, input: $input) {
      roaster {
        ...RoasterFields
      }
    }
  }
`);

export const DeleteRoasterMutation = graphql(`
  mutation DeleteRoaster($id: ID!) {
    deleteRoaster(id: $id) {
      deletedRoasterId
    }
  }
`);
