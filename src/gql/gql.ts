/* eslint-disable */
import * as types from './graphql';
import type { TypedDocumentNode as DocumentNode } from '@graphql-typed-document-node/core';

/**
 * Map of all GraphQL operations in the project.
 *
 * This map has several performance disadvantages:
 * 1. It is not tree-shakeable, so it will include all operations in the project.
 * 2. It is not minifiable, so the string of a GraphQL query will be multiple times inside the bundle.
 * 3. It does not support dead code elimination, so it will add unused operations.
 *
 * Therefore it is highly recommended to use the babel or swc plugin for production.
 * Learn more about it here: https://the-guild.dev/graphql/codegen/plugins/presets/preset-client#reducing-bundle-size
 */
type Documents = {
    "\n  query CuppingSheet($roastId: ID!) {\n    roast(id: $roastId) {\n      id\n      batch\n      roastDate\n      status\n      notes\n      tastingNotes\n      greenLot {\n        id\n        name\n      }\n      cupping {\n        fragranceAroma\n        flavour\n        aftertaste\n        acidity\n        body\n        balance\n        overall\n        judgedTotal\n        baseScore\n        total\n        cuppedAt\n      }\n    }\n    tastingNoteVocabulary\n  }\n": typeof types.CuppingSheetDocument,
    "\n  mutation RecordCupping($input: RecordCuppingInput!) {\n    recordCupping(input: $input) {\n      roast {\n        id\n        status\n        notes\n        tastingNotes\n        cupping {\n          fragranceAroma\n          flavour\n          aftertaste\n          acidity\n          body\n          balance\n          overall\n          judgedTotal\n          baseScore\n          total\n          cuppedAt\n        }\n      }\n      greenLot {\n        id\n        stats {\n          roastCount\n          scoredCount\n          averageScore\n          bestScore\n          bestBatch\n          spread\n          lastRoastedAt\n        }\n      }\n      removedWorkItemId\n    }\n  }\n": typeof types.RecordCuppingDocument,
    "\n  fragment GreenLotFields on GreenLot {\n    id\n    name\n    slug\n    origin\n    producer\n    variety\n    altitude\n    arrivalDate\n    process\n    processSlug\n    remainingGrams\n    stats {\n      roastCount\n      scoredCount\n      averageScore\n      bestScore\n      bestBatch\n      spread\n      lastRoastedAt\n    }\n  }\n": typeof types.GreenLotFieldsFragmentDoc,
    "\n  query GreenLotList($sort: GreenLotSort) {\n    greenLots(sort: $sort) {\n      ...GreenLotFields\n    }\n  }\n": typeof types.GreenLotListDocument,
    "\n  query GreenLotDetail($id: ID!) {\n    greenLot(id: $id) {\n      ...GreenLotFields\n    }\n    processVocabulary {\n      slug\n      label\n    }\n  }\n": typeof types.GreenLotDetailDocument,
    "\n  mutation CreateGreenLot($input: GreenLotInput!) {\n    createGreenLot(input: $input) {\n      greenLot {\n        ...GreenLotFields\n      }\n    }\n  }\n": typeof types.CreateGreenLotDocument,
    "\n  mutation UpdateGreenLot($id: ID!, $input: GreenLotInput!) {\n    updateGreenLot(id: $id, input: $input) {\n      greenLot {\n        ...GreenLotFields\n      }\n      # Renaming a lot changes what every roast under it displays. The API\n      # returns them so the cache can patch in place — no refetching the log.\n      affectedRoasts {\n        id\n        greenLot {\n          id\n          name\n          slug\n        }\n      }\n    }\n  }\n": typeof types.UpdateGreenLotDocument,
    "\n  fragment RoasterFields on Roaster {\n    id\n    name\n    type\n    active\n    roastCount\n    lastUsedAt\n  }\n": typeof types.RoasterFieldsFragmentDoc,
    "\n  query RoasterList {\n    roasters {\n      ...RoasterFields\n    }\n  }\n": typeof types.RoasterListDocument,
    "\n  query RoasterDetail($id: ID!) {\n    roaster(id: $id) {\n      ...RoasterFields\n    }\n  }\n": typeof types.RoasterDetailDocument,
    "\n  mutation CreateRoaster($input: RoasterInput!) {\n    createRoaster(input: $input) {\n      roaster {\n        ...RoasterFields\n      }\n    }\n  }\n": typeof types.CreateRoasterDocument,
    "\n  mutation UpdateRoaster($id: ID!, $input: RoasterInput!) {\n    updateRoaster(id: $id, input: $input) {\n      roaster {\n        ...RoasterFields\n      }\n    }\n  }\n": typeof types.UpdateRoasterDocument,
    "\n  mutation DeleteRoaster($id: ID!) {\n    deleteRoaster(id: $id) {\n      deletedRoasterId\n    }\n  }\n": typeof types.DeleteRoasterDocument,
    "\n  query ShellStats {\n    roastFilterFacets {\n      statuses {\n        value\n        label\n        count\n      }\n    }\n  }\n": typeof types.ShellStatsDocument,
    "\n  fragment RoastRow on Roast {\n    id\n    batch\n    roastDate\n    status\n    greenLot {\n      id\n      name\n      slug\n      origin\n      process\n      processSlug\n    }\n    roaster {\n      id\n      name\n    }\n    greenInGrams\n    roastedOutGrams\n    firstCrackSeconds\n    dropSeconds\n    dryEndSeconds\n    turningPointSeconds\n    chargeTempC\n    weightLossPct\n    developmentSeconds\n    totalSeconds\n    dtrPct\n    cupping {\n      total\n    }\n  }\n": typeof types.RoastRowFragmentDoc,
    "\n  fragment RoastDetail on Roast {\n    ...RoastRow\n    turningPointTempC\n    firstCrackTempC\n    dropTempC\n    curvePhotoUrl\n    notes\n    tastingNotes\n    cupping {\n      fragranceAroma\n      flavour\n      aftertaste\n      acidity\n      body\n      balance\n      overall\n      judgedTotal\n      baseScore\n      total\n      cuppedAt\n    }\n  }\n": typeof types.RoastDetailFragmentDoc,
    "\n  query RoastList(\n    $filter: RoastFilter\n    $sort: RoastSort\n    $first: Int\n    $after: String\n  ) {\n    roasts(filter: $filter, sort: $sort, first: $first, after: $after) {\n      totalCount\n      unfilteredCount\n      pageInfo {\n        hasNextPage\n        endCursor\n      }\n      edges {\n        cursor\n        node {\n          ...RoastRow\n        }\n      }\n    }\n  }\n": typeof types.RoastListDocument,
    "\n  query RoastDetailById($id: ID!) {\n    roast(id: $id) {\n      ...RoastDetail\n    }\n  }\n": typeof types.RoastDetailByIdDocument,
    "\n  query RoastSiblings($lotSlug: String!) {\n    roasts(filter: { lotSlugs: [$lotSlug] }, first: 100) {\n      edges {\n        node {\n          id\n          batch\n          dtrPct\n          cupping {\n            total\n          }\n        }\n      }\n    }\n  }\n": typeof types.RoastSiblingsDocument,
    "\n  query RoastFacets {\n    roastFilterFacets {\n      lots {\n        value\n        label\n        count\n      }\n      processes {\n        value\n        label\n        count\n      }\n      roasters {\n        value\n        label\n        count\n      }\n      origins {\n        value\n        label\n        count\n      }\n      batchSizes {\n        value\n        label\n        count\n      }\n      statuses {\n        value\n        label\n        count\n      }\n    }\n  }\n": typeof types.RoastFacetsDocument,
    "\n  query RoastEntryOptions {\n    greenLots {\n      id\n      name\n      slug\n      process\n      remainingGrams\n    }\n    roasters {\n      id\n      name\n      active\n    }\n  }\n": typeof types.RoastEntryOptionsDocument,
    "\n  mutation LogRoast($input: LogRoastInput!) {\n    logRoast(input: $input) {\n      roast {\n        ...RoastDetail\n      }\n      greenLot {\n        id\n        remainingGrams\n        stats {\n          roastCount\n          scoredCount\n          averageScore\n          bestScore\n          bestBatch\n          spread\n          lastRoastedAt\n        }\n      }\n      roaster {\n        id\n        roastCount\n        lastUsedAt\n      }\n      removedWorkItemId\n      createdWorkItem {\n        id\n        kind\n        note\n        roast {\n          ...RoastRow\n        }\n      }\n    }\n  }\n": typeof types.LogRoastDocument,
    "\n  mutation UpdateRoast($input: UpdateRoastInput!) {\n    updateRoast(input: $input) {\n      roast {\n        ...RoastDetail\n      }\n      greenLot {\n        id\n        remainingGrams\n        stats {\n          roastCount\n          scoredCount\n          averageScore\n          bestScore\n          bestBatch\n          spread\n          lastRoastedAt\n        }\n      }\n      removedWorkItemId\n      createdWorkItem {\n        id\n        kind\n        note\n        roast {\n          ...RoastRow\n        }\n      }\n    }\n  }\n": typeof types.UpdateRoastDocument,
    "\n  query WorkList {\n    workItems {\n      id\n      kind\n      note\n      roast {\n        id\n        batch\n        roastDate\n        status\n        greenLot {\n          id\n          name\n        }\n        roaster {\n          id\n          name\n        }\n      }\n    }\n  }\n": typeof types.WorkListDocument,
};
const documents: Documents = {
    "\n  query CuppingSheet($roastId: ID!) {\n    roast(id: $roastId) {\n      id\n      batch\n      roastDate\n      status\n      notes\n      tastingNotes\n      greenLot {\n        id\n        name\n      }\n      cupping {\n        fragranceAroma\n        flavour\n        aftertaste\n        acidity\n        body\n        balance\n        overall\n        judgedTotal\n        baseScore\n        total\n        cuppedAt\n      }\n    }\n    tastingNoteVocabulary\n  }\n": types.CuppingSheetDocument,
    "\n  mutation RecordCupping($input: RecordCuppingInput!) {\n    recordCupping(input: $input) {\n      roast {\n        id\n        status\n        notes\n        tastingNotes\n        cupping {\n          fragranceAroma\n          flavour\n          aftertaste\n          acidity\n          body\n          balance\n          overall\n          judgedTotal\n          baseScore\n          total\n          cuppedAt\n        }\n      }\n      greenLot {\n        id\n        stats {\n          roastCount\n          scoredCount\n          averageScore\n          bestScore\n          bestBatch\n          spread\n          lastRoastedAt\n        }\n      }\n      removedWorkItemId\n    }\n  }\n": types.RecordCuppingDocument,
    "\n  fragment GreenLotFields on GreenLot {\n    id\n    name\n    slug\n    origin\n    producer\n    variety\n    altitude\n    arrivalDate\n    process\n    processSlug\n    remainingGrams\n    stats {\n      roastCount\n      scoredCount\n      averageScore\n      bestScore\n      bestBatch\n      spread\n      lastRoastedAt\n    }\n  }\n": types.GreenLotFieldsFragmentDoc,
    "\n  query GreenLotList($sort: GreenLotSort) {\n    greenLots(sort: $sort) {\n      ...GreenLotFields\n    }\n  }\n": types.GreenLotListDocument,
    "\n  query GreenLotDetail($id: ID!) {\n    greenLot(id: $id) {\n      ...GreenLotFields\n    }\n    processVocabulary {\n      slug\n      label\n    }\n  }\n": types.GreenLotDetailDocument,
    "\n  mutation CreateGreenLot($input: GreenLotInput!) {\n    createGreenLot(input: $input) {\n      greenLot {\n        ...GreenLotFields\n      }\n    }\n  }\n": types.CreateGreenLotDocument,
    "\n  mutation UpdateGreenLot($id: ID!, $input: GreenLotInput!) {\n    updateGreenLot(id: $id, input: $input) {\n      greenLot {\n        ...GreenLotFields\n      }\n      # Renaming a lot changes what every roast under it displays. The API\n      # returns them so the cache can patch in place — no refetching the log.\n      affectedRoasts {\n        id\n        greenLot {\n          id\n          name\n          slug\n        }\n      }\n    }\n  }\n": types.UpdateGreenLotDocument,
    "\n  fragment RoasterFields on Roaster {\n    id\n    name\n    type\n    active\n    roastCount\n    lastUsedAt\n  }\n": types.RoasterFieldsFragmentDoc,
    "\n  query RoasterList {\n    roasters {\n      ...RoasterFields\n    }\n  }\n": types.RoasterListDocument,
    "\n  query RoasterDetail($id: ID!) {\n    roaster(id: $id) {\n      ...RoasterFields\n    }\n  }\n": types.RoasterDetailDocument,
    "\n  mutation CreateRoaster($input: RoasterInput!) {\n    createRoaster(input: $input) {\n      roaster {\n        ...RoasterFields\n      }\n    }\n  }\n": types.CreateRoasterDocument,
    "\n  mutation UpdateRoaster($id: ID!, $input: RoasterInput!) {\n    updateRoaster(id: $id, input: $input) {\n      roaster {\n        ...RoasterFields\n      }\n    }\n  }\n": types.UpdateRoasterDocument,
    "\n  mutation DeleteRoaster($id: ID!) {\n    deleteRoaster(id: $id) {\n      deletedRoasterId\n    }\n  }\n": types.DeleteRoasterDocument,
    "\n  query ShellStats {\n    roastFilterFacets {\n      statuses {\n        value\n        label\n        count\n      }\n    }\n  }\n": types.ShellStatsDocument,
    "\n  fragment RoastRow on Roast {\n    id\n    batch\n    roastDate\n    status\n    greenLot {\n      id\n      name\n      slug\n      origin\n      process\n      processSlug\n    }\n    roaster {\n      id\n      name\n    }\n    greenInGrams\n    roastedOutGrams\n    firstCrackSeconds\n    dropSeconds\n    dryEndSeconds\n    turningPointSeconds\n    chargeTempC\n    weightLossPct\n    developmentSeconds\n    totalSeconds\n    dtrPct\n    cupping {\n      total\n    }\n  }\n": types.RoastRowFragmentDoc,
    "\n  fragment RoastDetail on Roast {\n    ...RoastRow\n    turningPointTempC\n    firstCrackTempC\n    dropTempC\n    curvePhotoUrl\n    notes\n    tastingNotes\n    cupping {\n      fragranceAroma\n      flavour\n      aftertaste\n      acidity\n      body\n      balance\n      overall\n      judgedTotal\n      baseScore\n      total\n      cuppedAt\n    }\n  }\n": types.RoastDetailFragmentDoc,
    "\n  query RoastList(\n    $filter: RoastFilter\n    $sort: RoastSort\n    $first: Int\n    $after: String\n  ) {\n    roasts(filter: $filter, sort: $sort, first: $first, after: $after) {\n      totalCount\n      unfilteredCount\n      pageInfo {\n        hasNextPage\n        endCursor\n      }\n      edges {\n        cursor\n        node {\n          ...RoastRow\n        }\n      }\n    }\n  }\n": types.RoastListDocument,
    "\n  query RoastDetailById($id: ID!) {\n    roast(id: $id) {\n      ...RoastDetail\n    }\n  }\n": types.RoastDetailByIdDocument,
    "\n  query RoastSiblings($lotSlug: String!) {\n    roasts(filter: { lotSlugs: [$lotSlug] }, first: 100) {\n      edges {\n        node {\n          id\n          batch\n          dtrPct\n          cupping {\n            total\n          }\n        }\n      }\n    }\n  }\n": types.RoastSiblingsDocument,
    "\n  query RoastFacets {\n    roastFilterFacets {\n      lots {\n        value\n        label\n        count\n      }\n      processes {\n        value\n        label\n        count\n      }\n      roasters {\n        value\n        label\n        count\n      }\n      origins {\n        value\n        label\n        count\n      }\n      batchSizes {\n        value\n        label\n        count\n      }\n      statuses {\n        value\n        label\n        count\n      }\n    }\n  }\n": types.RoastFacetsDocument,
    "\n  query RoastEntryOptions {\n    greenLots {\n      id\n      name\n      slug\n      process\n      remainingGrams\n    }\n    roasters {\n      id\n      name\n      active\n    }\n  }\n": types.RoastEntryOptionsDocument,
    "\n  mutation LogRoast($input: LogRoastInput!) {\n    logRoast(input: $input) {\n      roast {\n        ...RoastDetail\n      }\n      greenLot {\n        id\n        remainingGrams\n        stats {\n          roastCount\n          scoredCount\n          averageScore\n          bestScore\n          bestBatch\n          spread\n          lastRoastedAt\n        }\n      }\n      roaster {\n        id\n        roastCount\n        lastUsedAt\n      }\n      removedWorkItemId\n      createdWorkItem {\n        id\n        kind\n        note\n        roast {\n          ...RoastRow\n        }\n      }\n    }\n  }\n": types.LogRoastDocument,
    "\n  mutation UpdateRoast($input: UpdateRoastInput!) {\n    updateRoast(input: $input) {\n      roast {\n        ...RoastDetail\n      }\n      greenLot {\n        id\n        remainingGrams\n        stats {\n          roastCount\n          scoredCount\n          averageScore\n          bestScore\n          bestBatch\n          spread\n          lastRoastedAt\n        }\n      }\n      removedWorkItemId\n      createdWorkItem {\n        id\n        kind\n        note\n        roast {\n          ...RoastRow\n        }\n      }\n    }\n  }\n": types.UpdateRoastDocument,
    "\n  query WorkList {\n    workItems {\n      id\n      kind\n      note\n      roast {\n        id\n        batch\n        roastDate\n        status\n        greenLot {\n          id\n          name\n        }\n        roaster {\n          id\n          name\n        }\n      }\n    }\n  }\n": types.WorkListDocument,
};

