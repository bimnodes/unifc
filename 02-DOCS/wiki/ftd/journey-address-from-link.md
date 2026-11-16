---
author: bimnodes
branch: feature/journey-address-from-link
status: in-review
---

# «Crear proyecto»: dirección desde un enlace de Google Maps, enlaces cortos y márgenes

## Intent
Retoques de la primera pantalla (nombre + dirección + mapa) tras probarla: márgenes iguales, título y descripción del bloque de dirección, mapa inicial en el país del usuario, rellenar la dirección desde un enlace pegado, y aceptar los enlaces cortos que da el botón Compartir de Google Maps.

## Decisión
El usuario pidió que el mapa fuera bidireccional (clic en el mapa → pregunta y rellena la dirección). El embed gratuito de Google no deja leer clics ni coordenadas desde la página (iframe de otro origen), y un mapa propio de Google necesita clave de API con facturación. Se eligió **mantener el embed de Google**: la bidireccionalidad queda en el lado del enlace (pegar un enlace de Google Maps rellena la dirección). El clic en el mapa no es posible sin cambiar de mapa (OpenStreetMap, o Google con clave).

## Scope
- **Márgenes**: título, campos y el campo del enlace forman un bloque con la misma distancia arriba y abajo respecto a la imagen de la derecha (34 px mínimo; la imagen crece con el bloque en pantallas bajas y la pantalla hace scroll). Medido: 34 / 34 con 850 px y con 700 px de alto.
- **«Wo wird gebaut?»** con el mismo tamaño que el primer título, y debajo una descripción: indica una dirección o pega un enlace de Google Maps; el mapa muestra el lugar.
- **Mapa inicial**: el país del usuario, por la región de los idiomas del navegador (`de-AT` → Österreich), y si no la hay, por el idioma de la app. No se pide la ubicación del navegador.
- **Mapa según lo último tocado**: si se escribe en las casillas, el mapa sigue la dirección; si se pega un enlace, sigue el enlace (`mapSource`).
- **Enlace pegado → rellenar**: tras una pausa se busca la dirección del lugar (Nominatim de OpenStreetMap: coordenadas → dirección, o nombre → dirección) y se pregunta «¿Usar esta dirección?». Al aceptar se rellenan las seis casillas (las que el lugar no da quedan vacías); al rechazar no cambia nada. Se pregunta una sola vez por enlace.
- **Enlaces cortos** (`maps.app.goo.gl`, `goo.gl/maps`, `g.co`, `share.google`): se siguen en el servidor. Producción: Cloudflare Pages Function `functions/api/resolve-maps-link.ts`; local: un middleware de Vite con el mismo código (`src/newProject/resolveMapsLink.ts`). Solo sigue direcciones de Google (máx. 6 saltos, cada salto se comprueba), solo devuelve páginas de Google Maps y nunca pide otra cosa. Si no se puede abrir (sin conexión, enlace caído) avisa de pegar el enlace completo.
- En la pregunta de la dirección, «Usar esta dirección» es el botón destacado.

## Checklist
- [x] Tests: `address` (país del usuario, qué muestra el mapa), `geocode` (4), `resolveMapsLink` (8, red simulada), estado (oferta y confirmación); `npx tsc -b`, lint sin errores, `npm test` (190) verdes
- [x] Medido en el navegador: márgenes 34/34, pregunta con el enlace pegado y casillas rellenadas, el mapa vuelve a seguir la dirección al editar, aviso del enlace corto que no se puede abrir
- [x] E2E de la fase 1 verde (`E2E_BROWSER_CHANNEL=msedge`)
- [ ] Probado con un enlace corto real de Google (no se pudo hacer sin un enlace real; el servidor está probado solo con red simulada)
- [ ] Probado por el usuario en el localhost

## Notas
- Nominatim (OpenStreetMap) recibe las coordenadas o el nombre del enlace pegado; sin clave, uso moderado (una petición por enlace).
- La función de Cloudflare solo existe en producción y en el servidor de desarrollo de Vite; un `vite build` estático sin Pages no la incluye.

## Next step
Que el usuario pruebe y confirme; entonces fusionar y marcar como Shipped.
