import { hasInvalidVertex } from '../compute/measure';
import type { AppApi } from './appApi';
import { t, type StringKey } from './i18n';

/** The reasons of a value that needs the specimen's volume, or a side's area: with an invalid vertex neither is a number, however closed the mesh and wherever the plane. */
const OF_THE_MESH: ReadonlySet<string> = new Set<StringKey>(['measure.notClosed', 'sampling.open', 'flake.empty.not_closed', 'retouch.empty.mesh_open', 'symmetry.reason.no_cut']);

/** Why a value is empty, as said on the screen. */
export const reasonText = (api: Pick<AppApi, 'autoMeasurements'>, key: StringKey | string): string => t(OF_THE_MESH.has(key) && hasInvalidVertex(api.autoMeasurements()) ? 'measure.invalidVertex' : key);
