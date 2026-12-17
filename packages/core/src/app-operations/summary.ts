import type { AppOperationType } from '@hypha-platform/storage-postgres';
import type { SpaceCreateStoredInput } from './space-create';

/**
 * What a person approves, as the approval page shows it (#3010): which operation, then its fields,
 * in order. Built on the server from the stored input, one builder per operation type, so every
 * operation is reviewed in the same panel and the page never decides what is shown.
 *
 * A field's `name` and a `choice` are copy keys the page words in the person's language; a `text`
 * is shown as the app sent it (a name, a description).
 */
export type OperationField =
  | { name: string; text: string }
  | { name: string; choice: string };

export type OperationSummary = {
  operation: AppOperationType;
  fields: OperationField[];
};

const JOIN = ['open', 'token', 'invite', 'other'] as const;
const LEVEL = ['public', 'network', 'organisation', 'space'] as const;

function spaceCreateFields(input: SpaceCreateStoredInput): OperationField[] {
  return [
    { name: 'kind', choice: input.sandbox ? 'kind.sandbox' : 'kind.space' },
    { name: 'title', text: input.title },
    { name: 'description', text: input.description },
    { name: 'slug', text: input.slug },
    { name: 'join', choice: `join.${JOIN[input.joinMethod] ?? 'other'}` },
    { name: 'access', choice: `level.${LEVEL[input.access] ?? 'space'}` },
    {
      name: 'discoverability',
      choice: `level.${LEVEL[input.discoverability] ?? 'space'}`,
    },
  ];
}

export function operationSummary(
  type: AppOperationType,
  input: unknown,
): OperationSummary {
  switch (type) {
    case 'space.create':
      return {
        operation: type,
        fields: spaceCreateFields(input as SpaceCreateStoredInput),
      };
  }
}
