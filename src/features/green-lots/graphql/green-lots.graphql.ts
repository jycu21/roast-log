import { graphql } from "../../../gql";
import type { GreenLotSort, GreenLotSortField } from "../../../gql/graphql";

/** This feature's only door onto the generated types (§2). */
export type { GreenLotSort, GreenLotSortField };

export const GreenLotFieldsFragment = graphql(`
  fragment GreenLotFields on GreenLot {
    id
    name
    slug
    origin
    producer
    variety
    altitude
    arrivalDate
    process
    processSlug
    remainingGrams
    densityGramsPerLitre
    moisturePct
    heatTolerance
    toleranceConfidence
    densityGramsPerLitre
    moisturePct
    heatTolerance
    toleranceConfidence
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
`);

export const GreenLotListQuery = graphql(`
  query GreenLotList($sort: GreenLotSort) {
    greenLots(sort: $sort) {
      ...GreenLotFields
    }
  }
`);

export const GreenLotDetailQuery = graphql(`
  query GreenLotDetail($id: ID!) {
    greenLot(id: $id) {
      ...GreenLotFields
    }
    processVocabulary {
      slug
      label
    }
  }
`);

export const CreateGreenLotMutation = graphql(`
  mutation CreateGreenLot($input: GreenLotInput!) {
    createGreenLot(input: $input) {
      greenLot {
        ...GreenLotFields
      }
    }
  }
`);

export const UpdateGreenLotMutation = graphql(`
  mutation UpdateGreenLot($id: ID!, $input: GreenLotInput!) {
    updateGreenLot(id: $id, input: $input) {
      greenLot {
        ...GreenLotFields
      }
      # Renaming a lot changes what every roast under it displays. The API
      # returns them so the cache can patch in place — no refetching the log.
      affectedRoasts {
        id
        greenLot {
          id
          name
          slug
        }
      }
    }
  }
`);
