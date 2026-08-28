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
    "\n  fragment RoasterFields on Roaster {\n    id\n    name\n    type\n    active\n    roastCount\n    lastUsedAt\n  }\n": typeof types.RoasterFieldsFragmentDoc,
    "\n  query RoasterList {\n    roasters {\n      ...RoasterFields\n    }\n  }\n": typeof types.RoasterListDocument,
    "\n  query RoasterDetail($id: ID!) {\n    roaster(id: $id) {\n      ...RoasterFields\n    }\n  }\n": typeof types.RoasterDetailDocument,
    "\n  mutation CreateRoaster($input: RoasterInput!) {\n    createRoaster(input: $input) {\n      roaster {\n        ...RoasterFields\n      }\n    }\n  }\n": typeof types.CreateRoasterDocument,
    "\n  mutation UpdateRoaster($id: ID!, $input: RoasterInput!) {\n    updateRoaster(id: $id, input: $input) {\n      roaster {\n        ...RoasterFields\n      }\n    }\n  }\n": typeof types.UpdateRoasterDocument,
    "\n  mutation DeleteRoaster($id: ID!) {\n    deleteRoaster(id: $id) {\n      deletedRoasterId\n    }\n  }\n": typeof types.DeleteRoasterDocument,
    "\n  query WorkList {\n    attention {\n      cupReferenceRoasts {\n        id\n        batch\n        roastDate\n        dtrPct\n        execution\n        cuppingVerdict\n        greenLot {\n          id\n          name\n        }\n      }\n      recheckTolerance {\n        missedCount\n        worstDryDeltaSeconds\n        greenLot {\n          id\n          name\n        }\n      }\n    }\n    workItems {\n      id\n      kind\n      note\n      roast {\n        id\n        batch\n        roastDate\n        status\n        greenLot {\n          id\n          name\n        }\n        roaster {\n          id\n          name\n        }\n      }\n    }\n\n    # Recently cupped is NOT here. It is a roast list, GET /api/roasts already\n    # projects one with the same fields, and asking a second transport for the\n    # same rows is how two surfaces start disagreeing about a roast.\n    #\n    # The board above stays on GraphQL: attention and workItems are the\n    # server's judgement about what needs attention, which the REST roast list\n    # does not answer and this task is not rewriting.\n    greenLots {\n      id\n      name\n      stats {\n        averageScore\n      }\n    }\n  }\n": typeof types.WorkListDocument,
};
const documents: Documents = {
    "\n  fragment RoasterFields on Roaster {\n    id\n    name\n    type\n    active\n    roastCount\n    lastUsedAt\n  }\n": types.RoasterFieldsFragmentDoc,
    "\n  query RoasterList {\n    roasters {\n      ...RoasterFields\n    }\n  }\n": types.RoasterListDocument,
    "\n  query RoasterDetail($id: ID!) {\n    roaster(id: $id) {\n      ...RoasterFields\n    }\n  }\n": types.RoasterDetailDocument,
    "\n  mutation CreateRoaster($input: RoasterInput!) {\n    createRoaster(input: $input) {\n      roaster {\n        ...RoasterFields\n      }\n    }\n  }\n": types.CreateRoasterDocument,
    "\n  mutation UpdateRoaster($id: ID!, $input: RoasterInput!) {\n    updateRoaster(id: $id, input: $input) {\n      roaster {\n        ...RoasterFields\n      }\n    }\n  }\n": types.UpdateRoasterDocument,
    "\n  mutation DeleteRoaster($id: ID!) {\n    deleteRoaster(id: $id) {\n      deletedRoasterId\n    }\n  }\n": types.DeleteRoasterDocument,
    "\n  query WorkList {\n    attention {\n      cupReferenceRoasts {\n        id\n        batch\n        roastDate\n        dtrPct\n        execution\n        cuppingVerdict\n        greenLot {\n          id\n          name\n        }\n      }\n      recheckTolerance {\n        missedCount\n        worstDryDeltaSeconds\n        greenLot {\n          id\n          name\n        }\n      }\n    }\n    workItems {\n      id\n      kind\n      note\n      roast {\n        id\n        batch\n        roastDate\n        status\n        greenLot {\n          id\n          name\n        }\n        roaster {\n          id\n          name\n        }\n      }\n    }\n\n    # Recently cupped is NOT here. It is a roast list, GET /api/roasts already\n    # projects one with the same fields, and asking a second transport for the\n    # same rows is how two surfaces start disagreeing about a roast.\n    #\n    # The board above stays on GraphQL: attention and workItems are the\n    # server's judgement about what needs attention, which the REST roast list\n    # does not answer and this task is not rewriting.\n    greenLots {\n      id\n      name\n      stats {\n        averageScore\n      }\n    }\n  }\n": types.WorkListDocument,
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
export function graphql(source: "\n  query WorkList {\n    attention {\n      cupReferenceRoasts {\n        id\n        batch\n        roastDate\n        dtrPct\n        execution\n        cuppingVerdict\n        greenLot {\n          id\n          name\n        }\n      }\n      recheckTolerance {\n        missedCount\n        worstDryDeltaSeconds\n        greenLot {\n          id\n          name\n        }\n      }\n    }\n    workItems {\n      id\n      kind\n      note\n      roast {\n        id\n        batch\n        roastDate\n        status\n        greenLot {\n          id\n          name\n        }\n        roaster {\n          id\n          name\n        }\n      }\n    }\n\n    # Recently cupped is NOT here. It is a roast list, GET /api/roasts already\n    # projects one with the same fields, and asking a second transport for the\n    # same rows is how two surfaces start disagreeing about a roast.\n    #\n    # The board above stays on GraphQL: attention and workItems are the\n    # server's judgement about what needs attention, which the REST roast list\n    # does not answer and this task is not rewriting.\n    greenLots {\n      id\n      name\n      stats {\n        averageScore\n      }\n    }\n  }\n"): (typeof documents)["\n  query WorkList {\n    attention {\n      cupReferenceRoasts {\n        id\n        batch\n        roastDate\n        dtrPct\n        execution\n        cuppingVerdict\n        greenLot {\n          id\n          name\n        }\n      }\n      recheckTolerance {\n        missedCount\n        worstDryDeltaSeconds\n        greenLot {\n          id\n          name\n        }\n      }\n    }\n    workItems {\n      id\n      kind\n      note\n      roast {\n        id\n        batch\n        roastDate\n        status\n        greenLot {\n          id\n          name\n        }\n        roaster {\n          id\n          name\n        }\n      }\n    }\n\n    # Recently cupped is NOT here. It is a roast list, GET /api/roasts already\n    # projects one with the same fields, and asking a second transport for the\n    # same rows is how two surfaces start disagreeing about a roast.\n    #\n    # The board above stays on GraphQL: attention and workItems are the\n    # server's judgement about what needs attention, which the REST roast list\n    # does not answer and this task is not rewriting.\n    greenLots {\n      id\n      name\n      stats {\n        averageScore\n      }\n    }\n  }\n"];

export function graphql(source: string) {
  return (documents as any)[source] ?? {};
}

export type DocumentType<TDocumentNode extends DocumentNode<any, any>> = TDocumentNode extends DocumentNode<  infer TType,  any>  ? TType  : never;