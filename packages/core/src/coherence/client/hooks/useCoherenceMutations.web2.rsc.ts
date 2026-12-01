'use client';

import useSWRMutation from 'swr/mutation';
import {
  acknowledgeCoherenceAssignmentAction,
  createCoherenceAction,
  deleteCoherenceBySlugAction,
  ensureSignalRoomAction,
  mergeCoherenceTagsAction,
  updateCoherenceSignalBySlugAction,
  updateCoherenceBySlugAction,
} from '../../server/actions';
import {
  CreateCoherenceInput,
  UpdateCoherenceBySlugInput,
  UpdateCoherenceSignalBySlugInput,
} from '../../types';

export const useCoherenceMutationsWeb2Rsc = (authToken?: string | null) => {
  const {
    trigger: createCoherenceMutation,
    reset: resetCreateCoherenceMutation,
    isMutating: isCreatingCoherence,
    error: errorCreateCoherenceMutation,
    data: createdCoherence,
  } = useSWRMutation(
    authToken ? [authToken, 'createCoherence'] : null,
    async ([authToken], { arg }: { arg: CreateCoherenceInput }) =>
      createCoherenceAction(arg, { authToken }),
  );

  const {
    trigger: updateCoherenceBySlugMutation,
    reset: resetUpdateCoherenceBySlugMutation,
    isMutating: isUpdatingCoherence,
    error: errorUpdateCoherenceBySlugMutation,
    data: updatedCoherence,
  } = useSWRMutation(
    authToken ? [authToken, 'updateCoherence'] : null,
    async ([authToken], { arg }: { arg: UpdateCoherenceBySlugInput }) =>
      updateCoherenceBySlugAction(arg, { authToken }),
  );

  const {
    trigger: deleteCoherenceBySlugMutation,
    reset: resetDeleteCoherenceBySlugMutation,
    isMutating: isDeletingCoherence,
    error: errorDeleteCoherenceBySlugMutation,
    data: deletedCoherence,
  } = useSWRMutation(
    authToken ? [authToken, 'deleteCoherence'] : null,
    async ([authToken], { arg }: { arg: { slug: string } }) =>
      deleteCoherenceBySlugAction(arg, { authToken }),
  );

  const {
    trigger: updateCoherenceSignalBySlugMutation,
    reset: resetUpdateCoherenceSignalBySlugMutation,
    isMutating: isUpdatingCoherenceSignal,
    error: errorUpdateCoherenceSignalBySlugMutation,
    data: updatedCoherenceSignal,
  } = useSWRMutation(
    authToken ? [authToken, 'updateCoherenceSignal'] : null,
    async ([authToken], { arg }: { arg: UpdateCoherenceSignalBySlugInput }) =>
      updateCoherenceSignalBySlugAction(arg, { authToken }),
  );

  return {
    createCoherence: createCoherenceMutation,
    resetCreateCoherenceMutation,
    isCreatingCoherence,
    errorCreateCoherenceMutation,
    createdCoherence,

    updateCoherenceBySlug: updateCoherenceBySlugMutation,
    resetUpdateCoherenceBySlugMutation,
    isUpdatingCoherence,
    errorUpdateCoherenceBySlugMutation,
    updatedCoherence,

    updateCoherenceSignalBySlug: updateCoherenceSignalBySlugMutation,
    resetUpdateCoherenceSignalBySlugMutation,
    isUpdatingCoherenceSignal,
    errorUpdateCoherenceSignalBySlugMutation,
    updatedCoherenceSignal,

    mergeCoherenceTags: (arg: {
      spaceSlug: string;
      fromTag: string;
      toTag: string;
    }) =>
      authToken
        ? mergeCoherenceTagsAction(arg, { authToken })
        : Promise.reject(new Error('Authentication required to merge tags')),
    /** The signal's discussion room: the stored one, or one linked now (#2837). */
    ensureSignalRoom: (arg: { slug: string }) =>
      authToken
        ? ensureSignalRoomAction(arg, { authToken })
        : Promise.reject(
            new Error('Authentication required to open a signal discussion'),
          ),
    acknowledgeCoherenceAssignment: (arg: { slug: string }) =>
      authToken
        ? acknowledgeCoherenceAssignmentAction(arg, { authToken })
        : Promise.resolve(null),

    deleteCoherenceBySlug: deleteCoherenceBySlugMutation,
    resetDeleteCoherenceBySlugMutation,
    isDeletingCoherence,
    errorDeleteCoherenceBySlugMutation,
    deletedCoherence,
  };
};
