// P1-04f-2 — EXPERIMENTAL zone: the texts of the experimental card (D26). They travel with the chunk, not in `src/locales/*.json`, so they are not part of the production build.
export const de: Record<string, string> = {
  'folderStore.title': 'Projektordner mit Versionen (experimentell)',
  'folderStore.idle': 'Der experimentelle Ordner mit Versionen ist in diesem Build noch nicht aktiv: Es gibt keine Schaltflächen und hier wird nichts gespeichert.',
  'folderStore.unsupported': 'Dieser Browser kann keine Ordner öffnen (Firefox, Safari). Alles funktioniert wie bisher: IFC-Dateien öffnen und als Download speichern.',
  'folderStore.noProject': 'Dieses Projekt hat keine stabile Projektkennung (zum Beispiel eine sehr große Datei), daher kann kein Ordner verknüpft werden. Das Speichern funktioniert wie immer.',
  'folderStore.other': 'Zustand: {phase}',
  'folderStore.note': 'Experimentell, nur in Entwicklungs-Builds. Es ändert nichts daran, wie IFC-Dateien geöffnet oder gespeichert werden.',
}
