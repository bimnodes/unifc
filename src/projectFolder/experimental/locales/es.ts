// P1-04f-2 — EXPERIMENTAL zone: the texts of the experimental card (D26). They travel with the chunk, not in `src/locales/*.json`, so they are not part of the production build.
export const es: Record<string, string> = {
  'folderStore.title': 'Carpeta del proyecto con versiones (experimental)',
  'folderStore.idle': 'La carpeta experimental con versiones aún no está activa en esta compilación: no hay botones y aquí no se guarda nada.',
  'folderStore.unsupported': 'Este navegador no puede abrir carpetas (Firefox, Safari). Todo sigue funcionando como antes: abrir archivos IFC y guardarlos como descarga.',
  'folderStore.noProject': 'Este proyecto no tiene un identificador estable (por ejemplo, un archivo muy grande), así que no se puede vincular una carpeta. El guardado funciona como siempre.',
  'folderStore.other': 'Estado: {phase}',
  'folderStore.note': 'Experimental, solo en compilaciones de desarrollo. No cambia cómo se abren ni se guardan los archivos IFC.',
}
