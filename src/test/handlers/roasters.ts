import {
  createRoaster,
  deleteRoaster,
  queryRoaster,
  queryRoasters,
  queryMachineBatchProfiles,
  updateRoaster,
} from "../db";

/**
 * Roasters — the vertical slice the scaffold builds first (§8), so this is the
 * one handler set that has to be right before anything else is worth porting.
 */
export const roasterResolvers = {
  roasters: () => queryRoasters(),
  machineBatchProfiles: (args: { machineId: string }) =>
    queryMachineBatchProfiles(args.machineId),
  roaster: (args: { id: string }) => queryRoaster(args.id),

  createRoaster: (args: {
    input: { name: string; type?: string | null; active?: boolean | null };
  }) => createRoaster(args.input),

  updateRoaster: (args: {
    id: string;
    input: { name: string; type?: string | null; active?: boolean | null };
  }) => updateRoaster(args.id, args.input),

  // Throws when the roaster still has roasts attached — that rejection is a
  // real GraphQL error, and the roasters page is expected to render it.
  deleteRoaster: (args: { id: string }) => deleteRoaster(args.id),
};
