import type { SpaceContextWriteError } from '../space-context/server';
import { failure, type Failure } from '../access/failure';

/** Map a Compass mutation refusal to the feature Failure the MCP edge already knows. */
export function compassWriteFailure(error: SpaceContextWriteError): Failure {
  switch (error) {
    case 'not_found':
      return failure('not_found', 'Not found');
    case 'on_voting':
      return failure('conflict', 'This section is on voting.', {
        field: 'on_voting',
      });
    case 'removed':
      return failure('conflict', 'This section was removed.', {
        field: 'removed',
      });
    case 'invalid_title':
      return failure('invalid_input', 'The title was not accepted.', {
        field: 'title',
      });
    case 'duplicate_title':
      return failure('invalid_input', 'That title is already used.', {
        field: 'title',
      });
    case 'not_allowed':
      return failure('forbidden', 'That change is not allowed.', {
        field: 'section',
      });
  }
}
