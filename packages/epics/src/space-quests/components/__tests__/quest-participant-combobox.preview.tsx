import { createRoot } from 'react-dom/client';
import React from 'react';
import {
  Combobox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@hypha-platform/ui';

const OPTIONS = [
  {
    value: '4',
    label: 'Ada Lovelace',
    searchText: 'ada lovelace ada ada@example.com',
  },
  {
    value: '5',
    label: 'Grace Hopper',
    searchText: 'grace hopper hopper',
  },
];

function Demo() {
  const [role, setRole] = React.useState('');
  return (
    <Dialog open>
      <DialogContent
        hideCloseButton
        data-quest-edit-dialog=""
        className="flex min-h-0 flex-col gap-0 overflow-visible p-0"
      >
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <DialogTitle>Edit participants</DialogTitle>
          <DialogDescription>
            Who is on this quest, and what concrete outcomes each person owns
          </DialogDescription>
          <div data-testid="quest-edit-dialog-body">
            <label>
              BEFORE
              <input data-testid="quest-preceding-field" />
            </label>
            <label>
              PERSON
              <Combobox
                options={OPTIONS}
                placeholder="Choose or search a participant…"
                searchPlaceholder="Search participants…"
                emptyListMessage="No participants found."
                allowEmptyChoice={false}
              />
            </label>
            <label>
              ROLE
              <input
                data-testid="quest-new-participant-role"
                value={role}
                onChange={(event) => setRole(event.target.value)}
              />
            </label>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<Demo />);