/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 *
 *
 * @example
 * ```ts
 * const query = graphql(`query GetUser($id: ID!) { user(id: $id) { name } }`);
 * ```
 *
 * The query argument is unknown!
 * Please regenerate the types.
 */
export function graphql(source: string): unknown;

/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query CuppingSheet($roastId: ID!) {\n    roast(id: $roastId) {\n      id\n      batch\n      roastDate\n      status\n      notes\n      tastingNotes\n      greenLot {\n        id\n        name\n      }\n      cupping {\n        fragranceAroma\n        flavour\n        aftertaste\n        acidity\n        body\n        balance\n        overall\n        judgedTotal\n        baseScore\n        total\n        cuppedAt\n      }\n    }\n    tastingNoteVocabulary\n  }\n"): (typeof documents)["\n  query CuppingSheet($roastId: ID!) {\n    roast(id: $roastId) {\n      id\n      batch\n      roastDate\n      status\n      notes\n      tastingNotes\n      greenLot {\n        id\n        name\n      }\n      cupping {\n        fragranceAroma\n        flavour\n        aftertaste\n        acidity\n        body\n        balance\n        overall\n        judgedTotal\n        baseScore\n        total\n        cuppedAt\n      }\n    }\n    tastingNoteVocabulary\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RecordCupping($input: RecordCuppingInput!) {\n    recordCupping(input: $input) {\n      roast {\n        id\n        status\n        notes\n        tastingNotes\n        cupping {\n          fragranceAroma\n          flavour\n          aftertaste\n          acidity\n          body\n          balance\n          overall\n          judgedTotal\n          baseScore\n          total\n          cuppedAt\n        }\n      }\n      greenLot {\n        id\n        stats {\n          roastCount\n          scoredCount\n          averageScore\n          bestScore\n          bestBatch\n          spread\n          lastRoastedAt\n        }\n      }\n      removedWorkItemId\n    }\n  }\n"): (typeof documents)["\n  mutation RecordCupping($input: RecordCuppingInput!) {\n    recordCupping(input: $input) {\n      roast {\n        id\n        status\n        notes\n        tastingNotes\n        cupping {\n          fragranceAroma\n          flavour\n          aftertaste\n          acidity\n          body\n          balance\n          overall\n          judgedTotal\n          baseScore\n          total\n          cuppedAt\n        }\n      }\n      greenLot {\n        id\n        stats {\n          roastCount\n          scoredCount\n          averageScore\n          bestScore\n          bestBatch\n          spread\n          lastRoastedAt\n        }\n      }\n      removedWorkItemId\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  fragment GreenLotFields on GreenLot {\n    id\n    name\n    slug\n    origin\n    producer\n    variety\n    altitude\n    arrivalDate\n    process\n    processSlug\n    remainingGrams\n    stats {\n      roastCount\n      scoredCount\n      averageScore\n      bestScore\n      bestBatch\n      spread\n      lastRoastedAt\n    }\n  }\n"): (typeof documents)["\n  fragment GreenLotFields on GreenLot {\n    id\n    name\n    slug\n    origin\n    producer\n    variety\n    altitude\n    arrivalDate\n    process\n    processSlug\n    remainingGrams\n    stats {\n      roastCount\n      scoredCount\n      averageScore\n      bestScore\n      bestBatch\n      spread\n      lastRoastedAt\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query GreenLotList($sort: GreenLotSort) {\n    greenLots(sort: $sort) {\n      ...GreenLotFields\n    }\n  }\n"): (typeof documents)["\n  query GreenLotList($sort: GreenLotSort) {\n    greenLots(sort: $sort) {\n      ...GreenLotFields\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query GreenLotDetail($id: ID!) {\n    greenLot(id: $id) {\n      ...GreenLotFields\n    }\n    processVocabulary {\n      slug\n      label\n    }\n  }\n"): (typeof documents)["\n  query GreenLotDetail($id: ID!) {\n    greenLot(id: $id) {\n      ...GreenLotFields\n    }\n    processVocabulary {\n      slug\n      label\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CreateGreenLot($input: GreenLotInput!) {\n    createGreenLot(input: $input) {\n      greenLot {\n        ...GreenLotFields\n      }\n    }\n  }\n"): (typeof documents)["\n  mutation CreateGreenLot($input: GreenLotInput!) {\n    createGreenLot(input: $input) {\n      greenLot {\n        ...GreenLotFields\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation UpdateGreenLot($id: ID!, $input: GreenLotInput!) {\n    updateGreenLot(id: $id, input: $input) {\n      greenLot {\n        ...GreenLotFields\n      }\n      # Renaming a lot changes what every roast under it displays. The API\n      # returns them so the cache can patch in place — no refetching the log.\n      affectedRoasts {\n        id\n        greenLot {\n          id\n          name\n          slug\n        }\n      }\n    }\n  }\n"): (typeof documents)["\n  mutation UpdateGreenLot($id: ID!, $input: GreenLotInput!) {\n    updateGreenLot(id: $id, input: $input) {\n      greenLot {\n        ...GreenLotFields\n      }\n      # Renaming a lot changes what every roast under it displays. The API\n      # returns them so the cache can patch in place — no refetching the log.\n      affectedRoasts {\n        id\n        greenLot {\n          id\n          name\n          slug\n        }\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  fragment RoasterFields on Roaster {\n    id\n    name\n    type\n    active\n    roastCount\n    lastUsedAt\n  }\n"): (typeof documents)["\n  fragment RoasterFields on Roaster {\n    id\n    name\n    type\n    active\n    roastCount\n    lastUsedAt\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query RoasterList {\n    roasters {\n      ...RoasterFields\n    }\n  }\n"): (typeof documents)["\n  query RoasterList {\n    roasters {\n      ...RoasterFields\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query RoasterDetail($id: ID!) {\n    roaster(id: $id) {\n      ...RoasterFields\n    }\n  }\n"): (typeof documents)["\n  query RoasterDetail($id: ID!) {\n    roaster(id: $id) {\n      ...RoasterFields\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CreateRoaster($input: RoasterInput!) {\n    createRoaster(input: $input) {\n      roaster {\n        ...RoasterFields\n      }\n    }\n  }\n"): (typeof documents)["\n  mutation CreateRoaster($input: RoasterInput!) {\n    createRoaster(input: $input) {\n      roaster {\n        ...RoasterFields\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation UpdateRoaster($id: ID!, $input: RoasterInput!) {\n    updateRoaster(id: $id, input: $input) {\n      roaster {\n        ...RoasterFields\n      }\n    }\n  }\n"): (typeof documents)["\n  mutation UpdateRoaster($id: ID!, $input: RoasterInput!) {\n    updateRoaster(id: $id, input: $input) {\n      roaster {\n        ...RoasterFields\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation DeleteRoaster($id: ID!) {\n    deleteRoaster(id: $id) {\n      deletedRoasterId\n    }\n  }\n"): (typeof documents)["\n  mutation DeleteRoaster($id: ID!) {\n    deleteRoaster(id: $id) {\n      deletedRoasterId\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query ShellStats {\n    roastFilterFacets {\n      statuses {\n        value\n        label\n        count\n      }\n    }\n  }\n"): (typeof documents)["\n  query ShellStats {\n    roastFilterFacets {\n      statuses {\n        value\n        label\n        count\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  fragment RoastRow on Roast {\n    id\n    batch\n    roastDate\n    status\n    greenLot {\n      id\n      name\n      slug\n      origin\n      process\n      processSlug\n    }\n    roaster {\n      id\n      name\n    }\n    greenInGrams\n    roastedOutGrams\n    firstCrackSeconds\n    dropSeconds\n    dryEndSeconds\n    turningPointSeconds\n    chargeTempC\n    weightLossPct\n    developmentSeconds\n    totalSeconds\n    dtrPct\n    cupping {\n      total\n    }\n  }\n"): (typeof documents)["\n  fragment RoastRow on Roast {\n    id\n    batch\n    roastDate\n    status\n    greenLot {\n      id\n      name\n      slug\n      origin\n      process\n      processSlug\n    }\n    roaster {\n      id\n      name\n    }\n    greenInGrams\n    roastedOutGrams\n    firstCrackSeconds\n    dropSeconds\n    dryEndSeconds\n    turningPointSeconds\n    chargeTempC\n    weightLossPct\n    developmentSeconds\n    totalSeconds\n    dtrPct\n    cupping {\n      total\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  fragment RoastDetail on Roast {\n    ...RoastRow\n    turningPointTempC\n    firstCrackTempC\n    dropTempC\n    curvePhotoUrl\n    notes\n    tastingNotes\n    cupping {\n      fragranceAroma\n      flavour\n      aftertaste\n      acidity\n      body\n      balance\n      overall\n      judgedTotal\n      baseScore\n      total\n      cuppedAt\n    }\n  }\n"): (typeof documents)["\n  fragment RoastDetail on Roast {\n    ...RoastRow\n    turningPointTempC\n    firstCrackTempC\n    dropTempC\n    curvePhotoUrl\n    notes\n    tastingNotes\n    cupping {\n      fragranceAroma\n      flavour\n      aftertaste\n      acidity\n      body\n      balance\n      overall\n      judgedTotal\n      baseScore\n      total\n      cuppedAt\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query RoastList(\n    $filter: RoastFilter\n    $sort: RoastSort\n    $first: Int\n    $after: String\n  ) {\n    roasts(filter: $filter, sort: $sort, first: $first, after: $after) {\n      totalCount\n      unfilteredCount\n      pageInfo {\n        hasNextPage\n        endCursor\n      }\n      edges {\n        cursor\n        node {\n          ...RoastRow\n        }\n      }\n    }\n  }\n"): (typeof documents)["\n  query RoastList(\n    $filter: RoastFilter\n    $sort: RoastSort\n    $first: Int\n    $after: String\n  ) {\n    roasts(filter: $filter, sort: $sort, first: $first, after: $after) {\n      totalCount\n      unfilteredCount\n      pageInfo {\n        hasNextPage\n        endCursor\n      }\n      edges {\n        cursor\n        node {\n          ...RoastRow\n        }\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query RoastDetailById($id: ID!) {\n    roast(id: $id) {\n      ...RoastDetail\n    }\n  }\n"): (typeof documents)["\n  query RoastDetailById($id: ID!) {\n    roast(id: $id) {\n      ...RoastDetail\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query RoastSiblings($lotSlug: String!) {\n    roasts(filter: { lotSlugs: [$lotSlug] }, first: 100) {\n      edges {\n        node {\n          id\n          batch\n          dtrPct\n          cupping {\n            total\n          }\n        }\n      }\n    }\n  }\n"): (typeof documents)["\n  query RoastSiblings($lotSlug: String!) {\n    roasts(filter: { lotSlugs: [$lotSlug] }, first: 100) {\n      edges {\n        node {\n          id\n          batch\n          dtrPct\n          cupping {\n            total\n          }\n        }\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query RoastFacets {\n    roastFilterFacets {\n      lots {\n        value\n        label\n        count\n      }\n      processes {\n        value\n        label\n        count\n      }\n      roasters {\n        value\n        label\n        count\n      }\n      origins {\n        value\n        label\n        count\n      }\n      batchSizes {\n        value\n        label\n        count\n      }\n      statuses {\n        value\n        label\n        count\n      }\n    }\n  }\n"): (typeof documents)["\n  query RoastFacets {\n    roastFilterFacets {\n      lots {\n        value\n        label\n        count\n      }\n      processes {\n        value\n        label\n        count\n      }\n      roasters {\n        value\n        label\n        count\n      }\n      origins {\n        value\n        label\n        count\n      }\n      batchSizes {\n        value\n        label\n        count\n      }\n      statuses {\n        value\n        label\n        count\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query RoastEntryOptions {\n    greenLots {\n      id\n      name\n      slug\n      process\n      remainingGrams\n    }\n    roasters {\n      id\n      name\n      active\n    }\n  }\n"): (typeof documents)["\n  query RoastEntryOptions {\n    greenLots {\n      id\n      name\n      slug\n      process\n      remainingGrams\n    }\n    roasters {\n      id\n      name\n      active\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation LogRoast($input: LogRoastInput!) {\n    logRoast(input: $input) {\n      roast {\n        ...RoastDetail\n      }\n      greenLot {\n        id\n        remainingGrams\n        stats {\n          roastCount\n          scoredCount\n          averageScore\n          bestScore\n          bestBatch\n          spread\n          lastRoastedAt\n        }\n      }\n      roaster {\n        id\n        roastCount\n        lastUsedAt\n      }\n      removedWorkItemId\n      createdWorkItem {\n        id\n        kind\n        note\n        roast {\n          ...RoastRow\n        }\n      }\n    }\n  }\n"): (typeof documents)["\n  mutation LogRoast($input: LogRoastInput!) {\n    logRoast(input: $input) {\n      roast {\n        ...RoastDetail\n      }\n      greenLot {\n        id\n        remainingGrams\n        stats {\n          roastCount\n          scoredCount\n          averageScore\n          bestScore\n          bestBatch\n          spread\n          lastRoastedAt\n        }\n      }\n      roaster {\n        id\n        roastCount\n        lastUsedAt\n      }\n      removedWorkItemId\n      createdWorkItem {\n        id\n        kind\n        note\n        roast {\n          ...RoastRow\n        }\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation UpdateRoast($input: UpdateRoastInput!) {\n    updateRoast(input: $input) {\n      roast {\n        ...RoastDetail\n      }\n      greenLot {\n        id\n        remainingGrams\n        stats {\n          roastCount\n          scoredCount\n          averageScore\n          bestScore\n          bestBatch\n          spread\n          lastRoastedAt\n        }\n      }\n      removedWorkItemId\n      createdWorkItem {\n        id\n        kind\n        note\n        roast {\n          ...RoastRow\n        }\n      }\n    }\n  }\n"): (typeof documents)["\n  mutation UpdateRoast($input: UpdateRoastInput!) {\n    updateRoast(input: $input) {\n      roast {\n        ...RoastDetail\n      }\n      greenLot {\n        id\n        remainingGrams\n        stats {\n          roastCount\n          scoredCount\n          averageScore\n          bestScore\n          bestBatch\n          spread\n          lastRoastedAt\n        }\n      }\n      removedWorkItemId\n      createdWorkItem {\n        id\n        kind\n        note\n        roast {\n          ...RoastRow\n        }\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query WorkList {\n    workItems {\n      id\n      kind\n      note\n      roast {\n        id\n        batch\n        roastDate\n        status\n        greenLot {\n          id\n          name\n        }\n        roaster {\n          id\n          name\n        }\n      }\n    }\n  }\n"): (typeof documents)["\n  query WorkList {\n    workItems {\n      id\n      kind\n      note\n      roast {\n        id\n        batch\n        roastDate\n        status\n        greenLot {\n          id\n          name\n        }\n        roaster {\n          id\n          name\n        }\n      }\n    }\n  }\n"];

export function graphql(source: string) {
  return (documents as any)[source] ?? {};
}

export type DocumentType<TDocumentNode extends DocumentNode<any, any>> = TDocumentNode extends DocumentNode<  infer TType,  any>  ? TType  : never;