// P1-04f-2 — EXPERIMENTAL zone: the texts of the experimental card (D26). They travel with the chunk, not in `src/locales/*.json`, so they are not part of the production build.
export const en: Record<string, string> = {
  'folderStore.title': 'Project folder with versions (experimental)',
  'folderStore.idle': 'The experimental folder with versions is not active yet in this build: there are no buttons and nothing is saved here.',
  'folderStore.unsupported': 'This browser cannot open folders (Firefox, Safari). Everything keeps working as before: open IFC files and save them as a download.',
  'folderStore.noProject': 'This project has no stable project identifier (for example a very large file), so no folder can be linked. Saving works as always.',
  'folderStore.other': 'State: {phase}',
  'folderStore.note': 'Experimental, only in development builds. It does not change how IFC files are opened or saved.',
}
