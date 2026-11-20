// P1-04f-3 (plan §5.1) — what the editor hands over to whatever saves versions of the project. Types only: the editor knows nothing about folders, controllers or registries.
//
// `compose()` reads the CURRENT values of the editor when it is called (through a reference, never a stale closure) and composes the bytes with `composeIfcBytes`, the same
// function «Save IFC» uses, WITHOUT touching the editor's state (nothing is adopted, nothing is marked saved). It returns null when the file cannot be saved from memory (a huge
// file: its bytes are only what the panels read) — never a condensed view.

export interface Snapshot {
  data: Uint8Array
  // False when the standard IFC places could not be written (the own property set still holds every value): the same warning «Save IFC» gives (D24)
  native: boolean
  // The edition of the editor these bytes represent
  edition: number
}

export interface VersionSource {
  // Of the editor session (changes when another file is opened): no baseline and no attempt crosses sessions
  sessionId: string
  // The ONLY identifier the versioned folder card uses: '' when there is no valid GlobalId or the file is huge
  projectId: string
  // False for a huge file
  canCompose: boolean
  // Changes with any input of the composition
  edition: number
  // The real byte length of the editor's source IFC right now (0 for a huge file), read without composing anything: lets the versioned save refuse an oversized source before `compose()` (D28)
  sourceSize: () => number
  compose: () => Snapshot | null
}
