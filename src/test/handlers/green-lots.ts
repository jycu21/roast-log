import {
  createGreenLot,
  queryGreenLot,
  queryGreenLots,
  updateGreenLot,
  type GreenLotInputArgs,
  type GreenLotSortField,
} from "../db";

export const greenLotResolvers = {
  greenLots: (args: {
    sort?: { field: GreenLotSortField; direction: "ASC" | "DESC" } | null;
  }) => queryGreenLots(args.sort),

  greenLot: (args: { id: string }) => queryGreenLot(args.id),

  createGreenLot: (args: { input: GreenLotInputArgs }) =>
    createGreenLot(args.input),

  updateGreenLot: (args: { id: string; input: GreenLotInputArgs }) =>
    updateGreenLot(args.id, args.input),
};
