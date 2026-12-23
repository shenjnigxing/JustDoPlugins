import { z } from 'zod';

import { startServer } from '../../../shared/server';

const emptyProject = () => ({
  format: 'everything-3d-project',
  version: 1,
  bytes: '',
  summary: '',
});

startServer(
  'studio3d',
  '3D Studio',
  emptyProject,
  [
    {
      name: 'describe_project',
      description:
        'Describe a saved 3D project: its title, revision and the scene summary stored with it. Use list_documents for the project library and the App tools for the live scene.',
      schema: z.object({ id: z.string().uuid() }),
      readOnly: true,
      run: (input, store) => {
        const document = store.get(String(input.id));
        return {
          id: document.id,
          title: document.title,
          revision: document.revision,
          summary: String(document.data.summary ?? ''),
        };
      },
    },
  ],
);
