import { AppError } from './AppError.js';

export function assertStudioMoodSelection(
  selectedMoodIds: string[],
  activeMoodIds: string[],
  associatedMoodIds: string[],
): void {
  const activeIds = new Set(activeMoodIds);
  const associatedIds = new Set(associatedMoodIds);
  if (selectedMoodIds.some((id) => !activeIds.has(id) || !associatedIds.has(id))) {
    throw AppError.badRequest('One or more selected moods are inactive or not associated with the selected service');
  }
}
